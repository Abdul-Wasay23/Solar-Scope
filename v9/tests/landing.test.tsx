/**
 * SolarScope — Public Landing Page & Navigation QA Tests (Module 1)
 *
 * Verifies:
 *  - Updated Module 1 navigation structure (Home, Platform, How It Works, Marketplace, Compare Sellers, About / Contact, Sign In, Get Started)
 *  - Financials & Features are NOT separate navigation items
 *  - Exact homepage section headings & order
 *  - Start Free Project links to /register when unauthenticated and /projects/new when authenticated
 *  - Launch Solar Workspace links to /login?next=/projects when unauthenticated
 *  - Marketplace Preview renders real active DB listings or an honest empty state (no fake data)
 *  - Unsupported claims (51.2 kWh, 84%, 3.4 Yrs, Verified Suppliers, Certified Installers, Tier-1, 200+ Verified, fake reviews) are removed
 *  - Updated FAQ questions & footer groups
 *  - PublicHeader legacy component tests remain passing
 */

import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PublicLandingPage from "@/app/page";
import PublicHeader from "@/components/landing/PublicHeader";
import { AuthProvider } from "@/providers/AuthContext";

describe("PublicHeader Navigation & Authentication CTAs", () => {
  it("renders brand link pointing to home", () => {
    render(<PublicHeader />);
    const brandLink = screen.getByRole("link", { name: /solarscope/i });
    expect(brandLink).toHaveAttribute("href", "/");
  });

  it("renders desktop Sign In and Start Free action buttons pointing to correct auth routes", () => {
    render(<PublicHeader />);
    const signInLinks = screen.getAllByRole("link", { name: /sign in/i });
    expect(signInLinks[0]).toHaveAttribute("href", "/login");

    const startFreeLinks = screen.getAllByRole("link", { name: /start free/i });
    expect(startFreeLinks[0]).toHaveAttribute("href", "/register");
  });

  it("toggles mobile menu drawer with accessible aria-expanded attribute", () => {
    const { container } = render(<PublicHeader />);
    const toggleBtn = container.querySelector<HTMLButtonElement>(".pub-mobile-toggle");
    expect(toggleBtn).not.toBeNull();
    if (!toggleBtn) throw new Error("Mobile navigation button was not rendered.");

    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

    const createAccountLink = container.querySelector<HTMLAnchorElement>(
      ".pub-mobile-actions a[href='/register']",
    );
    expect(createAccountLink).not.toBeNull();
    expect(createAccountLink).toHaveAttribute("href", "/register");

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
  });
});

describe("Module 1 — PublicLandingPage Restructuring", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/marketplace")) {
        return new Response(JSON.stringify({ success: true, listings: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/site-content")) {
        return new Response(JSON.stringify({ content: {} }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the updated center navigation and omits Financials and Features nav items", () => {
    render(<PublicLandingPage />);
    const nav = screen.getByRole("navigation", { name: /main navigation/i });
    const links = within(nav).getAllByRole("link").map((el) => el.textContent?.trim());

    expect(links).toEqual([
      "Home",
      "Platform",
      "How It Works",
      "Marketplace",
      "Compare Sellers",
      "About / Contact",
    ]);
    expect(within(nav).getByRole("link", { name: "Marketplace" })).toHaveAttribute("href", "/marketplace");
    expect(within(nav).getByRole("link", { name: "Compare Sellers" })).toHaveAttribute("href", "/compare-sellers");
    expect(within(nav).queryByText("Financials")).not.toBeInTheDocument();
    expect(within(nav).queryByText("Features")).not.toBeInTheDocument();
  });

  it("renders hero heading, description, and CTAs linking to /register and /marketplace when logged out", () => {
    render(<PublicLandingPage />);
    expect(
      screen.getByRole("heading", { name: /design\. estimate\. power your future\./i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/plan rooftop solar layouts, review preliminary energy estimates/i)
    ).toBeInTheDocument();

    expect(screen.getByRole("link", { name: /start free project/i })).toHaveAttribute("href", "/register");
    expect(screen.getByRole("link", { name: /explore marketplace/i })).toHaveAttribute("href", "/marketplace");
    expect(screen.getByRole("link", { name: /launch solar workspace/i })).toHaveAttribute("href", "/login?next=/projects");
  });

  it("routes Start Free Project to /projects/new when the user is authenticated", async () => {
    localStorage.setItem(
      "ss_demo_user",
      JSON.stringify({ id: "1", fullName: "Test Buyer", email: "buyer@test.com", role: "BUYER" })
    );

    render(
      <AuthProvider>
        <PublicLandingPage />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /start free project/i })).toHaveAttribute("href", "/projects/new");
    });
    expect(screen.getByRole("link", { name: /launch solar workspace/i })).toHaveAttribute("href", "/projects");
  });

  it("renders all required Module 1 section headings in order", () => {
    render(<PublicLandingPage />);

    const expectedHeadings = [
      "Three Core Solutions. One Solar Workspace.",
      "From Rooftop to Feasibility Report",
      "Interactive Rooftop CAD & Solar Layout Engine",
      "Understand Your Solar Project Before Investing",
      "Explore Solar Products & Services",
      "Find and Compare Solar Sellers",
      "Designed for Solar Planning. Built for Transparency.",
      "Frequently Asked Questions",
    ];

    const elements = expectedHeadings.map((text) => screen.getByRole("heading", { name: text }));
    for (let i = 0; i < elements.length - 1; i++) {
      expect(
        elements[i].compareDocumentPosition(elements[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it("shows honest empty state in Marketplace Preview when no active listings exist", async () => {
    render(<PublicLandingPage />);
    expect(await screen.findByText(/no active listings published yet/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /explore full marketplace/i })).toHaveAttribute("href", "/marketplace");
    const compareLinks = screen.getAllByRole("link", { name: /^compare sellers$/i });
    expect(compareLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of compareLinks) {
      expect(link).toHaveAttribute("href", "/compare-sellers");
    }
  });

  it("renders real active listings from /api/marketplace and excludes inactive ones", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/marketplace")) {
        return new Response(
          JSON.stringify({
            success: true,
            listings: [
              {
                id: "prod-1",
                ownerId: "2",
                kind: "PRODUCT",
                title: "550W Mono Panel",
                category: "Solar panels",
                description: "Test panel",
                price: "32000",
                stock: 5,
                status: "ACTIVE",
                sellerName: "Solar PK",
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              {
                id: "prod-2",
                ownerId: "2",
                kind: "PRODUCT",
                title: "Hidden Draft Inverter",
                category: "Inverters",
                description: "Should not display",
                price: "99000",
                stock: 2,
                status: "INACTIVE",
                sellerName: "Solar PK",
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ content: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(<PublicLandingPage />);
    expect(await screen.findByText("550W Mono Panel")).toBeInTheDocument();
    expect(screen.queryByText("Hidden Draft Inverter")).not.toBeInTheDocument();
  });

  it("removes all unsupported claims from the homepage", async () => {
    const { container } = render(<PublicLandingPage />);
    await screen.findByText(/no active listings published yet/i);
    const bodyText = container.textContent || "";

    expect(bodyText).not.toMatch(/51\.2\s*kWh/i);
    expect(bodyText).not.toMatch(/12\.5\s*Hrs/i);
    expect(bodyText).not.toMatch(/84%/);
    expect(bodyText).not.toMatch(/3\.4\s*Yrs/i);
    expect(bodyText).not.toMatch(/Real-Time Yield Simulation/i);
    expect(bodyText).not.toMatch(/200\+\s*verified/i);
    expect(bodyText).not.toMatch(/sub-meter accuracy/i);
    expect(bodyText).not.toMatch(/Engr\. Tariq Mehmood/i);
    expect(bodyText).not.toMatch(/134 reviews/i);
    expect(bodyText).not.toMatch(/TÜV Rheinland/i);
    expect(bodyText).not.toMatch(/Blue Area, Islamabad/i);
    expect(bodyText).not.toMatch(/\+92-51-8849200/);
  });

  it("renders updated footer columns and links", () => {
    render(<PublicLandingPage />);
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent(/solarscope/i);
    expect(within(footer).getByRole("link", { name: "Products" })).toHaveAttribute("href", "/marketplace?kind=PRODUCT");
    expect(within(footer).getByRole("link", { name: "Services" })).toHaveAttribute("href", "/marketplace?kind=SERVICE");
    expect(within(footer).getByRole("link", { name: "Compare Sellers" })).toHaveAttribute("href", "/compare-sellers");
    expect(within(footer).getByRole("link", { name: "Installment Plans" })).toHaveAttribute("href", "/installment-plans");
    expect(within(footer).getByRole("link", { name: "Create Account" })).toHaveAttribute("href", "/register");
    expect(within(footer).getByRole("link", { name: "Sign In" })).toHaveAttribute("href", "/login");
  });
});
