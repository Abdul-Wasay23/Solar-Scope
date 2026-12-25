"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  Wallet,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/workflows.css";

type FinancingRequestRow = {
  id: number;
  seller_id: number;
  sellerName?: string | null;
  sellerCompany?: string | null;
  sourcePlanTitle?: string | null;
  project_id: string | null;
  project_name: string | null;
  system_capacity_kw: string;
  estimated_system_cost: string;
  preferred_down_payment: string | null;
  preferred_down_payment_percentage?: number | null;
  preferred_duration_months: number | null;
  request_installation?: boolean | null;
  financing_mode?: string | null;
  selected_products?: {
    productId: string;
    title: string;
    brand?: string | null;
    unitPrice: number;
    quantity: number;
    subtotal: number;
  }[] | null;
  estimated_monthly_installment?: string | number | null;
  estimated_remaining_balance?: string | number | null;
  estimated_interest_rate?: string | number | null;
  contact_phone: string | null;
  notes: string | null;
  status: string;
  offer_total_cost: string | null;
  offer_down_payment: string | null;
  offer_financed_amount: string | null;
  offer_duration_months: number | null;
  offer_interest_rate: string | null;
  offer_monthly_installment: string | null;
  offer_total_payable: string | null;
  offer_notes: string | null;
  created_at: string;
  offer_sent_at: string | null;
};

const FILTERS = ["ALL", "PENDING", "OFFER_SENT", "ACCEPTED", "REJECTED", "DECLINED"] as const;

export default function BuyerFinancingPage() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const router = useRouter();

  const [requests, setRequests] = useState<FinancingRequestRow[]>([]);
  const [filter, setFilter] = useState<string>("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [actingId, setActingId] = useState<number | null>(null);

  useEffect(() => {
    if (!isAuthLoading && user && user.role !== "BUYER" && user.role !== "ADMIN") {
      router.replace("/seller/installments");
    }
  }, [isAuthLoading, router, user]);

  const loadRequests = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketplace/financing-requests", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to load financing requests.");
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load financing requests.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === "BUYER" || user?.role === "ADMIN") {
      loadRequests();
    }
  }, [loadRequests, user?.role]);

  const filteredRequests = useMemo(() => {
    if (filter === "ALL") return requests;
    return requests.filter((r) => String(r.status || "").toUpperCase() === filter);
  }, [filter, requests]);

  async function respondToOffer(requestId: number, action: "ACCEPT" | "REJECT") {
    const label = action === "ACCEPT" ? "accept" : "reject";
    if (!window.confirm(`Are you sure you want to ${label} this financing offer?`)) return;

    setActingId(requestId);
    setError("");
    setActionMessage("");
    try {
      const res = await fetch(`/api/marketplace/financing-requests/${requestId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${label} offer.`);
      setActionMessage(`Financing offer ${action === "ACCEPT" ? "accepted" : "rejected"}.`);
      await loadRequests();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Could not ${label} offer.`);
    } finally {
      setActingId(null);
    }
  }

  return (
    <div className="wf-page">
      <section className="wf-hero">
        <div>
          <h1>My Financing</h1>
          <p>
            Track your solar system financing requests and accept or reject customized offers from sellers. No online payment is collected on SolarScope.
          </p>
        </div>
        <div className="wf-actions-row">
          <Link href="/financing/request" className="mp-btn-gold">
            <Plus size={15} aria-hidden="true" />
            <span>Request Financing</span>
          </Link>
          <button type="button" className="mp-hero-link-btn mp-hero-link-btn--secondary" onClick={loadRequests}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      <div className="wf-filter-bar" role="tablist" aria-label="Filter financing requests by status">
        {FILTERS.map((statusKey) => (
          <button
            key={statusKey}
            type="button"
            role="tab"
            aria-selected={filter === statusKey}
            className={`wf-filter-pill ${filter === statusKey ? "is-active" : ""}`}
            onClick={() => setFilter(statusKey)}
          >
            {statusKey === "ALL" ? `All (${requests.length})` : statusKey.replace(/_/g, " ")}
          </button>
        ))}
      </div>

      {actionMessage && (
        <div className="mp-alert mp-alert--success" role="status">
          <CheckCircle2 size={15} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
          {actionMessage}
        </div>
      )}

      {error && (
        <div className="mp-alert mp-alert--error" role="alert">
          <AlertCircle size={15} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="wf-card" style={{ textAlign: "center", padding: "48px 20px" }}>
          <Loader2 size={26} className="animate-spin" aria-hidden="true" />
          <p style={{ marginTop: "10px", marginBottom: 0 }}>Loading your financing requests…</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="wf-card" style={{ textAlign: "center", padding: "48px 20px" }}>
          <Wallet size={30} aria-hidden="true" style={{ color: "#64748b", marginBottom: "10px" }} />
          <h2 style={{ margin: "0 0 6px", color: "#0f2c59" }}>
            {filter === "ALL" ? "No Financing Requests Yet" : `No ${filter.replace(/_/g, " ")} Requests`}
          </h2>
          <p style={{ color: "#64748b", marginBottom: "18px" }}>
            Request financing directly from one of your Solar CAD projects or explore predefined seller plans.
          </p>
          <div className="wf-actions-row" style={{ justifyContent: "center" }}>
            <Link href="/financing/request" className="mp-btn-gold">
              Request Custom Financing
            </Link>
            <Link href="/installment-plans" className="mp-btn-outline">
              Browse Seller Plans
            </Link>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {filteredRequests.map((req) => {
            const statusKey = String(req.status || "PENDING").toUpperCase();
            const hasOffer = statusKey === "OFFER_SENT" || (req.offer_monthly_installment !== null && req.offer_monthly_installment !== undefined);
            const sellerDisplay = req.sellerCompany || req.sellerName || "SolarScope Seller";

            return (
              <article key={req.id} className="wf-record-card">
                <div className="wf-record-top">
                  <div>
                    <h2 style={{ margin: 0, fontSize: "1.1rem", color: "#0f2c59" }}>
                      {req.project_name || `${Number(req.system_capacity_kw)} kW Solar System Financing`}
                    </h2>
                    <div style={{ fontSize: "0.85rem", color: "#64748b", marginTop: "3px" }}>
                      Seller: <strong>{sellerDisplay}</strong>
                      {req.sourcePlanTitle ? ` · Plan: ${req.sourcePlanTitle}` : ""}
                      {" · "}Requested {new Date(req.created_at).toLocaleDateString()}
                    </div>
                  </div>
                  <span className={`wf-status wf-status--${statusKey.toLowerCase()}`}>
                    {statusKey.replace(/_/g, " ")}
                  </span>
                </div>

                <div className="wf-meta-grid">
                  <div className="wf-meta-item">
                    <small>System Capacity</small>
                    <strong>{Number(req.system_capacity_kw)} kW</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Estimated Cost</small>
                    <strong>{formatMarketplacePrice(req.estimated_system_cost)}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Preferred Down Payment</small>
                    <strong>
                      {req.preferred_down_payment !== null
                        ? req.preferred_down_payment_percentage
                          ? `${req.preferred_down_payment_percentage}% (${formatMarketplacePrice(req.preferred_down_payment)})`
                          : formatMarketplacePrice(req.preferred_down_payment)
                        : req.preferred_down_payment_percentage
                          ? `${req.preferred_down_payment_percentage}%`
                          : "Not specified"}
                    </strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Installation Requested</small>
                    <strong>{req.request_installation ? "Yes" : "No"}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Preferred Duration</small>
                    <strong>
                      {req.preferred_duration_months
                        ? `${req.preferred_duration_months} months`
                        : "Not specified"}
                    </strong>
                  </div>
                  {req.estimated_monthly_installment !== null && req.estimated_monthly_installment !== undefined && (
                    <div className="wf-meta-item">
                      <small>Est. Monthly Installment</small>
                      <strong>{formatMarketplacePrice(req.estimated_monthly_installment)}</strong>
                    </div>
                  )}
                  {req.estimated_remaining_balance !== null && req.estimated_remaining_balance !== undefined && (
                    <div className="wf-meta-item">
                      <small>Remaining Balance</small>
                      <strong>{formatMarketplacePrice(req.estimated_remaining_balance)}</strong>
                    </div>
                  )}
                </div>

                {Array.isArray(req.selected_products) && req.selected_products.length > 0 && (
                  <div
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: "10px",
                      padding: "10px 14px",
                      fontSize: "0.84rem",
                      color: "#334155",
                    }}
                  >
                    <strong style={{ color: "#0f2c59", display: "block", marginBottom: "4px" }}>
                      Selected Solar Products
                    </strong>
                    <ul style={{ margin: 0, paddingLeft: "18px" }}>
                      {req.selected_products.map((item) => (
                        <li key={item.productId}>
                          {item.title} × {item.quantity} ({formatMarketplacePrice(item.subtotal)})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {hasOffer && (
                  <div
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #cbd5e1",
                      borderRadius: "10px",
                      padding: "14px",
                    }}
                  >
                    <strong style={{ color: "#0f2c59", fontSize: "0.92rem", display: "block", marginBottom: "8px" }}>
                      Seller Financing Offer
                    </strong>
                    <div className="wf-meta-grid">
                      <div className="wf-meta-item">
                        <small>Total System Cost</small>
                        <strong>{formatMarketplacePrice(req.offer_total_cost || 0)}</strong>
                      </div>
                      <div className="wf-meta-item">
                        <small>Down Payment</small>
                        <strong>{formatMarketplacePrice(req.offer_down_payment || 0)}</strong>
                      </div>
                      <div className="wf-meta-item">
                        <small>Financed Balance</small>
                        <strong>{formatMarketplacePrice(req.offer_financed_amount || 0)}</strong>
                      </div>
                      <div className="wf-meta-item">
                        <small>Duration &amp; Markup</small>
                        <strong>
                          {req.offer_duration_months} mo · {Number(req.offer_interest_rate || 0)}% / yr
                        </strong>
                      </div>
                      <div className="wf-meta-item">
                        <small>Monthly Installment</small>
                        <strong>{formatMarketplacePrice(req.offer_monthly_installment || 0)}</strong>
                      </div>
                      <div className="wf-meta-item">
                        <small>Total Payable</small>
                        <strong>{formatMarketplacePrice(req.offer_total_payable || 0)}</strong>
                      </div>
                    </div>
                    {req.offer_notes && (
                      <p style={{ margin: "10px 0 0", fontSize: "0.86rem", color: "#475569" }}>
                        <strong>Seller Notes:</strong> {req.offer_notes}
                      </p>
                    )}
                  </div>
                )}

                {statusKey === "OFFER_SENT" && (
                  <div className="wf-actions-row">
                    <button
                      type="button"
                      className="wf-btn-success"
                      disabled={actingId === req.id}
                      onClick={() => respondToOffer(req.id, "ACCEPT")}
                    >
                      <CheckCircle2 size={15} aria-hidden="true" />
                      <span>Accept Offer</span>
                    </button>
                    <button
                      type="button"
                      className="wf-btn-danger"
                      disabled={actingId === req.id}
                      onClick={() => respondToOffer(req.id, "REJECT")}
                    >
                      <XCircle size={15} aria-hidden="true" />
                      <span>Reject Offer</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
