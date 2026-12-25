"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, ShoppingBag, Loader2, AlertCircle, Check, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/workflows.css";

type SellerOrder = {
  id: number;
  product_id: number;
  productTitle?: string;
  buyerName?: string;
  buyerEmail?: string;
  quantity: number;
  unit_price: string | number;
  total_price: string | number;
  delivery_address: string;
  contact_phone: string;
  notes?: string | null;
  status: string;
  created_at: string;
};

export default function SellerOrdersPage() {
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const [orders, setOrders] = useState<SellerOrder[]>([]);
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

  const loadOrders = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketplace/orders", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load product orders.");
      setOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load orders.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === "SELLER") loadOrders();
  }, [loadOrders, user?.role]);

  async function updateOrderStatus(orderId: number, status: string) {
    setUpdatingId(orderId);
    setError("");
    setActionMsg("");
    try {
      const res = await fetch("/api/marketplace/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update order status.");
      setActionMsg(`Order #${orderId} updated to ${status}.`);
      await loadOrders();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Status update failed.");
    } finally {
      setUpdatingId(null);
    }
  }

  const filtered = useMemo(
    () =>
      statusFilter === "ALL"
        ? orders
        : orders.filter((o) => String(o.status).toUpperCase() === statusFilter),
    [orders, statusFilter]
  );

  if (authLoading || user?.role !== "SELLER") return null;

  return (
    <div className="wf-page">
      <section className="wf-hero">
        <div>
          <h1>Product Orders</h1>
          <p>Review incoming buyer orders, accept or reject requests, and progress fulfillment.</p>
        </div>
        <button type="button" className="mp-btn-outline" onClick={loadOrders}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </section>

      {actionMsg && <div className="mp-alert mp-alert--success" role="status">{actionMsg}</div>}
      {error && <div className="mp-alert mp-alert--error" role="alert">{error}</div>}

      <div className="wf-filter-bar" role="tablist">
        {["ALL", "PENDING", "CONFIRMED", "PROCESSING", "COMPLETED", "REJECTED"].map((st) => (
          <button
            key={st}
            type="button"
            className={`wf-filter-pill${statusFilter === st ? " is-active" : ""}`}
            onClick={() => setStatusFilter(st)}
          >
            {st === "ALL" ? `All (${orders.length})` : st.replace(/_/g, " ")}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="mp-state-card" role="status">
          <Loader2 size={26} className="animate-spin" aria-hidden="true" />
          <p style={{ marginTop: "8px", marginBottom: 0 }}>Loading incoming product orders…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mp-state-card">
          <ShoppingBag size={28} aria-hidden="true" style={{ color: "#64748b", marginBottom: "10px" }} />
          <h2>No Product Orders Found</h2>
          <p>Incoming orders for your products will appear here automatically.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {filtered.map((order) => {
            const st = String(order.status || "PENDING").toUpperCase();
            const busy = updatingId === order.id;

            return (
              <article key={order.id} className="wf-record-card">
                <div className="wf-record-top">
                  <div>
                    <strong style={{ fontSize: "1.05rem", color: "#0f2c59" }}>
                      Order #{order.id} — {order.productTitle || `Product #${order.product_id}`}
                    </strong>
                    <div style={{ fontSize: "0.84rem", color: "#64748b", marginTop: "3px" }}>
                      Buyer: {order.buyerName || "Buyer"} ({order.buyerEmail || "—"}) ·{" "}
                      {new Date(order.created_at).toLocaleString()}
                    </div>
                  </div>
                  <span className={`wf-status wf-status--${st.toLowerCase()}`}>
                    {st.replace(/_/g, " ")}
                  </span>
                </div>

                <div className="wf-meta-grid">
                  <div className="wf-meta-item">
                    <small>Quantity</small>
                    <strong>{order.quantity}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Total Amount</small>
                    <strong>{formatMarketplacePrice(order.total_price)}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Contact Phone</small>
                    <strong>{order.contact_phone}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Delivery Address</small>
                    <strong>{order.delivery_address}</strong>
                  </div>
                </div>

                {order.notes && (
                  <p style={{ margin: 0, fontSize: "0.86rem", color: "#475569" }}>
                    <strong>Buyer Notes:</strong> {order.notes}
                  </p>
                )}

                <div className="wf-actions-row">
                  {st === "PENDING" && (
                    <>
                      <button
                        type="button"
                        className="wf-btn-success"
                        disabled={busy}
                        onClick={() => updateOrderStatus(order.id, "CONFIRMED")}
                      >
                        <Check size={14} aria-hidden="true" />
                        <span>Accept (Confirm)</span>
                      </button>
                      <button
                        type="button"
                        className="wf-btn-danger"
                        disabled={busy}
                        onClick={() => updateOrderStatus(order.id, "REJECTED")}
                      >
                        <X size={14} aria-hidden="true" />
                        <span>Reject Order</span>
                      </button>
                    </>
                  )}
                  {st === "CONFIRMED" && (
                    <button
                      type="button"
                      className="mp-btn-primary"
                      style={{ flex: "0 0 auto" }}
                      disabled={busy}
                      onClick={() => updateOrderStatus(order.id, "PROCESSING")}
                    >
                      Mark Processing
                    </button>
                  )}
                  {st === "PROCESSING" && (
                    <button
                      type="button"
                      className="wf-btn-success"
                      disabled={busy}
                      onClick={() => updateOrderStatus(order.id, "COMPLETED")}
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

      {!error && !isLoading && orders.length > 0 && (
        <div style={{ fontSize: "0.82rem", color: "#64748b", display: "flex", alignItems: "center", gap: "6px" }}>
          <AlertCircle size={14} aria-hidden="true" />
          <span>Workflow: Pending → Confirmed → Processing → Completed (Reject restores product stock).</span>
        </div>
      )}
    </div>
  );
}
