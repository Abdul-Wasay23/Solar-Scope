import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { GET, PATCH } from "./route";

function makeReq(method: string, body?: unknown, token?: string) {
  const req = new NextRequest("http://localhost:3000/api/seller/financing-settings", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (token) req.cookies.set(SESSION_COOKIE_NAME, token);
  return req;
}

describe("Seller Financing Settings API", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("rejects BUYER accounts with 403", async () => {
    const buyerToken = encodeSessionToken({ userId: "5", email: "b@test.com", role: "BUYER", tokenVersion: 0 });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 5, full_name: "Buyer", email: "b@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "buyer" }],
      rowCount: 1,
    });

    const res = await GET(makeReq("GET", undefined, buyerToken));
    expect(res.status).toBe(403);
  });

  it("GET returns seller installation availability, seller code, and down payment percentages", async () => {
    const sellerToken = encodeSessionToken({ userId: "12", email: "s@test.com", role: "SELLER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 12, full_name: "Seller Twelve", email: "s@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 12,
          full_name: "Seller Twelve",
          organization: "SunVolt Energy",
          installation_available: true,
          accepted_down_payment_percentages: [5, 10, 15],
        }],
        rowCount: 1,
      });

    const res = await GET(makeReq("GET", undefined, sellerToken));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.settings.sellerCode).toBe("SS-12");
    expect(data.settings.installationAvailable).toBe(true);
    expect(data.settings.acceptedDownPaymentPercentages).toEqual([5, 10, 15]);
  });

  it("PATCH saves valid percentages and installation flag", async () => {
    const sellerToken = encodeSessionToken({ userId: "12", email: "s@test.com", role: "SELLER", tokenVersion: 0 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 12, full_name: "Seller Twelve", email: "s@test.com", is_active: true, account_status: "ACTIVE", token_version: 0, role_name: "seller" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 12,
          installation_available: true,
          accepted_down_payment_percentages: [5, 10, 20],
        }],
        rowCount: 1,
      });

    const res = await PATCH(
      makeReq(
        "PATCH",
        { installationAvailable: true, acceptedDownPaymentPercentages: [20, 5, 10] },
        sellerToken
      )
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.settings.acceptedDownPaymentPercentages).toEqual([5, 10, 20]);
  });
});
