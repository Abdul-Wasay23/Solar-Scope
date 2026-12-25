import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { query } from "@/lib/db";
import { consumeVerifiedEmail, generateOtp } from "@/lib/otpStore";
import { sendOtpEmail } from "@/lib/email";
import {
  ensureAccountStatusSchema,
  getAccountStatusError,
  resolveAccountStatus,
} from "@/lib/auth/accountStatus";
import { setSessionCookie } from "@/lib/auth/session";
import {
  GOOGLE_PENDING_COOKIE,
  GOOGLE_PENDING_LIFETIME_SECONDS,
  decodePendingGoogleAuth,
  encodePendingGoogleAuth,
} from "@/lib/googlePending";

const ALLOWED_ROLES = new Set(["BUYER", "SELLER", "SERVICE_PROVIDER", "ADMIN"]);

function clearPendingCookie(response: NextResponse) {
  response.cookies.set(GOOGLE_PENDING_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

/**
 * Returns non-sensitive pending Google OTP info so the OTP verification screen
 * can display the verified Google email without creating an authenticated session.
 */
export async function GET(request: NextRequest) {
  const pending = decodePendingGoogleAuth(
    request.cookies.get(GOOGLE_PENDING_COOKIE)?.value
  );

  if (!pending) {
    return clearPendingCookie(
      NextResponse.json(
        { message: "Google verification session expired. Please try again." },
        { status: 401 }
      )
    );
  }

  return NextResponse.json({
    pending: true,
    email: pending.email,
    mode: pending.mode,
    role: pending.role,
  });
}

/**
 * Records the chosen Buyer/Seller role for a new Google account arriving from
 * the Login page, then triggers the existing OTP email flow.
 */
export async function PATCH(request: NextRequest) {
  const pending = decodePendingGoogleAuth(
    request.cookies.get(GOOGLE_PENDING_COOKIE)?.value
  );

  if (!pending) {
    return clearPendingCookie(
      NextResponse.json(
        { message: "Google sign-in session expired. Please continue with Google again." },
        { status: 401 }
      )
    );
  }

  let body: { role?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid request body." }, { status: 400 });
  }

  const rawRole = typeof body.role === "string" ? body.role.trim().toUpperCase() : "";
  if (rawRole !== "BUYER" && rawRole !== "SELLER") {
    return NextResponse.json(
      { message: "Please select either Buyer or Seller." },
      { status: 400 }
    );
  }
  const chosenRole: "BUYER" | "SELLER" = rawRole;

  // Guard against duplicate signup before generating or sending OTP
  const existingUser = await query<{ id: string | number }>(
    "SELECT id FROM users WHERE google_sub = $1 OR LOWER(email) = $2 LIMIT 1",
    [pending.sub, pending.email]
  );
  if (existingUser.rows.length > 0) {
    return clearPendingCookie(
      NextResponse.json(
        {
          code: "account_exists",
          message: "Account already exists. Please sign in to continue.",
        },
        { status: 409 }
      )
    );
  }

  // Reuse the existing OTP generation and Gmail SMTP email delivery
  const genResult = await generateOtp(pending.email);
  if (!genResult.success) {
    return NextResponse.json(
      { message: genResult.message },
      { status: genResult.statusCode }
    );
  }

  const delivery = await sendOtpEmail(pending.email, genResult.code);
  if (!delivery.success) {
    return NextResponse.json(
      { message: `Email delivery failed: ${delivery.error}.` },
      { status: 502 }
    );
  }

  const updatedToken = encodePendingGoogleAuth({
    email: pending.email,
    fullName: pending.fullName,
    sub: pending.sub,
    mode: "signup",
    role: chosenRole,
  });

  const response = NextResponse.json({
    ok: true,
    email: pending.email,
    role: chosenRole,
  });
  const secure = process.env.NODE_ENV === "production";
  response.cookies.set(GOOGLE_PENDING_COOKIE, updatedToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: GOOGLE_PENDING_LIFETIME_SECONDS,
  });
  return response;
}

/**
 * Completes Google Login/Signup ONLY after the existing OTP system has verified
 * and recorded the user's email in PostgreSQL. Consumes the OTP (single-use),
 * links or creates the account, and only then issues the authenticated session cookie.
 */
export async function POST(request: NextRequest) {
  const pending = decodePendingGoogleAuth(
    request.cookies.get(GOOGLE_PENDING_COOKIE)?.value
  );

  if (!pending) {
    return clearPendingCookie(
      NextResponse.json(
        { message: "Google verification session expired. Please continue with Google again." },
        { status: 401 }
      )
    );
  }

  if (pending.role === null) {
    return NextResponse.json(
      { message: "Please choose whether to sign up as a Buyer or Seller first." },
      { status: 400 }
    );
  }

  // Enforce OTP verification via the existing single-use PostgreSQL OTP store
  const otpVerified = await consumeVerifiedEmail(pending.email);
  if (!otpVerified) {
    return NextResponse.json(
      { message: "Please verify the 6-digit code sent to your email before continuing." },
      { status: 403 }
    );
  }

  try {
    await ensureAccountStatusSchema();

    const userRes = await query<{
      id: string | number;
      full_name: string;
      email: string;
      google_sub: string | null;
      is_active: boolean;
      account_status?: string | null;
      status_reason?: string | null;
      token_version?: number | null;
      role_name: string | null;
    }>(
      `SELECT u.id, u.full_name, u.email, u.google_sub, u.is_active,
              u.account_status, u.status_reason, u.token_version, r.name as role_name
       FROM users u
       LEFT JOIN user_roles ur ON u.id = ur.user_id
       LEFT JOIN roles r ON ur.role_id = r.id
       WHERE u.google_sub = $1 OR LOWER(u.email) = $2
       ORDER BY CASE WHEN LOWER(r.name) = 'admin' THEN 1 WHEN LOWER(r.name) = 'seller' THEN 2 ELSE 3 END ASC
       LIMIT 1`,
      [pending.sub, pending.email]
    );

    let applicationUser: { id: string; fullName: string; email: string; role: "BUYER" | "SELLER" | "ADMIN" };
    let tokenVersion = 0;

    if (userRes.rows.length > 0) {
      // Never allow signup completion to log into or duplicate an existing account
      if (pending.mode === "signup") {
        return clearPendingCookie(
          NextResponse.json(
            {
              code: "account_exists",
              message: "Account already exists. Please sign in to continue.",
            },
            { status: 409 }
          )
        );
      }

      const existingUser = userRes.rows[0];
      const accountStatus = resolveAccountStatus(existingUser);
      if (accountStatus !== "ACTIVE") {
        const err = getAccountStatusError(accountStatus, existingUser.status_reason);
        return clearPendingCookie(
          NextResponse.json(
            {
              code: err.code,
              status: accountStatus,
              reason: existingUser.status_reason ?? null,
              message: err.message,
            },
            { status: 403 }
          )
        );
      }
      if (existingUser.google_sub && existingUser.google_sub !== pending.sub) {
        return clearPendingCookie(
          NextResponse.json(
            { message: "This Google account is linked to a different SolarScope account. Contact support." },
            { status: 409 }
          )
        );
      }
      if (!existingUser.google_sub) {
        await query(
          "UPDATE users SET google_sub = $1, is_email_verified = true, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
          [pending.sub, existingUser.id]
        );
      }
      const dbRole = (existingUser.role_name || "").toUpperCase();
      const role: "BUYER" | "SELLER" | "ADMIN" =
        dbRole === "ADMIN" ? "ADMIN" : dbRole === "SELLER" ? "SELLER" : "BUYER";
      tokenVersion = Number(existingUser.token_version ?? 0);
      applicationUser = {
        id: String(existingUser.id),
        fullName: existingUser.full_name || pending.fullName,
        email: existingUser.email,
        role,
      };
    } else {
      const assignedRole: "BUYER" | "SELLER" =
        pending.mode === "signup" && pending.role === "SELLER" ? "SELLER" : "BUYER";
      const dbRoleName = assignedRole.toLowerCase();
      const randomPasswordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 10);

      const insertRes = await query<{
        id: string | number;
        full_name: string;
        email: string;
        token_version?: number | null;
      }>(
        `INSERT INTO users (full_name, email, password_hash, google_sub, is_active, is_email_verified, account_status, token_version)
         VALUES ($1, $2, $3, $4, true, true, 'ACTIVE', 0)
         RETURNING id, full_name, email, token_version`,
        [pending.fullName, pending.email, randomPasswordHash, pending.sub]
      );
      const newUser = insertRes.rows[0];
      tokenVersion = Number(newUser.token_version ?? 0);

      const roleRes = await query<{ id: number }>(
        "SELECT id FROM roles WHERE LOWER(name) = $1 LIMIT 1",
        [dbRoleName]
      );
      if (roleRes.rows.length > 0) {
        await query(
          "INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
          [newUser.id, roleRes.rows[0].id]
        );
      }

      applicationUser = {
        id: String(newUser.id),
        fullName: newUser.full_name,
        email: newUser.email,
        role: assignedRole,
      };
    }

    if (!ALLOWED_ROLES.has(applicationUser.role)) {
      return clearPendingCookie(
        NextResponse.json({ message: "Invalid user role." }, { status: 500 })
      );
    }

    const response = NextResponse.json({ user: applicationUser });
    setSessionCookie(response, {
      userId: applicationUser.id,
      email: applicationUser.email,
      role: applicationUser.role,
      tokenVersion,
    });
    clearPendingCookie(response);
    return response;
  } catch (error) {
    console.error("Google OTP session completion error:", error);
    return NextResponse.json(
      { message: "Could not complete Google sign-in. Please try again later." },
      { status: 500 }
    );
  }
}

/**
 * Cancels a pending Google OTP challenge when the user clicks Back.
 */
export async function DELETE() {
  return clearPendingCookie(NextResponse.json({ ok: true }));
}
