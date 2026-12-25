"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Edit3,
  AlertCircle,
  Loader2,
  Trash2,
  Archive,
  RefreshCw,
  Send,
  XCircle,
  Inbox,
  Zap,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import {
  DOWN_PAYMENT_PERCENTAGE_OPTIONS,
  formatSellerCode,
  normalizeDownPaymentPercentages,
  validateAndCalculateInstallment,
  type PublicInstallmentPlan,
} from "@/lib/marketplace/installments";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import "../seller.css";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/module3.css";
import "@/app/marketplace/workflows.css";

type FinancingRequestItem = {
  id: number;
  buyer_id: number;
  seller_id: number;
  source_plan_id: number | null;
  sourcePlanTitle?: string | null;
  buyerName?: string | null;
  buyerEmail?: string | null;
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
  responded_at: string | null;
};

type ActiveTab = "PLANS" | "REQUESTS" | "SETTINGS";

export default function SellerInstallmentsPage() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<ActiveTab>("PLANS");
  const [plans, setPlans] = useState<PublicInstallmentPlan[]>([]);
  const [requests, setRequests] = useState<FinancingRequestItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Predefined Plan Form State
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planTitle, setPlanTitle] = useState("");
  const [systemCapacityKw, setSystemCapacityKw] = useState("5");
  const [estimatedSystemCost, setEstimatedSystemCost] = useState("");
  const [description, setDescription] = useState("");
  const [downPayment, setDownPayment] = useState("0");
  const [durationMonths, setDurationMonths] = useState("12");
  const [annualInterestRate, setAnnualInterestRate] = useState("0");
  const [isActive, setIsActive] = useState(true);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  // Custom Offer Form State
  const [activeOfferRequestId, setActiveOfferRequestId] = useState<number | null>(null);
  const [offerTotalCost, setOfferTotalCost] = useState("");
  const [offerDownPayment, setOfferDownPayment] = useState("0");
  const [offerDurationMonths, setOfferDurationMonths] = useState("12");
  const [offerInterestRate, setOfferInterestRate] = useState("0");
  const [offerNotes, setOfferNotes] = useState("");
  const [requestActionId, setRequestActionId] = useState<number | null>(null);
  const [requestError, setRequestError] = useState("");
  const [requestSuccess, setRequestSuccess] = useState("");

  // Seller Financing Settings State (Installation Available + Accepted Down Payment Percentages)
  const [installationAvailable, setInstallationAvailable] = useState(false);
  const [acceptedPercentages, setAcceptedPercentages] = useState<number[]>([]);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsSuccess, setSettingsSuccess] = useState("");

  useEffect(() => {
    if (!isAuthLoading && user?.role !== "SELLER") {
      router.replace("/dashboard");
    }
  }, [isAuthLoading, router, user?.role]);

  const loadData = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setLoadError("");
    try {
      const [plansRes, reqRes, settingsRes] = await Promise.all([
        fetch("/api/marketplace/installment-plans?mine=true", { cache: "no-store" }),
        fetch("/api/marketplace/financing-requests", { cache: "no-store" }),
        fetch("/api/seller/financing-settings", { cache: "no-store" }),
      ]);

      const plansData = await plansRes.json().catch(() => ({}));
      const reqData = await reqRes.json().catch(() => ({}));
      const settingsData = await settingsRes.json().catch(() => ({}));

      if (!plansRes.ok) {
        throw new Error(plansData.error || "Unable to load your financing plans.");
      }

      setPlans(Array.isArray(plansData.plans) ? plansData.plans : []);
      setRequests(Array.isArray(reqData.requests) ? reqData.requests : []);
      if (settingsRes.ok && settingsData?.settings) {
        setInstallationAvailable(Boolean(settingsData.settings.installationAvailable));
        setAcceptedPercentages(
          normalizeDownPaymentPercentages(settingsData.settings.acceptedDownPaymentPercentages)
        );
      }
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to load solar financing data."
      );
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (user?.role === "SELLER") {
      loadData();
    }
  }, [loadData, user?.role]);

  const livePreview = useMemo(() => {
    const costNum = Number(estimatedSystemCost);
    if (!Number.isFinite(costNum) || costNum <= 0) return null;
    return validateAndCalculateInstallment({
      productPrice: costNum,
      downPayment: Number(downPayment),
      durationMonths: Number(durationMonths),
      annualInterestRate: annualInterestRate.trim() === "" ? 0 : Number(annualInterestRate),
    });
  }, [annualInterestRate, downPayment, durationMonths, estimatedSystemCost]);

  const offerPreview = useMemo(() => {
    const costNum = Number(offerTotalCost);
    if (!Number.isFinite(costNum) || costNum <= 0) return null;
    return validateAndCalculateInstallment({
      productPrice: costNum,
      downPayment: Number(offerDownPayment),
      durationMonths: Number(offerDurationMonths),
      annualInterestRate: offerInterestRate.trim() === "" ? 0 : Number(offerInterestRate),
    });
  }, [offerDownPayment, offerDurationMonths, offerInterestRate, offerTotalCost]);

  const pendingRequestCount = useMemo(
    () => requests.filter((r) => String(r.status).toUpperCase() === "PENDING").length,
    [requests]
  );

  function resetForm() {
    setEditingPlanId(null);
    setPlanTitle("");
    setSystemCapacityKw("5");
    setEstimatedSystemCost("");
    setDescription("");
    setDownPayment("0");
    setDurationMonths("12");
    setAnnualInterestRate("0");
    setIsActive(true);
    setFormError("");
  }

  function startEdit(plan: PublicInstallmentPlan) {
    setActiveTab("PLANS");
    setEditingPlanId(plan.id);
    setPlanTitle(plan.planTitle);
    setSystemCapacityKw(String(plan.systemCapacityKw || 5));
    setEstimatedSystemCost(String(plan.estimatedSystemCost || plan.totalProductPrice));
    setDescription(plan.description || "");
    setDownPayment(String(plan.downPayment));
    setDurationMonths(String(plan.durationMonths));
    setAnnualInterestRate(String(plan.annualInterestRate));
    setIsActive(plan.isActive);
    setFormError("");
    setFormSuccess("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError("");
    setFormSuccess("");

    const capNum = Number(systemCapacityKw);
    if (!Number.isFinite(capNum) || capNum <= 0) {
      setFormError("System capacity must be a positive number (kW).");
      return;
    }

    if (!livePreview || !livePreview.ok) {
      setFormError(
        livePreview && !livePreview.ok
          ? livePreview.error
          : "Please enter a valid estimated total system cost and financing terms."
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        planTitle,
        description,
        systemCapacityKw: capNum,
        estimatedSystemCost: Number(estimatedSystemCost),
        downPayment: Number(downPayment),
        durationMonths: Number(durationMonths),
        annualInterestRate: annualInterestRate.trim() === "" ? 0 : Number(annualInterestRate),
        isActive,
      };

      const res = editingPlanId
        ? await fetch(
            `/api/marketplace/installment-plans/${encodeURIComponent(editingPlanId)}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            }
          )
        : await fetch("/api/marketplace/installment-plans", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save financing plan.");
      }

      setFormSuccess(
        editingPlanId
          ? "Financing plan updated successfully."
          : "Predefined solar financing plan created successfully."
      );
      resetForm();
      await loadData();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Could not save financing plan.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(plan: PublicInstallmentPlan) {
    setFormError("");
    setFormSuccess("");
    try {
      const res = await fetch(
        `/api/marketplace/installment-plans/${encodeURIComponent(plan.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: !plan.isActive }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update plan status.");
      setFormSuccess(
        `Plan "${plan.planTitle}" is now ${!plan.isActive ? "Active" : "Inactive"}.`
      );
      await loadData();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Could not toggle plan status.");
    }
  }

  async function handleDelete(plan: PublicInstallmentPlan) {
    if (!window.confirm(`Delete financing plan "${plan.planTitle}"?`)) return;
    setFormError("");
    setFormSuccess("");
    try {
      const res = await fetch(
        `/api/marketplace/installment-plans/${encodeURIComponent(plan.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete financing plan.");
      if (editingPlanId === plan.id) resetForm();
      setFormSuccess("Financing plan deleted.");
      await loadData();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Could not delete plan.");
    }
  }

  function openOfferForm(req: FinancingRequestItem) {
    setActiveOfferRequestId(req.id);
    setOfferTotalCost(String(req.estimated_system_cost));
    setOfferDownPayment(
      req.preferred_down_payment !== null && req.preferred_down_payment !== undefined
        ? String(req.preferred_down_payment)
        : "0"
    );
    setOfferDurationMonths(
      req.preferred_duration_months ? String(req.preferred_duration_months) : "12"
    );
    setOfferInterestRate("0");
    setOfferNotes("");
    setRequestError("");
    setRequestSuccess("");
  }

  async function handleSendOffer(event: FormEvent<HTMLFormElement>, requestId: number) {
    event.preventDefault();
    if (!offerPreview || !offerPreview.ok) {
      setRequestError(
        offerPreview && !offerPreview.ok
          ? offerPreview.error
          : "Enter valid custom offer terms."
      );
      return;
    }

    setRequestActionId(requestId);
    setRequestError("");
    setRequestSuccess("");
    try {
      const res = await fetch(`/api/marketplace/financing-requests/${requestId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SEND_OFFER",
          offerTotalCost: Number(offerTotalCost),
          offerDownPayment: Number(offerDownPayment),
          offerDurationMonths: Number(offerDurationMonths),
          offerInterestRate: offerInterestRate.trim() === "" ? 0 : Number(offerInterestRate),
          offerNotes: offerNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send custom offer.");

      setRequestSuccess("Custom financing offer sent to the buyer.");
      setActiveOfferRequestId(null);
      await loadData();
    } catch (err: unknown) {
      setRequestError(err instanceof Error ? err.message : "Could not send offer.");
    } finally {
      setRequestActionId(null);
    }
  }

  async function handleDeclineRequest(requestId: number) {
    if (!window.confirm("Decline this financing request?")) return;
    setRequestActionId(requestId);
    setRequestError("");
    setRequestSuccess("");
    try {
      const res = await fetch(`/api/marketplace/financing-requests/${requestId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DECLINE" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to decline request.");
      setRequestSuccess("Financing request declined.");
      if (activeOfferRequestId === requestId) setActiveOfferRequestId(null);
      await loadData();
    } catch (err: unknown) {
      setRequestError(err instanceof Error ? err.message : "Could not decline request.");
    } finally {
      setRequestActionId(null);
    }
  }

  async function handleSaveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (settingsSaving) return;
    setSettingsError("");
    setSettingsSuccess("");
    setSettingsSaving(true);
    try {
      const res = await fetch("/api/seller/financing-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installationAvailable,
          acceptedDownPaymentPercentages: acceptedPercentages,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save financing settings.");
      setInstallationAvailable(Boolean(data.settings?.installationAvailable));
      setAcceptedPercentages(
        normalizeDownPaymentPercentages(data.settings?.acceptedDownPaymentPercentages)
      );
      setSettingsSuccess("Financing settings saved successfully. Buyers will see these latest options immediately.");
    } catch (err: unknown) {
      setSettingsError(err instanceof Error ? err.message : "Could not save financing settings.");
    } finally {
      setSettingsSaving(false);
    }
  }

  function togglePercentageOption(pct: number) {
    setAcceptedPercentages((prev) =>
      prev.includes(pct)
        ? prev.filter((item) => item !== pct)
        : [...prev, pct].sort((a, b) => a - b)
    );
  }

  if (isAuthLoading || user?.role !== "SELLER") {
    return null;
  }

  return (
    <div className="seller-page">
      <section className="seller-profile-hero" aria-label="Solar system financing management header">
        <div className="seller-profile-info">
          <Link
            href="/seller"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              color: "#FFB800",
              fontWeight: 600,
              fontSize: "0.88rem",
              textDecoration: "none",
              marginBottom: "6px",
            }}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to Seller Dashboard</span>
          </Link>
          <h1 className="seller-profile-name">Solar System Financing</h1>
          <p style={{ margin: 0, color: "rgba(255,255,255,0.8)", fontSize: "0.95rem" }}>
            Optionally publish predefined full-system financing plans (e.g. 5 kW, 10 kW, 15 kW) and respond to custom buyer financing requests. No online payment collection is performed.
          </p>
        </div>
        <div className="seller-profile-hero-actions">
          <Link href="/installment-plans" className="seller-hero-btn seller-hero-btn--secondary">
            <Calendar size={15} aria-hidden="true" />
            <span>View Public Plans</span>
          </Link>
          <button
            type="button"
            className="seller-hero-btn seller-hero-btn--secondary"
            onClick={loadData}
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      <div className="wf-filter-bar" role="tablist" aria-label="Solar financing sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "PLANS"}
          className={`wf-filter-pill ${activeTab === "PLANS" ? "is-active" : ""}`}
          onClick={() => setActiveTab("PLANS")}
        >
          Predefined Financing Plans ({plans.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "REQUESTS"}
          className={`wf-filter-pill ${activeTab === "REQUESTS" ? "is-active" : ""}`}
          onClick={() => setActiveTab("REQUESTS")}
        >
          Custom Financing Requests ({requests.length}
          {pendingRequestCount > 0 ? ` · ${pendingRequestCount} Pending` : ""})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "SETTINGS"}
          className={`wf-filter-pill ${activeTab === "SETTINGS" ? "is-active" : ""}`}
          onClick={() => setActiveTab("SETTINGS")}
        >
          Financing Settings
        </button>
      </div>

      {loadError && (
        <div className="mp-alert mp-alert--error" role="alert">
          <AlertCircle size={16} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
          {loadError}
        </div>
      )}

      {activeTab === "SETTINGS" ? (
        <section className="si-card">
          <h2>Seller Financing &amp; Installation Settings</h2>
          <p className="si-card-sub">
            Your Seller ID: <strong>{user?.id ? formatSellerCode(user.id) : "—"}</strong>. Configure whether you offer installation (independent of listed installation services) and choose which down payment percentages buyers can select when requesting financing from you.
          </p>

          {settingsSuccess && (
            <div className="mp-alert mp-alert--success" role="status" style={{ marginBottom: "14px" }}>
              <CheckCircle2 size={15} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
              {settingsSuccess}
            </div>
          )}
          {settingsError && (
            <div className="mp-alert mp-alert--error" role="alert" style={{ marginBottom: "14px" }}>
              {settingsError}
            </div>
          )}

          <form className="si-form" onSubmit={handleSaveSettings}>
            <div className="si-field">
              <label>Installation Available</label>
              <label className="wf-checkbox-card">
                <input
                  type="checkbox"
                  checked={installationAvailable}
                  onChange={(e) => setInstallationAvailable(e.target.checked)}
                />
                <div>
                  <strong style={{ display: "block", color: "#0f2c59", fontSize: "0.92rem" }}>
                    Installation Available: {installationAvailable ? "ON" : "OFF"}
                  </strong>
                  <span style={{ fontSize: "0.82rem", color: "#475569" }}>
                    When ON, buyers can request installation directly inside their financing request — even if you have not listed a separate installation service.
                  </span>
                </div>
              </label>
            </div>

            <div className="si-field">
              <label>Accepted Down Payment Percentages</label>
              <p style={{ margin: "0 0 8px", fontSize: "0.84rem", color: "#64748b" }}>
                Select all down payment percentages you accept. Buyers will only see the options you enable here.
              </p>
              <div className="wf-pct-toggle-grid" role="group" aria-label="Accepted down payment percentages">
                {DOWN_PAYMENT_PERCENTAGE_OPTIONS.map((pct) => {
                  const selected = acceptedPercentages.includes(pct);
                  return (
                    <button
                      key={pct}
                      type="button"
                      aria-pressed={selected}
                      className={`wf-pct-chip${selected ? " is-selected" : ""}`}
                      onClick={() => togglePercentageOption(pct)}
                    >
                      {selected ? "✓ " : ""}
                      {pct}%
                    </button>
                  );
                })}
              </div>
              <div style={{ marginTop: "8px", fontSize: "0.82rem", color: "#475569" }}>
                Enabled percentages:{" "}
                <strong>
                  {acceptedPercentages.length > 0
                    ? acceptedPercentages.map((p) => `${p}%`).join(", ")
                    : "None selected"}
                </strong>
              </div>
            </div>

            <div className="wf-actions-row">
              <button type="submit" className="mp-btn-gold" disabled={settingsSaving}>
                {settingsSaving ? "Saving Settings…" : "Save Financing Settings"}
              </button>
            </div>
          </form>
        </section>
      ) : activeTab === "PLANS" ? (
        <div className="si-grid">
          <section className="si-card">
            <h2>{editingPlanId ? "Edit Financing Plan" : "Create Predefined Plan"}</h2>
            <p className="si-card-sub">
              Define financing terms for a complete solar system size (optional). Plans appear on your storefront and in seller comparisons.
            </p>

            {formSuccess && (
              <div className="mp-alert mp-alert--success" role="status" style={{ marginBottom: "14px" }}>
                <CheckCircle2 size={15} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
                {formSuccess}
              </div>
            )}
            {formError && (
              <div className="mp-alert mp-alert--error" role="alert" style={{ marginBottom: "14px" }}>
                {formError}
              </div>
            )}

            <form className="si-form" onSubmit={handleSubmit}>
              <div className="si-field">
                <label htmlFor="si-title">Plan Title</label>
                <input
                  id="si-title"
                  type="text"
                  required
                  placeholder="e.g. 10 kW Hybrid System — 24 Month Plan"
                  value={planTitle}
                  disabled={saving}
                  onChange={(e) => setPlanTitle(e.target.value)}
                />
              </div>

              <div className="si-row-2">
                <div className="si-field">
                  <label htmlFor="si-capacity">System Capacity (kW)</label>
                  <input
                    id="si-capacity"
                    type="number"
                    min={0.5}
                    max={1000}
                    step="0.1"
                    required
                    placeholder="e.g. 5, 10, 15"
                    value={systemCapacityKw}
                    disabled={saving}
                    onChange={(e) => setSystemCapacityKw(e.target.value)}
                  />
                </div>
                <div className="si-field">
                  <label htmlFor="si-cost">Estimated Total System Cost (PKR)</label>
                  <input
                    id="si-cost"
                    type="number"
                    min={1}
                    step="1"
                    required
                    placeholder="e.g. 1500000"
                    value={estimatedSystemCost}
                    disabled={saving}
                    onChange={(e) => setEstimatedSystemCost(e.target.value)}
                  />
                </div>
              </div>

              <div className="si-row-2">
                <div className="si-field">
                  <label htmlFor="si-down">Down Payment (PKR)</label>
                  <input
                    id="si-down"
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={downPayment}
                    disabled={saving}
                    onChange={(e) => setDownPayment(e.target.value)}
                  />
                </div>
                <div className="si-field">
                  <label htmlFor="si-duration">Duration (Months)</label>
                  <input
                    id="si-duration"
                    type="number"
                    min={1}
                    max={120}
                    step={1}
                    required
                    value={durationMonths}
                    disabled={saving}
                    onChange={(e) => setDurationMonths(e.target.value)}
                  />
                </div>
              </div>

              <div className="si-row-2">
                <div className="si-field">
                  <label htmlFor="si-rate">Markup / Interest Rate (% / yr)</label>
                  <input
                    id="si-rate"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={annualInterestRate}
                    disabled={saving}
                    onChange={(e) => setAnnualInterestRate(e.target.value)}
                  />
                </div>
                <div className="si-field">
                  <label htmlFor="si-status">Plan Status</label>
                  <select
                    id="si-status"
                    value={isActive ? "ACTIVE" : "INACTIVE"}
                    disabled={saving}
                    onChange={(e) => setIsActive(e.target.value === "ACTIVE")}
                  >
                    <option value="ACTIVE">Active (Visible publicly)</option>
                    <option value="INACTIVE">Inactive (Hidden)</option>
                  </select>
                </div>
              </div>

              <div className="si-field">
                <label htmlFor="si-desc">Plan Details / Terms (optional)</label>
                <textarea
                  id="si-desc"
                  rows={3}
                  placeholder="Describe included equipment, warranty, or required documentation…"
                  value={description}
                  disabled={saving}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              {livePreview && (
                <div className="si-preview-box" aria-live="polite">
                  <strong style={{ fontSize: "0.88rem", color: "#0f2c59" }}>
                    Calculated Financing Preview
                  </strong>
                  {!livePreview.ok ? (
                    <p style={{ margin: "6px 0 0", fontSize: "0.85rem", color: "#b91c1c" }}>
                      {livePreview.error}
                    </p>
                  ) : (
                    <div className="si-preview-grid">
                      <div className="si-preview-item">
                        <small>Monthly Installment</small>
                        <strong>{formatMarketplacePrice(livePreview.breakdown.monthlyInstallment)}</strong>
                      </div>
                      <div className="si-preview-item">
                        <small>Remaining Balance</small>
                        <strong>{formatMarketplacePrice(livePreview.breakdown.financedAmount)}</strong>
                      </div>
                      <div className="si-preview-item">
                        <small>Total Markup / Interest</small>
                        <strong>{formatMarketplacePrice(livePreview.breakdown.totalInterest)}</strong>
                      </div>
                      <div className="si-preview-item">
                        <small>Total Payable (incl. down)</small>
                        <strong>{formatMarketplacePrice(livePreview.breakdown.totalCostWithDownPayment)}</strong>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="submit"
                  className="mp-btn-gold"
                  disabled={saving || !livePreview?.ok}
                >
                  {saving ? "Saving…" : editingPlanId ? "Update Plan" : "Create Plan"}
                </button>
                {editingPlanId && (
                  <button
                    type="button"
                    className="mp-btn-outline"
                    disabled={saving}
                    onClick={resetForm}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="si-card">
            <h2>Your Predefined Plans ({plans.length})</h2>
            <p className="si-card-sub">
              Visible on your public Seller Storefront, Compare Sellers, and Solar Financing pages.
            </p>

            {isLoading ? (
              <div className="mp-state-card" style={{ padding: "36px 18px" }}>
                <Loader2 size={24} className="animate-spin" aria-hidden="true" />
                <p style={{ marginTop: "8px", marginBottom: 0 }}>Loading your plans…</p>
              </div>
            ) : plans.length === 0 ? (
              <div className="mp-state-card" style={{ padding: "36px 18px" }}>
                <Calendar size={28} aria-hidden="true" style={{ color: "#64748b", marginBottom: "10px" }} />
                <p style={{ marginBottom: 0 }}>
                  No predefined financing plans created yet. Creating plans is optional — you can still receive custom financing requests from buyers.
                </p>
              </div>
            ) : (
              <div className="si-plan-list">
                {plans.map((plan) => (
                  <article key={plan.id} className="si-plan-row">
                    <div className="si-plan-row-top">
                      <div>
                        <h3 style={{ margin: 0, fontSize: "1rem", color: "#0f2c59" }}>
                          {plan.planTitle}
                        </h3>
                        <div style={{ fontSize: "0.85rem", color: "#64748b", marginTop: "2px", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <Zap size={13} aria-hidden="true" />
                          <span>
                            {plan.systemCapacityKw > 0 ? `${plan.systemCapacityKw} kW System` : plan.productTitle || "Solar System"}
                          </span>
                          <span>·</span>
                          <span>{formatMarketplacePrice(plan.estimatedSystemCost || plan.totalProductPrice)}</span>
                        </div>
                      </div>
                      <span
                        className={`seller-status-chip ${
                          plan.isActive ? "status-chip--active" : "status-chip--inactive"
                        }`}
                      >
                        <span className="status-dot" />
                        <span>{plan.isActive ? "Active" : "Inactive"}</span>
                      </span>
                    </div>

                    <div className="m3-breakdown-list">
                      <div className="m3-breakdown-item">
                        <div className="m3-breakdown-label">Monthly</div>
                        <div className="m3-breakdown-val">
                          {formatMarketplacePrice(plan.monthlyInstallment)} × {plan.durationMonths} mo
                        </div>
                      </div>
                      <div className="m3-breakdown-item">
                        <div className="m3-breakdown-label">Down Payment</div>
                        <div className="m3-breakdown-val">
                          {formatMarketplacePrice(plan.downPayment)}
                        </div>
                      </div>
                      <div className="m3-breakdown-item">
                        <div className="m3-breakdown-label">Total Payable</div>
                        <div className="m3-breakdown-val">
                          {formatMarketplacePrice(plan.totalCostWithDownPayment)}
                        </div>
                      </div>
                      <div className="m3-breakdown-item">
                        <div className="m3-breakdown-label">Markup Rate</div>
                        <div className="m3-breakdown-val">{plan.annualInterestRate}% / yr</div>
                      </div>
                    </div>

                    {plan.description && (
                      <p style={{ margin: 0, fontSize: "0.85rem", color: "#475569" }}>
                        {plan.description}
                      </p>
                    )}

                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="mp-btn-outline"
                        onClick={() => startEdit(plan)}
                      >
                        <Edit3 size={14} aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        className="mp-btn-outline"
                        onClick={() => handleToggleActive(plan)}
                      >
                        <Archive size={14} aria-hidden="true" />
                        <span>{plan.isActive ? "Deactivate" : "Activate"}</span>
                      </button>
                      <button
                        type="button"
                        className="mp-btn-outline"
                        style={{ color: "#b91c1c", borderColor: "#fecaca" }}
                        onClick={() => handleDelete(plan)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <section className="si-card">
          <h2>Incoming Custom Financing Requests ({requests.length})</h2>
          <p className="si-card-sub">
            Review buyer requests from Solar CAD projects or predefined plans, then send a customized financing offer or decline.
          </p>

          {requestSuccess && (
            <div className="mp-alert mp-alert--success" role="status" style={{ marginBottom: "14px" }}>
              <CheckCircle2 size={15} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
              {requestSuccess}
            </div>
          )}
          {requestError && (
            <div className="mp-alert mp-alert--error" role="alert" style={{ marginBottom: "14px" }}>
              {requestError}
            </div>
          )}

          {isLoading ? (
            <div className="mp-state-card" style={{ padding: "36px 18px" }}>
              <Loader2 size={24} className="animate-spin" aria-hidden="true" />
              <p style={{ marginTop: "8px", marginBottom: 0 }}>Loading requests…</p>
            </div>
          ) : requests.length === 0 ? (
            <div className="mp-state-card" style={{ padding: "36px 18px" }}>
              <Inbox size={28} aria-hidden="true" style={{ color: "#64748b", marginBottom: "10px" }} />
              <p style={{ marginBottom: 0 }}>
                No financing requests received yet. When buyers request financing from your storefront or CAD projects, they will appear here.
              </p>
            </div>
          ) : (
            <div className="si-plan-list">
              {requests.map((req) => {
                const statusKey = String(req.status || "PENDING").toUpperCase();
                const isPending = statusKey === "PENDING";
                const isEditingOffer = activeOfferRequestId === req.id;

                return (
                  <article key={req.id} className="wf-record-card">
                    <div className="wf-record-top">
                      <div>
                        <h3 style={{ margin: 0, fontSize: "1.05rem", color: "#0f2c59" }}>
                          {req.project_name || `${Number(req.system_capacity_kw)} kW Solar Financing Request`}
                        </h3>
                        <div style={{ fontSize: "0.84rem", color: "#64748b", marginTop: "2px" }}>
                          Buyer: {req.buyerName || "SolarScope Buyer"}
                          {req.buyerEmail ? ` (${req.buyerEmail})` : ""}
                          {req.sourcePlanTitle ? ` · Based on: ${req.sourcePlanTitle}` : ""}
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
                              : "Flexible"}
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
                            : "Flexible"}
                        </strong>
                      </div>
                      {req.estimated_monthly_installment !== null && req.estimated_monthly_installment !== undefined && (
                        <div className="wf-meta-item">
                          <small>Est. Monthly</small>
                          <strong>{formatMarketplacePrice(req.estimated_monthly_installment)}</strong>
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

                    {(req.contact_phone || req.notes) && (
                      <div style={{ fontSize: "0.87rem", color: "#334155" }}>
                        {req.contact_phone && (
                          <div>
                            <strong>Contact Phone:</strong> {req.contact_phone}
                          </div>
                        )}
                        {req.notes && (
                          <div>
                            <strong>Buyer Notes:</strong> {req.notes}
                          </div>
                        )}
                      </div>
                    )}

                    {req.offer_monthly_installment && (
                      <div className="si-preview-box">
                        <strong style={{ fontSize: "0.85rem", color: "#0f2c59" }}>
                          Your Sent Financing Offer
                        </strong>
                        <div className="si-preview-grid">
                          <div className="si-preview-item">
                            <small>Total Cost</small>
                            <strong>{formatMarketplacePrice(req.offer_total_cost || 0)}</strong>
                          </div>
                          <div className="si-preview-item">
                            <small>Down Payment</small>
                            <strong>{formatMarketplacePrice(req.offer_down_payment || 0)}</strong>
                          </div>
                          <div className="si-preview-item">
                            <small>Monthly × Duration</small>
                            <strong>
                              {formatMarketplacePrice(req.offer_monthly_installment)} × {req.offer_duration_months} mo
                            </strong>
                          </div>
                          <div className="si-preview-item">
                            <small>Total Payable</small>
                            <strong>{formatMarketplacePrice(req.offer_total_payable || 0)}</strong>
                          </div>
                        </div>
                        {req.offer_notes && (
                          <p style={{ margin: "8px 0 0", fontSize: "0.84rem", color: "#475569" }}>
                            Note: {req.offer_notes}
                          </p>
                        )}
                      </div>
                    )}

                    {isPending && !isEditingOffer && (
                      <div className="wf-actions-row">
                        <button
                          type="button"
                          className="mp-btn-gold"
                          disabled={requestActionId === req.id}
                          onClick={() => openOfferForm(req)}
                        >
                          <Send size={14} aria-hidden="true" />
                          <span>Send Custom Offer</span>
                        </button>
                        <button
                          type="button"
                          className="wf-btn-danger"
                          disabled={requestActionId === req.id}
                          onClick={() => handleDeclineRequest(req.id)}
                        >
                          <XCircle size={14} aria-hidden="true" />
                          <span>Decline</span>
                        </button>
                      </div>
                    )}

                    {isPending && isEditingOffer && (
                      <form
                        className="si-preview-box"
                        style={{ display: "flex", flexDirection: "column", gap: "12px" }}
                        onSubmit={(e) => handleSendOffer(e, req.id)}
                      >
                        <strong style={{ color: "#0f2c59" }}>Prepare Custom Financing Offer</strong>
                        <div className="si-row-2">
                          <div className="si-field">
                            <label htmlFor={`offer-cost-${req.id}`}>Total System Cost (PKR)</label>
                            <input
                              id={`offer-cost-${req.id}`}
                              type="number"
                              min={1}
                              step="1"
                              required
                              value={offerTotalCost}
                              onChange={(e) => setOfferTotalCost(e.target.value)}
                            />
                          </div>
                          <div className="si-field">
                            <label htmlFor={`offer-down-${req.id}`}>Down Payment (PKR)</label>
                            <input
                              id={`offer-down-${req.id}`}
                              type="number"
                              min={0}
                              step="1"
                              required
                              value={offerDownPayment}
                              onChange={(e) => setOfferDownPayment(e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="si-row-2">
                          <div className="si-field">
                            <label htmlFor={`offer-dur-${req.id}`}>Duration (Months)</label>
                            <input
                              id={`offer-dur-${req.id}`}
                              type="number"
                              min={1}
                              max={120}
                              step={1}
                              required
                              value={offerDurationMonths}
                              onChange={(e) => setOfferDurationMonths(e.target.value)}
                            />
                          </div>
                          <div className="si-field">
                            <label htmlFor={`offer-rate-${req.id}`}>Markup / Interest (% / yr)</label>
                            <input
                              id={`offer-rate-${req.id}`}
                              type="number"
                              min={0}
                              max={100}
                              step="0.01"
                              value={offerInterestRate}
                              onChange={(e) => setOfferInterestRate(e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="si-field">
                          <label htmlFor={`offer-notes-${req.id}`}>Offer Notes (optional)</label>
                          <textarea
                            id={`offer-notes-${req.id}`}
                            rows={2}
                            placeholder="Validity period, included installation, terms…"
                            value={offerNotes}
                            onChange={(e) => setOfferNotes(e.target.value)}
                          />
                        </div>

                        {offerPreview && (
                          <div style={{ fontSize: "0.86rem", color: offerPreview.ok ? "#0f2c59" : "#b91c1c" }}>
                            {offerPreview.ok ? (
                              <span>
                                Monthly: <strong>{formatMarketplacePrice(offerPreview.breakdown.monthlyInstallment)}</strong>{" "}
                                · Financed: <strong>{formatMarketplacePrice(offerPreview.breakdown.financedAmount)}</strong>{" "}
                                · Total Payable: <strong>{formatMarketplacePrice(offerPreview.breakdown.totalCostWithDownPayment)}</strong>
                              </span>
                            ) : (
                              <span>{offerPreview.error}</span>
                            )}
                          </div>
                        )}

                        <div className="wf-actions-row">
                          <button
                            type="submit"
                            className="mp-btn-gold"
                            disabled={requestActionId === req.id || !offerPreview?.ok}
                          >
                            {requestActionId === req.id ? "Sending…" : "Submit Offer to Buyer"}
                          </button>
                          <button
                            type="button"
                            className="mp-btn-outline"
                            onClick={() => setActiveOfferRequestId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
