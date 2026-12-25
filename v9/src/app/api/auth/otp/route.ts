import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { sendOtpEmail } from "@/lib/email";
import {
  normalizeEmail,
  generateOtp,
  verifyOtp,
} from "@/lib/otpStore";

export async function POST(request: Request) {
  let payload: { action?: unknown; email?: unknown; code?: unknown; purpose?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid request body." }, { status: 400 });
  }

  const email = normalizeEmail(payload.email);
  if (!email) {
    return NextResponse.json({ message: "Enter a valid email address." }, { status: 400 });
  }

  // ── Action: Send OTP via Gmail SMTP ─────────────────────────────────────────
  if (payload.action === "send") {
    // For signup requests, check PostgreSQL immediately before generating/sending any OTP
    if (payload.purpose === "signup") {
      try {
        const existingUser = await query<{ id: string | number }>(
          "SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1",
          [email]
        );
        if (existingUser.rows.length > 0) {
          return NextResponse.json(
            {
              code: "account_exists",
              message: "Account already exists. Please sign in to continue.",
            },
            { status: 409 }
          );
        }
      } catch (err) {
        console.error("Database error checking existing user before OTP:", err);
        return NextResponse.json(
          { message: "Unable to verify account status right now. Please try again." },
          { status: 500 }
        );
      }
    }

    // 1. Generate secure OTP (persisted in PostgreSQL)
    const genResult = await generateOtp(email);
    if (!genResult.success) {
      return NextResponse.json(
        { message: genResult.message },
        { status: genResult.statusCode }
      );
    }

    // 2. Deliver via Gmail SMTP
    const delivery = await sendOtpEmail(email, genResult.code);
    if (!delivery.success) {
      return NextResponse.json(
        {
          message: `Email delivery failed: ${delivery.error}. Please check your Gmail SMTP settings.`,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      message: "Verification code sent to your email.",
      expiresInSeconds: genResult.expiresInSeconds,
    });
  }

  // ── Action: Verify OTP ──────────────────────────────────────────────────────
  if (payload.action === "verify") {
    const code = typeof payload.code === "string" ? payload.code.trim() : "";
    const verifyResult = await verifyOtp(email, code);

    if (!verifyResult.success) {
      return NextResponse.json(
        { message: verifyResult.message },
        { status: verifyResult.statusCode }
      );
    }

    return NextResponse.json({
      verified: true,
      message: "Email verified successfully.",
    });
  }

  return NextResponse.json({ message: "Unsupported OTP action." }, { status: 400 });
}
