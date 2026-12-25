import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, validateRequestSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const result = await validateRequestSession(request);
    if (!result.ok) {
      const response = NextResponse.json(
        {
          authenticated: false,
          code: result.code,
          message: result.message,
          accountStatus: result.accountStatus,
          reason: result.reason ?? null,
        },
        { status: result.httpStatus }
      );
      clearSessionCookie(response);
      return response;
    }

    return NextResponse.json({
      authenticated: true,
      user: result.user,
    });
  } catch (err) {
    console.error("GET /api/auth/session error:", err);
    return NextResponse.json(
      { authenticated: false, message: "Unable to verify session." },
      { status: 500 }
    );
  }
}
