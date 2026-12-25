import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  ensureAccountStatusSchema,
  getAccountStatusError,
  resolveAccountStatus,
  type AccountStatusDb,
} from "./accountStatus";

export const SESSION_COOKIE_NAME = "ss_access_token";
export const SESSION_LIFETIME_SECONDS = 24 * 60 * 60; // 24 hours

export type SessionPayload = {
  userId: string;
  email: string;
  role: "BUYER" | "SELLER" | "ADMIN";
  tokenVersion: number;
  exp: number;
};

function getSessionSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    process.env.GOOGLE_CLIENT_SECRET?.trim() ||
    "solarscope-dev-session-secret"
  );
}

function sign(payloadB64: string): string {
  return createHmac("sha256", getSessionSecret()).update(payloadB64).digest("base64url");
}

export function encodeSessionToken(data: Omit<SessionPayload, "exp">): string {
  const payload: SessionPayload = {
    ...data,
    exp: Math.floor(Date.now() / 1000) + SESSION_LIFETIME_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${payloadB64}.${sign(payloadB64)}`;
}

export function decodeSessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = sign(payloadB64);
  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as Partial<SessionPayload>;
    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.email !== "string" ||
      (parsed.role !== "BUYER" && parsed.role !== "SELLER" && parsed.role !== "ADMIN") ||
      typeof parsed.tokenVersion !== "number" ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

export function setSessionCookie(
  response: NextResponse,
  data: Omit<SessionPayload, "exp">
): void {
  const token = encodeSessionToken(data);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_LIFETIME_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function readSessionTokenFromRequest(request: Request | NextRequest): string | null {
  if ("cookies" in request && typeof request.cookies?.get === "function") {
    return request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  }
  const cookieHeader = request.headers.get("cookie") || "";
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export type SessionValidationResult =
  | {
      ok: true;
      user: {
        id: string;
        fullName: string;
        email: string;
        role: "BUYER" | "SELLER" | "ADMIN";
        accountStatus: AccountStatusDb;
      };
    }
  | {
      ok: false;
      httpStatus: 401 | 403;
      code: "UNAUTHENTICATED" | "SESSION_REVOKED" | "ACCOUNT_SUSPENDED" | "ACCOUNT_BLOCKED";
      message: string;
      accountStatus?: AccountStatusDb;
      reason?: string | null;
    };

/**
 * Validates the signed HttpOnly session cookie against PostgreSQL:
 * - Rejects missing/invalid/expired tokens (401)
 * - Rejects deleted users (401)
 * - Rejects SUSPENDED / BLOCKED users with clear reason message (403)
 * - Rejects revoked tokens when token_version has been bumped by Admin (401)
 */
export async function validateRequestSession(
  request: Request | NextRequest
): Promise<SessionValidationResult> {
  const token = readSessionTokenFromRequest(request);
  const payload = decodeSessionToken(token);
  if (!payload) {
    return {
      ok: false,
      httpStatus: 401,
      code: "UNAUTHENTICATED",
      message: "Authentication required. Please sign in.",
    };
  }

  await ensureAccountStatusSchema();

  const res = await query<{
    id: string | number;
    full_name: string;
    email: string;
    is_active: boolean;
    account_status: string | null;
    status_reason: string | null;
    token_version: number | null;
    role_name: string | null;
  }>(
    `SELECT u.id, u.full_name, u.email, u.is_active, u.account_status, u.status_reason, u.token_version, r.name as role_name
     FROM users u
     LEFT JOIN user_roles ur ON u.id = ur.user_id
     LEFT JOIN roles r ON ur.role_id = r.id
     WHERE u.id = $1
     ORDER BY CASE WHEN LOWER(r.name) = 'admin' THEN 1 WHEN LOWER(r.name) = 'seller' THEN 2 ELSE 3 END ASC
     LIMIT 1`,
    [Number(payload.userId)]
  );

  if (res.rows.length === 0) {
    return {
      ok: false,
      httpStatus: 401,
      code: "SESSION_REVOKED",
      message: "Account no longer exists. Please sign in again.",
    };
  }

  const row = res.rows[0];
  const status = resolveAccountStatus(row);
  if (status !== "ACTIVE") {
    const err = getAccountStatusError(status, row.status_reason);
    return {
      ok: false,
      httpStatus: 403,
      code: err.code,
      message: err.message,
      accountStatus: status,
      reason: row.status_reason,
    };
  }

  const dbTokenVersion = Number(row.token_version ?? 0);
  if (dbTokenVersion !== payload.tokenVersion) {
    return {
      ok: false,
      httpStatus: 401,
      code: "SESSION_REVOKED",
      message: "Your session has been invalidated. Please sign in again.",
    };
  }

  const dbRole = (row.role_name || "").toUpperCase();
  const role: "BUYER" | "SELLER" | "ADMIN" =
    dbRole === "ADMIN" ? "ADMIN" : dbRole === "SELLER" ? "SELLER" : "BUYER";

  return {
    ok: true,
    user: {
      id: String(row.id),
      fullName: row.full_name,
      email: row.email,
      role,
      accountStatus: status,
    },
  };
}

/**
 * Checks whether a target user (by numeric ID or email) is currently restricted
 * (SUSPENDED or BLOCKED) in PostgreSQL. Used to enforce restrictions on APIs
 * even if called directly.
 */
export async function checkUserRestrictionByIdentity(identity: {
  userId?: string | number | null;
  email?: string | null;
}): Promise<{ restricted: false } | { restricted: true; status: AccountStatusDb; code: "ACCOUNT_SUSPENDED" | "ACCOUNT_BLOCKED"; message: string; reason: string | null }> {
  await ensureAccountStatusSchema();

  let res;
  if (identity.userId !== undefined && identity.userId !== null && !isNaN(Number(identity.userId))) {
    res = await query<{
      is_active: boolean;
      account_status: string | null;
      status_reason: string | null;
    }>(
      `SELECT is_active, account_status, status_reason FROM users WHERE id = $1 LIMIT 1`,
      [Number(identity.userId)]
    );
  } else if (identity.email) {
    res = await query<{
      is_active: boolean;
      account_status: string | null;
      status_reason: string | null;
    }>(
      `SELECT is_active, account_status, status_reason FROM users WHERE LOWER(email) = $1 LIMIT 1`,
      [identity.email.trim().toLowerCase()]
    );
  } else {
    return { restricted: false };
  }

  if (res.rows.length === 0) return { restricted: false };

  const status = resolveAccountStatus(res.rows[0]);
  if (status === "ACTIVE") return { restricted: false };

  const err = getAccountStatusError(status, res.rows[0].status_reason);
  return {
    restricted: true,
    status,
    code: err.code,
    message: err.message,
    reason: res.rows[0].status_reason ?? null,
  };
}
