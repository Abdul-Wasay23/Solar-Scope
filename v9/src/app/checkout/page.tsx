"use client";

import { useContext, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ShoppingCart,
  Store,
} from "lucide-react";
import PublicMarketplaceHeader from "@/components/marketplace/PublicMarketplaceHeader";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import { useCart } from "@/context/CartContext";
import { AuthContext } from "@/providers/AuthContext";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/workflows.css";

type CheckoutStep = "DETAILS" | "REVIEW" | "CONFIRMED";

const PHONE_REGEX = /^[+()\d\s-]{7,20}$/;

export default function CheckoutPage() {
  const router = useRouter();
  const auth = useContext(AuthContext);
  const { items, totalAmount, clearCart } = useCart();

  const [step, setStep] = useState<CheckoutStep>("DETAILS");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmedOrders, setConfirmedOrders] = useState<any[]>([]);
  const [confirmedTotal, setConfirmedTotal] = useState(0);

  function validateDetails(): boolean {
    const cleanAddr = deliveryAddress.trim();
    const cleanPhone = contactPhone.trim();
    if (cleanAddr.length < 10) {
      setError("Please enter a complete delivery address (at least 10 characters).");
      return false;
    }
    const digits = cleanPhone.replace(/\D/g, "").length;
    if (!PHONE_REGEX.test(cleanPhone) || digits < 7 || digits > 15) {
      setError("Please enter a valid contact phone number (7 to 15 digits).");
      return false;
    }
    setError("");
    return true;
  }

  function handleContinueToReview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!auth?.isAuthenticated) {
      router.push(`/login?next=${encodeURIComponent("/checkout")}`);
      return;
    }
    if (auth.user?.role !== "BUYER") {
      setError("Please sign in with a Buyer account to complete checkout.");
      return;
    }
    if (validateDetails()) {
      setStep("REVIEW");
    }
  }

  async function handlePlaceOrder() {
    if (submitting) return;
    if (!auth?.isAuthenticated) {
      router.push(`/login?next=${encodeURIComponent("/checkout")}`);
      return;
    }
    if (auth.user?.role !== "BUYER") {
      setError("Only Buyer accounts can place product orders.");
      return;
    }
    if (!validateDetails()) {
      setStep("DETAILS");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/marketplace/orders/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          deliveryAddress: deliveryAddress.trim(),
          contactPhone: contactPhone.trim(),
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to place order. Please review your cart.");
      }

      setConfirmedOrders(Array.isArray(data.orders) ? data.orders : []);
      setConfirmedTotal(Number(data.grandTotal || totalAmount));
      clearCart();
      setStep("CONFIRMED");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Order placement failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mp-page">
      <PublicMarketplaceHeader />

      <section className="mp-hero" style={{ padding: "32px 24px" }}>
        <div className="mp-container">
          <span className="mp-eyebrow">Solar Marketplace Checkout</span>
          <h1 className="mp-title" style={{ marginBottom: "6px" }}>Checkout</h1>
          <p className="mp-subtitle">
            Complete your delivery details, review your order, and place your request with the seller(s).
          </p>
        </div>
      </section>

      <main className="mp-main">
        <div className="mp-container">
          <div className="wf-stepper" aria-label="Checkout progress">
            <span className={`wf-step ${step === "DETAILS" ? "is-active" : "is-done"}`}>
              1. Delivery Details
            </span>
            <span className={`wf-step ${step === "REVIEW" ? "is-active" : step === "CONFIRMED" ? "is-done" : ""}`}>
              2. Order Review
            </span>
            <span className={`wf-step ${step === "CONFIRMED" ? "is-active" : ""}`}>
              3. Order Confirmation
            </span>
          </div>

          {step === "CONFIRMED" ? (
            <div className="mp-state-card" role="status">
              <div className="mp-state-icon" style={{ background: "#dcfce7", color: "#15803d" }}>
                <CheckCircle2 size={30} aria-hidden="true" />
              </div>
              <h2>Order Confirmation</h2>
              <p>
                Your {confirmedOrders.length} order{confirmedOrders.length === 1 ? "" : "s"} totaling{" "}
                <strong>{formatMarketplacePrice(confirmedTotal)}</strong> have been submitted and sent to the respective seller(s).
              </p>

              <div style={{ maxWidth: "560px", margin: "18px auto 24px", textAlign: "left" }}>
                {confirmedOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="wf-summary-row"
                    style={{ border: "1px solid #e2e8f0", borderRadius: "8px", padding: "10px 14px", marginBottom: "8px" }}
                  >
                    <span>
                      <strong>Order #{ord.id}</strong> — {ord.productTitle} (×{ord.quantity})
                    </span>
                    <strong>{formatMarketplacePrice(ord.total_price)}</strong>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
                <Link href="/orders" className="mp-btn-gold">
                  View My Orders
                </Link>
                <Link href="/marketplace" className="mp-btn-outline">
                  Continue Shopping
                </Link>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="mp-state-card">
              <div className="mp-state-icon">
                <ShoppingCart size={28} aria-hidden="true" />
              </div>
              <h2>No Items Ready for Checkout</h2>
              <p>Your cart is empty. Add products before proceeding to checkout.</p>
              <Link href="/marketplace" className="mp-btn-primary">
                Browse Marketplace
              </Link>
            </div>
          ) : (
            <div className="wf-grid-2">
              <section className="wf-card">
                {error && (
                  <div className="mp-alert mp-alert--error" role="alert" style={{ marginBottom: "16px" }}>
                    {error}
                  </div>
                )}

                {!auth?.isAuthenticated && (
                  <div className="m3-disclaimer-banner" style={{ marginBottom: "16px" }}>
                    <span>
                      Please{" "}
                      <Link href={`/login?next=${encodeURIComponent("/checkout")}`} style={{ fontWeight: 700, color: "#0f2c59" }}>
                        Sign In as a Buyer
                      </Link>{" "}
                      to place your order. Your cart items will be preserved.
                    </span>
                  </div>
                )}

                {step === "DETAILS" ? (
                  <form className="si-form" onSubmit={handleContinueToReview} noValidate style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                    <h2 style={{ margin: 0, color: "#0f2c59" }}>Delivery Information</h2>

                    <div className="mp-form-field">
                      <label htmlFor="co-address">Delivery Address *</label>
                      <textarea
                        id="co-address"
                        rows={3}
                        required
                        placeholder="House / Street / Area / City (at least 10 characters)"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                      />
                    </div>

                    <div className="mp-form-field">
                      <label htmlFor="co-phone">Contact Phone *</label>
                      <input
                        id="co-phone"
                        type="tel"
                        required
                        placeholder="e.g. +92 300 1234567"
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                      />
                    </div>

                    <div className="mp-form-field">
                      <label htmlFor="co-notes">Order Notes (optional)</label>
                      <textarea
                        id="co-notes"
                        rows={2}
                        placeholder="Delivery instructions or questions for the seller"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </div>

                    <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                      <Link href="/cart" className="mp-btn-outline">
                        <ArrowLeft size={15} aria-hidden="true" />
                        <span>Back to Cart</span>
                      </Link>
                      <button type="submit" className="mp-btn-gold">
                        <span>Review Order</span>
                        <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </form>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                    <h2 style={{ margin: 0, color: "#0f2c59" }}>Review &amp; Confirm Order</h2>

                    <div className="wf-meta-grid">
                      <div className="wf-meta-item">
                        <small>Delivery Address</small>
                        <strong>{deliveryAddress}</strong>
                      </div>
                      <div className="wf-meta-item">
                        <small>Contact Phone</small>
                        <strong>{contactPhone}</strong>
                      </div>
                    </div>

                    {notes.trim() && (
                      <div className="wf-meta-item">
                        <small>Notes</small>
                        <strong>{notes}</strong>
                      </div>
                    )}

                    <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "8px" }}>
                      <button
                        type="button"
                        className="mp-btn-outline"
                        disabled={submitting}
                        onClick={() => setStep("DETAILS")}
                      >
                        <ArrowLeft size={15} aria-hidden="true" />
                        <span>Edit Details</span>
                      </button>
                      <button
                        type="button"
                        className="mp-btn-gold"
                        disabled={submitting}
                        onClick={handlePlaceOrder}
                      >
                        {submitting ? "Placing Order…" : "Place Order"}
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <aside className="wf-card">
                <h2 style={{ margin: "0 0 12px", fontSize: "1.1rem", color: "#0f2c59" }}>
                  Items in Order
                </h2>
                {items.map((item) => (
                  <div key={item.productId} className="wf-summary-row" style={{ alignItems: "flex-start" }}>
                    <div>
                      <strong style={{ color: "#0f2c59" }}>{item.title}</strong>
                      <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                        <Store size={11} style={{ verticalAlign: "middle", marginRight: "3px" }} />
                        {item.sellerName} · Qty {item.quantity} × {formatMarketplacePrice(item.unitPrice)}
                      </div>
                    </div>
                    <strong>{formatMarketplacePrice(item.unitPrice * item.quantity)}</strong>
                  </div>
                ))}
                <div className="wf-summary-total">
                  <span>Grand Total</span>
                  <span>{formatMarketplacePrice(totalAmount)}</span>
                </div>
              </aside>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
