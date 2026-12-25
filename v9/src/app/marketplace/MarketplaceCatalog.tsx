"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Search,
  X,
  Package,
  Wrench,
  Scale,
  Calendar,
  ShoppingBag,
  AlertCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import PublicMarketplaceHeader from "@/components/marketplace/PublicMarketplaceHeader";
import MarketplaceCard, {
  type PublicMarketplaceItem,
} from "@/components/marketplace/MarketplaceCard";
import { PRODUCT_CATEGORIES, SERVICE_CATEGORIES } from "@/lib/marketplace/utils";
import "./marketplace.css";

type CatalogTab = "ALL" | "PRODUCT" | "SERVICE";
type SortOption = "NEWEST" | "PRICE_ASC" | "PRICE_DESC" | "NAME_ASC";
type AvailabilityFilter = "ALL" | "IN_STOCK" | "OUT_OF_STOCK";

function parsePriceValue(raw: string | number | undefined): number {
  const num = parseFloat(String(raw ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(num) ? num : 0;
}

export default function MarketplaceCatalog() {
  const searchParams = useSearchParams();
  const initialKindParam = searchParams.get("kind")?.toUpperCase();
  const initialCategoryParam = searchParams.get("category") || "ALL";

  const [tab, setTab] = useState<CatalogTab>(
    initialKindParam === "PRODUCT"
      ? "PRODUCT"
      : initialKindParam === "SERVICE"
        ? "SERVICE"
        : "ALL"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState(initialCategoryParam);
  const [sellerFilter, setSellerFilter] = useState("ALL");
  const [priceRange, setPriceRange] = useState("ALL");
  const [availability, setAvailability] = useState<AvailabilityFilter>("ALL");
  const [installmentOnly, setInstallmentOnly] = useState(false);
  const [regionFilter, setRegionFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState<SortOption>("NEWEST");

  const [listings, setListings] = useState<PublicMarketplaceItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadMarketplace() {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketplace?public=true", { cache: "no-store" });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Unable to load marketplace listings right now.");
      }
      const data = await res.json();
      const activeOnly: PublicMarketplaceItem[] = Array.isArray(data?.listings)
        ? data.listings.filter((item: PublicMarketplaceItem) => item.status === "ACTIVE")
        : [];
      setListings(activeOnly);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load marketplace listings."
      );
      setListings([]);
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    loadMarketplace();
  }, []);

  // Derive counts & filter options from real DB listings + standard categories
  const productCount = useMemo(
    () => listings.filter((i) => i.kind === "PRODUCT").length,
    [listings]
  );
  const serviceCount = useMemo(
    () => listings.filter((i) => i.kind === "SERVICE").length,
    [listings]
  );

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    if (tab !== "SERVICE") {
      PRODUCT_CATEGORIES.forEach((c) => set.add(c));
    }
    if (tab !== "PRODUCT") {
      SERVICE_CATEGORIES.forEach((c) => set.add(c));
    }
    listings.forEach((item) => {
      if (tab === "ALL" || item.kind === tab) {
        if (item.category) set.add(item.category);
      }
    });
    return Array.from(set);
  }, [listings, tab]);

  const availableSellers = useMemo(() => {
    const map = new Map<string, string>();
    listings.forEach((item) => {
      const label = item.sellerCompany || item.sellerName || "";
      if (label) map.set(item.ownerId || label, label);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [listings]);

  const availableRegions = useMemo(() => {
    const set = new Set<string>();
    listings.forEach((item) => {
      if (item.kind === "SERVICE" && item.coverageArea?.trim()) {
        set.add(item.coverageArea.trim());
      }
    });
    return Array.from(set);
  }, [listings]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = listings.filter((item) => {
      if (tab !== "ALL" && item.kind !== tab) return false;

      if (category !== "ALL") {
        if ((item.category || "").toLowerCase() !== category.toLowerCase()) {
          return false;
        }
      }

      if (sellerFilter !== "ALL") {
        const key = item.ownerId || item.sellerCompany || item.sellerName || "";
        if (key !== sellerFilter) return false;
      }

      if (priceRange !== "ALL") {
        const price = parsePriceValue(item.price);
        if (priceRange === "UNDER_25K" && price >= 25000) return false;
        if (priceRange === "25K_100K" && (price < 25000 || price > 100000)) return false;
        if (priceRange === "100K_300K" && (price < 100000 || price > 300000)) return false;
        if (priceRange === "ABOVE_300K" && price <= 300000) return false;
      }

      if (item.kind === "PRODUCT" && availability !== "ALL") {
        const stock = Number(item.stock ?? 0);
        if (availability === "IN_STOCK" && stock <= 0) return false;
        if (availability === "OUT_OF_STOCK" && stock > 0) return false;
      } else if (item.kind === "SERVICE" && availability !== "ALL") {
        return false;
      }

      if (installmentOnly && !item.hasInstallmentPlan) {
        return false;
      }

      if (regionFilter !== "ALL") {
        if (
          item.kind !== "SERVICE" ||
          !(item.coverageArea || "").toLowerCase().includes(regionFilter.toLowerCase())
        ) {
          return false;
        }
      }

      if (q) {
        const haystack = [
          item.title,
          item.category,
          item.brand,
          item.description,
          item.sellerName,
          item.sellerCompany,
          item.coverageArea,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "PRICE_ASC") return parsePriceValue(a.price) - parsePriceValue(b.price);
      if (sortBy === "PRICE_DESC") return parsePriceValue(b.price) - parsePriceValue(a.price);
      if (sortBy === "NAME_ASC") return (a.title || "").localeCompare(b.title || "");
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [
    listings,
    tab,
    category,
    sellerFilter,
    priceRange,
    availability,
    installmentOnly,
    regionFilter,
    searchQuery,
    sortBy,
  ]);

  function resetFilters() {
    setSearchQuery("");
    setCategory("ALL");
    setSellerFilter("ALL");
    setPriceRange("ALL");
    setAvailability("ALL");
    setInstallmentOnly(false);
    setRegionFilter("ALL");
    setSortBy("NEWEST");
  }

  return (
    <div className="mp-page">
      <PublicMarketplaceHeader />

      <section className="mp-hero">
        <div className="mp-container">
          <div className="mp-hero-top">
            <div>
              <span className="mp-eyebrow">Public Solar Marketplace</span>
              <h1 className="mp-title">Solar Products &amp; Services Marketplace</h1>
              <p className="mp-subtitle">
                Explore solar equipment, accessories and services listed by SolarScope sellers.
              </p>
            </div>

            <div className="mp-hero-links">
              <Link href="/compare-sellers" className="mp-hero-link-btn">
                <Scale size={15} aria-hidden="true" />
                <span>Compare Sellers</span>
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
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search solar panels, inverters, batteries, accessories, or services…"
              aria-label="Search marketplace listings"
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
          {/* Kind Switcher Tabs */}
          <div className="mp-tabs" role="tablist" aria-label="Listing types">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "ALL"}
              className={`mp-tab${tab === "ALL" ? " is-active" : ""}`}
              onClick={() => {
                setTab("ALL");
                setCategory("ALL");
                setAvailability("ALL");
                setRegionFilter("ALL");
              }}
            >
              <ShoppingBag size={16} aria-hidden="true" />
              <span>All Listings</span>
              <span className="mp-tab-count">{listings.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "PRODUCT"}
              className={`mp-tab${tab === "PRODUCT" ? " is-active" : ""}`}
              onClick={() => {
                setTab("PRODUCT");
                setCategory("ALL");
                setRegionFilter("ALL");
              }}
            >
              <Package size={16} aria-hidden="true" />
              <span>Products &amp; Accessories</span>
              <span className="mp-tab-count">{productCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "SERVICE"}
              className={`mp-tab${tab === "SERVICE" ? " is-active" : ""}`}
              onClick={() => {
                setTab("SERVICE");
                setCategory("ALL");
                setAvailability("ALL");
                setInstallmentOnly(false);
              }}
            >
              <Wrench size={16} aria-hidden="true" />
              <span>Solar Services</span>
              <span className="mp-tab-count">{serviceCount}</span>
            </button>
          </div>

          {/* Category Navigation Pills */}
          <div className="mp-category-pills" aria-label="Categories">
            <button
              type="button"
              className={`mp-cat-pill${category === "ALL" ? " is-active" : ""}`}
              onClick={() => setCategory("ALL")}
            >
              All Categories
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`mp-cat-pill${category.toLowerCase() === cat.toLowerCase() ? " is-active" : ""}`}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Search & Filters Card */}
          <div className="mp-filters-card">
            <div className="mp-filter-field">
              <label htmlFor="mp-price-range">Price Range</label>
              <select
                id="mp-price-range"
                value={priceRange}
                onChange={(e) => setPriceRange(e.target.value)}
              >
                <option value="ALL">Any Price</option>
                <option value="UNDER_25K">Under PKR 25,000</option>
                <option value="25K_100K">PKR 25,000 – 100,000</option>
                <option value="100K_300K">PKR 100,000 – 300,000</option>
                <option value="ABOVE_300K">Above PKR 300,000</option>
              </select>
            </div>

            <div className="mp-filter-field">
              <label htmlFor="mp-seller">Seller</label>
              <select
                id="mp-seller"
                value={sellerFilter}
                onChange={(e) => setSellerFilter(e.target.value)}
              >
                <option value="ALL">All Sellers</option>
                {availableSellers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            {tab !== "SERVICE" && (
              <>
                <div className="mp-filter-field">
                  <label htmlFor="mp-availability">Availability</label>
                  <select
                    id="mp-availability"
                    value={availability}
                    onChange={(e) => setAvailability(e.target.value as AvailabilityFilter)}
                  >
                    <option value="ALL">All Products</option>
                    <option value="IN_STOCK">In Stock Only</option>
                    <option value="OUT_OF_STOCK">Out of Stock</option>
                  </select>
                </div>

                <div className="mp-filter-field">
                  <label htmlFor="mp-installment">Installments</label>
                  <select
                    id="mp-installment"
                    value={installmentOnly ? "YES" : "ALL"}
                    onChange={(e) => setInstallmentOnly(e.target.value === "YES")}
                  >
                    <option value="ALL">All Listings</option>
                    <option value="YES">Installments Available</option>
                  </select>
                </div>
              </>
            )}

            {tab !== "PRODUCT" && (
              <div className="mp-filter-field">
                <label htmlFor="mp-region">Service Region</label>
                <select
                  id="mp-region"
                  value={regionFilter}
                  onChange={(e) => setRegionFilter(e.target.value)}
                >
                  <option value="ALL">All Regions</option>
                  {availableRegions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="mp-filter-field">
              <label htmlFor="mp-sort">Sort By</label>
              <select
                id="mp-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
              >
                <option value="NEWEST">Recently Added</option>
                <option value="PRICE_ASC">Price: Low to High</option>
                <option value="PRICE_DESC">Price: High to Low</option>
                <option value="NAME_ASC">Name: A to Z</option>
              </select>
            </div>

            <button type="button" className="mp-reset-btn" onClick={resetFilters}>
              Reset Filters
            </button>
          </div>

          {/* Results Count */}
          {!isLoading && !error && (
            <div className="mp-results-bar">
              <span>
                Showing <strong>{filteredAndSorted.length}</strong> of{" "}
                <strong>{listings.length}</strong> active listing{listings.length === 1 ? "" : "s"}
              </span>
            </div>
          )}

          {/* States: Loading / Error / Empty / Grid */}
          {isLoading ? (
            <div className="mp-state-card" role="status">
              <div className="mp-state-icon">
                <Loader2 size={26} className="animate-spin" aria-hidden="true" />
              </div>
              <h2>Loading Marketplace Listings…</h2>
              <p>Fetching currently active products and services from SolarScope.</p>
            </div>
          ) : error ? (
            <div className="mp-state-card" role="alert">
              <div className="mp-state-icon mp-state-icon--error">
                <AlertCircle size={26} aria-hidden="true" />
              </div>
              <h2>Unable to Load Listings</h2>
              <p>{error}</p>
              <button type="button" className="mp-btn-primary" onClick={loadMarketplace}>
                <RefreshCw size={15} aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          ) : filteredAndSorted.length === 0 ? (
            <div className="mp-state-card">
              <div className="mp-state-icon">
                <ShoppingBag size={26} aria-hidden="true" />
              </div>
              <h2>
                {listings.length === 0
                  ? "No Active Listings Published Yet"
                  : "No Matching Listings Found"}
              </h2>
              <p>
                {listings.length === 0
                  ? "SolarScope only displays real listings published by sellers. Once sellers publish products or services, they will appear here."
                  : "Try clearing or adjusting your search term, category, or filters to see more listings."}
              </p>
              {listings.length > 0 && (
                <button type="button" className="mp-btn-outline" onClick={resetFilters}>
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <div className="mp-grid">
              {filteredAndSorted.map((item) => (
                <MarketplaceCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </div>
      </main>

      <footer className="mp-footer">
        <div className="mp-footer-inner">
          <span>© {new Date().getFullYear()} SolarScope Marketplace</span>
          <div style={{ display: "flex", gap: "18px", flexWrap: "wrap" }}>
            <Link href="/">Home</Link>
            <Link href="/compare-sellers">Compare Sellers</Link>
            <Link href="/installment-plans">Installment Plans</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
