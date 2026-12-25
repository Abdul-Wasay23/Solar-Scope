import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { POST, PATCH } from "./route";

function req(method: string, body: unknown, token?: string) {
  const r = new NextRequest("http://localhost:3000/api/marketplace/service-requests", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (token) r.cookies.set(SESSION_COOKIE_NAME, token);
  return r;
}

describe("Service Requests API — Validation & Status Transitions", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("POST rejects short site address with 400", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "b@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 5, full_name: "Buyer", email: "b@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
      rowCount: 1,
    });
    const res = await POST(req("POST", { serviceId: "serv-2", siteAddress: "abc", contactPhone: "03001234567" }, buyerToken));
    expect(res.status).toBe(400);
  });

  it("PATCH enforces seller ownership (403)", async () => {
    const sellerToken = encodeSessionToken({ userId: "10", email: "s10@test.com", role: "SELLER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "Seller 10", email: "s10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 11, seller_id: 99, status: "PENDING" }],
        rowCount: 1,
      });

    const res = await PATCH(req("PATCH", { requestId: 11, status: "ACCEPTED" }, sellerToken));
    expect(res.status).toBe(403);
  });

  it("PATCH rejects invalid transition PENDING -> COMPLETED (400)", async () => {
    const sellerToken = encodeSessionToken({ userId: "10", email: "s10@test.com", role: "SELLER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "Seller 10", email: "s10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 11, seller_id: 10, status: "PENDING" }],
        rowCount: 1,
      });

    const res = await PATCH(req("PATCH", { requestId: 11, status: "COMPLETED" }, sellerToken));
    expect(res.status).toBe(400);
  });

  it("PATCH allows valid transition PENDING -> ACCEPTED (200)", async () => {
    const sellerToken = encodeSessionToken({ userId: "10", email: "s10@test.com", role: "SELLER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "Seller 10", email: "s10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 11, seller_id: 10, status: "PENDING" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await PATCH(req("PATCH", { requestId: 11, status: "ACCEPTED" }, sellerToken));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("ACCEPTED");
  });
});
