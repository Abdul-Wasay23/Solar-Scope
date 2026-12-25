"use client";

import { useContext, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Loader2, AlertCircle, Wrench } from "lucide-react";
import PublicMarketplaceHeader from "@/components/marketplace/PublicMarketplaceHeader";
import {
  formatMarketplacePrice,
  type PublicMarketplaceItem,
} from "@/components/marketplace/MarketplaceCard";
import { AuthContext } from "@/providers/AuthContext";
import "@/app/marketplace/marketplace.css";
import "@/app/marketplace/workflows.css";

const PHONE_REGEX = /^[+()\d\s-]{7,20}$/;

export default function ServiceRequestPage() {
  const params = useParams();
  const router = useRouter();
  const auth = useContext(AuthContext);
  const serviceId = String(params?.id || "");

  const [service, setService] = useState<PublicMarketplaceItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [preferredDate, setPreferredDate] = useState("");
  const [siteAddress, setSiteAddress] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedRequestId, setSubmittedRequestId] = useState<number | null>(null);

  useEffect(() => {
    if (!auth?.isLoading && !auth?.isAuthenticated) {
      const target = `/services/${encodeURIComponent(serviceId)}/request`;
      router.replace(`/login?next=${encodeURIComponent(target)}`);
    }
  }, [auth?.isAuthenticated, auth?.isLoading, router, serviceId]);

  useEffect(() => {
    if (!serviceId) return;
    let active = true;
    setIsLoading(true);
    fetch(`/api/marketplace/${encodeURIComponent(serviceId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setNotFound(true);
          return;
        }
        const data = await res.json();
        if (!data.listing || data.listing.kind !== "SERVICE") {
          setNotFound(true);
          return;
        }
        setService(data.listing);
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [serviceId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!service || submitting) return;

    if (auth?.user?.role !== "BUYER") {
      setError("Only Buyer accounts can submit service requests.");
      return;
    }

    const cleanAddr = siteAddress.trim();
    const cleanPhone = contactPhone.trim();
    if (cleanAddr.length < 10) {
      setError("Please enter a complete site address (at least 10 characters).");
      return;
    }
    const digits = cleanPhone.replace(/\D/g, "").length;
    if (!PHONE_REGEX.test(cleanPhone) || digits < 7 || digits > 15) {
      setError("Please enter a valid contact phone number (7 to 15 digits).");
      return;
    }

    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/marketplace/service-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: service.id,
          preferredDate: preferredDate || undefined,
          siteAddress: cleanAddr,
          contactPhone: cleanPhone,
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not submit service request.");
      }
      setSubmittedRequestId(Number(data.request?.id || 0));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit request.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mp-page">
      <PublicMarketplaceHeader />

      <main className="mp-main">
        <div className="mp-container" style={{ maxWidth: "780px" }}>
          <Link href={`/marketplace/${encodeURIComponent(serviceId)}`} className="mp-breadcrumb">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to Service Details</span>
          </Link>

          {isLoading ? (
            <div className="mp-state-card" role="status">
              <div className="mp-state-icon">
                <Loader2 size={26} className="animate-spin" aria-hidden="true" />
              </div>
              <h2>Loading Service…</h2>
            </div>
          ) : notFound || !service ? (
            <div className="mp-state-card">
              <div className="mp-state-icon mp-state-icon--error">
                <AlertCircle size={26} aria-hidden="true" />
              </div>
              <h2>Service Not Found</h2>
              <p>This service listing is unavailable or no longer active.</p>
              <Link href="/marketplace?kind=SERVICE" className="mp-btn-primary">
                Browse Solar Services
              </Link>
            </div>
          ) : submittedRequestId !== null ? (
            <div className="mp-state-card" role="status">
              <div className="mp-state-icon" style={{ background: "#dcfce7", color: "#15803d" }}>
                <CheckCircle2 size={30} aria-hidden="true" />
              </div>
              <h2>Service Request Submitted</h2>
              <p>
                Your request {submittedRequestId ? `(#${submittedRequestId})` : ""} for{" "}
                <strong>{service.title}</strong> has been sent to{" "}
                <strong>{service.sellerCompany || service.sellerName}</strong>.
              </p>
              <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
                <Link href="/service-requests" className="mp-btn-gold">
                  View My Service Requests
                </Link>
                <Link href="/marketplace?kind=SERVICE" className="mp-btn-outline">
                  Browse More Services
                </Link>
              </div>
            </div>
          ) : (
            <div className="wf-card">
              <div style={{ display: "flex", gap: "12px", alignItems: "center", marginBottom: "16px" }}>
                <span className="mp-state-icon" style={{ marginBottom: 0, width: "44px", height: "44px" }}>
                  <Wrench size={20} aria-hidden="true" />
                </span>
                <div>
                  <h1 style={{ margin: 0, fontSize: "1.4rem", color: "#0f2c59" }}>
                    Request Service: {service.title}
                  </h1>
                  <div style={{ fontSize: "0.88rem", color: "#64748b" }}>
                    Seller: {service.sellerCompany || service.sellerName} · {formatMarketplacePrice(service.price)}
                    {service.coverageArea ? ` · ${service.coverageArea}` : ""}
                  </div>
                </div>
              </div>

              {error && (
                <div className="mp-alert mp-alert--error" role="alert" style={{ marginBottom: "14px" }}>
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <div className="mp-form-field">
                  <label htmlFor="sr-date">Preferred Date (optional)</label>
                  <input
                    id="sr-date"
                    type="date"
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                  />
                </div>

                <div className="mp-form-field">
                  <label htmlFor="sr-address">Site Address *</label>
                  <textarea
                    id="sr-address"
                    rows={3}
                    required
                    placeholder="Enter the property / site address where the service is needed"
                    value={siteAddress}
                    onChange={(e) => setSiteAddress(e.target.value)}
                  />
                </div>

                <div className="mp-form-field">
                  <label htmlFor="sr-phone">Contact Phone *</label>
                  <input
                    id="sr-phone"
                    type="tel"
                    required
                    placeholder="e.g. +92 300 1234567"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                  />
                </div>

                <div className="mp-form-field">
                  <label htmlFor="sr-notes">Notes (optional)</label>
                  <textarea
                    id="sr-notes"
                    rows={3}
                    placeholder="Roof details, system size, or preferred time window…"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  <button type="submit" className="mp-btn-gold" disabled={submitting}>
                    {submitting ? "Submitting Request…" : "Submit Service Request"}
                  </button>
                  <Link href={`/marketplace/${encodeURIComponent(service.id)}`} className="mp-btn-outline">
                    Cancel
                  </Link>
                </div>
              </form>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
