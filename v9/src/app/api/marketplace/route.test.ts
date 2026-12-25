import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { GET, POST, PATCH, DELETE } from "./route";

function makeReq(method: string, url: string, body?: unknown, token?: string) {
  const req = new NextRequest(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (token) req.cookies.set(SESSION_COOKIE_NAME, token);
  return req;
}

describe("Marketplace API (/api/marketplace) — Public Visibility & Seller Ownership", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("public GET queries only active listings from active sellers", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // products
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }); // services

    const res = await GET(makeReq("GET", "http://localhost:3000/api/marketplace?public=true"));
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][0]).toContain("p.is_active = TRUE");
    expect(mockQuery.mock.calls[1][0]).toContain("s.is_active = TRUE");
  });

  it("blocks BUYER accounts from creating listings (403)", async () => {
    const buyerToken = encodeSessionToken({
      userId: "5",
      email: "buyer@test.com",
      role: "BUYER",
      tokenVersion: 0,
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
      rowCount: 1,
    });

    const res = await POST(
      makeReq(
        "POST",
        "http://localhost:3000/api/marketplace",
        { kind: "PRODUCT", title: "Test Panel", price: "25000", stock: 5 },
        buyerToken
      )
    );
    expect(res.status).toBe(403);
  });

  it("blocks a SELLER from editing another seller's product (403)", async () => {
    const sellerToken = encodeSessionToken({
      userId: "10",
      email: "seller10@test.com",
      role: "SELLER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "Seller 10", email: "seller10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 1, seller_id: 99 }], // owned by seller 99, NOT 10
        rowCount: 1,
      });

    const res = await PATCH(
      makeReq(
        "PATCH",
        "http://localhost:3000/api/marketplace",
        { id: "prod-1", title: "Hijacked Title" },
        sellerToken
      )
    );
    expect(res.status).toBe(403);
  });

  it("blocks a SELLER from deleting another seller's service (403)", async () => {
    const sellerToken = encodeSessionToken({
      userId: "10",
      email: "seller10@test.com",
      role: "SELLER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "Seller 10", email: "seller10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ seller_id: 88 }],
        rowCount: 1,
      });

    const res = await DELETE(
      makeReq(
        "DELETE",
        "http://localhost:3000/api/marketplace?id=serv-7",
        undefined,
        sellerToken
      )
    );
    expect(res.status).toBe(403);
  });
});
