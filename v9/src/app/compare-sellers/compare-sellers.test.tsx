import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CompareSellersClient from "./CompareSellersClient";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/compare-sellers",
}));

const MOCK_SELLERS = [
  {
    id: "2",
    dbId: 2,
    name: "Ali Raza",
    storeName: "SunPeak Energy",
    city: "Karachi",
    productCount: 1,
    serviceCount: 1,
    productCategories: ["Solar panels"],
    serviceCategories: ["Installation"],
    serviceRegions: ["Karachi"],
    minProductPrice: 30000,
    maxProductPrice: 30000,
    minServicePrice: 15000,
    maxServicePrice: 15000,
    hasInstallmentPlans: true,
    financingPlanCount: 1,
    financingPlans: [
      {
        id: "plan-1",
        planTitle: "5 kW Home Financing",
        systemCapacityKw: 5,
        estimatedSystemCost: 850000,
        downPayment: 250000,
        durationMonths: 12,
        annualInterestRate: 0,
        monthlyInstallment: 50000,
        totalCostWithDownPayment: 850000,
      },
    ],
    products: [
      { id: "prod-1", title: "550W Panel", category: "Solar panels", brand: "BrandA", price: 30000, stock: 5, imageDataUrl: null, hasInstallmentPlan: true },
    ],
    services: [
      { id: "serv-1", title: "Roof Install", category: "Installation", price: 15000, coverageArea: "Karachi", imageDataUrl: null },
    ],
  },
  {
    id: "3",
    dbId: 3,
    name: "Sara Khan",
    storeName: "EcoSolar Lahore",
    city: "Lahore",
    productCount: 1,
    serviceCount: 0,
    productCategories: ["Inverters"],
    serviceCategories: [],
    serviceRegions: [],
    minProductPrice: 180000,
    maxProductPrice: 180000,
    minServicePrice: null,
    maxServicePrice: null,
    hasInstallmentPlans: false,
    financingPlanCount: 0,
    financingPlans: [],
    products: [
      { id: "prod-2", title: "5kW Inverter", category: "Inverters", brand: "BrandB", price: 180000, stock: 2, imageDataUrl: null, hasInstallmentPlan: false },
    ],
    services: [],
  },
];

describe("Module 3 — Public Seller Comparison", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders sellers without login, supports side-by-side comparison, and shows no fake ratings or badges", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          sellers: MOCK_SELLERS,
          filters: {
            productCategories: ["Inverters", "Solar panels"],
            serviceCategories: ["Installation"],
            locations: ["Karachi", "Lahore"],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const { container } = render(<CompareSellersClient />);
    expect(screen.getByRole("heading", { name: /compare solar sellers/i })).toBeInTheDocument();
    expect(await screen.findByText("SunPeak Energy")).toBeInTheDocument();
    expect(screen.getByText("EcoSolar Lahore")).toBeInTheDocument();

    const compareButtons = screen.getAllByRole("button", { name: /^compare$/i });
    fireEvent.click(compareButtons[0]);
    fireEvent.click(compareButtons[1]);

    expect(screen.getByRole("heading", { name: /side-by-side seller comparison/i })).toBeInTheDocument();
    expect(screen.getByText("550W Panel")).toBeInTheDocument();
    expect(screen.getByText("5kW Inverter")).toBeInTheDocument();

    const viewSellerLinks = screen.getAllByRole("link", { name: /view seller/i });
    expect(viewSellerLinks[0]).toHaveAttribute("href", "/sellers/2");

    // No fake ratings/reviews/verification claims
    const text = container.textContent || "";
    expect(text).not.toMatch(/4\.9|reviews|verified seller|certified/i);
  });

  it("displays an honest empty state when no active sellers exist", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          sellers: [],
          filters: { productCategories: [], serviceCategories: [], locations: [] },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<CompareSellersClient />);
    expect(
      await screen.findByText(/no active sellers with published offerings yet/i)
    ).toBeInTheDocument();
  });
});
