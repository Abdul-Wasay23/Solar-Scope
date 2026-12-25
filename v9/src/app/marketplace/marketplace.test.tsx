import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import MarketplaceCatalog from "./MarketplaceCatalog";
import ListingDetailClient from "./[id]/ListingDetailClient";

const mockPush = vi.fn();
const mockParams = { id: "prod-1" };
const mockSearchParamsGet = vi.fn<(k: string) => string | null>(() => null);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn() }),
  usePathname: () => "/marketplace",
  useParams: () => mockParams,
  useSearchParams: () => ({ get: mockSearchParamsGet }),
}));

const SAMPLE_LISTINGS = [
  {
    id: "prod-1",
    ownerId: "2",
    kind: "PRODUCT",
    title: "550W Mono Solar Panel",
    category: "Solar panels",
    brand: "SunTech",
    description: "High output panel",
    price: "32000",
    stock: 10,
    status: "ACTIVE",
    hasInstallmentPlan: false,
    sellerName: "Solar Store",
    sellerCompany: "Solar Store PK",
    createdAt: "2026-12-20T10:00:00Z",
    updatedAt: "2026-12-20T10:00:00Z",
  },
  {
    id: "serv-2",
    ownerId: "2",
    kind: "SERVICE",
    title: "Rooftop Solar Cleaning",
    category: "Cleaning & Washing",
    description: "Full rooftop wash",
    price: "8000",
    coverageArea: "Karachi",
    status: "ACTIVE",
    hasInstallmentPlan: false,
    sellerName: "Solar Store",
    sellerCompany: "Solar Store PK",
    createdAt: "2026-12-21T10:00:00Z",
    updatedAt: "2026-12-21T10:00:00Z",
  },
];

describe("Module 2 — Public Solar Marketplace", () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockSearchParamsGet.mockReset();
    mockSearchParamsGet.mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders public marketplace heading, products, services, and supports search & filtering", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, listings: SAMPLE_LISTINGS }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<MarketplaceCatalog />);
    expect(screen.getByRole("heading", { name: /solar products & services marketplace/i })).toBeInTheDocument();
    expect(await screen.findByText("550W Mono Solar Panel")).toBeInTheDocument();
    expect(screen.getByText("Rooftop Solar Cleaning")).toBeInTheDocument();
    expect(screen.getByText("In stock (10)")).toBeInTheDocument();

    // Filter via search bar
    const searchInput = screen.getByLabelText(/search marketplace listings/i);
    fireEvent.change(searchInput, { target: { value: "Cleaning" } });
    expect(screen.queryByText("550W Mono Solar Panel")).not.toBeInTheDocument();
    expect(screen.getByText("Rooftop Solar Cleaning")).toBeInTheDocument();
  });

  it("shows honest empty state when no active listings exist", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, listings: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<MarketplaceCatalog />);
    expect(await screen.findByText(/no active listings published yet/i)).toBeInTheDocument();
  });

  it("shows error state when marketplace API fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Database offline" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<MarketplaceCatalog />);
    expect(await screen.findByText(/unable to load listings/i)).toBeInTheDocument();
    expect(screen.getByText(/database offline/i)).toBeInTheDocument();
  });

  it("redirects unauthenticated visitors clicking Order Now on product detail to /login preserving next action", async () => {
    mockParams.id = "prod-1";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, listing: SAMPLE_LISTINGS[0] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<ListingDetailClient />);
    const orderBtn = await screen.findByRole("button", { name: /order now/i });
    fireEvent.click(orderBtn);

    expect(mockPush).toHaveBeenCalledWith(
      `/login?next=${encodeURIComponent("/marketplace/prod-1?action=order")}`
    );
  });

  it("redirects unauthenticated visitors clicking Request Service to /login preserving dedicated request route", async () => {
    mockParams.id = "serv-2";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, listing: SAMPLE_LISTINGS[1] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<ListingDetailClient />);
    const reqBtn = await screen.findByRole("button", { name: /request service/i });
    fireEvent.click(reqBtn);
    expect(mockPush).toHaveBeenCalledWith(
      `/login?next=${encodeURIComponent("/services/serv-2/request")}`
    );
  });
});
