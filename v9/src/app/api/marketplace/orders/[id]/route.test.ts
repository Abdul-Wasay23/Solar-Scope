import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { GET, PATCH, DELETE } from "./route";

function makeReq(method: string, id: string, body?: unknown, token?: string) {
  const req = new NextRequest(`http://localhost:3000/api/marketplace/orders/${id}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (token) req.cookies.set(SESSION_COOKIE_NAME, token);
  return req;
}

const buyerToken = (id = "5") =>
  encodeSessionToken({ userId: id, email: `b${id}@test.com`, role: "BUYER", tokenVersion: 0 });
const sellerToken = (id = "2") =>
  encodeSessionToken({ userId: id, email: `s${id}@test.com`, role: "SELLER", tokenVersion: 0 });

describe("Orders [id] CRUD API", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("GET rejects unauthorized third-party user with 403", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 99, full_name: "Other", email: "b99@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, buyer_id: 5, seller_id: 2, status: "PENDING" }],
        rowCount: 1,
      });

    const res = await GET(makeReq("GET", "10", undefined, buyerToken("99")), { params: { id: "10" } });
    expect(res.status).toBe(403);
  });

  it("PATCH allows buyer to edit their own PENDING order and adjusts stock delta", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "b5@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 10, buyer_id: 5, seller_id: 2, product_id: 1, quantity: 2, unit_price: "50000",
          total_price: "100000", delivery_address: "Old Street Address, Karachi",
          contact_phone: "03001234567", notes: null, status: "PENDING",
          installment_plan_id: null, installment_down_payment: null,
          installment_duration_months: null, installment_interest_rate: null,
        }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ stock_quantity: 4 }], rowCount: 1 }) // reserve delta +1
      .mockResolvedValueOnce({
        rows: [{ id: 10, quantity: 3, total_price: 150000, delivery_address: "New Street 12, Lahore" }],
        rowCount: 1,
      });

    const res = await PATCH(
      makeReq("PATCH", "10", { quantity: 3, deliveryAddress: "New Street 12, Lahore" }, buyerToken("5")),
      { params: { id: "10" } }
    );
    expect(res.status).toBe(200);
    expect((await res.json()).order.total_price).toBe(150000);
  });

  it("PATCH prevents buyer from editing non-PENDING order (400)", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "b5@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, buyer_id: 5, seller_id: 2, product_id: 1, quantity: 2, status: "CONFIRMED" }],
        rowCount: 1,
      });

    const res = await PATCH(
      makeReq("PATCH", "10", { deliveryAddress: "New Street 12, Lahore" }, buyerToken("5")),
      { params: { id: "10" } }
    );
    expect(res.status).toBe(400);
  });

  it("DELETE restores stock for buyer's own PENDING order (200)", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "b5@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, buyer_id: 5, seller_id: 2, product_id: 1, quantity: 2, status: "PENDING" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // DELETE
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // restore stock

    const res = await DELETE(makeReq("DELETE", "10", undefined, buyerToken("5")), { params: { id: "10" } });
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[3][0]).toContain("stock_quantity = stock_quantity + $1");
  });

  it("DELETE blocks seller from deleting a buyer's order (403)", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 2, full_name: "Seller", email: "s2@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, buyer_id: 5, seller_id: 2, product_id: 1, quantity: 2, status: "PENDING" }],
        rowCount: 1,
      });

    const res = await DELETE(makeReq("DELETE", "10", undefined, sellerToken("2")), { params: { id: "10" } });
    expect(res.status).toBe(403);
  });
});
