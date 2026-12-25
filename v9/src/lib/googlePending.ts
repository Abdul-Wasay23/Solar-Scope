import { createHmac, timingSafeEqual } from "node:crypto";

export const GOOGLE_PENDING_COOKIE = "ss_google_pending";
export const GOOGLE_PENDING_LIFETIME_SECONDS = 15 * 60; // matches OTP_LIFETIME_MINUTES

export type PendingGoogleAuth = {
  email: string;
  fullName: string;
  sub: string;
  mode: "signup" | "login";
  role: "BUYER" | "SELLER" | null;
  exp: number;
};

function getSigningKey(): string {
  const secret = process.env.GOOGLE_CLIENT_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error("Missing signing secret for pending Google authentication.");
  }
  return secret;
}

function signPayload(payloadB64: string, key: string): string {
  return createHmac("sha256", key).update(payloadB64).digest("base64url");
}

export function encodePendingGoogleAuth(data: Omit<PendingGoogleAuth, "exp">): string {
  const payload: PendingGoogleAuth = {
    ...data,
    exp: Math.floor(Date.now() / 1000) + GOOGLE_PENDING_LIFETIME_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(payloadB64, getSigningKey());
  return `${payloadB64}.${signature}`;
}

export function decodePendingGoogleAuth(token: string | undefined): PendingGoogleAuth | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  let key: string;
  try {
    key = getSigningKey();
  } catch {
    return null;
  }

  const expectedSig = signPayload(payloadB64, key);
  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Partial<PendingGoogleAuth>;
    if (
      typeof parsed.email !== "string" ||
      typeof parsed.fullName !== "string" ||
      typeof parsed.sub !== "string" ||
      (parsed.mode !== "signup" && parsed.mode !== "login") ||
      (parsed.role !== "BUYER" && parsed.role !== "SELLER" && parsed.role !== null) ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed as PendingGoogleAuth;
  } catch {
    return null;
  }
}
