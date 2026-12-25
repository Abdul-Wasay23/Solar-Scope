"use client";

import { useContext, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sun, Menu, X, ShoppingCart } from "lucide-react";
import { AuthContext } from "@/providers/AuthContext";
import { useCart } from "@/context/CartContext";
import "@/app/marketplace/marketplace.css";

export default function PublicMarketplaceHeader() {
  const auth = useContext(AuthContext);
  const { totalItems } = useCart();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isAuthenticated = Boolean(auth?.isAuthenticated);
  const dashboardHref =
    auth?.user?.role === "ADMIN"
      ? "/admin"
      : auth?.user?.role === "SELLER"
        ? "/seller"
        : "/dashboard";

  const isMarketplace = pathname?.startsWith("/marketplace");
  const isCompare = pathname?.startsWith("/compare-sellers");
  const isInstallments = pathname?.startsWith("/installment-plans");

  return (
    <header className="mp-nav">
      <div className="mp-nav-inner">
        <Link href="/" className="mp-brand">
          <span className="mp-brand-icon">
            <Sun size={20} aria-hidden="true" />
          </span>
          <span className="mp-brand-name">SolarScope</span>
        </Link>

        <nav className="mp-nav-links" aria-label="Main navigation">
          <Link href="/" className="mp-nav-link">Home</Link>
          <Link href="/#platform" className="mp-nav-link">Platform</Link>
          <Link href="/#how-it-works" className="mp-nav-link">How It Works</Link>
          <Link
            href="/marketplace"
            className={`mp-nav-link${isMarketplace ? " is-active" : ""}`}
          >
            Marketplace
          </Link>
          <Link
            href="/compare-sellers"
            className={`mp-nav-link${isCompare ? " is-active" : ""}`}
          >
            Compare Sellers
          </Link>
          <Link href="/#contact" className="mp-nav-link">About / Contact</Link>
        </nav>

        <div className="mp-nav-actions">
          <Link
            href="/cart"
            className="mp-nav-btn-ghost"
            aria-label={`Shopping cart with ${totalItems} item${totalItems === 1 ? "" : "s"}`}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <ShoppingCart size={16} aria-hidden="true" />
            <span>Cart{totalItems > 0 ? ` (${totalItems})` : ""}</span>
          </Link>
          {isAuthenticated ? (
            <Link href={dashboardHref} className="mp-nav-btn-gold">
              Open Workspace
            </Link>
          ) : (
            <>
              <Link href="/login" className="mp-nav-btn-ghost">
                Sign In
              </Link>
              <Link href="/register" className="mp-nav-btn-gold">
                Get Started
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="mp-mobile-toggle"
          onClick={() => setMobileOpen((open) => !open)}
          aria-label="Toggle navigation"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {mobileOpen && (
        <div className="mp-mobile-menu">
          <Link href="/" className="mp-mobile-link" onClick={() => setMobileOpen(false)}>Home</Link>
          <Link href="/#platform" className="mp-mobile-link" onClick={() => setMobileOpen(false)}>Platform</Link>
          <Link href="/#how-it-works" className="mp-mobile-link" onClick={() => setMobileOpen(false)}>How It Works</Link>
          <Link
            href="/marketplace"
            className={`mp-mobile-link${isMarketplace ? " is-active" : ""}`}
            onClick={() => setMobileOpen(false)}
          >
            Marketplace
          </Link>
          <Link
            href="/compare-sellers"
            className={`mp-mobile-link${isCompare ? " is-active" : ""}`}
            onClick={() => setMobileOpen(false)}
          >
            Compare Sellers
          </Link>
          <Link
            href="/installment-plans"
            className={`mp-mobile-link${isInstallments ? " is-active" : ""}`}
            onClick={() => setMobileOpen(false)}
          >
            Installment Plans
          </Link>
          <Link href="/cart" className="mp-mobile-link" onClick={() => setMobileOpen(false)}>
            Cart{totalItems > 0 ? ` (${totalItems})` : ""}
          </Link>
          <Link href="/#contact" className="mp-mobile-link" onClick={() => setMobileOpen(false)}>About / Contact</Link>
          <div className="mp-mobile-actions">
            {isAuthenticated ? (
              <Link href={dashboardHref} className="mp-nav-btn-gold" onClick={() => setMobileOpen(false)}>
                Open Workspace
              </Link>
            ) : (
              <>
                <Link href="/login" className="mp-nav-btn-ghost" onClick={() => setMobileOpen(false)}>
                  Sign In
                </Link>
                <Link href="/register" className="mp-nav-btn-gold" onClick={() => setMobileOpen(false)}>
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
