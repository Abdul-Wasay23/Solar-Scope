"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  MapPin,
  Mail,
  Phone,
  Loader2,
  AlertCircle,
  Store,
  Calendar,
} from "lucide-react";
import PublicMarketplaceHeader from "@/components/marketplace/PublicMarketplaceHeader";
import MarketplaceCard, {
  formatMarketplacePrice,
  type PublicMarketplaceItem,
} from "@/components/marketplace/MarketplaceCard";
import type { PublicInstallmentPlan } from "@/lib/marketplace/installments";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/module3.css";

type SellerDetailData = {
  id: string;
  name: string;
  storeName: string;
  email: string;
  phone: string | null;
  city: string | null;
  memberSince: string;
};

export default function SellerDetailClient() {
  const params = useParams();
  const sellerId = String(params?.id || "");

  const [seller, setSeller] = useState<SellerDetailData | null>(null);
  const [products, setProducts] = useState<PublicMarketplaceItem[]>([]);
  const [services, setServices] = useState<PublicMarketplaceItem[]>([]);
  const [plans, setPlans] = useState<PublicInstallmentPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!sellerId) return;
    let active = true;
    setIsLoading(true);
    setNotFound(false);
    setError("");

    fetch(`/api/marketplace/sellers/${encodeURIComponent(sellerId)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 404 || res.status === 400) {
          setNotFound(true);
          return;
        }
        const data = await res.json();
        if (!res.ok || !data.seller) {
          throw new Error(data.error || "Failed to load seller profile.");
        }
        setSeller(data.seller);
        setProducts(Array.isArray(data.products) ? data.products : []);
        setServices(Array.isArray(data.services) ? data.services : []);
        setPlans(Array.isArray(data.installmentPlans) ? data.installmentPlans : []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load seller details.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [sellerId]);

  const initials = (seller?.storeName || "S")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");

  return (
    <div className="mp-page">
      <PublicMarketplaceHeader />

      {isLoading ? (
        <main className="mp-main">
          <div className="mp-container">
            <div className="mp-state-card" role="status">
              <div className="mp-state-icon">
                <Loader2 size={26} className="animate-spin" aria-hidden="true" />
              </div>
              <h2>Loading Seller Profile…</h2>
              <p>Fetching seller offerings from SolarScope.</p>
            </div>
          </div>
        </main>
      ) : notFound ? (
        <main className="mp-main">
          <div className="mp-container">
            <div className="mp-state-card">
              <div className="mp-state-icon mp-state-icon--error">
                <AlertCircle size={26} aria-hidden="true" />
              </div>
              <h2>Seller Not Found</h2>
              <p>This seller profile is unavailable or no longer active.</p>
              <Link href="/compare-sellers" className="mp-btn-primary">
                Back to Compare Sellers
              </Link>
            </div>
          </div>
        </main>
      ) : error || !seller ? (
        <main className="mp-main">
          <div className="mp-container">
            <div className="mp-state-card" role="alert">
              <div className="mp-state-icon mp-state-icon--error">
                <AlertCircle size={26} aria-hidden="true" />
              </div>
              <h2>Error Loading Seller</h2>
              <p>{error || "Could not load seller profile right now."}</p>
              <Link href="/compare-sellers" className="mp-btn-outline">
                Return to Compare Sellers
              </Link>
            </div>
          </div>
        </main>
      ) : (
        <>
          <section className="m3-seller-hero">
            <div className="mp-container">
              <Link
                href="/compare-sellers"
                className="mp-breadcrumb"
                style={{ color: "#ffb800", marginBottom: "18px" }}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>Back to Compare Sellers</span>
              </Link>

              <div className="m3-seller-hero-card">
                <div className="m3-seller-hero-left">
                  <span className="m3-seller-hero-avatar" aria-hidden="true">
                    {initials}
                  </span>
                  <div>
                    <span className="mp-eyebrow">Seller Storefront</span>
                    <h1 className="mp-title" style={{ marginBottom: "4px" }}>
                      {seller.storeName}
                    </h1>
                    {seller.name !== seller.storeName && (
                      <div style={{ fontSize: "0.95rem", color: "rgba(255,255,255,0.8)" }}>
                        <Store size={14} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
                        {seller.name}
                      </div>
                    )}
                    <div className="m3-seller-hero-meta">
                      {seller.city && (
                        <span>
                          <MapPin size={14} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "4px" }} />
                          {seller.city}
                        </span>
                      )}
                      {seller.email && (
                        <span>
                          <Mail size={14} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "4px" }} />
                          {seller.email}
                        </span>
                      )}
                      {seller.phone && (
                        <span>
                          <Phone size={14} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "4px" }} />
                          {seller.phone}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mp-hero-links">
                  <Link href="/marketplace" className="mp-hero-link-btn mp-hero-link-btn--secondary">
                    Explore Marketplace
                  </Link>
                </div>
              </div>
            </div>
          </section>

          <main className="mp-main">
            <div className="mp-container">
              <h2 className="m3-section-heading" style={{ marginTop: 0 }}>
                Products ({products.length})
              </h2>
              {products.length === 0 ? (
                <div className="mp-state-card" style={{ padding: "32px 20px" }}>
                  <p style={{ marginBottom: 0 }}>No active products published by this seller yet.</p>
                </div>
              ) : (
                <div className="mp-grid">
                  {products.map((item) => (
                    <MarketplaceCard key={item.id} item={item} />
                  ))}
                </div>
              )}

              <h2 className="m3-section-heading">Services ({services.length})</h2>
              {services.length === 0 ? (
                <div className="mp-state-card" style={{ padding: "32px 20px" }}>
                  <p style={{ marginBottom: 0 }}>No active services published by this seller yet.</p>
                </div>
              ) : (
                <div className="mp-grid">
                  {services.map((item) => (
                    <MarketplaceCard key={item.id} item={item} />
                  ))}
                </div>
              )}

              {plans.length > 0 && (
                <>
                  <h2 className="m3-section-heading">
                    Solar System Financing Plans ({plans.length})
                  </h2>
                  <div className="m3-plans-grid">
                    {plans.map((plan) => {
                      const cost = plan.estimatedSystemCost || plan.totalProductPrice;
                      const requestHref = `/financing/request?sellerId=${encodeURIComponent(seller.id)}&planId=${encodeURIComponent(plan.id)}${plan.systemCapacityKw > 0 ? `&capacity=${encodeURIComponent(String(plan.systemCapacityKw))}` : ""}&cost=${encodeURIComponent(String(cost))}`;

                      return (
                        <article key={plan.id} className="m3-plan-card">
                          <div className="m3-plan-body">
                            <div className="mp-card-category">
                              {plan.systemCapacityKw > 0
                                ? `${plan.systemCapacityKw} kW Solar System`
                                : "Solar System Financing"}
                            </div>
                            <h3 className="m3-plan-title">{plan.planTitle}</h3>
                            <div className="m3-plan-product">
                              Est. Total Cost: {formatMarketplacePrice(cost)}
                            </div>
                            <div className="m3-monthly-highlight">
                              <span className="m3-monthly-amount">
                                {formatMarketplacePrice(plan.monthlyInstallment)}
                              </span>
                              <span className="m3-monthly-label">/ month × {plan.durationMonths}</span>
                            </div>
                            <div className="m3-breakdown-list">
                              <div className="m3-breakdown-item">
                                <div className="m3-breakdown-label">Down Payment</div>
                                <div className="m3-breakdown-val">{formatMarketplacePrice(plan.downPayment)}</div>
                              </div>
                              <div className="m3-breakdown-item">
                                <div className="m3-breakdown-label">Balance</div>
                                <div className="m3-breakdown-val">{formatMarketplacePrice(plan.financedAmount)}</div>
                              </div>
                              <div className="m3-breakdown-item">
                                <div className="m3-breakdown-label">Markup Rate</div>
                                <div className="m3-breakdown-val">
                                  {plan.annualInterestRate > 0 ? `${plan.annualInterestRate}% / yr` : "0%"}
                                </div>
                              </div>
                              <div className="m3-breakdown-item">
                                <div className="m3-breakdown-label">Total Payable</div>
                                <div className="m3-breakdown-val">{formatMarketplacePrice(plan.totalCostWithDownPayment)}</div>
                              </div>
                            </div>
                            {plan.description && (
                              <p className="m3-plan-note">{plan.description}</p>
                            )}
                            <Link href={requestHref} className="mp-btn-gold">
                              <Calendar size={15} aria-hidden="true" />
                              <span>Request Financing</span>
                            </Link>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </main>
        </>
      )}
    </div>
  );
}
