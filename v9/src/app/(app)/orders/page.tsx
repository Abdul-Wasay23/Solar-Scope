"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/module3.css";
import "@/app/marketplace/workflows.css";

type BuyerOrder = {
  id: number;
  buyer_id?: number;
  seller_id?: number;
  product_id: number;
  productTitle?: string;
  productCategory?: string;
  buyerName?: string;
  buyerEmail?: string;
  sellerName?: string;
  sellerCompany?: string;
  quantity: number;
  unit_price: string | number;
  total_price: string | number;
  delivery_address: string;
  contact_phone: string;
  notes?: string | null;
  status: string;
  installmentPlanTitle?: string | null;
  installment_monthly_amount?: string | number | null;
  installment_duration_months?: number | null;
  installment_down_payment?: string | number | null;
  created_at: string;
  updated_at: string;
};

type MarketplaceProductOption = {
  id: string;
  title: string;
  price: string;
  stock?: number;
  category?: string;
  sellerName?: string;
  sellerCompany?: string;
};

const ORDER_STATUS_FILTERS = [
  "ALL",
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
];

const SELLER_NEXT_STATUSES: Record<string, string[]> = {
  PENDING: ["CONFIRMED", "REJECTED"],
  CONFIRMED: ["PROCESSING"],
  PROCESSING: ["COMPLETED"],
};

export default function BuyerOrdersPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [products, setProducts] = useState<MarketplaceProductOption[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [viewingOrder, setViewingOrder] = useState<BuyerOrder | null>(null);
  const [editingOrder, setEditingOrder] = useState<BuyerOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<BuyerOrder | null>(null);
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Create form state
  const [createProductId, setCreateProductId] = useState("");
  const [createQty, setCreateQty] = useState("1");
  const [createAddress, setCreateAddress] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createNotes, setCreateNotes] = useState("");

  // Edit form state
  const [editQty, setEditQty] = useState("1");
  const [editAddress, setEditAddress] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editStatus, setEditStatus] = useState("");

  const isBuyer = user?.role === "BUYER";
  const isSeller = user?.role === "SELLER";
  const isAdmin = user?.role === "ADMIN";

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const loadOrders = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketplace/orders", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load your orders.");
      setOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load orders.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    try {
      const res = await fetch("/api/marketplace?kind=PRODUCT&public=true", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && Array.isArray(data.listings)) {
        setProducts(data.listings);
      }
    } catch {
      // Non-fatal: create modal will show empty state
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const openCreateModal = () => {
    setModalError("");
    setCreateQty("1");
    setCreateAddress("");
    setCreatePhone(user?.phone || "");
    setCreateNotes("");
    loadProducts();
    setShowCreateModal(true);
  };

  const openViewModal = async (order: BuyerOrder) => {
    setViewingOrder(order);
    try {
      const res = await fetch(`/api/marketplace/orders/${order.id}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.order) {
        setViewingOrder(data.order);
      }
    } catch {
      // Keep row snapshot if refresh fails
    }
  };

  const openEditModal = (order: BuyerOrder) => {
    setModalError("");
    setEditingOrder(order);
    setEditQty(String(order.quantity));
    setEditAddress(order.delivery_address || "");
    setEditPhone(order.contact_phone || "");
    setEditNotes(order.notes || "");
    setEditStatus(String(order.status || "PENDING").toUpperCase());
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError("");

    if (!createProductId) {
      setModalError("Please select a product to order.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/marketplace/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: createProductId,
          quantity: Number(createQty),
          deliveryAddress: createAddress.trim(),
          contactPhone: createPhone.trim(),
          notes: createNotes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create order.");
      setShowCreateModal(false);
      showToast("Order created successfully.");
      await loadOrders();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Could not create order.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingOrder || submitting) return;
    setModalError("");
    setSubmitting(true);

    try {
      const payload = isSeller
        ? { status: editStatus }
        : {
            quantity: Number(editQty),
            deliveryAddress: editAddress.trim(),
            contactPhone: editPhone.trim(),
            notes: editNotes.trim(),
            ...(isAdmin ? { status: editStatus } : {}),
          };

      const res = await fetch(`/api/marketplace/orders/${editingOrder.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update order.");
      setEditingOrder(null);
      showToast("Order updated successfully.");
      await loadOrders();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Could not update order.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingOrder || submitting) return;
    setModalError("");
    setSubmitting(true);
    try {
      const res = await fetch(`/api/marketplace/orders/${deletingOrder.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete order.");
      setDeletingOrder(null);
      showToast(`Order #${deletingOrder.id} deleted successfully.`);
      await loadOrders();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Could not delete order.");
    } finally {
      setSubmitting(false);
    }
  };

  const filteredOrders = useMemo(
    () =>
      statusFilter === "ALL"
        ? orders
        : orders.filter((o) => String(o.status).toUpperCase() === statusFilter),
    [orders, statusFilter]
  );

  const selectedCreateProduct = products.find((p) => p.id === createProductId) || null;
  const estimatedCreateTotal = selectedCreateProduct
    ? (parseFloat(String(selectedCreateProduct.price).replace(/[^0-9.]/g, "")) || 0) *
      (Number(createQty) || 0)
    : 0;

  return (
    <div className="wf-page">
      <section className="wf-hero">
        <div>
          <h1>{isSeller ? "Incoming Orders" : isAdmin ? "Manage All Orders" : "My Orders"}</h1>
          <p>
            {isSeller
              ? "Review customer product orders and update fulfillment statuses."
              : "Create, inspect, edit, or delete your solar product orders in real time."}
          </p>
        </div>
        <div className="wf-actions-row">
          <button type="button" className="mp-btn-outline" onClick={loadOrders}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {isBuyer && (
            <button type="button" className="mp-btn-gold" onClick={openCreateModal}>
              <Plus size={15} aria-hidden="true" />
              <span>New Order</span>
            </button>
          )}
          <Link href="/marketplace" className="mp-btn-outline">
            Browse Marketplace
          </Link>
        </div>
      </section>

      {toast && (
        <div className="mp-alert mp-alert--success" role="status">
          <CheckCircle2 size={15} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
          {toast}
        </div>
      )}

      <div className="wf-filter-bar" role="tablist" aria-label="Filter orders by status">
        {ORDER_STATUS_FILTERS.map((st) => (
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
          <p style={{ marginTop: "8px", marginBottom: 0 }}>Loading your orders…</p>
        </div>
      ) : error ? (
        <div className="mp-state-card" role="alert">
          <AlertCircle size={26} aria-hidden="true" style={{ color: "#b91c1c" }} />
          <p>{error}</p>
          <button type="button" className="mp-btn-primary" onClick={loadOrders}>
            Try Again
          </button>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="mp-state-card">
          <ShoppingBag size={28} aria-hidden="true" style={{ color: "#64748b", marginBottom: "10px" }} />
          <h2>No Orders Found</h2>
          <p>
            {orders.length === 0
              ? isBuyer
                ? "You haven't placed any product orders yet. Click 'New Order' to place your first order."
                : "No orders available for your account yet."
              : "No orders match the selected status filter."}
          </p>
          {isBuyer ? (
            <button type="button" className="mp-btn-gold" onClick={openCreateModal}>
              <Plus size={15} aria-hidden="true" />
              <span>Create First Order</span>
            </button>
          ) : (
            <Link href="/marketplace" className="mp-btn-primary">
              Explore Products
            </Link>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {filteredOrders.map((order) => {
            const st = String(order.status || "PENDING").toUpperCase();
            const canEdit =
              isAdmin ||
              (isBuyer && st === "PENDING") ||
              (isSeller && (SELLER_NEXT_STATUSES[st]?.length ?? 0) > 0);
            const canDelete =
              isAdmin ||
              (isBuyer && ["PENDING", "REJECTED", "CANCELLED"].includes(st));

            return (
              <article key={order.id} className="wf-record-card">
                <div className="wf-record-top">
                  <div>
                    <strong style={{ fontSize: "1.05rem", color: "#0f2c59" }}>
                      Order #{order.id} — {order.productTitle || `Product #${order.product_id}`}
                    </strong>
                    <div style={{ fontSize: "0.84rem", color: "#64748b", marginTop: "3px" }}>
                      {isSeller ? (
                        <>Buyer: {order.buyerName || order.buyerEmail || "Buyer"}</>
                      ) : (
                        <>Seller: {order.sellerCompany || order.sellerName || "SolarScope Seller"}</>
                      )}
                      {" · "}Placed {new Date(order.created_at).toLocaleString()}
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
                    <small>Unit Price</small>
                    <strong>{formatMarketplacePrice(order.unit_price)}</strong>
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
                    <strong>Notes:</strong> {order.notes}
                  </p>
                )}

                <div className="wf-actions-row">
                  <button
                    type="button"
                    className="wf-icon-btn"
                    onClick={() => openViewModal(order)}
                  >
                    <Eye size={14} aria-hidden="true" />
                    <span>View Details</span>
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      className="wf-icon-btn"
                      onClick={() => openEditModal(order)}
                    >
                      <Edit3 size={14} aria-hidden="true" />
                      <span>{isSeller ? "Update Status" : "Edit"}</span>
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      className="wf-icon-btn wf-icon-btn--danger"
                      onClick={() => {
                        setModalError("");
                        setDeletingOrder(order);
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* CREATE ORDER MODAL */}
      {showCreateModal && (
        <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="create-order-title">
          <div className="wf-modal">
            <div className="wf-modal-head">
              <h2 id="create-order-title">Create New Order</h2>
              <button
                type="button"
                className="wf-modal-close"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreateSubmit}>
              <div className="wf-modal-body si-form">
                {modalError && (
                  <div className="mp-alert mp-alert--error" role="alert">
                    {modalError}
                  </div>
                )}

                <div className="si-field">
                  <label htmlFor="ord-product">Product</label>
                  <select
                    id="ord-product"
                    required
                    value={createProductId}
                    onChange={(e) => setCreateProductId(e.target.value)}
                  >
                    <option value="">Select a solar product…</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} — {formatMarketplacePrice(p.price)}
                        {typeof p.stock === "number" ? ` (${p.stock} in stock)` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="si-row-2">
                  <div className="si-field">
                    <label htmlFor="ord-qty">Quantity</label>
                    <input
                      id="ord-qty"
                      type="number"
                      min={1}
                      max={selectedCreateProduct?.stock ?? 9999}
                      step={1}
                      required
                      value={createQty}
                      onChange={(e) => setCreateQty(e.target.value)}
                    />
                  </div>
                  <div className="si-field">
                    <label htmlFor="ord-phone">Contact Phone</label>
                    <input
                      id="ord-phone"
                      type="tel"
                      required
                      placeholder="+92 300 1234567"
                      value={createPhone}
                      onChange={(e) => setCreatePhone(e.target.value)}
                    />
                  </div>
                </div>

                {selectedCreateProduct && (
                  <div className="wf-meta-item" style={{ background: "#eff6ff", borderColor: "#bfdbfe" }}>
                    <small>Estimated Total (computed by server on save)</small>
                    <strong>{formatMarketplacePrice(estimatedCreateTotal)}</strong>
                  </div>
                )}

                <div className="si-field">
                  <label htmlFor="ord-address">Delivery Address</label>
                  <textarea
                    id="ord-address"
                    rows={2}
                    required
                    minLength={10}
                    placeholder="Complete street address, block, city…"
                    value={createAddress}
                    onChange={(e) => setCreateAddress(e.target.value)}
                  />
                </div>

                <div className="si-field">
                  <label htmlFor="ord-notes">Notes (optional)</label>
                  <textarea
                    id="ord-notes"
                    rows={2}
                    placeholder="Delivery instructions or preferences…"
                    value={createNotes}
                    onChange={(e) => setCreateNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="wf-modal-foot">
                <button
                  type="button"
                  className="mp-btn-outline"
                  disabled={submitting}
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="mp-btn-gold" disabled={submitting}>
                  {submitting ? "Creating…" : "Place Order"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW ORDER DETAILS MODAL */}
      {viewingOrder && (
        <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="view-order-title">
          <div className="wf-modal">
            <div className="wf-modal-head">
              <h2 id="view-order-title">Order #{viewingOrder.id} Details</h2>
              <button
                type="button"
                className="wf-modal-close"
                onClick={() => setViewingOrder(null)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>
            <div className="wf-modal-body">
              <div className="wf-summary-row">
                <span>Product</span>
                <strong>{viewingOrder.productTitle || `Product #${viewingOrder.product_id}`}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Status</span>
                <span className={`wf-status wf-status--${String(viewingOrder.status).toLowerCase()}`}>
                  {String(viewingOrder.status).replace(/_/g, " ")}
                </span>
              </div>
              <div className="wf-summary-row">
                <span>Seller</span>
                <strong>{viewingOrder.sellerCompany || viewingOrder.sellerName || "SolarScope Seller"}</strong>
              </div>
              {viewingOrder.buyerName && (
                <div className="wf-summary-row">
                  <span>Buyer</span>
                  <strong>{viewingOrder.buyerName}</strong>
                </div>
              )}
              <div className="wf-summary-row">
                <span>Quantity</span>
                <strong>{viewingOrder.quantity}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Unit Price</span>
                <strong>{formatMarketplacePrice(viewingOrder.unit_price)}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Total Amount</span>
                <strong>{formatMarketplacePrice(viewingOrder.total_price)}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Contact Phone</span>
                <strong>{viewingOrder.contact_phone}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Delivery Address</span>
                <strong style={{ maxWidth: "60%", textAlign: "right" }}>{viewingOrder.delivery_address}</strong>
              </div>
              {viewingOrder.installmentPlanTitle && (
                <div className="wf-summary-row">
                  <span>Installment Plan</span>
                  <strong>
                    {viewingOrder.installmentPlanTitle} ({formatMarketplacePrice(viewingOrder.installment_monthly_amount || 0)}/mo)
                  </strong>
                </div>
              )}
              <div className="wf-summary-row">
                <span>Placed At</span>
                <strong>{new Date(viewingOrder.created_at).toLocaleString()}</strong>
              </div>
              <div className="wf-summary-row" style={{ borderBottom: "none" }}>
                <span>Last Updated</span>
                <strong>{new Date(viewingOrder.updated_at).toLocaleString()}</strong>
              </div>
              {viewingOrder.notes && (
                <div className="wf-meta-item">
                  <small>Notes</small>
                  <strong>{viewingOrder.notes}</strong>
                </div>
              )}
            </div>
            <div className="wf-modal-foot">
              <button type="button" className="mp-btn-outline" onClick={() => setViewingOrder(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT ORDER MODAL */}
      {editingOrder && (
        <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="edit-order-title">
          <div className="wf-modal">
            <div className="wf-modal-head">
              <h2 id="edit-order-title">
                {isSeller ? `Update Order #${editingOrder.id} Status` : `Edit Order #${editingOrder.id}`}
              </h2>
              <button
                type="button"
                className="wf-modal-close"
                onClick={() => setEditingOrder(null)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleEditSubmit}>
              <div className="wf-modal-body si-form">
                {modalError && (
                  <div className="mp-alert mp-alert--error" role="alert">
                    {modalError}
                  </div>
                )}

                {!isSeller && (
                  <>
                    <div className="si-row-2">
                      <div className="si-field">
                        <label htmlFor="edit-ord-qty">Quantity</label>
                        <input
                          id="edit-ord-qty"
                          type="number"
                          min={1}
                          step={1}
                          required
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                        />
                      </div>
                      <div className="si-field">
                        <label htmlFor="edit-ord-phone">Contact Phone</label>
                        <input
                          id="edit-ord-phone"
                          type="tel"
                          required
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="si-field">
                      <label htmlFor="edit-ord-address">Delivery Address</label>
                      <textarea
                        id="edit-ord-address"
                        rows={2}
                        required
                        minLength={10}
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                      />
                    </div>

                    <div className="si-field">
                      <label htmlFor="edit-ord-notes">Notes (optional)</label>
                      <textarea
                        id="edit-ord-notes"
                        rows={2}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                      />
                    </div>
                  </>
                )}

                {(isSeller || isAdmin) && (
                  <div className="si-field">
                    <label htmlFor="edit-ord-status">Order Status</label>
                    <select
                      id="edit-ord-status"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                    >
                      <option value={String(editingOrder.status).toUpperCase()}>
                        {String(editingOrder.status).replace(/_/g, " ")} (Current)
                      </option>
                      {(SELLER_NEXT_STATUSES[String(editingOrder.status).toUpperCase()] || []).map((st) => (
                        <option key={st} value={st}>
                          {st.replace(/_/g, " ")}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="wf-modal-foot">
                <button
                  type="button"
                  className="mp-btn-outline"
                  disabled={submitting}
                  onClick={() => setEditingOrder(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="mp-btn-gold" disabled={submitting}>
                  {submitting ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deletingOrder && (
        <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="delete-order-title">
          <div className="wf-modal" style={{ maxWidth: "460px" }}>
            <div className="wf-modal-head">
              <h2 id="delete-order-title">Delete Order #{deletingOrder.id}</h2>
              <button
                type="button"
                className="wf-modal-close"
                onClick={() => setDeletingOrder(null)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>
            <div className="wf-modal-body">
              {modalError && (
                <div className="mp-alert mp-alert--error" role="alert">
                  {modalError}
                </div>
              )}
              <p style={{ margin: 0, color: "#334155", lineHeight: 1.55 }}>
                Are you sure you want to permanently delete Order <strong>#{deletingOrder.id}</strong> for{" "}
                <strong>{deletingOrder.productTitle || `Product #${deletingOrder.product_id}`}</strong>?
                {String(deletingOrder.status).toUpperCase() === "PENDING" &&
                  " Reserved product stock will be restored automatically."}
              </p>
            </div>
            <div className="wf-modal-foot">
              <button
                type="button"
                className="mp-btn-outline"
                disabled={submitting}
                onClick={() => setDeletingOrder(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wf-btn-danger"
                disabled={submitting}
                onClick={handleConfirmDelete}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{submitting ? "Deleting…" : "Confirm Delete"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
