"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Wrench, Loader2, Check, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/workflows.css";

type SellerServiceRequest = {
  id: number;
  service_id: number;
  serviceTitle?: string;
  buyerName?: string;
  buyerEmail?: string;
  preferred_date?: string | null;
  site_address: string;
  contact_phone: string;
  notes?: string | null;
  quoted_fee?: string | null;
  status: string;
  created_at: string;
};

export default function SellerServiceRequestsPage() {
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const [requests, setRequests] = useState<SellerServiceRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionMsg, setActionMsg] = useState("");
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  useEffect(() => {
    if (!authLoading && user?.role !== "SELLER") {
      router.replace("/dashboard");
    }
  }, [authLoading, router, user?.role]);

  const loadRequests = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketplace/service-requests", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load service requests.");
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load service requests.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === "SELLER") loadRequests();
  }, [loadRequests, user?.role]);

  async function updateStatus(requestId: number, status: string) {
    setUpdatingId(requestId);
    setError("");
    setActionMsg("");
    try {
      const res = await fetch("/api/marketplace/service-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update request status.");
      setActionMsg(`Request #${requestId} updated to ${status.replace(/_/g, " ")}.`);
      await loadRequests();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Status update failed.");
    } finally {
      setUpdatingId(null);
    }
  }

  const filtered = useMemo(
    () =>
      statusFilter === "ALL"
        ? requests
        : requests.filter((r) => String(r.status).toUpperCase() === statusFilter),
    [requests, statusFilter]
  );

  if (authLoading || user?.role !== "SELLER") return null;

  return (
    <div className="wf-page">
      <section className="wf-hero">
        <div>
          <h1>Service Requests</h1>
          <p>Manage incoming solar service requests and update progress through completion.</p>
        </div>
        <button type="button" className="mp-btn-outline" onClick={loadRequests}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </section>

      {actionMsg && <div className="mp-alert mp-alert--success" role="status">{actionMsg}</div>}
      {error && <div className="mp-alert mp-alert--error" role="alert">{error}</div>}

      <div className="wf-filter-bar" role="tablist">
        {["ALL", "PENDING", "ACCEPTED", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "REJECTED"].map((st) => (
          <button
            key={st}
            type="button"
            className={`wf-filter-pill${statusFilter === st ? " is-active" : ""}`}
            onClick={() => setStatusFilter(st)}
          >
            {st === "ALL" ? `All (${requests.length})` : st.replace(/_/g, " ")}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="mp-state-card" role="status">
          <Loader2 size={26} className="animate-spin" aria-hidden="true" />
          <p style={{ marginTop: "8px", marginBottom: 0 }}>Loading service requests…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mp-state-card">
          <Wrench size={28} aria-hidden="true" style={{ color: "#64748b", marginBottom: "10px" }} />
          <h2>No Service Requests Found</h2>
          <p>Incoming requests for your solar services will appear here.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {filtered.map((req) => {
            const st = String(req.status || "PENDING").toUpperCase();
            const busy = updatingId === req.id;

            return (
              <article key={req.id} className="wf-record-card">
                <div className="wf-record-top">
                  <div>
                    <strong style={{ fontSize: "1.05rem", color: "#0f2c59" }}>
                      Request #{req.id} — {req.serviceTitle || `Service #${req.service_id}`}
                    </strong>
                    <div style={{ fontSize: "0.84rem", color: "#64748b", marginTop: "3px" }}>
                      Customer: {req.buyerName || "Customer"} ({req.buyerEmail || "—"}) ·{" "}
                      {new Date(req.created_at).toLocaleString()}
                    </div>
                  </div>
                  <span className={`wf-status wf-status--${st.toLowerCase()}`}>
                    {st.replace(/_/g, " ")}
                  </span>
                </div>

                <div className="wf-meta-grid">
                  <div className="wf-meta-item">
                    <small>Quoted Fee</small>
                    <strong>{req.quoted_fee ? formatMarketplacePrice(req.quoted_fee) : "On request"}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Preferred Date</small>
                    <strong>{req.preferred_date ? String(req.preferred_date).slice(0, 10) : "Flexible"}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Contact Phone</small>
                    <strong>{req.contact_phone}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Site Address</small>
                    <strong>{req.site_address}</strong>
                  </div>
                </div>

                {req.notes && (
                  <p style={{ margin: 0, fontSize: "0.86rem", color: "#475569" }}>
                    <strong>Customer Notes:</strong> {req.notes}
                  </p>
                )}

                <div className="wf-actions-row">
                  {st === "PENDING" && (
                    <>
                      <button
                        type="button"
                        className="wf-btn-success"
                        disabled={busy}
                        onClick={() => updateStatus(req.id, "ACCEPTED")}
                      >
                        <Check size={14} aria-hidden="true" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        className="wf-btn-danger"
                        disabled={busy}
                        onClick={() => updateStatus(req.id, "REJECTED")}
                      >
                        <X size={14} aria-hidden="true" />
                        <span>Reject</span>
                      </button>
                    </>
                  )}
                  {st === "ACCEPTED" && (
                    <button
                      type="button"
                      className="mp-btn-primary"
                      style={{ flex: "0 0 auto" }}
                      disabled={busy}
                      onClick={() => updateStatus(req.id, "SCHEDULED")}
                    >
                      Mark Scheduled
                    </button>
                  )}
                  {st === "SCHEDULED" && (
                    <button
                      type="button"
                      className="mp-btn-primary"
                      style={{ flex: "0 0 auto" }}
                      disabled={busy}
                      onClick={() => updateStatus(req.id, "IN_PROGRESS")}
                    >
                      Start Work (In Progress)
                    </button>
                  )}
                  {st === "IN_PROGRESS" && (
                    <button
                      type="button"
                      className="wf-btn-success"
                      disabled={busy}
                      onClick={() => updateStatus(req.id, "COMPLETED")}
                    >
                      <Check size={14} aria-hidden="true" />
                      <span>Mark Completed</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
