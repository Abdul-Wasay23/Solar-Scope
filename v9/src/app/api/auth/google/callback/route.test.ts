import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { decodePendingGoogleAuth, GOOGLE_PENDING_COOKIE } from "@/lib/googlePending";

const mockQuery = vi.fn();
const mockGenerateOtp = vi.fn();
const mockSendOtpEmail = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock("@/lib/otpStore", () => ({
  generateOtp: (...args: unknown[]) => mockGenerateOtp(...args),
}));

vi.mock("@/lib/email", () => ({
  sendOtpEmail: (...args: unknown[]) => mockSendOtpEmail(...args),
}));

import { GET } from "./route";

function makeCallbackRequest(
  queryStr: string,
  cookies: Record<string, string> = {}
) {
  const req = new NextRequest(
    `http://localhost:3000/api/auth/google/callback?${queryStr}`
  );
  for (const [k, v] of Object.entries(cookies)) {
    req.cookies.set(k, v);
  }
  return req;
}

function stubGoogleResponses(claims: Record<string, unknown>) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/tokeninfo")) {
      return new Response(JSON.stringify(claims), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(
        JSON.stringify({ id_token: "fake-id-token", access_token: "fake-access-token" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  });
}

describe("Google OAuth callback (OTP required before session)", () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockGenerateOtp.mockReset();
    mockSendOtpEmail.mockReset();
    vi.stubEnv("GOOGLE_CLIENT_ID", "123456789-test.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "GOCSPX-test-secret");
    vi.stubEnv("GOOGLE_REDIRECT_URI", "http://localhost:3000/api/auth/google/callback");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("rejects callbacks without a matching state cookie", async () => {
    const request = new NextRequest("http://localhost:3000/api/auth/google/callback?code=abc&state=missing");
    const response = await GET(request);
    expect(response.headers.get("location")).toContain("google_error=invalid_callback");
  });

  it("reports a canceled Google sign-in", async () => {
    const request = new NextRequest("http://localhost:3000/api/auth/google/callback?error=access_denied");
    const response = await GET(request);
    expect(response.headers.get("location")).toContain("google_error=cancelled");
  });

  it("redirects signup cancellation back to /register with the chosen role", async () => {
    const request = makeCallbackRequest("error=access_denied", {
      ss_google_oauth_mode: "signup",
      ss_google_oauth_role: "SELLER",
    });
    const response = await GET(request);
    const location = response.headers.get("location") || "";
    expect(location).toContain("/register");
    expect(location).toContain("role=seller");
    expect(location).toContain("google_error=cancelled");
  });

  it("sends OTP and defers session creation for Buyer Google signup", async () => {
    stubGoogleResponses({
      aud: "123456789-test.apps.googleusercontent.com",
      iss: "https://accounts.google.com",
      sub: "google-sub-buyer-1",
      email: "buyer@example.com",
      email_verified: true,
      name: "Buyer User",
      nonce: "test-nonce",
      exp: String(Math.floor(Date.now() / 1000) + 3600),
    });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockGenerateOtp.mockResolvedValueOnce({ success: true, code: "123456", expiresInSeconds: 900 });
    mockSendOtpEmail.mockResolvedValueOnce({ success: true });

    const request = makeCallbackRequest("code=abc&state=test-state", {
      ss_google_oauth_state: "test-state",
      ss_google_oauth_nonce: "test-nonce",
      ss_google_oauth_verifier: "test-verifier",
      ss_google_oauth_mode: "signup",
      ss_google_oauth_role: "BUYER",
    });
    const response = await GET(request);

    const location = response.headers.get("location") || "";
    expect(location).toContain("/register?role=buyer&google_otp=1");
    expect(mockGenerateOtp).toHaveBeenCalledWith("buyer@example.com");
    expect(mockSendOtpEmail).toHaveBeenCalledWith("buyer@example.com", "123456");
    // No DB insert and no session cookie before OTP verification
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
    const pending = decodePendingGoogleAuth(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value);
    expect(pending).toMatchObject({
      email: "buyer@example.com",
      mode: "signup",
      role: "BUYER",
      sub: "google-sub-buyer-1",
    });
  });

  it("sends OTP and preserves SELLER role for Seller Google signup", async () => {
    stubGoogleResponses({
      aud: "123456789-test.apps.googleusercontent.com",
      iss: "https://accounts.google.com",
      sub: "google-sub-seller-1",
      email: "seller@example.com",
      email_verified: true,
      name: "Seller User",
      nonce: "test-nonce",
      exp: String(Math.floor(Date.now() / 1000) + 3600),
    });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockGenerateOtp.mockResolvedValueOnce({ success: true, code: "654321", expiresInSeconds: 900 });
    mockSendOtpEmail.mockResolvedValueOnce({ success: true });

    const request = makeCallbackRequest("code=abc&state=test-state", {
      ss_google_oauth_state: "test-state",
      ss_google_oauth_nonce: "test-nonce",
      ss_google_oauth_verifier: "test-verifier",
      ss_google_oauth_mode: "signup",
      ss_google_oauth_role: "SELLER",
    });
    const response = await GET(request);

    expect(response.headers.get("location")).toContain("/register?role=seller&google_otp=1");
    expect(mockGenerateOtp).toHaveBeenCalledWith("seller@example.com");
    expect(mockSendOtpEmail).toHaveBeenCalledWith("seller@example.com", "654321");
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
    const pending = decodePendingGoogleAuth(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value);
    expect(pending).toMatchObject({
      email: "seller@example.com",
      mode: "signup",
      role: "SELLER",
    });
  });

  it("blocks duplicate Google Signup immediately BEFORE sending any OTP or creating a session", async () => {
    stubGoogleResponses({
      aud: "123456789-test.apps.googleusercontent.com",
      iss: "https://accounts.google.com",
      sub: "google-sub-existing-signup",
      email: "already@example.com",
      email_verified: true,
      name: "Already Exists",
      nonce: "test-nonce",
      exp: String(Math.floor(Date.now() / 1000) + 3600),
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 7, google_sub: "google-sub-existing-signup", is_active: true }],
      rowCount: 1,
    });

    const request = makeCallbackRequest("code=abc&state=test-state", {
      ss_google_oauth_state: "test-state",
      ss_google_oauth_nonce: "test-nonce",
      ss_google_oauth_verifier: "test-verifier",
      ss_google_oauth_mode: "signup",
      ss_google_oauth_role: "SELLER",
    });
    const response = await GET(request);

    const location = response.headers.get("location") || "";
    expect(location).toContain("/register");
    expect(location).toContain("role=seller");
    expect(location).toContain("google_error=account_exists");
    // Must NEVER generate/send OTP, create pending cookie, or issue session
    expect(mockGenerateOtp).not.toHaveBeenCalled();
    expect(mockSendOtpEmail).not.toHaveBeenCalled();
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
    expect(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value).toBe("");
  });

  it("sends OTP and redirects to /login?google_otp=1 for existing user Google Login", async () => {
    stubGoogleResponses({
      aud: "123456789-test.apps.googleusercontent.com",
      iss: "https://accounts.google.com",
      sub: "google-sub-existing-1",
      email: "existing@example.com",
      email_verified: true,
      name: "Existing User",
      nonce: "test-nonce",
      exp: String(Math.floor(Date.now() / 1000) + 3600),
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 5, google_sub: "google-sub-existing-1", is_active: true }],
      rowCount: 1,
    });
    mockGenerateOtp.mockResolvedValueOnce({ success: true, code: "112233", expiresInSeconds: 900 });
    mockSendOtpEmail.mockResolvedValueOnce({ success: true });

    const request = makeCallbackRequest("code=abc&state=test-state", {
      ss_google_oauth_state: "test-state",
      ss_google_oauth_nonce: "test-nonce",
      ss_google_oauth_verifier: "test-verifier",
      ss_google_oauth_mode: "login",
    });
    const response = await GET(request);

    expect(response.headers.get("location")).toContain("/login?google_otp=1");
    expect(mockGenerateOtp).toHaveBeenCalledWith("existing@example.com");
    expect(mockSendOtpEmail).toHaveBeenCalledWith("existing@example.com", "112233");
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
  });

  it("does NOT auto-create Buyer or send OTP for a new Google user arriving from Login", async () => {
    stubGoogleResponses({
      aud: "123456789-test.apps.googleusercontent.com",
      iss: "https://accounts.google.com",
      sub: "google-sub-brand-new",
      email: "newuser@example.com",
      email_verified: true,
      name: "New User",
      nonce: "test-nonce",
      exp: String(Math.floor(Date.now() / 1000) + 3600),
    });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const request = makeCallbackRequest("code=abc&state=test-state", {
      ss_google_oauth_state: "test-state",
      ss_google_oauth_nonce: "test-nonce",
      ss_google_oauth_verifier: "test-verifier",
      ss_google_oauth_mode: "login",
    });
    const response = await GET(request);

    expect(response.headers.get("location")).toContain("/register?google_select_role=1");
    // Must not send OTP, must not insert user, must not set session cookie
    expect(mockGenerateOtp).not.toHaveBeenCalled();
    expect(mockSendOtpEmail).not.toHaveBeenCalled();
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
    const pending = decodePendingGoogleAuth(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value);
    expect(pending).toMatchObject({
      email: "newuser@example.com",
      mode: "signup",
      role: null,
      sub: "google-sub-brand-new",
    });
  });

  it("redirects with otp_failed when email delivery fails and sets no session", async () => {
    stubGoogleResponses({
      aud: "123456789-test.apps.googleusercontent.com",
      iss: "https://accounts.google.com",
      sub: "google-sub-fail",
      email: "fail@example.com",
      email_verified: true,
      name: "Fail User",
      nonce: "test-nonce",
      exp: String(Math.floor(Date.now() / 1000) + 3600),
    });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockGenerateOtp.mockResolvedValueOnce({ success: true, code: "999999", expiresInSeconds: 900 });
    mockSendOtpEmail.mockResolvedValueOnce({ success: false, error: "SMTP unavailable" });

    const request = makeCallbackRequest("code=abc&state=test-state", {
      ss_google_oauth_state: "test-state",
      ss_google_oauth_nonce: "test-nonce",
      ss_google_oauth_verifier: "test-verifier",
      ss_google_oauth_mode: "signup",
      ss_google_oauth_role: "BUYER",
    });
    const response = await GET(request);

    expect(response.headers.get("location")).toContain("google_error=otp_failed");
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
    expect(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value).toBe("");
  });
});
