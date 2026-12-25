"use client";

import Link from "next/link";
import Image from "next/image";
import { MapPin, Store, ArrowRight, Package, Wrench } from "lucide-react";
import { getListingImage } from "@/lib/marketplace/utils";
import type { MarketplaceListing } from "@/context/MarketplaceContext";

export type PublicMarketplaceItem = MarketplaceListing & {
  hasInstallmentPlan?: boolean;
};

export function formatMarketplacePrice(price: string | number | undefined): string {
  const num = Number(String(price ?? "").replace(/[^0-9.]/g, ""));
  if (Number.isFinite(num) && num > 0) {
    return `PKR ${num.toLocaleString("en-PK")}`;
  }
  const raw = String(price ?? "").trim();
  return raw || "Price on request";
}

export default function MarketplaceCard({ item }: { item: PublicMarketplaceItem }) {
  const isProduct = item.kind === "PRODUCT";
  const stockCount = Number(item.stock ?? 0);
  const outOfStock = isProduct && stockCount <= 0;
  const sellerDisplay = item.sellerCompany || item.sellerName || "SolarScope Seller";
  const detailHref = `/marketplace/${encodeURIComponent(item.id)}`;
  const requestHref = `/services/${encodeURIComponent(item.id)}/request`;

  return (
    <article className="mp-card">
      <div className="mp-card-media">
        <span className={`mp-card-badge ${isProduct ? "mp-card-badge--product" : "mp-card-badge--service"}`}>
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

        <Image
          src={getListingImage(item)}
          alt={item.title}
          fill
          style={{ objectFit: "cover" }}
          unoptimized
        />
      </div>

      <div className="mp-card-body">
        <div className="mp-card-category-row">
          <span className="mp-card-category">{item.category}</span>
          {isProduct && item.brand && (
            <span className="mp-card-brand">{item.brand}</span>
          )}
        </div>

        <h3 className="mp-card-title">{item.title}</h3>

        {item.description && (
          <p className="mp-card-desc">
            {item.description.length > 110
              ? `${item.description.slice(0, 110).trim()}…`
              : item.description}
          </p>
        )}

        <div className="mp-card-meta">
          <span className="mp-card-seller">
            <Store size={13} aria-hidden="true" />
            <span>{sellerDisplay}</span>
          </span>

          {isProduct ? (
            <span className={`mp-card-stock ${outOfStock ? "is-out" : "is-in"}`}>
              {outOfStock ? "Out of stock" : `In stock (${stockCount})`}
            </span>
          ) : item.coverageArea ? (
            <span className="mp-card-region">
              <MapPin size={13} aria-hidden="true" />
              <span>{item.coverageArea}</span>
            </span>
          ) : null}
        </div>

        <div className="mp-card-footer">
          <div className="mp-card-price">{formatMarketplacePrice(item.price)}</div>
          <div className="mp-card-actions">
            <Link href={detailHref} className="mp-btn-primary">
              <span>View Details</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            {!isProduct && (
              <Link href={requestHref} className="mp-btn-outline">
                Request Service
              </Link>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
