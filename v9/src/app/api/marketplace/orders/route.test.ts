import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { POST, PATCH } from "./route";

function orderRequest(body: unknown, token?: string, method = "POST") {
  const req = new NextRequest("http://localhost:3000/api/marketplace/orders", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (token) req.cookies.set(SESSION_COOKIE_NAME, token);
  return req;
}

describe("POST /api/marketplace/orders — Auth & Stock Enforcement", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("rejects unauthenticated order attempts with 401", async () => {
    const res = await POST(
      orderRequest({ productId: "prod-1", quantity: 1, deliveryAddress: "Street 1", contactPhone: "03001234567" })
    );
    expect(res.status).toBe(401);
  });

  it("rejects out-of-stock product orders with 409", async () => {
    const buyerToken = encodeSessionToken({
      userId: "5",
      email: "buyer@test.com",
      role: "BUYER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 1, seller_id: 2, product_name: "Battery", unit_price: "150000", stock_quantity: 0, is_active: true }],
        rowCount: 1,
      });

    const res = await POST(
      orderRequest(
        { productId: "prod-1", quantity: 1, deliveryAddress: "Street 1, Block A, Karachi", contactPhone: "03001234567" },
        buyerToken
      )
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/out of stock/i);
  });

  it("creates order with server-computed total and decrements stock", async () => {
    const buyerToken = encodeSessionToken({
      userId: "5",
      email: "buyer@test.com",
      role: "BUYER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 1, seller_id: 2, product_name: "550W Panel", unit_price: "30000", stock_quantity: 5, is_active: true }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ stock_quantity: 3 }], rowCount: 1 }) // UPDATE stock
      .mockResolvedValueOnce({
        rows: [{ id: 77, quantity: 2, unit_price: 30000, total_price: 60000, status: "PENDING", created_at: new Date().toISOString() }],
        rowCount: 1,
      }); // INSERT order

    const res = await POST(
      orderRequest(
        { productId: "prod-1", quantity: 2, deliveryAddress: "Street 1, Lahore", contactPhone: "03001234567" },
        buyerToken
      )
    );
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.remainingStock).toBe(3);
    // Server computed 30000 * 2 = 60000
    expect(mockQuery.mock.calls[3][1][5]).toBe(60000);
  });

  it("associates a valid active installment plan with server-calculated snapshot", async () => {
    const buyerToken = encodeSessionToken({
      userId: "5",
      email: "buyer@test.com",
      role: "BUYER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 1, seller_id: 2, product_name: "Inverter", unit_price: "100000", stock_quantity: 4, is_active: true }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 15, seller_id: 2, product_id: 1, down_payment: "20000", duration_months: 8, annual_interest_rate: "0", is_active: true }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ stock_quantity: 3 }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [{ id: 90, quantity: 1, unit_price: 100000, total_price: 100000, installment_plan_id: 15, installment_monthly_amount: 10000, status: "PENDING" }],
        rowCount: 1,
      });

    const res = await POST(
      orderRequest(
        { productId: "prod-1", quantity: 1, deliveryAddress: "Street 1, Block A, Karachi", contactPhone: "03001234567", installmentPlanId: "plan-15" },
        buyerToken
      )
    );
    expect(res.status).toBe(201);
    const insertParams = mockQuery.mock.calls[4][1];
    expect(insertParams[9]).toBe(15); // planId
    expect(insertParams[10]).toBe(20000); // downPayment
    expect(insertParams[11]).toBe(80000); // financedAmount
    expect(insertParams[14]).toBe(10000); // monthlyAmount
  });

  it("rejects mismatched installment plan belonging to a different product (400)", async () => {
    const buyerToken = encodeSessionToken({
      userId: "5",
      email: "buyer@test.com",
      role: "BUYER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 1, seller_id: 2, product_name: "Inverter", unit_price: "100000", stock_quantity: 4, is_active: true }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 15, seller_id: 2, product_id: 999, down_payment: "20000", duration_months: 8, annual_interest_rate: "0", is_active: true }],
        rowCount: 1,
      });

    const res = await POST(
      orderRequest(
        { productId: "prod-1", quantity: 1, deliveryAddress: "Street 1, Block A, Karachi", contactPhone: "03001234567", installmentPlanId: "plan-15" },
        buyerToken
      )
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/does not apply/i);
  });

  it("PATCH restores product stock when seller rejects a pending order", async () => {
    const sellerToken = encodeSessionToken({
      userId: "2",
      email: "seller@test.com",
      role: "SELLER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 2, full_name: "Seller", email: "seller@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 77, seller_id: 2, product_id: 1, quantity: 3, status: "PENDING" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // UPDATE order status
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // restore stock

    const res = await PATCH(orderRequest({ orderId: 77, status: "REJECTED" }, sellerToken, "PATCH"));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("REJECTED");
    expect(mockQuery.mock.calls[3][0]).toContain("stock_quantity = stock_quantity + $1");
  });

  it("PATCH rejects non-owner seller with 403", async () => {
    const sellerToken = encodeSessionToken({
      userId: "99",
      email: "other@test.com",
      role: "SELLER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 99, full_name: "Other", email: "other@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 77, seller_id: 2, product_id: 1, quantity: 3, status: "PENDING" }],
        rowCount: 1,
      });

    const res = await PATCH(orderRequest({ orderId: 77, status: "CONFIRMED" }, sellerToken, "PATCH"));
    expect(res.status).toBe(403);
  });

  it("PATCH rejects invalid state jump PENDING -> COMPLETED with 400", async () => {
    const sellerToken = encodeSessionToken({
      userId: "2",
      email: "seller@test.com",
      role: "SELLER",
      tokenVersion: 0,
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 2, full_name: "Seller", email: "seller@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 77, seller_id: 2, product_id: 1, quantity: 3, status: "PENDING" }],
        rowCount: 1,
      });

    const res = await PATCH(orderRequest({ orderId: 77, status: "COMPLETED" }, sellerToken, "PATCH"));
    expect(res.status).toBe(400);
  });
});
