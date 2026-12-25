"use client";

import { useContext, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Store,
  MapPin,
  Mail,
  Phone,
  Package,
  Wrench,
  AlertCircle,
  Loader2,
  CheckCircle2,
  ShoppingCart,
} from "lucide-react";
import PublicMarketplaceHeader from "@/components/marketplace/PublicMarketplaceHeader";
import {
  formatMarketplacePrice,
  type PublicMarketplaceItem,
} from "@/components/marketplace/MarketplaceCard";
import { AuthContext } from "@/providers/AuthContext";
import { useCart } from "@/context/CartContext";
import { getListingImage } from "@/lib/marketplace/utils";
import "../marketplace.css";

export default function ListingDetailClient() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const auth = useContext(AuthContext);
  const { addItem } = useCart();

  const listingId = String(params?.id || "");
  const initialAction = searchParams.get("action");

  const [listing, setListing] = useState<PublicMarketplaceItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);

  // Order Now form state (for products only; services use dedicated /services/[id]/request page)
  const [showActionForm, setShowActionForm] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [addedToCartMsg, setAddedToCartMsg] = useState("");

  useEffect(() => {
    if (!listingId) return;
    let active = true;
    setIsLoading(true);
    setError("");
    setNotFound(false);

    fetch(`/api/marketplace/${encodeURIComponent(listingId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 404 || res.status === 400) {
          setNotFound(true);
          return;
        }
        const data = await res.json();
        if (!res.ok || !data.listing) {
          throw new Error(data.error || "Could not load listing details.");
        }
        setListing(data.listing);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load listing details.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [listingId]);

  useEffect(() => {
    if (!listing || !auth?.isAuthenticated) return;
    if (listing.kind === "PRODUCT" && initialAction === "order" && Number(listing.stock ?? 0) > 0) {
      setShowActionForm(true);
    }
  }, [auth?.isAuthenticated, initialAction, listing]);

  function handleAddToCart() {
    if (!listing || listing.kind !== "PRODUCT" || Number(listing.stock ?? 0) <= 0) return;
    const unitPrice = parseFloat(String(listing.price || "0").replace(/[^0-9.]/g, "")) || 0;
    addItem(
      {
        productId: listing.id,
        sellerId: listing.ownerId,
        sellerName: listing.sellerCompany || listing.sellerName || "SolarScope Seller",
        title: listing.title,
        category: listing.category,
        unitPrice,
        stock: Number(listing.stock ?? 0),
        imageDataUrl: listing.imageDataUrl || null,
      },
      1
    );
    setAddedToCartMsg("Added to cart!");
    window.setTimeout(() => setAddedToCartMsg(""), 3000);
  }

  function handleProtectedActionClick() {
    if (!listing) return;
    if (listing.kind === "SERVICE") {
      const serviceReqPath = `/services/${encodeURIComponent(listing.id)}/request`;
      if (!auth?.isAuthenticated) {
        router.push(`/login?next=${encodeURIComponent(serviceReqPath)}`);
        return;
      }
      router.push(serviceReqPath);
      return;
    }

    if (!auth?.isAuthenticated) {
      const target = `/marketplace/${encodeURIComponent(listing.id)}?action=order`;
      router.push(`/login?next=${encodeURIComponent(target)}`);
      return;
    }
    if (auth.user?.role !== "BUYER") {
      setActionError("Please sign in with a Buyer account to place product orders.");
      return;
    }
    setActionError("");
    setActionSuccess("");
    setShowActionForm(true);
  }

  async function handleSubmitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!listing || submitting) return;

    const cleanAddr = address.trim();
    const cleanPhone = phone.trim();
    if (cleanAddr.length < 10) {
      setActionError("Please provide a complete delivery address (at least 10 characters).");
      return;
    }
    const digits = cleanPhone.replace(/\D/g, "").length;
    if (!/^[+()\d\s-]{7,20}$/.test(cleanPhone) || digits < 7 || digits > 15) {
      setActionError("Please enter a valid contact phone number (7 to 15 digits).");
      return;
    }

    setActionError("");
    setActionSuccess("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/marketplace/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: listing.id,
          quantity,
          deliveryAddress: cleanAddr,
          contactPhone: cleanPhone,
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not place order.");
      }
      setActionSuccess("Order submitted successfully! Track it in My Orders.");
      if (typeof data.remainingStock === "number") {
        setListing((prev) => (prev ? { ...prev, stock: data.remainingStock } : prev));
      }
      setShowActionForm(false);
      setAddress("");
      setPhone("");
      setNotes("");
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Order failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const isProduct = listing?.kind === "PRODUCT";
  const stockCount = Number(listing?.stock ?? 0);
  const outOfStock = isProduct && stockCount <= 0;
  const sellerDisplay = listing?.sellerCompany || listing?.sellerName || "SolarScope Seller";

  return (
    <div className="mp-page">
      <PublicMarketplaceHeader />

      <main className="mp-main">
        <div className="mp-container">
          <Link href="/marketplace" className="mp-breadcrumb">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to Marketplace</span>
          </Link>

          {isLoading ? (
            <div className="mp-state-card" role="status">
              <div className="mp-state-icon">
                <Loader2 size={26} className="animate-spin" aria-hidden="true" />
              </div>
              <h2>Loading Details…</h2>
              <p>Fetching listing details from SolarScope.</p>
            </div>
          ) : notFound ? (
            <div className="mp-state-card">
              <div className="mp-state-icon mp-state-icon--error">
                <AlertCircle size={26} aria-hidden="true" />
              </div>
              <h2>Listing Not Found</h2>
              <p>This product or service is unavailable or may have been removed.</p>
              <Link href="/marketplace" className="mp-btn-primary">
                Browse Marketplace
              </Link>
            </div>
          ) : error || !listing ? (
            <div className="mp-state-card" role="alert">
              <div className="mp-state-icon mp-state-icon--error">
                <AlertCircle size={26} aria-hidden="true" />
              </div>
              <h2>Error Loading Listing</h2>
              <p>{error || "Could not load details right now."}</p>
              <Link href="/marketplace" className="mp-btn-outline">
                Return to Marketplace
              </Link>
            </div>
          ) : (
            <div className="mp-detail-grid">
              <div className="mp-detail-media">
                <Image
                  src={getListingImage(listing)}
                  alt={listing.title}
                  fill
                  style={{ objectFit: "cover" }}
                  unoptimized
                />
              </div>

              <div className="mp-detail-panel">
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  <span
                    className={`mp-card-badge ${isProduct ? "mp-card-badge--product" : "mp-card-badge--service"}`}
                    style={{ position: "static" }}
                  >
                    {isProduct ? (
                      <>
                        <Package size={12} aria-hidden="true" /> Product
                      </>
                    ) : (
                      <>
                        <Wrench size={12} aria-hidden="true" /> Service
                      </>
                    )}
                  </span>
                  <span className="mp-card-category">{listing.category}</span>
                </div>

                <h1 className="mp-detail-title">{listing.title}</h1>
                <div className="mp-detail-price">{formatMarketplacePrice(listing.price)}</div>

                {listing.description ? (
                  <p className="mp-detail-desc">{listing.description}</p>
                ) : (
                  <p className="mp-detail-desc" style={{ color: "#64748b" }}>
                    No additional description provided by the seller.
                  </p>
                )}

                <div className="mp-specs-grid">
                  <div className="mp-spec-item">
                    <div className="mp-spec-label">Category</div>
                    <div className="mp-spec-val">{listing.category}</div>
                  </div>

                  {isProduct ? (
                    <>
                      <div className="mp-spec-item">
                        <div className="mp-spec-label">Availability</div>
                        <div
                          className="mp-spec-val"
                          style={{ color: outOfStock ? "#b91c1c" : "#15803d" }}
                        >
                          {outOfStock ? "Out of stock" : `In stock (${stockCount} available)`}
                        </div>
                      </div>
                      {listing.brand && (
                        <div className="mp-spec-item">
                          <div className="mp-spec-label">Brand</div>
                          <div className="mp-spec-val">{listing.brand}</div>
                        </div>
                      )}
                    </>
                  ) : (
                    listing.coverageArea && (
                      <div className="mp-spec-item">
                        <div className="mp-spec-label">Service Region</div>
                        <div className="mp-spec-val">{listing.coverageArea}</div>
                      </div>
                    )
                  )}
                </div>

                {addedToCartMsg && (
                  <div className="mp-alert mp-alert--success" role="status" style={{ marginBottom: "14px", display: "flex", gap: "8px", alignItems: "center", justifyContent: "space-between" }}>
                    <span>{addedToCartMsg}</span>
                    <Link href="/cart" style={{ fontWeight: 700, color: "#166534" }}>View Cart</Link>
                  </div>
                )}

                {actionSuccess && (
                  <div className="mp-alert mp-alert--success" role="status" style={{ marginBottom: "14px", display: "flex", gap: "8px", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
                      <CheckCircle2 size={17} aria-hidden="true" />
                      {actionSuccess}
                    </span>
                    <Link href="/orders" style={{ fontWeight: 700, color: "#166534" }}>My Orders</Link>
                  </div>
                )}

                {actionError && !showActionForm && (
                  <div className="mp-alert mp-alert--error" role="alert" style={{ marginBottom: "14px" }}>
                    {actionError}
                  </div>
                )}

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  {isProduct && (
                    <button
                      type="button"
                      className="mp-btn-primary"
                      style={{ flex: "0 0 auto" }}
                      disabled={outOfStock}
                      onClick={handleAddToCart}
                    >
                      <ShoppingCart size={15} aria-hidden="true" />
                      <span>{outOfStock ? "Out of Stock" : "Add to Cart"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="mp-btn-gold"
                    disabled={isProduct && outOfStock}
                    onClick={handleProtectedActionClick}
                  >
                    {isProduct ? (outOfStock ? "Out of Stock" : "Order Now") : "Request Service"}
                  </button>

                  <Link href={`/sellers/${encodeURIComponent(listing.ownerId)}`} className="mp-btn-outline">
                    <Store size={15} aria-hidden="true" />
                    <span>View Seller</span>
                  </Link>
                </div>

                {showActionForm && isProduct && (
                  <form className="mp-action-form" onSubmit={handleSubmitOrder} noValidate>
                    <h3>Place Product Order</h3>

                    {actionError && (
                      <div className="mp-alert mp-alert--error" role="alert">
                        {actionError}
                      </div>
                    )}

                    <div className="mp-form-field">
                      <label htmlFor="order-qty">Quantity (max {stockCount})</label>
                      <input
                        id="order-qty"
                        type="number"
                        min={1}
                        max={Math.max(1, stockCount)}
                        value={quantity}
                        required
                        onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                      />
                    </div>

                    <div className="mp-form-field">
                      <label htmlFor="action-address">Delivery Address *</label>
                      <input
                        id="action-address"
                        type="text"
                        required
                        placeholder="Enter street address and city"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                      />
                    </div>

                    <div className="mp-form-field">
                      <label htmlFor="action-phone">Contact Phone *</label>
                      <input
                        id="action-phone"
                        type="tel"
                        required
                        placeholder="e.g. +92 300 0000000"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>

                    <div className="mp-form-field">
                      <label htmlFor="action-notes">Notes (optional)</label>
                      <textarea
                        id="action-notes"
                        rows={3}
                        placeholder="Any additional details for the seller…"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </div>

                    <div style={{ display: "flex", gap: "10px" }}>
                      <button type="submit" className="mp-btn-gold" disabled={submitting}>
                        {submitting ? "Submitting…" : "Confirm Order"}
                      </button>
                      <button
                        type="button"
                        className="mp-btn-outline"
                        onClick={() => setShowActionForm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {/* Seller Information Box */}
                <div className="mp-seller-box">
                  <h3>Seller Information</h3>
                  <div className="mp-seller-name">{sellerDisplay}</div>
                  <div className="mp-seller-meta">
                    {listing.sellerName && listing.sellerCompany && listing.sellerName !== listing.sellerCompany && (
                      <span className="mp-seller-meta-row">
                        <Store size={14} aria-hidden="true" />
                        <span>{listing.sellerName}</span>
                      </span>
                    )}
                    {listing.sellerCity && (
                      <span className="mp-seller-meta-row">
                        <MapPin size={14} aria-hidden="true" />
                        <span>{listing.sellerCity}</span>
                      </span>
                    )}
                    {listing.sellerEmail && (
                      <span className="mp-seller-meta-row">
                        <Mail size={14} aria-hidden="true" />
                        <span>{listing.sellerEmail}</span>
                      </span>
                    )}
                    {listing.sellerPhone && (
                      <span className="mp-seller-meta-row">
                        <Phone size={14} aria-hidden="true" />
                        <span>{listing.sellerPhone}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
