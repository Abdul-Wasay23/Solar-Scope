"use client";

import { useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  X,
  Calendar,
  Loader2,
  AlertCircle,
  RefreshCw,
  Store,
  Info,
  Scale,
  Zap,
} from "lucide-react";
import PublicMarketplaceHeader from "@/components/marketplace/PublicMarketplaceHeader";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import { AuthContext } from "@/providers/AuthContext";
import type { PublicInstallmentPlan } from "@/lib/marketplace/installments";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/module3.css";

export default function InstallmentPlansClient() {
  const router = useRouter();
  const auth = useContext(AuthContext);

  const [plans, setPlans] = useState<PublicInstallmentPlan[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [capacityFilter, setCapacityFilter] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [roleError, setRoleError] = useState("");

  const loadPlans = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      if (capacityFilter.trim()) params.set("capacityKw", capacityFilter.trim());
      const res = await fetch(
        `/api/marketplace/installment-plans${params.toString() ? `?${params.toString()}` : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Unable to load financing plans.");
      }
      const data = await res.json();
      setPlans(Array.isArray(data.plans) ? data.plans : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load financing plans.");
      setPlans([]);
    } finally {
      setIsLoading(false);
    }
  }, [capacityFilter, searchQuery]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  function handleSelectPlan(plan: PublicInstallmentPlan) {
    setRoleError("");
    const cost = plan.estimatedSystemCost || plan.totalProductPrice;
    const target = `/financing/request?sellerId=${encodeURIComponent(plan.sellerId)}&planId=${encodeURIComponent(plan.id)}${plan.systemCapacityKw > 0 ? `&capacity=${encodeURIComponent(String(plan.systemCapacityKw))}` : ""}&cost=${encodeURIComponent(String(cost))}`;

    if (!auth?.isAuthenticated) {
      router.push(`/login?next=${encodeURIComponent(target)}`);
      return;
    }
    if (auth.user?.role !== "BUYER") {
      setRoleError("Please sign in with a Buyer account to request solar system financing.");
      return;
    }
    router.push(target);
  }

  return (
    <div className="mp-page">
      <PublicMarketplaceHeader />

      <section className="mp-hero">
        <div className="mp-container">
          <div className="mp-hero-top">
            <div>
              <span className="mp-eyebrow">Seller-Offered Full System Financing</span>
              <h1 className="mp-title">Flexible Solar Installment Plans</h1>
              <p className="mp-subtitle">
                Compare predefined solar system financing plans (e.g. 5 kW, 10 kW, 15 kW) or request a custom offer matching your Solar CAD project.
              </p>
            </div>
            <div className="mp-hero-links">
              <Link href="/financing/request" className="mp-hero-link-btn">
                <span>Request Custom Financing</span>
              </Link>
              <Link href="/compare-sellers" className="mp-hero-link-btn mp-hero-link-btn--secondary">
                <Scale size={15} aria-hidden="true" />
                <span>Compare Sellers</span>
              </Link>
            </div>
          </div>

          <div className="mp-search-bar" role="search" style={{ gap: "10px", flexWrap: "wrap" }}>
            <Search size={18} color="#64748b" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search plans by capacity (e.g. 10 kW), seller, city, or plan title…"
              aria-label="Search financing plans"
            />
            {searchQuery && (
              <button
                type="button"
                className="mp-search-clear"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      </section>

      <main className="mp-main">
        <div className="mp-container">
          <div className="m3-disclaimer-banner" role="note">
            <Info size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>
              Financing plans are offered directly by sellers for complete solar systems. SolarScope does not process online payments or bank loans.
            </span>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "18px" }}>
            {[
              { label: "All Capacities", value: "" },
              { label: "5 kW", value: "5" },
              { label: "10 kW", value: "10" },
              { label: "15 kW", value: "15" },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                className={`mp-reset-btn${capacityFilter === chip.value ? " is-active" : ""}`}
                style={
                  capacityFilter === chip.value
                    ? { background: "#0f2c59", color: "#fff", borderColor: "#0f2c59" }
                    : undefined
                }
                onClick={() => setCapacityFilter(chip.value)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {roleError && (
            <div className="mp-alert mp-alert--error" role="alert" style={{ marginBottom: "18px" }}>
              {roleError}
            </div>
          )}

          {isLoading ? (
            <div className="mp-state-card" role="status">
              <div className="mp-state-icon">
                <Loader2 size={26} className="animate-spin" aria-hidden="true" />
              </div>
              <h2>Loading Financing Plans…</h2>
              <p>Fetching active seller-provided solar system financing options.</p>
            </div>
          ) : error ? (
            <div className="mp-state-card" role="alert">
              <div className="mp-state-icon mp-state-icon--error">
                <AlertCircle size={26} aria-hidden="true" />
              </div>
              <h2>Unable to Load Plans</h2>
              <p>{error}</p>
              <button type="button" className="mp-btn-primary" onClick={loadPlans}>
                <RefreshCw size={15} aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          ) : plans.length === 0 ? (
            <div className="mp-state-card">
              <div className="mp-state-icon">
                <Calendar size={26} aria-hidden="true" />
              </div>
              <h2>
                {searchQuery.trim() || capacityFilter
                  ? "No Matching Financing Plans"
                  : "No Financing Plans Available Yet"}
              </h2>
              <p>
                {searchQuery.trim() || capacityFilter
                  ? "Try clearing your search or capacity filter, or submit a custom financing request to any active seller."
                  : "Sellers have not published any predefined solar system financing plans yet. You can still submit a custom financing request for your project."}
              </p>
              <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
                {(searchQuery.trim() || capacityFilter) && (
                  <button
                    type="button"
                    className="mp-btn-outline"
                    onClick={() => {
                      setSearchQuery("");
                      setCapacityFilter("");
                    }}
                  >
                    Clear Filters
                  </button>
                )}
                <Link href="/financing/request" className="mp-btn-gold">
                  Request Custom Financing
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="mp-results-bar">
                <span>
                  Showing <strong>{plans.length}</strong> active solar financing plan{plans.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="m3-plans-grid">
                {plans.map((plan) => {
                  const sellerDisplay = plan.sellerCompany || plan.sellerName;
                  const systemCost = plan.estimatedSystemCost || plan.totalProductPrice;

                  return (
                    <article key={plan.id} className="m3-plan-card">
                      <div className="m3-plan-body">
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                          <span className="mp-card-category" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                            <Zap size={13} aria-hidden="true" />
                            {plan.systemCapacityKw > 0
                              ? `${plan.systemCapacityKw} kW System`
                              : plan.productCategory || "Solar System"}
                          </span>
                          <span className="m3-chip m3-chip--installment">
                            {plan.durationMonths} Months
                          </span>
                        </div>

                        <div>
                          <h2 className="m3-plan-title">{plan.planTitle}</h2>
                          <div className="m3-plan-product">
                            Estimated Cost: {formatMarketplacePrice(systemCost)}
                          </div>
                        </div>

                        <div className="mp-card-meta" style={{ marginBottom: 0 }}>
                          <Link
                            href={`/sellers/${encodeURIComponent(plan.sellerId)}`}
                            className="mp-card-seller"
                            style={{ textDecoration: "none", color: "#0f2c59", fontWeight: 600 }}
                          >
                            <Store size={13} aria-hidden="true" />
                            <span>{sellerDisplay}</span>
                          </Link>
                          {plan.sellerCity && (
                            <span style={{ fontSize: "0.82rem", color: "#64748b" }}>
                              {plan.sellerCity}
                            </span>
                          )}
                        </div>

                        <div className="m3-monthly-highlight">
                          <span className="m3-monthly-amount">
                            {formatMarketplacePrice(plan.monthlyInstallment)}
                          </span>
                          <span className="m3-monthly-label">/ month</span>
                        </div>

                        <div className="m3-breakdown-list">
                          <div className="m3-breakdown-item">
                            <div className="m3-breakdown-label">System Cost</div>
                            <div className="m3-breakdown-val">
                              {formatMarketplacePrice(systemCost)}
                            </div>
                          </div>
                          <div className="m3-breakdown-item">
                            <div className="m3-breakdown-label">Down Payment</div>
                            <div className="m3-breakdown-val">
                              {formatMarketplacePrice(plan.downPayment)}
                            </div>
                          </div>
                          <div className="m3-breakdown-item">
                            <div className="m3-breakdown-label">Financed Balance</div>
                            <div className="m3-breakdown-val">
                              {formatMarketplacePrice(plan.financedAmount)}
                            </div>
                          </div>
                          <div className="m3-breakdown-item">
                            <div className="m3-breakdown-label">Markup Rate</div>
                            <div className="m3-breakdown-val">
                              {plan.annualInterestRate > 0
                                ? `${plan.annualInterestRate}% / yr`
                                : "0% (No markup)"}
                            </div>
                          </div>
                        </div>

                        {plan.description && (
                          <p className="m3-plan-note">{plan.description}</p>
                        )}

                        <div style={{ fontSize: "12.5px", color: "#475569" }}>
                          Total payable (incl. down payment):{" "}
                          <strong>{formatMarketplacePrice(plan.totalCostWithDownPayment)}</strong>
                        </div>

                        <div style={{ display: "flex", gap: "8px", marginTop: "auto" }}>
                          <button
                            type="button"
                            className="mp-btn-gold"
                            style={{ flex: 1 }}
                            onClick={() => handleSelectPlan(plan)}
                          >
                            Select Plan
                          </button>
                          <Link
                            href={`/sellers/${encodeURIComponent(plan.sellerId)}`}
                            className="mp-btn-outline"
                          >
                            View Seller
                          </Link>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </main>

      <footer className="mp-footer">
        <div className="mp-footer-inner">
          <span>© {new Date().getFullYear()} SolarScope Financing Plans</span>
          <div style={{ display: "flex", gap: "18px", flexWrap: "wrap" }}>
            <Link href="/">Home</Link>
            <Link href="/marketplace">Marketplace</Link>
            <Link href="/compare-sellers">Compare Sellers</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
