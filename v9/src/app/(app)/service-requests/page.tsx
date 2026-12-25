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
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/module3.css";
import "@/app/marketplace/workflows.css";

type BuyerServiceRequest = {
  id: number;
  buyer_id?: number;
  seller_id?: number;
  service_id: number;
  serviceTitle?: string;
  serviceCategory?: string;
  coverageArea?: string;
  buyerName?: string;
  buyerEmail?: string;
  sellerName?: string;
  sellerCompany?: string;
  preferred_date?: string | null;
  site_address: string;
  contact_phone: string;
  notes?: string | null;
  quoted_fee?: string | null;
  status: string;
  created_at: string;
  updated_at?: string;
};

type MarketplaceServiceOption = {
  id: string;
  title: string;
  price: string;
  category?: string;
  coverageArea?: string;
};

const SERVICE_STATUS_FILTERS = [
  "ALL",
  "PENDING",
  "ACCEPTED",
  "SCHEDULED",
  "IN_PROGRESS",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
];

const SELLER_SERVICE_NEXT_STATUSES: Record<string, string[]> = {
  PENDING: ["ACCEPTED", "REJECTED"],
  ACCEPTED: ["SCHEDULED"],
  SCHEDULED: ["IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETED"],
};

export default function BuyerServiceRequestsPage() {
  const { user } = useAuth();
  const [requests, setRequests] = useState<BuyerServiceRequest[]>([]);
  const [services, setServices] = useState<MarketplaceServiceOption[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [viewingReq, setViewingReq] = useState<BuyerServiceRequest | null>(null);
  const [editingReq, setEditingReq] = useState<BuyerServiceRequest | null>(null);
  const [deletingReq, setDeletingReq] = useState<BuyerServiceRequest | null>(null);
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Create form state
  const [createServiceId, setCreateServiceId] = useState("");
  const [createDate, setCreateDate] = useState("");
  const [createAddress, setCreateAddress] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createNotes, setCreateNotes] = useState("");

  // Edit form state
  const [editDate, setEditDate] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editStatus, setEditStatus] = useState("");
  const [editQuotedFee, setEditQuotedFee] = useState("");

  const isBuyer = user?.role === "BUYER";
  const isSeller = user?.role === "SELLER";
  const isAdmin = user?.role === "ADMIN";

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const loadRequests = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketplace/service-requests", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load your service requests.");
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load service requests.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadServices = useCallback(async () => {
    try {
      const res = await fetch("/api/marketplace?kind=SERVICE&public=true", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && Array.isArray(data.listings)) {
        setServices(data.listings);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const openCreateModal = () => {
    setModalError("");
    setCreateServiceId("");
    setCreateDate("");
    setCreateAddress("");
    setCreatePhone(user?.phone || "");
    setCreateNotes("");
    loadServices();
    setShowCreateModal(true);
  };

  const openViewModal = async (req: BuyerServiceRequest) => {
    setViewingReq(req);
    try {
      const res = await fetch(`/api/marketplace/service-requests/${req.id}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.request) {
        setViewingReq(data.request);
      }
    } catch {
      // Keep snapshot
    }
  };

  const openEditModal = (req: BuyerServiceRequest) => {
    setModalError("");
    setEditingReq(req);
    setEditDate(req.preferred_date ? String(req.preferred_date).slice(0, 10) : "");
    setEditAddress(req.site_address || "");
    setEditPhone(req.contact_phone || "");
    setEditNotes(req.notes || "");
    setEditStatus(String(req.status || "PENDING").toUpperCase());
    setEditQuotedFee(req.quoted_fee || "");
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError("");

    if (!createServiceId) {
      setModalError("Please select a service.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/marketplace/service-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: createServiceId,
          preferredDate: createDate || null,
          siteAddress: createAddress.trim(),
          contactPhone: createPhone.trim(),
          notes: createNotes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create service request.");
      setShowCreateModal(false);
      showToast("Service request created successfully.");
      await loadRequests();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Could not submit service request.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingReq || submitting) return;
    setModalError("");
    setSubmitting(true);

    try {
      const payload = isSeller
        ? {
            status: editStatus,
            quotedFee: editQuotedFee.trim() || null,
          }
        : {
            preferredDate: editDate || "",
            siteAddress: editAddress.trim(),
            contactPhone: editPhone.trim(),
            notes: editNotes.trim(),
            ...(isAdmin ? { status: editStatus, quotedFee: editQuotedFee.trim() || null } : {}),
          };

      const res = await fetch(`/api/marketplace/service-requests/${editingReq.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update service request.");
      setEditingReq(null);
      showToast("Service request updated successfully.");
      await loadRequests();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Could not update service request.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingReq || submitting) return;
    setModalError("");
    setSubmitting(true);
    try {
      const res = await fetch(`/api/marketplace/service-requests/${deletingReq.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete service request.");
      setDeletingReq(null);
      showToast(`Service request #${deletingReq.id} deleted successfully.`);
      await loadRequests();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Could not delete service request.");
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRequests = useMemo(
    () =>
      statusFilter === "ALL"
        ? requests
        : requests.filter((r) => String(r.status).toUpperCase() === statusFilter),
    [requests, statusFilter]
  );

  return (
    <div className="wf-page">
      <section className="wf-hero">
        <div>
          <h1>
            {isSeller
              ? "Incoming Service Requests"
              : isAdmin
                ? "Manage All Service Requests"
                : "My Service Requests"}
          </h1>
          <p>
            {isSeller
              ? "Review customer service inquiries, update quoted fees, and track job progress."
              : "Create, inspect, edit, or delete your solar service requests with live seller updates."}
          </p>
        </div>
        <div className="wf-actions-row">
          <button type="button" className="mp-btn-outline" onClick={loadRequests}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {isBuyer && (
            <button type="button" className="mp-btn-gold" onClick={openCreateModal}>
              <Plus size={15} aria-hidden="true" />
              <span>New Request</span>
            </button>
          )}
          <Link href="/marketplace?kind=SERVICE" className="mp-btn-outline">
            Browse Services
          </Link>
        </div>
      </section>

      {toast && (
        <div className="mp-alert mp-alert--success" role="status">
          <CheckCircle2 size={15} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
          {toast}
        </div>
      )}

      <div className="wf-filter-bar" role="tablist" aria-label="Filter service requests by status">
        {SERVICE_STATUS_FILTERS.map((st) => (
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
          <p style={{ marginTop: "8px", marginBottom: 0 }}>Loading your service requests…</p>
        </div>
      ) : error ? (
        <div className="mp-state-card" role="alert">
          <AlertCircle size={26} aria-hidden="true" style={{ color: "#b91c1c" }} />
          <p>{error}</p>
          <button type="button" className="mp-btn-primary" onClick={loadRequests}>
            Try Again
          </button>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="mp-state-card">
          <Wrench size={28} aria-hidden="true" style={{ color: "#64748b", marginBottom: "10px" }} />
          <h2>No Service Requests Found</h2>
          <p>
            {requests.length === 0
              ? isBuyer
                ? "You haven't submitted any solar service requests yet."
                : "No service requests available for your account yet."
              : "No service requests match the selected status filter."}
          </p>
          {isBuyer ? (
            <button type="button" className="mp-btn-gold" onClick={openCreateModal}>
              <Plus size={15} aria-hidden="true" />
              <span>Create First Request</span>
            </button>
          ) : (
            <Link href="/marketplace?kind=SERVICE" className="mp-btn-primary">
              Explore Services
            </Link>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {filteredRequests.map((req) => {
            const st = String(req.status || "PENDING").toUpperCase();
            const canEdit =
              isAdmin ||
              (isBuyer && st === "PENDING") ||
              (isSeller && ((SELLER_SERVICE_NEXT_STATUSES[st]?.length ?? 0) > 0 || st === "PENDING"));
            const canDelete =
              isAdmin || (isBuyer && ["PENDING", "REJECTED", "CANCELLED"].includes(st));

            return (
              <article key={req.id} className="wf-record-card">
                <div className="wf-record-top">
                  <div>
                    <strong style={{ fontSize: "1.05rem", color: "#0f2c59" }}>
                      Request #{req.id} — {req.serviceTitle || `Service #${req.service_id}`}
                    </strong>
                    <div style={{ fontSize: "0.84rem", color: "#64748b", marginTop: "3px" }}>
                      {isSeller ? (
                        <>Buyer: {req.buyerName || req.buyerEmail || "Buyer"}</>
                      ) : (
                        <>Seller: {req.sellerCompany || req.sellerName || "SolarScope Seller"}</>
                      )}
                      {" · "}Requested {new Date(req.created_at).toLocaleString()}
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
                    <strong>Notes:</strong> {req.notes}
                  </p>
                )}

                <div className="wf-actions-row">
                  <button
                    type="button"
                    className="wf-icon-btn"
                    onClick={() => openViewModal(req)}
                  >
                    <Eye size={14} aria-hidden="true" />
                    <span>View Details</span>
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      className="wf-icon-btn"
                      onClick={() => openEditModal(req)}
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
                        setDeletingReq(req);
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

      {/* CREATE SERVICE REQUEST MODAL */}
      {showCreateModal && (
        <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="create-sr-title">
          <div className="wf-modal">
            <div className="wf-modal-head">
              <h2 id="create-sr-title">Create Service Request</h2>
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
                  <label htmlFor="sr-service">Service</label>
                  <select
                    id="sr-service"
                    required
                    value={createServiceId}
                    onChange={(e) => setCreateServiceId(e.target.value)}
                  >
                    <option value="">Select a solar service…</option>
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} — {formatMarketplacePrice(s.price)}
                        {s.coverageArea ? ` (${s.coverageArea})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="si-row-2">
                  <div className="si-field">
                    <label htmlFor="sr-date">Preferred Date (optional)</label>
                    <input
                      id="sr-date"
                      type="date"
                      value={createDate}
                      onChange={(e) => setCreateDate(e.target.value)}
                    />
                  </div>
                  <div className="si-field">
                    <label htmlFor="sr-phone">Contact Phone</label>
                    <input
                      id="sr-phone"
                      type="tel"
                      required
                      placeholder="+92 300 1234567"
                      value={createPhone}
                      onChange={(e) => setCreatePhone(e.target.value)}
                    />
                  </div>
                </div>

                <div className="si-field">
                  <label htmlFor="sr-address">Site Address</label>
                  <textarea
                    id="sr-address"
                    rows={2}
                    required
                    minLength={10}
                    placeholder="Full installation or inspection site address…"
                    value={createAddress}
                    onChange={(e) => setCreateAddress(e.target.value)}
                  />
                </div>

                <div className="si-field">
                  <label htmlFor="sr-notes">Notes (optional)</label>
                  <textarea
                    id="sr-notes"
                    rows={2}
                    placeholder="Describe roof type, system size, or issue…"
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
                  {submitting ? "Submitting…" : "Submit Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW SERVICE REQUEST DETAILS MODAL */}
      {viewingReq && (
        <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="view-sr-title">
          <div className="wf-modal">
            <div className="wf-modal-head">
              <h2 id="view-sr-title">Service Request #{viewingReq.id}</h2>
              <button
                type="button"
                className="wf-modal-close"
                onClick={() => setViewingReq(null)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>
            <div className="wf-modal-body">
              <div className="wf-summary-row">
                <span>Service</span>
                <strong>{viewingReq.serviceTitle || `Service #${viewingReq.service_id}`}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Status</span>
                <span className={`wf-status wf-status--${String(viewingReq.status).toLowerCase()}`}>
                  {String(viewingReq.status).replace(/_/g, " ")}
                </span>
              </div>
              <div className="wf-summary-row">
                <span>Seller</span>
                <strong>{viewingReq.sellerCompany || viewingReq.sellerName || "SolarScope Seller"}</strong>
              </div>
              {viewingReq.buyerName && (
                <div className="wf-summary-row">
                  <span>Buyer</span>
                  <strong>{viewingReq.buyerName}</strong>
                </div>
              )}
              <div className="wf-summary-row">
                <span>Quoted Fee</span>
                <strong>{viewingReq.quoted_fee ? formatMarketplacePrice(viewingReq.quoted_fee) : "On request"}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Preferred Date</span>
                <strong>{viewingReq.preferred_date ? String(viewingReq.preferred_date).slice(0, 10) : "Flexible"}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Contact Phone</span>
                <strong>{viewingReq.contact_phone}</strong>
              </div>
              <div className="wf-summary-row">
                <span>Site Address</span>
                <strong style={{ maxWidth: "60%", textAlign: "right" }}>{viewingReq.site_address}</strong>
              </div>
              <div className="wf-summary-row" style={{ borderBottom: "none" }}>
                <span>Requested At</span>
                <strong>{new Date(viewingReq.created_at).toLocaleString()}</strong>
              </div>
              {viewingReq.notes && (
                <div className="wf-meta-item">
                  <small>Notes</small>
                  <strong>{viewingReq.notes}</strong>
                </div>
              )}
            </div>
            <div className="wf-modal-foot">
              <button type="button" className="mp-btn-outline" onClick={() => setViewingReq(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT SERVICE REQUEST MODAL */}
      {editingReq && (
        <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="edit-sr-title">
          <div className="wf-modal">
            <div className="wf-modal-head">
              <h2 id="edit-sr-title">
                {isSeller
                  ? `Update Request #${editingReq.id}`
                  : `Edit Service Request #${editingReq.id}`}
              </h2>
              <button
                type="button"
                className="wf-modal-close"
                onClick={() => setEditingReq(null)}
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
                        <label htmlFor="edit-sr-date">Preferred Date (optional)</label>
                        <input
                          id="edit-sr-date"
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                        />
                      </div>
                      <div className="si-field">
                        <label htmlFor="edit-sr-phone">Contact Phone</label>
                        <input
                          id="edit-sr-phone"
                          type="tel"
                          required
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="si-field">
                      <label htmlFor="edit-sr-address">Site Address</label>
                      <textarea
                        id="edit-sr-address"
                        rows={2}
                        required
                        minLength={10}
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                      />
                    </div>

                    <div className="si-field">
                      <label htmlFor="edit-sr-notes">Notes (optional)</label>
                      <textarea
                        id="edit-sr-notes"
                        rows={2}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                      />
                    </div>
                  </>
                )}

                {(isSeller || isAdmin) && (
                  <>
                    <div className="si-field">
                      <label htmlFor="edit-sr-status">Status</label>
                      <select
                        id="edit-sr-status"
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value)}
                      >
                        <option value={String(editingReq.status).toUpperCase()}>
                          {String(editingReq.status).replace(/_/g, " ")} (Current)
                        </option>
                        {(SELLER_SERVICE_NEXT_STATUSES[String(editingReq.status).toUpperCase()] || []).map(
                          (st) => (
                            <option key={st} value={st}>
                              {st.replace(/_/g, " ")}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                    <div className="si-field">
                      <label htmlFor="edit-sr-fee">Quoted Fee (PKR, optional)</label>
                      <input
                        id="edit-sr-fee"
                        type="text"
                        placeholder="e.g. 25000"
                        value={editQuotedFee}
                        onChange={(e) => setEditQuotedFee(e.target.value)}
                      />
                    </div>
                  </>
                )}
              </div>
              <div className="wf-modal-foot">
                <button
                  type="button"
                  className="mp-btn-outline"
                  disabled={submitting}
                  onClick={() => setEditingReq(null)}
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
      {deletingReq && (
        <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="delete-sr-title">
          <div className="wf-modal" style={{ maxWidth: "460px" }}>
            <div className="wf-modal-head">
              <h2 id="delete-sr-title">Delete Service Request #{deletingReq.id}</h2>
              <button
                type="button"
                className="wf-modal-close"
                onClick={() => setDeletingReq(null)}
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
                Are you sure you want to permanently delete Service Request{" "}
                <strong>#{deletingReq.id}</strong> for{" "}
                <strong>{deletingReq.serviceTitle || `Service #${deletingReq.service_id}`}</strong>?
                This action cannot be undone.
              </p>
            </div>
            <div className="wf-modal-foot">
              <button
                type="button"
                className="mp-btn-outline"
                disabled={submitting}
                onClick={() => setDeletingReq(null)}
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
