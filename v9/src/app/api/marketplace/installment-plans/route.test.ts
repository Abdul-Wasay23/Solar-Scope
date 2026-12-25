import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { GET, POST } from "./route";
import { PATCH, DELETE } from "./[id]/route";

function req(method: string, url: string, body?: unknown, token?: string) {
  const r = new NextRequest(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (token) r.cookies.set(SESSION_COOKIE_NAME, token);
  return r;
}

describe("Solar System Financing Plans API — Access, Ownership & Validation", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("public GET returns only active plans from active sellers", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const res = await GET(req("GET", "http://localhost:3000/api/marketplace/installment-plans"));
    expect(res.status).toBe(200);
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain("ip.is_active = TRUE");
    expect(sql).toContain("account_status");
    expect(sql).toContain("LEFT JOIN products");
  });

  it("GET ?mine=true rejects unauthenticated callers with 401", async () => {
    const res = await GET(
      req("GET", "http://localhost:3000/api/marketplace/installment-plans?mine=true")
    );
    expect(res.status).toBe(401);
  });

  it("POST blocks BUYER accounts from creating financing plans (403)", async () => {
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
      req(
        "POST",
        "http://localhost:3000/api/marketplace/installment-plans",
        { planTitle: "Bad Plan", systemCapacityKw: 5, estimatedSystemCost: 800000, downPayment: 200000, durationMonths: 12 },
        buyerToken
      )
    );
    expect(res.status).toBe(403);
  });

  it("POST rejects negative down payment with 400", async () => {
    const sellerToken = encodeSessionToken({
      userId: "10",
      email: "seller10@test.com",
      role: "SELLER",
      tokenVersion: 0,
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 10, full_name: "Seller 10", email: "seller10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
      rowCount: 1,
    });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/installment-plans",
        { planTitle: "Invalid Down", systemCapacityKw: 5, estimatedSystemCost: 800000, downPayment: -500, durationMonths: 12 },
        sellerToken
      )
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/negative/i);
  });

  it("POST rejects invalid system capacity with 400", async () => {
    const sellerToken = encodeSessionToken({
      userId: "10",
      email: "seller10@test.com",
      role: "SELLER",
      tokenVersion: 0,
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 10, full_name: "Seller 10", email: "seller10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
      rowCount: 1,
    });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/installment-plans",
        { planTitle: "Zero kW Plan", systemCapacityKw: 0, estimatedSystemCost: 800000, downPayment: 100000, durationMonths: 12 },
        sellerToken
      )
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/capacity/i);
  });

  it("POST creates a valid system-level financing plan (201)", async () => {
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
        rows: [{
          id: 55,
          seller_id: 10,
          product_id: null,
          plan_title: "10 kW Zero Markup Plan",
          description: "Complete hybrid system",
          system_capacity_kw: "10",
          estimated_system_cost: "1500000",
          down_payment: "300000",
          duration_months: 12,
          annual_interest_rate: "0",
          is_active: true,
          created_at: "2026-12-25T10:00:00Z",
          updated_at: "2026-12-25T10:00:00Z",
        }],
        rowCount: 1,
      });

    const res = await POST(
      req(
        "POST",
        "http://localhost:3000/api/marketplace/installment-plans",
        {
          planTitle: "10 kW Zero Markup Plan",
          description: "Complete hybrid system",
          systemCapacityKw: 10,
          estimatedSystemCost: 1500000,
          downPayment: 300000,
          durationMonths: 12,
          annualInterestRate: 0,
        },
        sellerToken
      )
    );
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.plan.systemCapacityKw).toBe(10);
    expect(data.plan.monthlyInstallment).toBe(100000);
    expect(data.plan.financedAmount).toBe(1200000);
  });

  it("PATCH and DELETE block non-owner sellers with 403", async () => {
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
        rows: [{ id: 7, seller_id: 99, product_id: null, plan_title: "Other", system_capacity_kw: "5", estimated_system_cost: "800000", down_payment: "100000", duration_months: 12, annual_interest_rate: "0", is_active: true, unit_price: null }],
        rowCount: 1,
      });

    const patchRes = await PATCH(
      req("PATCH", "http://localhost:3000/api/marketplace/installment-plans/7", { isActive: false }, sellerToken),
      { params: { id: "7" } }
    );
    expect(patchRes.status).toBe(403);

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 10, full_name: "Seller 10", email: "seller10@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 7, seller_id: 99 }],
        rowCount: 1,
      });

    const delRes = await DELETE(
      req("DELETE", "http://localhost:3000/api/marketplace/installment-plans/7", undefined, sellerToken),
      { params: { id: "7" } }
    );
    expect(delRes.status).toBe(403);
  });
});
