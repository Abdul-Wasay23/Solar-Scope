import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { POST } from "./route";

function req(body: unknown, token?: string) {
  const r = new NextRequest("http://localhost:3000/api/marketplace/orders/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (token) r.cookies.set(SESSION_COOKIE_NAME, token);
  return r;
}

describe("POST /api/marketplace/orders/checkout", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("rejects unauthenticated checkout with 401", async () => {
    const res = await POST(
      req({ items: [{ productId: "prod-1", quantity: 1 }], deliveryAddress: "House 10, Clifton, Karachi", contactPhone: "03001234567" })
    );
    expect(res.status).toBe(401);
  });

  it("rejects invalid delivery address with 400", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "b@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 5, full_name: "Buyer", email: "b@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
      rowCount: 1,
    });
    const res = await POST(
      req({ items: [{ productId: "prod-1", quantity: 1 }], deliveryAddress: "short", contactPhone: "03001234567" }, buyerToken)
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/address/i);
  });

  it("creates orders using server-computed totals and decrements stock", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "b@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "b@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 1, seller_id: 2, product_name: "550W Panel", unit_price: "32000", stock_quantity: 5, is_active: true, seller_status: "ACTIVE" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ stock_quantity: 3 }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [{ id: 101, product_id: 1, quantity: 2, unit_price: 32000, total_price: 64000, status: "PENDING", created_at: new Date().toISOString() }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        {
          items: [{ productId: "prod-1", quantity: 2 }],
          deliveryAddress: "House 12, Block 5, Clifton, Karachi",
          contactPhone: "03001234567",
        },
        buyerToken
      )
    );
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.orders).toHaveLength(1);
    expect(data.grandTotal).toBe(64000);
  });

  it("rejects checkout when stock is insufficient (409)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "b@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "b@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 1, seller_id: 2, product_name: "550W Panel", unit_price: "32000", stock_quantity: 1, is_active: true, seller_status: "ACTIVE" }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        {
          items: [{ productId: "prod-1", quantity: 3 }],
          deliveryAddress: "House 12, Block 5, Clifton, Karachi",
          contactPhone: "03001234567",
        },
        buyerToken
      )
    );
    expect(res.status).toBe(409);
  });
});
