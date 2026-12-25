"use client";

import { useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ShoppingCart,
  Trash2,
  Store,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";
import PublicMarketplaceHeader from "@/components/marketplace/PublicMarketplaceHeader";
import { formatMarketplacePrice } from "@/components/marketplace/MarketplaceCard";
import { useCart, type CartItem } from "@/context/CartContext";
import { getListingImage } from "@/lib/marketplace/utils";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/workflows.css";

export default function CartPage() {
  const router = useRouter();
  const { items, totalItems, totalAmount, updateQuantity, removeItem, clearCart } = useCart();

  // Group cart items by seller
  const groupedBySeller = useMemo(() => {
    const map = new Map<string, { sellerId: string; sellerName: string; items: CartItem[]; subtotal: number }>();
    for (const item of items) {
      const existing = map.get(item.sellerId) || {
        sellerId: item.sellerId,
        sellerName: item.sellerName || "SolarScope Seller",
        items: [],
        subtotal: 0,
      };
      existing.items.push(item);
      existing.subtotal += item.unitPrice * item.quantity;
      map.set(item.sellerId, existing);
    }
    return Array.from(map.values());
  }, [items]);

  return (
    <div className="mp-page">
      <PublicMarketplaceHeader />

      <section className="mp-hero" style={{ padding: "34px 24px" }}>
        <div className="mp-container">
          <span className="mp-eyebrow">Solar Marketplace</span>
          <h1 className="mp-title" style={{ marginBottom: "6px" }}>Shopping Cart</h1>
          <p className="mp-subtitle">
            Review your selected products grouped by seller before proceeding to checkout.
          </p>
        </div>
      </section>

      <main className="mp-main">
        <div className="mp-container">
          {items.length === 0 ? (
            <div className="mp-state-card">
              <div className="mp-state-icon">
                <ShoppingCart size={28} aria-hidden="true" />
              </div>
              <h2>Your Shopping Cart is Empty</h2>
              <p>
                Browse solar panels, inverters, batteries, and accessories in the Marketplace to add items to your cart.
              </p>
              <Link href="/marketplace" className="mp-btn-primary">
                <ArrowLeft size={15} aria-hidden="true" />
                <span>Continue Shopping</span>
              </Link>
            </div>
          ) : (
            <div className="wf-grid-2">
              <div>
                {groupedBySeller.map((group) => (
                  <section key={group.sellerId} className="wf-seller-group" aria-label={`Items from ${group.sellerName}`}>
                    <div className="wf-seller-group-head">
                      <Store size={16} aria-hidden="true" />
                      <span>Seller: {group.sellerName}</span>
                      <span style={{ marginLeft: "auto", fontSize: "0.85rem", color: "#475569" }}>
                        Seller Subtotal: {formatMarketplacePrice(group.subtotal)}
                      </span>
                    </div>

                    {group.items.map((item) => {
                      const img = getListingImage({
                        id: item.productId,
                        ownerId: item.sellerId,
                        kind: "PRODUCT",
                        title: item.title,
                        category: item.category,
                        description: "",
                        price: String(item.unitPrice),
                        imageDataUrl: item.imageDataUrl || undefined,
                        status: "ACTIVE",
                        createdAt: "",
                        updatedAt: "",
                      });
                      const subtotal = item.unitPrice * item.quantity;

                      return (
                        <div key={item.productId} className="wf-cart-row">
                          <div className="wf-cart-thumb">
                            <Image src={img} alt={item.title} fill style={{ objectFit: "cover" }} unoptimized />
                          </div>

                          <div>
                            <Link
                              href={`/marketplace/${encodeURIComponent(item.productId)}`}
                              style={{ fontWeight: 700, color: "#0f2c59", textDecoration: "none" }}
                            >
                              {item.title}
                            </Link>
                            <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "3px" }}>
                              {item.category} · Unit Price: {formatMarketplacePrice(item.unitPrice)}
                            </div>
                            <div style={{ fontSize: "0.78rem", color: "#15803d", marginTop: "2px" }}>
                              {item.stock} available in stock
                            </div>
                          </div>

                          <div className="wf-qty-ctrl" aria-label={`Quantity for ${item.title}`}>
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${item.title}`}
                              onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                              disabled={item.quantity <= 1}
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={item.stock}
                              value={item.quantity}
                              onChange={(e) => updateQuantity(item.productId, Number(e.target.value) || 1)}
                              aria-label={`Quantity input for ${item.title}`}
                            />
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${item.title}`}
                              onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                              disabled={item.quantity >= item.stock}
                            >
                              +
                            </button>
                          </div>

                          <div style={{ fontWeight: 800, color: "#0f2c59", whiteSpace: "nowrap" }}>
                            {formatMarketplacePrice(subtotal)}
                          </div>

                          <button
                            type="button"
                            className="wf-btn-danger"
                            onClick={() => removeItem(item.productId)}
                            aria-label={`Remove ${item.title}`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>
                      );
                    })}
                  </section>
                ))}

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  <Link href="/marketplace" className="mp-btn-outline">
                    <ArrowLeft size={15} aria-hidden="true" />
                    <span>Continue Shopping</span>
                  </Link>
                  <button type="button" className="mp-btn-outline" onClick={clearCart}>
                    Clear Cart
                  </button>
                </div>
              </div>

              <aside className="wf-card">
                <h2 style={{ margin: "0 0 14px", fontSize: "1.15rem", color: "#0f2c59" }}>
                  Order Summary
                </h2>
                <div className="wf-summary-row">
                  <span>Items ({totalItems})</span>
                  <strong>{formatMarketplacePrice(totalAmount)}</strong>
                </div>
                <div className="wf-summary-row">
                  <span>Sellers</span>
                  <strong>{groupedBySeller.length}</strong>
                </div>
                <div className="wf-summary-total">
                  <span>Total</span>
                  <span>{formatMarketplacePrice(totalAmount)}</span>
                </div>
                <button
                  type="button"
                  className="mp-btn-gold"
                  style={{ width: "100%" }}
                  onClick={() => router.push("/checkout")}
                >
                  <span>Proceed to Checkout</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </aside>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
