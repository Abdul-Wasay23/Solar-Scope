import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { GET, PATCH, DELETE } from "./route";

function makeReq(method: string, id: string, body?: unknown, token?: string) {
  const req = new NextRequest(`http://localhost:3000/api/marketplace/service-requests/${id}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (token) req.cookies.set(SESSION_COOKIE_NAME, token);
  return req;
}

const buyerToken = (id = "5") =>
  encodeSessionToken({ userId: id, email: `b${id}@test.com`, role: "BUYER", tokenVersion: 0 });
const sellerToken = (id = "10") =>
  encodeSessionToken({ userId: id, email: `s${id}@test.com`, role: "SELLER", tokenVersion: 0 });

describe("Service Requests [id] CRUD API", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("GET rejects non-owner with 403", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 88, full_name: "Other", email: "b88@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 20, buyer_id: 5, seller_id: 10, status: "PENDING" }],
        rowCount: 1,
      });

    const res = await GET(makeReq("GET", "20", undefined, buyerToken("88")), { params: { id: "20" } });
    expect(res.status).toBe(403);
  });

  it("PATCH allows buyer to edit their own PENDING service request (200)", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "b5@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 20, buyer_id: 5, seller_id: 10, service_id: 3, preferred_date: null,
          site_address: "Old Address, Karachi", contact_phone: "03001234567",
          notes: null, quoted_fee: "15000", status: "PENDING",
        }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 20, site_address: "Updated Address Block B, Karachi", preferred_date: "2026-12-30" }],
        rowCount: 1,
      });

    const res = await PATCH(
      makeReq(
        "PATCH",
        "20",
        { siteAddress: "Updated Address Block B, Karachi", preferredDate: "2026-12-30" },
        buyerToken("5")
      ),
      { params: { id: "20" } }
    );
    expect(res.status).toBe(200);
    expect((await res.json()).request.preferred_date).toBe("2026-12-30");
  });

  it("PATCH allows owner seller to update status and quotedFee (200)", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "Seller", email: "s10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 20, buyer_id: 5, seller_id: 10, service_id: 3, preferred_date: null,
          site_address: "Street 1, Karachi", contact_phone: "03001234567",
          notes: null, quoted_fee: "15000", status: "PENDING",
        }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 20, status: "ACCEPTED", quoted_fee: "22000" }],
        rowCount: 1,
      });

    const res = await PATCH(
      makeReq("PATCH", "20", { status: "ACCEPTED", quotedFee: "22000" }, sellerToken("10")),
      { params: { id: "20" } }
    );
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("ACCEPTED");
  });

  it("DELETE allows buyer to delete their own PENDING service request (200)", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "b5@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 20, buyer_id: 5, seller_id: 10, status: "PENDING" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await DELETE(makeReq("DELETE", "20", undefined, buyerToken("5")), { params: { id: "20" } });
    expect(res.status).toBe(200);
    expect((await res.json()).deletedId).toBe(20);
  });
});
