import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { decodePendingGoogleAuth, encodePendingGoogleAuth, GOOGLE_PENDING_COOKIE } from "@/lib/googlePending";

const mockQuery = vi.fn();
const mockConsumeVerifiedEmail = vi.fn();
const mockGenerateOtp = vi.fn();
const mockSendOtpEmail = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock("@/lib/otpStore", () => ({
  consumeVerifiedEmail: (...args: unknown[]) => mockConsumeVerifiedEmail(...args),
  generateOtp: (...args: unknown[]) => mockGenerateOtp(...args),
}));

vi.mock("@/lib/email", () => ({
  sendOtpEmail: (...args: unknown[]) => mockSendOtpEmail(...args),
}));

import { GET, PATCH, POST, DELETE } from "./route";

function makeRequest(method: "GET" | "PATCH" | "POST" | "DELETE", cookieValue?: string, body?: unknown) {
  const req = new NextRequest("http://localhost:3000/api/auth/google/session", {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: body ? { "Content-Type": "application/json" } : undefined,
  });
  if (cookieValue) {
    req.cookies.set(GOOGLE_PENDING_COOKIE, cookieValue);
  }
  return req;
}

describe("Google OAuth session completion (OTP enforced)", () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockConsumeVerifiedEmail.mockReset();
    mockGenerateOtp.mockReset();
    mockSendOtpEmail.mockReset();
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "GOCSPX-test-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("GET returns pending email metadata without creating a session cookie", async () => {
    const token = encodePendingGoogleAuth({
      email: "seller@example.com",
      fullName: "Seller User",
      sub: "sub-seller",
      mode: "signup",
      role: "SELLER",
    });
    const response = await GET(makeRequest("GET", token));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      pending: true,
      email: "seller@example.com",
      mode: "signup",
      role: "SELLER",
    });
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
  });

  it("POST blocks completion with 403 if OTP has not been verified", async () => {
    const token = encodePendingGoogleAuth({
      email: "bypass@example.com",
      fullName: "Bypass Attempt",
      sub: "sub-bypass",
      mode: "signup",
      role: "SELLER",
    });
    mockConsumeVerifiedEmail.mockResolvedValueOnce(false);

    const response = await POST(makeRequest("POST", token));
    expect(response.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
  });

  it("POST creates a new SELLER account after OTP verification succeeds", async () => {
    const token = encodePendingGoogleAuth({
      email: "newseller@example.com",
      fullName: "New Seller",
      sub: "sub-newseller",
      mode: "signup",
      role: "SELLER",
    });
    mockConsumeVerifiedEmail.mockResolvedValueOnce(true);
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // lookup
      .mockResolvedValueOnce({
        rows: [{ id: 20, full_name: "New Seller", email: "newseller@example.com" }],
        rowCount: 1,
      }) // insert user
      .mockResolvedValueOnce({ rows: [{ id: 2 }], rowCount: 1 }) // roles lookup
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // insert user_roles

    const response = await POST(makeRequest("POST", token));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.user).toEqual({
      id: "20",
      fullName: "New Seller",
      email: "newseller@example.com",
      role: "SELLER",
    });
    expect(mockQuery.mock.calls[1][0]).toContain("password_hash");
    expect(mockQuery.mock.calls[2][1]).toEqual(["seller"]);
    expect(response.cookies.get("ss_access_token")?.value).toBeTruthy();
    expect(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value).toBe("");
  });

  it("POST creates a new BUYER account after Buyer Google signup OTP verification", async () => {
    const token = encodePendingGoogleAuth({
      email: "newbuyer@example.com",
      fullName: "New Buyer",
      sub: "sub-newbuyer",
      mode: "signup",
      role: "BUYER",
    });
    mockConsumeVerifiedEmail.mockResolvedValueOnce(true);
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "New Buyer", email: "newbuyer@example.com" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: 1 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const response = await POST(makeRequest("POST", token));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.user.role).toBe("BUYER");
    expect(mockQuery.mock.calls[2][1]).toEqual(["buyer"]);
    expect(response.cookies.get("ss_access_token")?.value).toBeTruthy();
  });

  it("POST preserves existing DB role after Google Login OTP verification", async () => {
    const token = encodePendingGoogleAuth({
      email: "admin@example.com",
      fullName: "Admin User",
      sub: "sub-admin",
      mode: "login",
      role: "BUYER",
    });
    mockConsumeVerifiedEmail.mockResolvedValueOnce(true);
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 99,
          full_name: "Admin User",
          email: "admin@example.com",
          google_sub: "sub-admin",
          is_active: true,
          role_name: "admin",
        },
      ],
      rowCount: 1,
    });

    const response = await POST(makeRequest("POST", token));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.user.role).toBe("ADMIN");
    expect(response.cookies.get("ss_access_token")?.value).toBeTruthy();
  });

  it("PATCH records selected SELLER role and sends OTP without creating a session", async () => {
    const token = encodePendingGoogleAuth({
      email: "newfromlogin@example.com",
      fullName: "New From Login",
      sub: "sub-newlogin",
      mode: "signup",
      role: null,
    });
    mockGenerateOtp.mockResolvedValueOnce({ success: true, code: "246810", expiresInSeconds: 900 });
    mockSendOtpEmail.mockResolvedValueOnce({ success: true });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const response = await PATCH(makeRequest("PATCH", token, { role: "SELLER" }));
    expect(response.status).toBe(200);
    expect(mockGenerateOtp).toHaveBeenCalledWith("newfromlogin@example.com");
    expect(mockSendOtpEmail).toHaveBeenCalledWith("newfromlogin@example.com", "246810");
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
    const updated = decodePendingGoogleAuth(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value);
    expect(updated).toMatchObject({
      email: "newfromlogin@example.com",
      mode: "signup",
      role: "SELLER",
    });
  });

  it("PATCH rejects with 409 before sending OTP if account already exists", async () => {
    const token = encodePendingGoogleAuth({
      email: "dup@example.com",
      fullName: "Duplicate User",
      sub: "sub-dup",
      mode: "signup",
      role: null,
    });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 55 }], rowCount: 1 });

    const response = await PATCH(makeRequest("PATCH", token, { role: "BUYER" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "account_exists",
      message: "Account already exists. Please sign in to continue.",
    });
    expect(mockGenerateOtp).not.toHaveBeenCalled();
    expect(mockSendOtpEmail).not.toHaveBeenCalled();
    expect(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value).toBe("");
  });

  it("POST rejects duplicate signup with 409 even if OTP was verified", async () => {
    const token = encodePendingGoogleAuth({
      email: "dup-signup@example.com",
      fullName: "Duplicate Signup",
      sub: "sub-dup-signup",
      mode: "signup",
      role: "SELLER",
    });
    mockConsumeVerifiedEmail.mockResolvedValueOnce(true);
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 77,
          full_name: "Duplicate Signup",
          email: "dup-signup@example.com",
          google_sub: "sub-dup-signup",
          is_active: true,
          role_name: "buyer",
        },
      ],
      rowCount: 1,
    });

    const response = await POST(makeRequest("POST", token));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "account_exists",
      message: "Account already exists. Please sign in to continue.",
    });
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
    expect(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value).toBe("");
  });

  it("POST rejects completion with 400 when role has not been selected yet", async () => {
    const token = encodePendingGoogleAuth({
      email: "norole@example.com",
      fullName: "No Role Yet",
      sub: "sub-norole",
      mode: "signup",
      role: null,
    });
    const response = await POST(makeRequest("POST", token));
    expect(response.status).toBe(400);
    expect(mockConsumeVerifiedEmail).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
    expect(response.cookies.get("ss_access_token")).toBeUndefined();
  });

  it("DELETE clears the pending cookie", async () => {
    const response = await DELETE();
    expect(response.status).toBe(200);
    expect(response.cookies.get(GOOGLE_PENDING_COOKIE)?.value).toBe("");
  });
});
