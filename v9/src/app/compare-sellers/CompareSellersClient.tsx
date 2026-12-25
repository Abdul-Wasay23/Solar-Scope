"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  X,
  MapPin,
  Scale,
  ArrowRight,
  Loader2,
  AlertCircle,
  RefreshCw,
  Store,
  Check,
  Calendar,
} from "lucide-react";
import PublicMarketplaceHeader from "@/components/marketplace/PublicMarketplaceHeader";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import type { PublicSellerSummary } from "@/app/api/marketplace/sellers/route";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/module3.css";

const MAX_COMPARE = 4;

function getInitials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "S"
  );
}

function formatPriceRange(min: number | null, max: number | null): string {
  if (min === null || max === null) return "Not listed";
  if (min === max) return formatMarketplacePrice(min);
  return `${formatMarketplacePrice(min)} – ${formatMarketplacePrice(max)}`;
}

export default function CompareSellersClient() {
  const [sellers, setSellers] = useState<PublicSellerSummary[]>([]);
  const [filterOptions, setFilterOptions] = useState<{
    productCategories: string[];
    serviceCategories: string[];
    locations: string[];
  }>({ productCategories: [], serviceCategories: [], locations: [] });

  const [sellerSearch, setSellerSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [serviceSearch, setServiceSearch] = useState("");
  const [productCategory, setProductCategory] = useState("ALL");
  const [serviceCategory, setServiceCategory] = useState("ALL");
  const [locationFilter, setLocationFilter] = useState("ALL");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchSellers = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (sellerSearch.trim()) params.set("seller", sellerSearch.trim());
      if (productSearch.trim()) params.set("product", productSearch.trim());
      if (serviceSearch.trim()) params.set("service", serviceSearch.trim());
      if (productCategory !== "ALL") params.set("productCategory", productCategory);
      if (serviceCategory !== "ALL") params.set("serviceCategory", serviceCategory);
      if (locationFilter !== "ALL") params.set("location", locationFilter);

      const url = `/api/marketplace/sellers${params.toString() ? `?${params.toString()}` : ""}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Unable to load sellers.");
      }
      const data = await res.json();
      setSellers(Array.isArray(data.sellers) ? data.sellers : []);
      if (data.filters) {
        setFilterOptions({
          productCategories: Array.isArray(data.filters.productCategories)
            ? data.filters.productCategories
            : [],
          serviceCategories: Array.isArray(data.filters.serviceCategories)
            ? data.filters.serviceCategories
            : [],
          locations: Array.isArray(data.filters.locations) ? data.filters.locations : [],
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load sellers.");
      setSellers([]);
    } finally {
      setIsLoading(false);
    }
  }, [sellerSearch, productSearch, serviceSearch, productCategory, serviceCategory, locationFilter]);

  useEffect(() => {
    fetchSellers();
  }, [fetchSellers]);

  function toggleCompare(sellerId: string) {
    setSelectedIds((prev) => {
      if (prev.includes(sellerId)) return prev.filter((id) => id !== sellerId);
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, sellerId];
    });
  }

  function resetFilters() {
    setSellerSearch("");
    setProductSearch("");
    setServiceSearch("");
    setProductCategory("ALL");
    setServiceCategory("ALL");
    setLocationFilter("ALL");
  }

  const selectedSellers = useMemo(
    () =>
      selectedIds
        .map((id) => sellers.find((s) => s.id === id))
        .filter((s): s is PublicSellerSummary => Boolean(s)),
    [selectedIds, sellers]
  );

  const hasActiveFilters =
    Boolean(sellerSearch.trim()) ||
    Boolean(productSearch.trim()) ||
    Boolean(serviceSearch.trim()) ||
    productCategory !== "ALL" ||
    serviceCategory !== "ALL" ||
    locationFilter !== "ALL";

  return (
    <div className="mp-page">
      <PublicMarketplaceHeader />

      <section className="mp-hero">
        <div className="mp-container">
          <div className="mp-hero-top">
            <div>
              <span className="mp-eyebrow">Public Seller Discovery</span>
              <h1 className="mp-title">Compare Solar Sellers</h1>
              <p className="mp-subtitle">
                Explore available solar sellers and compare their products, services and pricing.
              </p>
            </div>
            <div className="mp-hero-links">
              <Link href="/marketplace" className="mp-hero-link-btn">
                <span>Browse Marketplace</span>
              </Link>
              <Link href="/installment-plans" className="mp-hero-link-btn mp-hero-link-btn--secondary">
                <Calendar size={15} aria-hidden="true" />
                <span>Installment Plans</span>
              </Link>
            </div>
          </div>

          <div className="mp-search-bar" role="search">
            <Search size={18} color="#64748b" aria-hidden="true" />
            <input
              type="search"
              value={sellerSearch}
              onChange={(e) => setSellerSearch(e.target.value)}
              placeholder="Search by seller or store name…"
              aria-label="Search by seller name"
            />
            {sellerSearch && (
              <button
                type="button"
                className="mp-search-clear"
                onClick={() => setSellerSearch("")}
                aria-label="Clear seller search"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      </section>

      <main className="mp-main">
        <div className="mp-container">
          {/* Backend-connected search & filter bar */}
          <div className="mp-filters-card">
            <div className="mp-filter-field">
              <label htmlFor="cs-product-search">Product Name</label>
              <input
                id="cs-product-search"
                type="search"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="e.g. 550W panel"
              />
            </div>

            <div className="mp-filter-field">
              <label htmlFor="cs-service-search">Service Name</label>
              <input
                id="cs-service-search"
                type="search"
                value={serviceSearch}
                onChange={(e) => setServiceSearch(e.target.value)}
                placeholder="e.g. installation"
              />
            </div>

            <div className="mp-filter-field">
              <label htmlFor="cs-prod-cat">Product Category</label>
              <select
                id="cs-prod-cat"
                value={productCategory}
                onChange={(e) => setProductCategory(e.target.value)}
              >
                <option value="ALL">All Product Categories</option>
                {filterOptions.productCategories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="mp-filter-field">
              <label htmlFor="cs-serv-cat">Service Category</label>
              <select
                id="cs-serv-cat"
                value={serviceCategory}
                onChange={(e) => setServiceCategory(e.target.value)}
              >
                <option value="ALL">All Service Categories</option>
                {filterOptions.serviceCategories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {filterOptions.locations.length > 0 && (
              <div className="mp-filter-field">
                <label htmlFor="cs-location">Location / Region</label>
                <select
                  id="cs-location"
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                >
                  <option value="ALL">All Locations</option>
                  {filterOptions.locations.map((loc) => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
              </div>
            )}

            <button type="button" className="mp-reset-btn" onClick={resetFilters}>
              Reset Filters
            </button>
          </div>

          {/* Selected Sellers Comparison Bar */}
          {selectedSellers.length > 0 && (
            <div className="m3-compare-bar" aria-live="polite">
              <div className="m3-compare-bar-left">
                <Scale size={17} aria-hidden="true" />
                <strong>
                  Comparing {selectedSellers.length} of {MAX_COMPARE} seller{selectedSellers.length === 1 ? "" : "s"}:
                </strong>
                {selectedSellers.map((s) => (
                  <span key={s.id} className="m3-compare-pill">
                    {s.storeName}
                    <button
                      type="button"
                      onClick={() => toggleCompare(s.id)}
                      aria-label={`Remove ${s.storeName} from comparison`}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <a href="#comparison-table" className="mp-btn-gold" style={{ padding: "8px 14px" }}>
                  View Table
                </a>
                <button
                  type="button"
                  className="mp-nav-btn-ghost"
                  onClick={() => setSelectedIds([])}
                >
                  Clear All
                </button>
              </div>
            </div>
          )}

          {/* Main States */}
          {isLoading ? (
            <div className="mp-state-card" role="status">
              <div className="mp-state-icon">
                <Loader2 size={26} className="animate-spin" aria-hidden="true" />
              </div>
              <h2>Loading Sellers…</h2>
              <p>Fetching active solar sellers and their published offerings.</p>
            </div>
          ) : error ? (
            <div className="mp-state-card" role="alert">
              <div className="mp-state-icon mp-state-icon--error">
                <AlertCircle size={26} aria-hidden="true" />
              </div>
              <h2>Unable to Load Sellers</h2>
              <p>{error}</p>
              <button type="button" className="mp-btn-primary" onClick={fetchSellers}>
                <RefreshCw size={15} aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          ) : sellers.length === 0 ? (
            <div className="mp-state-card">
              <div className="mp-state-icon">
                <Store size={26} aria-hidden="true" />
              </div>
              <h2>
                {hasActiveFilters
                  ? "No Matching Sellers Found"
                  : "No Active Sellers With Published Offerings Yet"}
              </h2>
              <p>
                {hasActiveFilters
                  ? "Try clearing your search terms or filters to view more sellers."
                  : "SolarScope only displays real sellers who have active products or services published in the database."}
              </p>
              {hasActiveFilters && (
                <button type="button" className="mp-btn-outline" onClick={resetFilters}>
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="mp-results-bar">
                <span>
                  Showing <strong>{sellers.length}</strong> seller{sellers.length === 1 ? "" : "s"}. Select up to {MAX_COMPARE} to compare side by side.
                </span>
              </div>

              <div className="m3-sellers-grid">
                {sellers.map((seller) => {
                  const isSelected = selectedIds.includes(seller.id);
                  const disableAdd = !isSelected && selectedIds.length >= MAX_COMPARE;

                  return (
                    <article
                      key={seller.id}
                      className={`m3-seller-card${isSelected ? " is-selected" : ""}`}
                    >
                      <div className="m3-seller-card-head">
                        <div className="m3-seller-identity">
                          <span className="m3-seller-avatar" aria-hidden="true">
                            {getInitials(seller.storeName)}
                          </span>
                          <div>
                            <h2 className="m3-seller-title">{seller.storeName}</h2>
                            {seller.city && (
                              <span className="m3-seller-location">
                                <MapPin size={13} aria-hidden="true" />
                                <span>{seller.city}</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          className={`m3-compare-check${isSelected ? " is-selected" : ""}`}
                          disabled={disableAdd}
                          aria-pressed={isSelected}
                          onClick={() => toggleCompare(seller.id)}
                        >
                          {isSelected && <Check size={13} aria-hidden="true" />}
                          <span>{isSelected ? "Selected" : "Compare"}</span>
                        </button>
                      </div>

                      <div className="m3-seller-stats">
                        <div className="m3-stat-box">
                          <div className="m3-stat-label">Products</div>
                          <div className="m3-stat-val">{seller.productCount}</div>
                          <div className="m3-stat-sub">
                            {formatPriceRange(seller.minProductPrice, seller.maxProductPrice)}
                          </div>
                        </div>

                        <div className="m3-stat-box">
                          <div className="m3-stat-label">Services</div>
                          <div className="m3-stat-val">{seller.serviceCount}</div>
                          <div className="m3-stat-sub">
                            {formatPriceRange(seller.minServicePrice, seller.maxServicePrice)}
                          </div>
                        </div>
                      </div>

                      {(seller.productCategories.length > 0 ||
                        seller.serviceCategories.length > 0 ||
                        seller.hasInstallmentPlans) && (
                        <div className="m3-chip-row">
                          {seller.productCategories.slice(0, 3).map((cat) => (
                            <span key={`p-${cat}`} className="m3-chip">{cat}</span>
                          ))}
                          {seller.serviceCategories.slice(0, 2).map((cat) => (
                            <span key={`s-${cat}`} className="m3-chip">{cat}</span>
                          ))}
                          {seller.hasInstallmentPlans && (
                            <span className="m3-chip m3-chip--installment">
                              {seller.financingPlanCount || seller.financingPlans?.length || 1} Financing Plan(s)
                            </span>
                          )}
                        </div>
                      )}

                      {seller.financingPlans && seller.financingPlans.length > 0 && (
                        <div style={{ fontSize: "0.82rem", color: "#334155", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "10px 12px" }}>
                          <strong style={{ color: "#0f2c59", display: "block", marginBottom: "4px" }}>
                            Financing Offers:
                          </strong>
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                            {seller.financingPlans.slice(0, 2).map((fp) => (
                              <div key={fp.id}>
                                <strong>{fp.systemCapacityKw > 0 ? `${fp.systemCapacityKw} kW` : fp.planTitle}:</strong>{" "}
                                {formatMarketplacePrice(fp.monthlyInstallment)}/mo × {fp.durationMonths} mo{" "}
                                ({formatMarketplacePrice(fp.downPayment)} down, {fp.annualInterestRate}%)
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="m3-seller-card-actions">
                        <Link
                          href={`/sellers/${encodeURIComponent(seller.id)}`}
                          className="mp-btn-primary"
                        >
                          <span>View Seller</span>
                          <ArrowRight size={14} aria-hidden="true" />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Side-by-Side Comparison Table */}
              {selectedSellers.length > 0 && (
                <section id="comparison-table" className="m3-compare-table-card" aria-label="Side-by-side seller comparison">
                  <div className="m3-compare-table-head">
                    <h2>Side-by-Side Seller Comparison</h2>
                    <button
                      type="button"
                      className="mp-btn-outline"
                      onClick={() => setSelectedIds([])}
                    >
                      Clear Selection
                    </button>
                  </div>

                  <div className="m3-table-scroll">
                    <table className="m3-compare-table">
                      <thead>
                        <tr>
                          <th className="m3-attr-col">Field</th>
                          {selectedSellers.map((s) => (
                            <th key={s.id}>{s.storeName}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="m3-attr-col">Seller Name</td>
                          {selectedSellers.map((s) => (
                            <td key={s.id}>{s.name}</td>
                          ))}
                        </tr>
                        <tr>
                          <td className="m3-attr-col">Location</td>
                          {selectedSellers.map((s) => (
                            <td key={s.id}>
                              {s.city ? s.city : <span className="m3-muted">Not provided</span>}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="m3-attr-col">Product Categories</td>
                          {selectedSellers.map((s) => (
                            <td key={s.id}>
                              {s.productCategories.length > 0 ? (
                                s.productCategories.join(", ")
                              ) : (
                                <span className="m3-muted">None listed</span>
                              )}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="m3-attr-col">Products &amp; Prices</td>
                          {selectedSellers.map((s) => (
                            <td key={s.id}>
                              {s.products.length > 0 ? (
                                <ul className="m3-compare-list">
                                  {s.products.slice(0, 5).map((p) => (
                                    <li key={p.id}>
                                      <Link href={`/marketplace/${encodeURIComponent(p.id)}`}>
                                        <strong>{p.title}</strong>
                                      </Link>{" "}
                                      — {formatMarketplacePrice(p.price)}
                                    </li>
                                  ))}
                                  {s.products.length > 5 && (
                                    <li className="m3-muted">+{s.products.length - 5} more product(s)</li>
                                  )}
                                </ul>
                              ) : (
                                <span className="m3-muted">No active products</span>
                              )}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="m3-attr-col">Available Services</td>
                          {selectedSellers.map((s) => (
                            <td key={s.id}>
                              {s.services.length > 0 ? (
                                <ul className="m3-compare-list">
                                  {s.services.slice(0, 5).map((sv) => (
                                    <li key={sv.id}>
                                      <Link href={`/marketplace/${encodeURIComponent(sv.id)}`}>
                                        <strong>{sv.title}</strong>
                                      </Link>{" "}
                                      — {formatMarketplacePrice(sv.price)}
                                    </li>
                                  ))}
                                  {s.services.length > 5 && (
                                    <li className="m3-muted">+{s.services.length - 5} more service(s)</li>
                                  )}
                                </ul>
                              ) : (
                                <span className="m3-muted">No active services</span>
                              )}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="m3-attr-col">Service Regions</td>
                          {selectedSellers.map((s) => (
                            <td key={s.id}>
                              {s.serviceRegions.length > 0 ? (
                                s.serviceRegions.join(", ")
                              ) : (
                                <span className="m3-muted">Not specified</span>
                              )}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="m3-attr-col">Solar Financing Plans</td>
                          {selectedSellers.map((s) => (
                            <td key={s.id}>
                              {s.financingPlans && s.financingPlans.length > 0 ? (
                                <ul className="m3-compare-list">
                                  {s.financingPlans.slice(0, 4).map((fp) => (
                                    <li key={fp.id}>
                                      <Link
                                        href={`/financing/request?sellerId=${encodeURIComponent(s.id)}&planId=${encodeURIComponent(fp.id)}&capacity=${encodeURIComponent(String(fp.systemCapacityKw))}&cost=${encodeURIComponent(String(fp.estimatedSystemCost))}`}
                                      >
                                        <strong>
                                          {fp.systemCapacityKw > 0 ? `${fp.systemCapacityKw} kW` : fp.planTitle}
                                        </strong>
                                      </Link>{" "}
                                      — {formatMarketplacePrice(fp.monthlyInstallment)}/mo × {fp.durationMonths} mo
                                      <br />
                                      <span className="m3-muted">
                                        Down: {formatMarketplacePrice(fp.downPayment)} · Markup: {fp.annualInterestRate}%/yr
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              ) : s.hasInstallmentPlans ? (
                                <Link href="/installment-plans">Available — View plans</Link>
                              ) : (
                                <span className="m3-muted">None listed</span>
                              )}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="m3-attr-col">Profile</td>
                          {selectedSellers.map((s) => (
                            <td key={s.id}>
                              <Link
                                href={`/sellers/${encodeURIComponent(s.id)}`}
                                className="mp-btn-primary"
                                style={{ padding: "8px 12px" }}
                              >
                                View Seller
                              </Link>
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>

      <footer className="mp-footer">
        <div className="mp-footer-inner">
          <span>© {new Date().getFullYear()} SolarScope Seller Comparison</span>
          <div style={{ display: "flex", gap: "18px", flexWrap: "wrap" }}>
            <Link href="/">Home</Link>
            <Link href="/marketplace">Marketplace</Link>
            <Link href="/installment-plans">Installment Plans</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
