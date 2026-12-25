import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { POST } from "./route";
import { PATCH } from "./[id]/route";

function req(method: string, url: string, body: unknown, token?: string) {
  const r = new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (token) r.cookies.set(SESSION_COOKIE_NAME, token);
  return r;
}

describe("Custom Solar Financing Requests API", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("BUYER can submit a custom CAD project financing request (201)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "buyer@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: 10 }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [{ id: 42, status: "PENDING", system_capacity_kw: "13", estimated_system_cost: "2400000", created_at: new Date().toISOString() }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/financing-requests",
        {
          sellerId: 10,
          projectId: "proj-abc",
          projectName: "Home 13 kW Solar",
          systemCapacityKw: 13,
          estimatedSystemCost: 2400000,
          preferredDownPayment: 600000,
          preferredDurationMonths: 18,
        },
        buyerToken
      )
    );
    expect(res.status).toBe(201);
    expect((await res.json()).request.id).toBe(42);
  });

  it("SELLER sends custom offer with server-side monthly installment calculation (200)", async () => {
    const sellerToken = encodeSessionToken({ userId: "10", email: "seller@test.com", role: "SELLER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "Seller", email: "seller@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 42, buyer_id: 5, seller_id: 10, status: "PENDING", estimated_system_cost: "2400000" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await PATCH(
      req(
        "PATCH",
        "http://localhost:3000/api/marketplace/financing-requests/42",
        {
          action: "SEND_OFFER",
          offerTotalCost: 2400000,
          offerDownPayment: 600000,
          offerDurationMonths: 18,
          offerInterestRate: 0,
        },
        sellerToken
      ),
      { params: { id: "42" } }
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe("OFFER_SENT");
    expect(data.breakdown.financedAmount).toBe(1800000);
    expect(data.breakdown.monthlyInstallment).toBe(100000);
  });

  it("non-owner SELLER cannot respond to another seller's request (403)", async () => {
    const sellerToken = encodeSessionToken({ userId: "99", email: "other@test.com", role: "SELLER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 99, full_name: "Other", email: "other@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 42, buyer_id: 5, seller_id: 10, status: "PENDING", estimated_system_cost: "2400000" }],
        rowCount: 1,
      });

    const res = await PATCH(
      req("PATCH", "http://localhost:3000/api/marketplace/financing-requests/42", { action: "DECLINE" }, sellerToken),
      { params: { id: "42" } }
    );
    expect(res.status).toBe(403);
  });

  it("BUYER accepts a sent financing offer (200)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "buyer@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 42, buyer_id: 5, seller_id: 10, status: "OFFER_SENT", estimated_system_cost: "2400000" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await PATCH(
      req("PATCH", "http://localhost:3000/api/marketplace/financing-requests/42", { action: "ACCEPT" }, buyerToken),
      { params: { id: "42" } }
    );
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("ACCEPTED");
  });

  it("POST rejects installation request when seller has installation_available OFF (400)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "buyer@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, installation_available: false, accepted_down_payment_percentages: [5, 10] }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/financing-requests",
        {
          sellerId: 10,
          systemCapacityKw: 10,
          estimatedSystemCost: 1000000,
          requestInstallation: true,
        },
        buyerToken
      )
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/does not currently offer installation/i);
  });

  it("POST rejects down payment percentage not enabled by seller (400)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "buyer@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, installation_available: true, accepted_down_payment_percentages: [10, 20] }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/financing-requests",
        {
          sellerId: 10,
          systemCapacityKw: 10,
          estimatedSystemCost: 1000000,
          preferredDownPaymentPercentage: 5,
        },
        buyerToken
      )
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/not enabled by this seller/i);
  });

  it("POST auto-calculates down payment amount from enabled percentage and saves installation preference (201)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "buyer@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, installation_available: true, accepted_down_payment_percentages: [5, 10, 15] }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 55,
          status: "PENDING",
          system_capacity_kw: "10",
          estimated_system_cost: "1000000",
          preferred_down_payment: "150000",
          preferred_down_payment_percentage: 15,
          request_installation: true,
        }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/financing-requests",
        {
          sellerId: 10,
          systemCapacityKw: 10,
          estimatedSystemCost: 1000000,
          preferredDownPaymentPercentage: 15,
          requestInstallation: true,
        },
        buyerToken
      )
    );
    expect(res.status).toBe(201);
    const insertParams = mockQuery.mock.calls[2][1];
    expect(insertParams[7]).toBe(150000); // 15% of 1,000,000
    expect(insertParams[8]).toBe(15);
    expect(insertParams[10]).toBe(true); // request_installation
    expect(insertParams[11]).toBe("CUSTOM");
  });

  it("POST EXISTING_PLAN uses server-computed plan terms and rejects cross-seller plan (403)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "buyer@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, installation_available: true, accepted_down_payment_percentages: [10] }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 7, seller_id: 99, plan_title: "Other Seller Plan",
          system_capacity_kw: "10", estimated_system_cost: "1500000",
          down_payment: "300000", duration_months: 12, annual_interest_rate: "0",
          is_active: true, unit_price: null,
        }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/financing-requests",
        { sellerId: 10, financingMode: "EXISTING_PLAN", sourcePlanId: "plan-7" },
        buyerToken
      )
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/does not belong to this seller/i);
  });

  it("POST EXISTING_PLAN saves server-computed monthly installment & balance (201)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "buyer@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, installation_available: true, accepted_down_payment_percentages: [10] }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 7, seller_id: 10, plan_title: "10 kW Solar Plan",
          system_capacity_kw: "10", estimated_system_cost: "1500000",
          down_payment: "300000", duration_months: 12, annual_interest_rate: "0",
          is_active: true, unit_price: null,
        }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 60, status: "PENDING", financing_mode: "EXISTING_PLAN" }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/financing-requests",
        { sellerId: 10, financingMode: "EXISTING_PLAN", sourcePlanId: "plan-7", requestInstallation: true },
        buyerToken
      )
    );
    expect(res.status).toBe(201);
    const insertParams = mockQuery.mock.calls[3][1];
    expect(insertParams[2]).toBe(7); // source_plan_id
    expect(insertParams[6]).toBe(1500000); // estimated_system_cost
    expect(insertParams[7]).toBe(300000); // down_payment
    expect(insertParams[11]).toBe("EXISTING_PLAN");
    expect(insertParams[12]).toBeNull(); // no mixed selected_products
    expect(insertParams[13]).toBe(100000); // monthly installment (1,200,000 / 12)
    expect(insertParams[14]).toBe(1200000); // remaining balance
  });

  it("POST SELLER_PRODUCTS validates stock, computes total server-side, and never deducts stock (201)", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "buyer@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 5, full_name: "Buyer", email: "buyer@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 10, installation_available: false, accepted_down_payment_percentages: [10, 20] }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 3, seller_id: 10, product_name: "550W Solar Panel",
          brand: "Longi", unit_price: "25000", stock_quantity: 10, is_active: true,
        }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 61, status: "PENDING", financing_mode: "SELLER_PRODUCTS" }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/financing-requests",
        {
          sellerId: 10,
          financingMode: "SELLER_PRODUCTS",
          selectedProducts: [{ productId: "prod-3", quantity: 4 }],
          preferredDownPaymentPercentage: 10,
          preferredDurationMonths: 10,
        },
        buyerToken
      )
    );
    expect(res.status).toBe(201);
    // Ensure NO UPDATE products stock deduction occurred
    expect(mockQuery.mock.calls.some((call) => String(call[0]).includes("UPDATE products"))).toBe(false);
    const insertParams = mockQuery.mock.calls[3][1];
    expect(insertParams[6]).toBe(100000); // 4 * 25,000
    expect(insertParams[7]).toBe(10000); // 10% of 100,000
    expect(insertParams[11]).toBe("SELLER_PRODUCTS");
    expect(insertParams[13]).toBe(9000); // (100,000 - 10,000) / 10
    expect(insertParams[14]).toBe(90000); // remaining balance
  });
});
