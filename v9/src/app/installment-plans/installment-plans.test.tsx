import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import InstallmentPlansClient from "./InstallmentPlansClient";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn() }),
  usePathname: () => "/installment-plans",
}));

const MOCK_PLANS = [
  {
    id: "plan-10",
    rawId: 10,
    sellerId: "2",
    productId: null,
    rawProductId: null,
    planTitle: "10 kW Easy Solar Financing",
    description: "Complete 10 kW rooftop system with net metering",
    systemCapacityKw: 10,
    estimatedSystemCost: 1500000,
    productTitle: null,
    productCategory: null,
    productBrand: null,
    productImageUrl: null,
    productStock: 0,
    productStatus: "ACTIVE" as const,
    sellerName: "Ali Raza",
    sellerCompany: "SunPeak Energy",
    sellerCity: "Karachi",
    isActive: true,
    totalProductPrice: 1500000,
    downPayment: 300000,
    financedAmount: 1200000,
    durationMonths: 12,
    annualInterestRate: 0,
    monthlyInstallment: 100000,
    totalInterest: 0,
    totalInstallmentPayable: 1200000,
    totalCostWithDownPayment: 1500000,
    createdAt: "2026-12-25T10:00:00Z",
    updatedAt: "2026-12-25T10:00:00Z",
  },
];

describe("Solar System Financing — Public Plans Page", () => {
  beforeEach(() => {
    mockPush.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders system financing plan details publicly and redirects unauthenticated Select Plan to login", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, plans: MOCK_PLANS }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<InstallmentPlansClient />);
    expect(screen.getByRole("heading", { name: /flexible solar installment plans/i })).toBeInTheDocument();
    expect(await screen.findByText("10 kW Easy Solar Financing")).toBeInTheDocument();
    expect(screen.getByText("10 kW System")).toBeInTheDocument();
    expect(screen.getByText("PKR 100,000")).toBeInTheDocument();
    expect(screen.getByText("PKR 300,000")).toBeInTheDocument();
    expect(screen.getByText("PKR 1,200,000")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /select plan/i }));
    expect(mockPush).toHaveBeenCalledWith(
      `/login?next=${encodeURIComponent("/financing/request?sellerId=2&planId=plan-10&capacity=10&cost=1500000")}`
    );
  });

  it("renders an honest empty state when no plans are published", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, plans: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<InstallmentPlansClient />);
    expect(
      await screen.findByText(/no financing plans available yet/i)
    ).toBeInTheDocument();
  });
});
