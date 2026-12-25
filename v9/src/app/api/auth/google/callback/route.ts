import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { generateOtp } from "@/lib/otpStore";
import { sendOtpEmail } from "@/lib/email";
import {
  ensureAccountStatusSchema,
  getAccountStatusError,
  resolveAccountStatus,
} from "@/lib/auth/accountStatus";
import {
  GOOGLE_PENDING_COOKIE,
  GOOGLE_PENDING_LIFETIME_SECONDS,
  encodePendingGoogleAuth,
} from "@/lib/googlePending";

const OAUTH_COOKIE_PATH = "/";
const FLOW_COOKIES = [
  "ss_google_oauth_state",
  "ss_google_oauth_nonce",
  "ss_google_oauth_verifier",
  "ss_google_oauth_mode",
  "ss_google_oauth_role",
] as const;

type GoogleClaims = {
  aud?: string;
  iss?: string;
  exp?: string;
  sub?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
  email_verified?: string | boolean;
  nonce?: string;
};

function clearFlowCookies(response: NextResponse) {
  for (const name of FLOW_COOKIES) {
    response.cookies.set(name, "", { path: OAUTH_COOKIE_PATH, maxAge: 0 });
  }
}

function redirectWithError(
  request: NextRequest,
  error: string,
  detail?: string,
  flow?: { mode: "signup" | "login"; role: "BUYER" | "SELLER" }
) {
  const isSignup = flow?.mode === "signup";
  const url = new URL(isSignup ? "/register" : "/login", request.url);
  if (isSignup) {
    url.searchParams.set("role", flow.role === "SELLER" ? "seller" : "buyer");
  }
  url.searchParams.set("google_error", error);
  if (detail) url.searchParams.set("google_detail", detail);
  const response = NextResponse.redirect(url);
  clearFlowCookies(response);
  response.cookies.set(GOOGLE_PENDING_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

function secureStringEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export async function GET(request: NextRequest) {
  const flowMode: "signup" | "login" =
    request.cookies.get("ss_google_oauth_mode")?.value === "signup" ? "signup" : "login";
  const requestedRole: "BUYER" | "SELLER" =
    request.cookies.get("ss_google_oauth_role")?.value === "SELLER" ? "SELLER" : "BUYER";
  const flow = { mode: flowMode, role: requestedRole };

  const params = request.nextUrl.searchParams;
  if (params.get("error") === "access_denied") return redirectWithError(request, "cancelled", undefined, flow);
  if (params.has("error")) {
    const errCode = params.get("error") || "unknown";
    const errDesc = params.get("error_description") || "";
    console.error("Google OAuth callback returned error:", errCode, errDesc);
    return redirectWithError(request, "google_failed", `${errCode}: ${errDesc}`, flow);
  }

  const code = params.get("code");
  const state = params.get("state");
  const expectedState = request.cookies.get("ss_google_oauth_state")?.value;
  const nonce = request.cookies.get("ss_google_oauth_nonce")?.value;
  const verifier = request.cookies.get("ss_google_oauth_verifier")?.value;
  if (!code || !state || !expectedState || !nonce || !verifier || !secureStringEqual(state, expectedState)) {
    console.error("Google OAuth callback state/verifier mismatch or missing", {
      hasCode: !!code,
      hasState: !!state,
      hasExpectedState: !!expectedState,
      hasNonce: !!nonce,
      hasVerifier: !!verifier,
    });
    return redirectWithError(
      request,
      "invalid_callback",
      "State or verifier cookie missing or expired. Click Continue with Google again.",
      flow
    );
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (!clientId || !redirectUri) {
    return redirectWithError(request, "not_configured", undefined, flow);
  }
  if (!clientSecret) return redirectWithError(request, "google_secret_missing", undefined, flow);

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
      cache: "no-store",
    });

    if (!tokenResponse.ok) {
      const errText = await tokenResponse.text();
      console.error("Google token exchange failed:", tokenResponse.status, errText);
      let parsedDetail = errText;
      try {
        const j = JSON.parse(errText);
        parsedDetail = j.error_description || j.error || errText;
      } catch {}
      return redirectWithError(request, "google_failed", parsedDetail, flow);
    }

    const tokens = await tokenResponse.json() as { id_token?: string; access_token?: string; expires_in?: number };
    if (!tokens.id_token || !tokens.access_token) {
      console.error("Google token response missing id_token or access_token:", tokens);
      return redirectWithError(request, "google_failed", "Missing ID token from Google", flow);
    }

    const tokenInfoUrl = new URL("https://oauth2.googleapis.com/tokeninfo");
    tokenInfoUrl.searchParams.set("id_token", tokens.id_token);
    const tokenInfoResponse = await fetch(tokenInfoUrl, { cache: "no-store" });
    if (!tokenInfoResponse.ok) return redirectWithError(request, "invalid_identity", undefined, flow);
    const claims = await tokenInfoResponse.json() as GoogleClaims;
    const expiresAt = Number(claims.exp);
    const verifiedEmail = claims.email_verified === true || claims.email_verified === "true";
    if (
      claims.aud !== clientId ||
      !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss || "") ||
      !claims.sub || !claims.email || !verifiedEmail ||
      !Number.isFinite(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000) ||
      !claims.nonce || !secureStringEqual(claims.nonce, nonce)
    ) {
      return redirectWithError(request, "invalid_identity", undefined, flow);
    }

    const userEmail = claims.email.trim().toLowerCase();
    const userName = (claims.name || claims.given_name || userEmail.split("@")[0] || "User").trim();

    await ensureAccountStatusSchema();

    // Check existing account eligibility before sending OTP (do not mutate DB or create session yet)
    const userRes = await query<{
      id: string | number;
      google_sub: string | null;
      is_active: boolean;
      account_status?: string | null;
      status_reason?: string | null;
    }>(
      `SELECT u.id, u.google_sub, u.is_active, u.account_status, u.status_reason
       FROM users u
       WHERE u.google_sub = $1 OR LOWER(u.email) = $2
       LIMIT 1`,
      [claims.sub, userEmail]
    );

    const userExists = userRes.rows.length > 0;
    if (userExists) {
      // During Google Signup, block immediately before sending any OTP or creating a session
      if (flowMode === "signup") {
        return redirectWithError(request, "account_exists", undefined, flow);
      }

      const existingUser = userRes.rows[0];
      const accountStatus = resolveAccountStatus(existingUser);
      if (accountStatus !== "ACTIVE") {
        const statusErr = getAccountStatusError(accountStatus, existingUser.status_reason);
        return redirectWithError(
          request,
          accountStatus === "BLOCKED" ? "account_blocked" : "account_suspended",
          existingUser.status_reason || statusErr.message,
          flow
        );
      }
      if (existingUser.google_sub && existingUser.google_sub !== claims.sub) {
        return redirectWithError(request, "account_link_conflict", undefined, flow);
      }
    }

    // ── New Google user arriving from Login: require Buyer/Seller selection first ──
    if (!userExists && flowMode === "login") {
      const pendingToken = encodePendingGoogleAuth({
        email: userEmail,
        fullName: userName,
        sub: claims.sub,
        mode: "signup",
        role: null,
      });

      const selectRoleUrl = new URL("/register", request.url);
      selectRoleUrl.searchParams.set("google_select_role", "1");

      const response = NextResponse.redirect(selectRoleUrl);
      const secure = process.env.NODE_ENV === "production";
      response.cookies.set(GOOGLE_PENDING_COOKIE, pendingToken, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: GOOGLE_PENDING_LIFETIME_SECONDS,
      });
      response.cookies.set("ss_google_profile", "", { path: "/api/auth/google/session", maxAge: 0 });
      clearFlowCookies(response);
      return response;
    }

    // ── Reuse Existing OTP System (do NOT create session before OTP verification) ──
    const genResult = await generateOtp(userEmail);
    if (!genResult.success) {
      return redirectWithError(request, "otp_failed", genResult.message, flow);
    }

    const delivery = await sendOtpEmail(userEmail, genResult.code);
    if (!delivery.success) {
      return redirectWithError(
        request,
        "otp_failed",
        `Email delivery failed: ${delivery.error}.`,
        flow
      );
    }

    // Store signed pending-verification state only (no ss_access_token until OTP succeeds)
    const pendingToken = encodePendingGoogleAuth({
      email: userEmail,
      fullName: userName,
      sub: claims.sub,
      mode: flowMode,
      role: flowMode === "signup" ? requestedRole : "BUYER",
    });

    const nextUrl = new URL(flowMode === "signup" ? "/register" : "/login", request.url);
    if (flowMode === "signup") {
      nextUrl.searchParams.set("role", requestedRole === "SELLER" ? "seller" : "buyer");
    }
    nextUrl.searchParams.set("google_otp", "1");

    const response = NextResponse.redirect(nextUrl);
    const secure = process.env.NODE_ENV === "production";
    response.cookies.set(GOOGLE_PENDING_COOKIE, pendingToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: GOOGLE_PENDING_LIFETIME_SECONDS,
    });
    // Ensure no authenticated session cookie is left over or set prematurely
    response.cookies.set("ss_google_profile", "", { path: "/api/auth/google/session", maxAge: 0 });
    clearFlowCookies(response);
    return response;
  } catch (error: any) {
    console.error("Google OAuth error:", error);
    return redirectWithError(request, "backend_unavailable", error?.message || "Internal server error", flow);
  }
}
