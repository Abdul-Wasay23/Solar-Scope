"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Calculator,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Package,
  Send,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import {
  calculateDownPaymentAmount,
  formatSellerCode,
  normalizeDownPaymentPercentages,
  validateAndCalculateInstallment,
  type PublicInstallmentPlan,
} from "@/lib/marketplace/installments";
import type { PublicSellerSummary } from "@/app/api/marketplace/sellers/route";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/module3.css";
import "@/app/marketplace/workflows.css";

type FinancingMode = "EXISTING_PLAN" | "SELLER_PRODUCTS" | "CUSTOM";

type SellerProductOption = {
  id: string;
  rawId: number;
  title: string;
  category: string;
  brand?: string | null;
  price: string | number;
  stock: number;
  imageDataUrl?: string | null;
};

type SelectedSellerSettings = {
  sellerId: string;
  sellerCode: string;
  storeName: string;
  city: string | null;
  installationAvailable: boolean;
  acceptedDownPaymentPercentages: number[];
};

const MODE_LABELS: Record<FinancingMode, string> = {
  EXISTING_PLAN: "Existing Seller Plan",
  SELLER_PRODUCTS: "Select Seller Products",
  CUSTOM: "Custom Financing",
};

function parsePrice(raw: unknown): number {
  const num = parseFloat(String(raw ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(num) ? num : 0;
}

export default function RequestFinancingPage() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialProjectId = searchParams.get("projectId") || "";
  const initialProjectName = searchParams.get("name") || "";
  const initialCapacity = searchParams.get("capacity") || "";
  const initialCost = searchParams.get("cost") || "";
  const initialSellerId = searchParams.get("sellerId") || "";
  const initialPlanId = searchParams.get("planId") || "";

  const [sellers, setSellers] = useState<PublicSellerSummary[]>([]);
  const [loadingSellers, setLoadingSellers] = useState(true);

  const [sellerId, setSellerId] = useState(initialSellerId);
  const [sellerSettings, setSellerSettings] = useState<SelectedSellerSettings | null>(null);
  const [sellerProducts, setSellerProducts] = useState<SellerProductOption[]>([]);
  const [sellerPlans, setSellerPlans] = useState<PublicInstallmentPlan[]>([]);
  const [loadingSellerData, setLoadingSellerData] = useState(false);
  const [copiedSellerId, setCopiedSellerId] = useState(false);

  // Financing mode
  const [mode, setMode] = useState<FinancingMode>(
    initialPlanId ? "EXISTING_PLAN" : "CUSTOM"
  );

  // Mode 1: Existing Seller Plan
  const [selectedPlanId, setSelectedPlanId] = useState(initialPlanId);

  // Mode 2: Select Seller Products (map of productId -> quantity)
  const [selectedProductQtys, setSelectedProductQtys] = useState<Record<string, number>>({});

  // Shared / Mode 3 fields
  const [projectName, setProjectName] = useState(initialProjectName);
  const [systemCapacityKw, setSystemCapacityKw] = useState(initialCapacity);
  const [estimatedSystemCost, setEstimatedSystemCost] = useState(initialCost);
  const [selectedDownPaymentPct, setSelectedDownPaymentPct] = useState<number | null>(null);
  const [requestInstallation, setRequestInstallation] = useState(false);
  const [preferredDurationMonths, setPreferredDurationMonths] = useState("24");
  const [contactPhone, setContactPhone] = useState(user?.phone || "");
  const [notes, setNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submittedId, setSubmittedId] = useState<number | null>(null);
  const [submittedSummary, setSubmittedSummary] = useState<{
    mode: FinancingMode;
    sellerName: string;
    sellerCode: string;
    downPaymentLabel: string;
    monthlyEstimate: number | null;
    includeInstall: boolean;
  } | null>(null);

  useEffect(() => {
    if (user?.phone && !contactPhone) {
      setContactPhone(user.phone);
    }
  }, [contactPhone, user?.phone]);

  useEffect(() => {
    let active = true;
    setLoadingSellers(true);
    fetch("/api/marketplace/sellers", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const list = Array.isArray(data.sellers) ? data.sellers : [];
        setSellers(list);
        if (!initialSellerId && list.length > 0) {
          setSellerId(list[0].id);
        }
      })
      .catch(() => {
        if (active) setError("Could not load available sellers.");
      })
      .finally(() => {
        if (active) setLoadingSellers(false);
      });
    return () => {
      active = false;
    };
  }, [initialSellerId]);

  // Refresh ALL seller-specific data (settings, products, plans) whenever buyer changes seller
  useEffect(() => {
    if (!sellerId) {
      setSellerSettings(null);
      setSellerProducts([]);
      setSellerPlans([]);
      setSelectedPlanId("");
      setSelectedProductQtys({});
      setSelectedDownPaymentPct(null);
      setRequestInstallation(false);
      return;
    }

    let active = true;
    setLoadingSellerData(true);
    fetch(`/api/marketplace/sellers/${encodeURIComponent(sellerId)}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.seller) return;
        const s = data.seller;
        const pcts = normalizeDownPaymentPercentages(s.acceptedDownPaymentPercentages);
        const installOn = Boolean(s.installationAvailable);
        const productsList: SellerProductOption[] = Array.isArray(data.products) ? data.products : [];
        const plansList: PublicInstallmentPlan[] = Array.isArray(data.installmentPlans)
          ? data.installmentPlans
          : [];

        setSellerSettings({
          sellerId: String(s.id),
          sellerCode: s.sellerCode || formatSellerCode(s.id),
          storeName: s.storeName || s.name,
          city: s.city || null,
          installationAvailable: installOn,
          acceptedDownPaymentPercentages: pcts,
        });
        setSellerProducts(productsList);
        setSellerPlans(plansList);

        // Reset seller-scoped selections that don't belong to the newly selected seller
        setSelectedProductQtys({});
        if (!installOn) {
          setRequestInstallation(false);
        }
        setSelectedDownPaymentPct((prev) => (prev !== null && pcts.includes(prev) ? prev : null));
        setSelectedPlanId((prev) => {
          if (prev && plansList.some((p) => p.id === prev)) return prev;
          if (initialPlanId && plansList.some((p) => p.id === initialPlanId)) return initialPlanId;
          return "";
        });
      })
      .catch(() => {
        if (!active) return;
        setSellerProducts([]);
        setSellerPlans([]);
      })
      .finally(() => {
        if (active) setLoadingSellerData(false);
      });

    return () => {
      active = false;
    };
  }, [sellerId, initialPlanId]);

  const selectedPlan = useMemo(
    () => sellerPlans.find((p) => p.id === selectedPlanId) || null,
    [sellerPlans, selectedPlanId]
  );

  // Selected product entries with live subtotals
  const selectedProductEntries = useMemo(() => {
    return Object.entries(selectedProductQtys)
      .map(([pid, qty]) => {
        const prod = sellerProducts.find((p) => p.id === pid);
        if (!prod || qty < 1) return null;
        const unitPrice = parsePrice(prod.price);
        return {
          product: prod,
          quantity: qty,
          unitPrice,
          subtotal: Math.round((unitPrice * qty + Number.EPSILON) * 100) / 100,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [selectedProductQtys, sellerProducts]);

  const productsTotalCost = useMemo(
    () =>
      Math.round(
        (selectedProductEntries.reduce((sum, item) => sum + item.subtotal, 0) + Number.EPSILON) * 100
      ) / 100,
    [selectedProductEntries]
  );

  // Auto-populate fields when selecting a plan
  function handleSelectPlan(plan: PublicInstallmentPlan) {
    setMode("EXISTING_PLAN");
    setSelectedPlanId(plan.id);
    setProjectName(plan.planTitle);
    setSystemCapacityKw(String(plan.systemCapacityKw || 1));
    setEstimatedSystemCost(String(plan.estimatedSystemCost || plan.totalProductPrice));
    setPreferredDurationMonths(String(plan.durationMonths));
    setError("");
  }

  function handleSwitchMode(nextMode: FinancingMode) {
    setMode(nextMode);
    setError("");
    if (nextMode === "CUSTOM" && selectedPlanId) {
      // Keep user's editable values, just detach plan reference
      setSelectedPlanId("");
    }
  }

  function toggleProduct(product: SellerProductOption) {
    setSelectedProductQtys((prev) => {
      if (prev[product.id]) {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      }
      if (product.stock <= 0) return prev;
      return { ...prev, [product.id]: 1 };
    });
  }

  function updateProductQty(product: SellerProductOption, rawQty: string) {
    const num = parseInt(rawQty, 10);
    if (!Number.isFinite(num) || num < 1) {
      setSelectedProductQtys((prev) => ({ ...prev, [product.id]: 1 }));
      return;
    }
    const clamped = product.stock > 0 ? Math.min(num, product.stock) : num;
    setSelectedProductQtys((prev) => ({ ...prev, [product.id]: clamped }));
  }

  // Compute authoritative live values depending on active financing mode (never mixing modes)
  const effectiveTotalCost = useMemo(() => {
    if (mode === "EXISTING_PLAN") {
      return selectedPlan ? Number(selectedPlan.estimatedSystemCost || selectedPlan.totalProductPrice) : 0;
    }
    if (mode === "SELLER_PRODUCTS") {
      return productsTotalCost;
    }
    const val = Number(estimatedSystemCost);
    return Number.isFinite(val) && val > 0 ? val : 0;
  }, [estimatedSystemCost, mode, productsTotalCost, selectedPlan]);

  const effectiveDownPaymentAmount = useMemo(() => {
    if (mode === "EXISTING_PLAN") {
      return selectedPlan ? Number(selectedPlan.downPayment) : 0;
    }
    if (selectedDownPaymentPct !== null && effectiveTotalCost > 0) {
      return calculateDownPaymentAmount(effectiveTotalCost, selectedDownPaymentPct);
    }
    return 0;
  }, [effectiveTotalCost, mode, selectedDownPaymentPct, selectedPlan]);

  const effectiveDurationMonths = useMemo(() => {
    if (mode === "EXISTING_PLAN") {
      return selectedPlan ? Number(selectedPlan.durationMonths) : 0;
    }
    const dur = parseInt(preferredDurationMonths, 10);
    return Number.isInteger(dur) && dur >= 1 && dur <= 120 ? dur : 0;
  }, [mode, preferredDurationMonths, selectedPlan]);

  const effectiveInterestRate = useMemo(() => {
    if (mode === "EXISTING_PLAN" && selectedPlan) {
      return Number(selectedPlan.annualInterestRate || 0);
    }
    return 0;
  }, [mode, selectedPlan]);

  const liveCalculation = useMemo(() => {
    if (effectiveTotalCost <= 0 || effectiveDurationMonths <= 0) return null;
    if (effectiveDownPaymentAmount >= effectiveTotalCost) return null;
    const res = validateAndCalculateInstallment({
      productPrice: effectiveTotalCost,
      downPayment: effectiveDownPaymentAmount,
      durationMonths: effectiveDurationMonths,
      annualInterestRate: effectiveInterestRate,
    });
    return res.ok ? res.breakdown : null;
  }, [effectiveDownPaymentAmount, effectiveDurationMonths, effectiveInterestRate, effectiveTotalCost]);

  const effectiveCapacityDisplay = useMemo(() => {
    if (mode === "EXISTING_PLAN" && selectedPlan) {
      return selectedPlan.systemCapacityKw > 0 ? `${selectedPlan.systemCapacityKw} kW` : "—";
    }
    return systemCapacityKw ? `${systemCapacityKw} kW` : "—";
  }, [mode, selectedPlan, systemCapacityKw]);

  async function handleCopySellerId() {
    if (!sellerSettings?.sellerCode) return;
    try {
      await navigator.clipboard.writeText(sellerSettings.sellerCode);
    } catch {
      const el = document.createElement("textarea");
      el.value = sellerSettings.sellerCode;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopiedSellerId(true);
    setTimeout(() => setCopiedSellerId(false), 2000);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError("");

    if (!user) {
      const nextUrl = `/financing/request${window.location.search}`;
      router.push(`/login?next=${encodeURIComponent(nextUrl)}`);
      return;
    }
    if (user.role !== "BUYER") {
      setError("Please sign in with a Buyer account to request solar financing.");
      return;
    }
    if (!sellerId) {
      setError("Please select a seller to send your financing request to.");
      return;
    }

    const enabledPcts = sellerSettings?.acceptedDownPaymentPercentages || [];

    if (mode === "EXISTING_PLAN") {
      if (!selectedPlan) {
        setError("Please select one of the seller's active financing plans (or switch to Custom Financing).");
        return;
      }
    } else if (mode === "SELLER_PRODUCTS") {
      if (selectedProductEntries.length === 0) {
        setError("Please select at least one product from this seller.");
        return;
      }
      for (const entry of selectedProductEntries) {
        if (entry.quantity > entry.product.stock) {
          setError(
            `Requested quantity for "${entry.product.title}" exceeds available stock (${entry.product.stock}).`
          );
          return;
        }
      }
      if (enabledPcts.length > 0 && selectedDownPaymentPct === null) {
        setError("Please select one of the seller's accepted down payment percentages.");
        return;
      }
    } else {
      const capNum = Number(systemCapacityKw);
      const costNum = Number(estimatedSystemCost);
      if (!Number.isFinite(capNum) || capNum <= 0) {
        setError("System capacity must be a positive number (kW).");
        return;
      }
      if (!Number.isFinite(costNum) || costNum <= 0) {
        setError("Estimated system cost must be a positive amount in PKR.");
        return;
      }
      if (enabledPcts.length > 0 && selectedDownPaymentPct === null) {
        setError("Please select one of the seller's accepted down payment percentages.");
        return;
      }
    }

    if (effectiveDurationMonths <= 0) {
      setError("Please enter a valid duration between 1 and 120 months.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        sellerId: Number(sellerId),
        financingMode: mode,
        projectId: initialProjectId || null,
        projectName:
          projectName.trim() ||
          (mode === "EXISTING_PLAN" && selectedPlan
            ? selectedPlan.planTitle
            : mode === "SELLER_PRODUCTS"
              ? `Selected Products (${selectedProductEntries.length})`
              : `${systemCapacityKw} kW Solar System`),
        systemCapacityKw:
          mode === "EXISTING_PLAN" && selectedPlan
            ? selectedPlan.systemCapacityKw || 1
            : Number(systemCapacityKw) || 1,
        estimatedSystemCost: effectiveTotalCost,
        preferredDurationMonths: effectiveDurationMonths,
        requestInstallation: Boolean(sellerSettings?.installationAvailable && requestInstallation),
        contactPhone: contactPhone.trim() || null,
        notes: notes.trim() || null,
      };

      if (mode === "EXISTING_PLAN" && selectedPlan) {
        payload.sourcePlanId = selectedPlan.id;
      } else {
        payload.preferredDownPaymentPercentage = selectedDownPaymentPct;
        payload.preferredDownPayment =
          selectedDownPaymentPct !== null ? effectiveDownPaymentAmount : null;
        if (mode === "SELLER_PRODUCTS") {
          payload.selectedProducts = selectedProductEntries.map((item) => ({
            productId: item.product.id,
            rawProductId: item.product.rawId,
            quantity: item.quantity,
          }));
        }
      }

      const res = await fetch("/api/marketplace/financing-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit financing request.");
      }

      setSubmittedId(Number(data.request?.id || 1));
      setSubmittedSummary({
        mode,
        sellerName: sellerSettings?.storeName || "the selected seller",
        sellerCode: sellerSettings?.sellerCode || "",
        downPaymentLabel:
          mode === "EXISTING_PLAN"
            ? formatMarketplacePrice(effectiveDownPaymentAmount)
            : selectedDownPaymentPct !== null
              ? `${selectedDownPaymentPct}% (${formatMarketplacePrice(effectiveDownPaymentAmount)})`
              : "Flexible",
        monthlyEstimate: liveCalculation?.monthlyInstallment ?? null,
        includeInstall: Boolean(sellerSettings?.installationAvailable && requestInstallation),
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not submit financing request.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submittedId && submittedSummary) {
    return (
      <div className="wf-page">
        <div className="wf-card" style={{ textAlign: "center", padding: "48px 24px" }}>
          <CheckCircle2 size={42} color="#15803d" aria-hidden="true" style={{ marginBottom: "12px" }} />
          <h1 style={{ margin: "0 0 8px", color: "#0f2c59" }}>Financing Request Submitted</h1>
          <p style={{ color: "#475569", maxWidth: "580px", margin: "0 auto 22px", lineHeight: 1.6 }}>
            Your <strong>{MODE_LABELS[submittedSummary.mode]}</strong> request (Ref #{submittedId}) has been sent to{" "}
            <strong>{submittedSummary.sellerName}</strong>
            {submittedSummary.sellerCode ? ` (${submittedSummary.sellerCode})` : ""}.
            <br />
            Down payment: <strong>{submittedSummary.downPaymentLabel}</strong>
            {submittedSummary.monthlyEstimate !== null && (
              <>
                {" · "}Estimated monthly installment:{" "}
                <strong>{formatMarketplacePrice(submittedSummary.monthlyEstimate)}</strong>
              </>
            )}
            {submittedSummary.includeInstall && <> · Installation requested.</>}
          </p>
          <div className="wf-actions-row" style={{ justifyContent: "center" }}>
            <Link href="/financing" className="mp-btn-gold">
              Go to My Financing
            </Link>
            <Link href="/compare-sellers" className="mp-btn-outline">
              Compare More Sellers
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const enabledPercentages = sellerSettings?.acceptedDownPaymentPercentages || [];

  return (
    <div className="wf-page">
      <section className="wf-hero">
        <div>
          <Link
            href="/financing"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              color: "#ffb800",
              fontWeight: 600,
              fontSize: "0.86rem",
              textDecoration: "none",
              marginBottom: "6px",
            }}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to My Financing</span>
          </Link>
          <h1>Request Solar System Financing</h1>
          <p>
            Choose an existing seller financing plan, select solar products from a seller, or submit a custom financing estimate.
          </p>
        </div>
      </section>

      {error && (
        <div className="mp-alert mp-alert--error" role="alert">
          <AlertCircle size={15} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: "6px" }} />
          {error}
        </div>
      )}

      <div className="wf-grid-2">
        <section className="si-card">
          <h2>System &amp; Request Details</h2>
          <p className="si-card-sub">
            Select a seller to load their latest installation availability, down payment percentages, active products, and predefined financing plans.
          </p>

          <form className="si-form" onSubmit={handleSubmit}>
            {/* SELLER SECTION */}
            <div className="si-field">
              <label htmlFor="fr-seller">Select Seller</label>
              {loadingSellers ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.88rem", color: "#64748b" }}>
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  Loading active sellers…
                </div>
              ) : (
                <select
                  id="fr-seller"
                  required
                  value={sellerId}
                  onChange={(e) => setSellerId(e.target.value)}
                >
                  <option value="">Choose a seller…</option>
                  {sellers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.storeName} ({s.sellerCode || formatSellerCode(s.id)})
                      {s.city ? ` — ${s.city}` : ""}
                      {s.financingPlanCount > 0 ? ` — ${s.financingPlanCount} plan(s)` : ""}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {sellerId && (
              <div className="wf-seller-info-panel" aria-live="polite">
                {loadingSellerData ? (
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.86rem", color: "#64748b" }}>
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    Refreshing seller settings, products, and plans…
                  </div>
                ) : sellerSettings ? (
                  <>
                    <div className="wf-seller-info-row">
                      <div>
                        <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: "#64748b" }}>
                          Selected Seller
                        </div>
                        <strong style={{ fontSize: "1rem", color: "#0f2c59" }}>
                          {sellerSettings.storeName}
                        </strong>
                        {sellerSettings.city && (
                          <span style={{ marginLeft: "8px", fontSize: "0.82rem", color: "#64748b" }}>
                            ({sellerSettings.city})
                          </span>
                        )}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "0.78rem", color: "#64748b", fontWeight: 600 }}>
                          Seller ID:
                        </span>
                        <button
                          type="button"
                          className="wf-copy-chip"
                          onClick={handleCopySellerId}
                          title="Copy unique Seller ID"
                        >
                          <span>{sellerSettings.sellerCode}</span>
                          {copiedSellerId ? (
                            <Check size={13} color="#15803d" aria-hidden="true" />
                          ) : (
                            <Copy size={13} aria-hidden="true" />
                          )}
                          <span>{copiedSellerId ? "Copied" : "Copy"}</span>
                        </button>
                      </div>
                    </div>

                    <div className="wf-seller-info-row" style={{ borderTop: "1px solid #e2e8f0", paddingTop: "10px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <Wrench size={15} color="#0f2c59" aria-hidden="true" />
                        <span style={{ fontSize: "0.86rem", fontWeight: 700, color: "#0f2c59" }}>
                          Installation Available:
                        </span>
                        <span
                          className={`wf-install-badge ${
                            sellerSettings.installationAvailable
                              ? "wf-install-badge--on"
                              : "wf-install-badge--off"
                          }`}
                        >
                          {sellerSettings.installationAvailable ? "ON" : "OFF"}
                        </span>
                      </div>
                    </div>

                    {sellerSettings.installationAvailable ? (
                      <label className="wf-checkbox-card">
                        <input
                          type="checkbox"
                          checked={requestInstallation}
                          onChange={(e) => setRequestInstallation(e.target.checked)}
                        />
                        <div>
                          <strong style={{ display: "block", fontSize: "0.88rem", color: "#0f2c59" }}>
                            Request solar system installation from this seller
                          </strong>
                          <span style={{ fontSize: "0.8rem", color: "#475569" }}>
                            Saved with this financing request independently of listed installation services.
                          </span>
                        </div>
                      </label>
                    ) : (
                      <div style={{ fontSize: "0.82rem", color: "#64748b", background: "#f1f5f9", padding: "8px 12px", borderRadius: "8px" }}>
                        This seller has installation turned <strong>OFF</strong> in their profile settings. Installation request is not available for this seller.
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            )}

            {/* FINANCING REQUEST MODE SELECTOR */}
            <div className="si-field">
              <label>Financing Request Mode</label>
              <div className="wf-mode-grid" role="tablist" aria-label="Financing request modes">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "EXISTING_PLAN"}
                  className={`wf-mode-btn${mode === "EXISTING_PLAN" ? " is-active" : ""}`}
                  onClick={() => handleSwitchMode("EXISTING_PLAN")}
                >
                  <strong>
                    <Calendar size={14} style={{ verticalAlign: "middle", marginRight: "5px" }} />
                    Existing Seller Plan
                  </strong>
                  <span>{sellerPlans.length} active plan(s)</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "SELLER_PRODUCTS"}
                  className={`wf-mode-btn${mode === "SELLER_PRODUCTS" ? " is-active" : ""}`}
                  onClick={() => handleSwitchMode("SELLER_PRODUCTS")}
                >
                  <strong>
                    <Package size={14} style={{ verticalAlign: "middle", marginRight: "5px" }} />
                    Select Seller Products
                  </strong>
                  <span>{sellerProducts.length} active product(s)</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "CUSTOM"}
                  className={`wf-mode-btn${mode === "CUSTOM" ? " is-active" : ""}`}
                  onClick={() => handleSwitchMode("CUSTOM")}
                >
                  <strong>
                    <SlidersHorizontal size={14} style={{ verticalAlign: "middle", marginRight: "5px" }} />
                    Custom Financing
                  </strong>
                  <span>Manual kW &amp; cost estimate</span>
                </button>
              </div>
            </div>

            {/* MODE 1: EXISTING SELLER PLAN */}
            {mode === "EXISTING_PLAN" && (
              <div className="si-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <label style={{ margin: 0 }}>Seller&apos;s Existing Financing Plans</label>
                  <button
                    type="button"
                    className="wf-icon-btn"
                    onClick={() => handleSwitchMode("CUSTOM")}
                  >
                    Switch to Custom Financing
                  </button>
                </div>

                {loadingSellerData ? (
                  <div style={{ fontSize: "0.86rem", color: "#64748b" }}>Loading seller financing plans…</div>
                ) : sellerPlans.length === 0 ? (
                  <div
                    style={{
                      padding: "14px",
                      borderRadius: "10px",
                      border: "1px dashed #cbd5e1",
                      background: "#f8fafc",
                      fontSize: "0.86rem",
                      color: "#475569",
                    }}
                  >
                    This seller has no predefined financing plans yet. Switch to{" "}
                    <strong>Select Seller Products</strong> or <strong>Custom Financing</strong> to submit your request.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    {sellerPlans.map((plan) => {
                      const isPicked = selectedPlanId === plan.id;
                      return (
                        <div key={plan.id} className={`wf-plan-card${isPicked ? " is-selected" : ""}`}>
                          <div className="wf-record-top">
                            <div>
                              <strong style={{ color: "#0f2c59", fontSize: "1rem" }}>
                                {plan.planTitle}
                              </strong>
                              {plan.description && (
                                <p style={{ margin: "3px 0 0", fontSize: "0.82rem", color: "#475569" }}>
                                  {plan.description}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              className={isPicked ? "mp-btn-primary" : "mp-btn-gold"}
                              onClick={() => handleSelectPlan(plan)}
                            >
                              {isPicked ? "✓ Selected Plan" : "Select This Plan"}
                            </button>
                          </div>

                          <div className="wf-meta-grid">
                            <div className="wf-meta-item">
                              <small>System Capacity</small>
                              <strong>{plan.systemCapacityKw > 0 ? `${plan.systemCapacityKw} kW` : "—"}</strong>
                            </div>
                            <div className="wf-meta-item">
                              <small>Estimated Cost</small>
                              <strong>{formatMarketplacePrice(plan.estimatedSystemCost || plan.totalProductPrice)}</strong>
                            </div>
                            <div className="wf-meta-item">
                              <small>Down Payment</small>
                              <strong>{formatMarketplacePrice(plan.downPayment)}</strong>
                            </div>
                            <div className="wf-meta-item">
                              <small>Duration</small>
                              <strong>{plan.durationMonths} months</strong>
                            </div>
                            <div className="wf-meta-item">
                              <small>Markup / Interest</small>
                              <strong>{plan.annualInterestRate}% / yr</strong>
                            </div>
                            <div className="wf-meta-item">
                              <small>Monthly Installment</small>
                              <strong>{formatMarketplacePrice(plan.monthlyInstallment)}</strong>
                            </div>
                            <div className="wf-meta-item">
                              <small>Total Payable</small>
                              <strong>{formatMarketplacePrice(plan.totalCostWithDownPayment)}</strong>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* MODE 2: SELECT SELLER PRODUCTS */}
            {mode === "SELLER_PRODUCTS" && (
              <div className="si-field">
                <label>Select Seller&apos;s Solar Products</label>
                <p style={{ margin: "0 0 6px", fontSize: "0.8rem", color: "#64748b" }}>
                  Stock is validated against availability only — no stock is deducted or reserved when submitting a financing request.
                </p>

                {loadingSellerData ? (
                  <div style={{ fontSize: "0.86rem", color: "#64748b" }}>Loading seller products…</div>
                ) : sellerProducts.length === 0 ? (
                  <div
                    style={{
                      padding: "14px",
                      borderRadius: "10px",
                      border: "1px dashed #cbd5e1",
                      background: "#f8fafc",
                      fontSize: "0.86rem",
                      color: "#475569",
                    }}
                  >
                    This seller has no active products listed yet. Switch to <strong>Custom Financing</strong> to enter your estimated cost manually.
                  </div>
                ) : (
                  <div className="wf-prod-pick-list">
                    {sellerProducts.map((prod) => {
                      const qty = selectedProductQtys[prod.id] || 0;
                      const isSelected = qty > 0;
                      const unitPrice = parsePrice(prod.price);
                      const outOfStock = prod.stock <= 0;
                      return (
                        <div
                          key={prod.id}
                          className={`wf-prod-pick-row${isSelected ? " is-selected" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={outOfStock}
                            aria-label={`Select ${prod.title}`}
                            onChange={() => toggleProduct(prod)}
                          />
                          <div>
                            <strong style={{ color: "#0f2c59", fontSize: "0.94rem", display: "block" }}>
                              {prod.title}
                            </strong>
                            <div style={{ fontSize: "0.8rem", color: "#64748b" }}>
                              {prod.brand ? `${prod.brand} · ` : ""}
                              {formatMarketplacePrice(unitPrice)} each ·{" "}
                              <span style={{ color: outOfStock ? "#b91c1c" : "#15803d", fontWeight: 600 }}>
                                {outOfStock ? "Out of stock" : `${prod.stock} in stock`}
                              </span>
                            </div>
                          </div>

                          <div className="wf-prod-pick-qty">
                            {isSelected ? (
                              <>
                                <label htmlFor={`qty-${prod.id}`} style={{ fontSize: "0.78rem", color: "#475569", margin: 0 }}>
                                  Qty:
                                </label>
                                <input
                                  id={`qty-${prod.id}`}
                                  type="number"
                                  min={1}
                                  max={prod.stock}
                                  step={1}
                                  value={qty}
                                  onChange={(e) => updateProductQty(prod, e.target.value)}
                                />
                                <strong style={{ color: "#0f2c59", fontSize: "0.86rem", minWidth: "96px", textAlign: "right" }}>
                                  {formatMarketplacePrice(unitPrice * qty)}
                                </strong>
                              </>
                            ) : (
                              <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                                {outOfStock ? "Unavailable" : "Select"}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {selectedProductEntries.length > 0 && (
                  <div className="wf-meta-item" style={{ background: "#eff6ff", borderColor: "#bfdbfe", marginTop: "6px" }}>
                    <small>Calculated Product Total ({selectedProductEntries.length} selected)</small>
                    <strong>{formatMarketplacePrice(productsTotalCost)}</strong>
                  </div>
                )}

                <div className="si-field" style={{ marginTop: "6px" }}>
                  <label htmlFor="fr-prod-cap">Estimated System Capacity (kW, optional)</label>
                  <input
                    id="fr-prod-cap"
                    type="number"
                    min={0.5}
                    max={1000}
                    step="0.1"
                    placeholder="e.g. 10"
                    value={systemCapacityKw}
                    onChange={(e) => setSystemCapacityKw(e.target.value)}
                  />
                </div>
              </div>
            )}

            {/* MODE 3: CUSTOM FINANCING */}
            {mode === "CUSTOM" && (
              <>
                <div className="si-field">
                  <label htmlFor="fr-name">Project / System Label</label>
                  <input
                    id="fr-name"
                    type="text"
                    placeholder="e.g. Home Rooftop 13 kW Solar System"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                  />
                </div>

                <div className="si-row-2">
                  <div className="si-field">
                    <label htmlFor="fr-capacity">System Capacity (kW)</label>
                    <input
                      id="fr-capacity"
                      type="number"
                      min={0.5}
                      max={1000}
                      step="0.1"
                      required
                      placeholder="e.g. 13"
                      value={systemCapacityKw}
                      onChange={(e) => setSystemCapacityKw(e.target.value)}
                    />
                  </div>
                  <div className="si-field">
                    <label htmlFor="fr-cost">Estimated System Cost (PKR)</label>
                    <input
                      id="fr-cost"
                      type="number"
                      min={1}
                      step="1"
                      required
                      placeholder="e.g. 1000000"
                      value={estimatedSystemCost}
                      onChange={(e) => setEstimatedSystemCost(e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {/* SELLER-DEFINED DOWN PAYMENT PERCENTAGES (shown for Custom & Seller Products) */}
            {mode !== "EXISTING_PLAN" && (
              <div className="si-field">
                <label>Preferred Down Payment Percentage</label>
                {loadingSellerData ? (
                  <div style={{ fontSize: "0.86rem", color: "#64748b" }}>
                    Loading seller&apos;s accepted down payment percentages…
                  </div>
                ) : enabledPercentages.length === 0 ? (
                  <div
                    style={{
                      padding: "12px 14px",
                      borderRadius: "10px",
                      border: "1px dashed #cbd5e1",
                      background: "#f8fafc",
                      fontSize: "0.85rem",
                      color: "#475569",
                    }}
                  >
                    This seller has not enabled specific down payment percentages yet. You can still submit your financing request and discuss down payment terms with the seller.
                  </div>
                ) : (
                  <>
                    <div className="wf-dp-grid" role="radiogroup" aria-label="Select down payment percentage">
                      {enabledPercentages.map((pct) => {
                        const amount =
                          effectiveTotalCost > 0
                            ? calculateDownPaymentAmount(effectiveTotalCost, pct)
                            : null;
                        const isSelected = selectedDownPaymentPct === pct;
                        return (
                          <button
                            key={pct}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            className={`wf-dp-option${isSelected ? " is-selected" : ""}`}
                            onClick={() => setSelectedDownPaymentPct(pct)}
                          >
                            <strong>{pct}% Down Payment</strong>
                            <span>
                              {amount !== null
                                ? formatMarketplacePrice(amount)
                                : "Enter cost / select products"}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {effectiveTotalCost > 0 && (
                      <div className="wf-table-wrap" style={{ marginTop: "8px" }}>
                        <table className="wf-table" style={{ minWidth: "320px" }}>
                          <thead>
                            <tr>
                              <th>Down Payment</th>
                              <th style={{ textAlign: "right" }}>Calculated Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {enabledPercentages.map((pct) => {
                              const amount = calculateDownPaymentAmount(effectiveTotalCost, pct);
                              const isSelected = selectedDownPaymentPct === pct;
                              return (
                                <tr
                                  key={pct}
                                  style={isSelected ? { background: "#eff6ff", fontWeight: 700 } : undefined}
                                >
                                  <td>
                                    {pct}% {isSelected ? "(Selected)" : ""}
                                  </td>
                                  <td style={{ textAlign: "right" }}>
                                    {formatMarketplacePrice(amount)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* DURATION & CONTACT */}
            <div className="si-row-2">
              <div className="si-field">
                <label htmlFor="fr-dur">Duration (Months)</label>
                <input
                  id="fr-dur"
                  type="number"
                  min={1}
                  max={120}
                  step={1}
                  disabled={mode === "EXISTING_PLAN" && Boolean(selectedPlan)}
                  value={mode === "EXISTING_PLAN" && selectedPlan ? selectedPlan.durationMonths : preferredDurationMonths}
                  onChange={(e) => setPreferredDurationMonths(e.target.value)}
                />
              </div>
              <div className="si-field">
                <label htmlFor="fr-phone">Contact Phone (optional)</label>
                <input
                  id="fr-phone"
                  type="tel"
                  placeholder="e.g. +92 300 1234567"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                />
              </div>
            </div>

            {/* LIVE MONTHLY INSTALLMENT CALCULATOR */}
            {liveCalculation && (
              <div className="wf-calc-box" aria-live="polite">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                  <strong style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#0f2c59", fontSize: "0.92rem" }}>
                    <Calculator size={16} aria-hidden="true" />
                    <span>Monthly Installment Calculator</span>
                  </strong>
                  <span style={{ fontSize: "0.76rem", fontWeight: 600, color: "#475569" }}>
                    {effectiveInterestRate > 0
                      ? `Includes ${effectiveInterestRate}% / yr markup`
                      : "Estimate excluding markup"}
                  </span>
                </div>

                <div className="wf-calc-highlight">
                  <span>Estimated Monthly Installment ({liveCalculation.durationMonths} mo)</span>
                  <strong>{formatMarketplacePrice(liveCalculation.monthlyInstallment)}</strong>
                </div>

                <div className="wf-meta-grid">
                  <div className="wf-meta-item">
                    <small>Total Cost</small>
                    <strong>{formatMarketplacePrice(liveCalculation.productPrice)}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Down Payment</small>
                    <strong>{formatMarketplacePrice(liveCalculation.downPayment)}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Remaining Balance</small>
                    <strong>{formatMarketplacePrice(liveCalculation.financedAmount)}</strong>
                  </div>
                  <div className="wf-meta-item">
                    <small>Total Payable</small>
                    <strong>{formatMarketplacePrice(liveCalculation.totalCostWithDownPayment)}</strong>
                  </div>
                </div>
              </div>
            )}

            <div className="si-field">
              <label htmlFor="fr-notes">Additional Notes (optional)</label>
              <textarea
                id="fr-notes"
                rows={3}
                placeholder="Installation timeline, inverter preference, rooftop type…"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="mp-btn-gold"
              disabled={submitting || isAuthLoading || loadingSellers || loadingSellerData}
            >
              <Send size={15} aria-hidden="true" />
              <span>{submitting ? "Submitting Request…" : "Submit Financing Request"}</span>
            </button>
          </form>
        </section>

        {/* DYNAMIC REQUEST SUMMARY */}
        <aside className="wf-card">
          <h2 style={{ marginTop: 0, fontSize: "1.1rem", color: "#0f2c59" }}>Request Summary</h2>
          <div className="wf-summary-row">
            <span>Selected Seller</span>
            <strong>{sellerSettings?.storeName || "None selected"}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Seller ID</span>
            <strong>{sellerSettings?.sellerCode || "—"}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Financing Mode</span>
            <strong>{MODE_LABELS[mode]}</strong>
          </div>
          {mode === "EXISTING_PLAN" && (
            <div className="wf-summary-row">
              <span>Selected Plan</span>
              <strong>{selectedPlan ? selectedPlan.planTitle : "None selected"}</strong>
            </div>
          )}
          {mode === "SELLER_PRODUCTS" && (
            <div style={{ padding: "8px 0", borderBottom: "1px solid #f1f5f9", fontSize: "0.86rem" }}>
              <div style={{ color: "#475569", marginBottom: "4px" }}>Selected Products</div>
              {selectedProductEntries.length === 0 ? (
                <strong style={{ color: "#0f2c59" }}>None selected</strong>
              ) : (
                <ul style={{ margin: 0, paddingLeft: "18px", color: "#0f2c59", fontWeight: 600 }}>
                  {selectedProductEntries.map((item) => (
                    <li key={item.product.id}>
                      {item.product.title} × {item.quantity} ({formatMarketplacePrice(item.subtotal)})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="wf-summary-row">
            <span>System Capacity</span>
            <strong>{effectiveCapacityDisplay}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Estimated Cost</span>
            <strong>{effectiveTotalCost > 0 ? formatMarketplacePrice(effectiveTotalCost) : "—"}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Down Payment</span>
            <strong>
              {mode === "EXISTING_PLAN" && selectedPlan
                ? formatMarketplacePrice(selectedPlan.downPayment)
                : selectedDownPaymentPct !== null
                  ? `${selectedDownPaymentPct}% (${formatMarketplacePrice(effectiveDownPaymentAmount)})`
                  : enabledPercentages.length > 0
                    ? "Select an option"
                    : "PKR 0 (Flexible)"}
            </strong>
          </div>
          <div className="wf-summary-row">
            <span>Remaining Balance</span>
            <strong>
              {liveCalculation
                ? formatMarketplacePrice(liveCalculation.financedAmount)
                : "—"}
            </strong>
          </div>
          <div className="wf-summary-row">
            <span>Duration</span>
            <strong>{effectiveDurationMonths > 0 ? `${effectiveDurationMonths} months` : "—"}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Monthly Installment</span>
            <strong>
              {liveCalculation
                ? formatMarketplacePrice(liveCalculation.monthlyInstallment)
                : "—"}
            </strong>
          </div>
          <div className="wf-summary-row">
            <span>Installation Available</span>
            <strong>
              {sellerSettings ? (sellerSettings.installationAvailable ? "ON" : "OFF") : "—"}
            </strong>
          </div>
          <div className="wf-summary-row" style={{ borderBottom: "none" }}>
            <span>Installation Preference</span>
            <strong>
              {sellerSettings?.installationAvailable
                ? requestInstallation
                  ? "Requested"
                  : "Not requested"
                : "Unavailable"}
            </strong>
          </div>

          <div
            style={{
              marginTop: "16px",
              padding: "12px",
              background: "#f8fafc",
              borderRadius: "10px",
              border: "1px solid #e2e8f0",
              fontSize: "0.83rem",
              color: "#475569",
            }}
          >
            SolarScope does not collect online payments or automatically deduct stock for financing requests. The seller reviews your request and responds with a final offer.
          </div>
        </aside>
      </div>
    </div>
  );
}
