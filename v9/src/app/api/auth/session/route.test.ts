import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { GET } from "./route";

function makeSessionRequest(token?: string) {
  const req = new NextRequest("http://localhost:3000/api/auth/session");
  if (token) req.cookies.set(SESSION_COOKIE_NAME, token);
  return req;
}

describe("GET /api/auth/session (live status & revocation enforcement)", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("returns 200 for an Active user with matching token_version", async () => {
    const token = encodeSessionToken({
      userId: "12",
      email: "buyer@example.com",
      role: "BUYER",
      tokenVersion: 2,
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 12,
        full_name: "Buyer One",
        email: "buyer@example.com",
        is_active: true,
        account_status: "ACTIVE",
        status_reason: null,
        token_version: 2,
        role_name: "buyer",
      }],
      rowCount: 1,
    });

    const res = await GET(makeSessionRequest(token));
    expect(res.status).toBe(200);
    expect((await res.json()).authenticated).toBe(true);
  });

  it("blocks existing session with 403 and clears cookie when user is Suspended", async () => {
    const token = encodeSessionToken({
      userId: "12",
      email: "buyer@example.com",
      role: "BUYER",
      tokenVersion: 2,
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 12,
        full_name: "Buyer One",
        email: "buyer@example.com",
        is_active: false,
        account_status: "SUSPENDED",
        status_reason: "Pending policy review",
        token_version: 3,
        role_name: "buyer",
      }],
      rowCount: 1,
    });

    const res = await GET(makeSessionRequest(token));
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.code).toBe("ACCOUNT_SUSPENDED");
    expect(data.message).toContain("Pending policy review");
    expect(res.cookies.get(SESSION_COOKIE_NAME)?.value).toBe("");
  });

  it("blocks existing session with 403 and clears cookie when user is Blocked", async () => {
    const token = encodeSessionToken({
      userId: "12",
      email: "buyer@example.com",
      role: "BUYER",
      tokenVersion: 2,
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 12,
        full_name: "Buyer One",
        email: "buyer@example.com",
        is_active: false,
        account_status: "BLOCKED",
        status_reason: "Fraudulent activity",
        token_version: 3,
        role_name: "buyer",
      }],
      rowCount: 1,
    });

    const res = await GET(makeSessionRequest(token));
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.code).toBe("ACCOUNT_BLOCKED");
    expect(data.message).toContain("Fraudulent activity");
    expect(res.cookies.get(SESSION_COOKIE_NAME)?.value).toBe("");
  });

  it("rejects revoked session token with 401 when token_version changed", async () => {
    const token = encodeSessionToken({
      userId: "12",
      email: "buyer@example.com",
      role: "BUYER",
      tokenVersion: 1,
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 12,
        full_name: "Buyer One",
        email: "buyer@example.com",
        is_active: true,
        account_status: "ACTIVE",
        status_reason: null,
        token_version: 2,
        role_name: "buyer",
      }],
      rowCount: 1,
    });

    const res = await GET(makeSessionRequest(token));
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("SESSION_REVOKED");
  });
});
