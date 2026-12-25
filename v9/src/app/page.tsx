"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, useRef, useContext, type FormEvent } from "react";
import {
  Sun,
  ArrowRight,
  CheckCircle,
  Zap,
  TrendingUp,
  MapPin,
  LayoutGrid,
  Calculator,
  BatteryCharging,
  ShoppingBag,
  ChevronDown,
  Menu,
  X,
  Phone,
  Mail,
  Wrench,
  DollarSign,
  Scale,
  FileText,
  Sparkles,
  Store,
  ShieldAlert,
  Compass,
  Package,
} from "lucide-react";
import { AuthContext } from "@/providers/AuthContext";
import { getListingImage } from "@/lib/marketplace/utils";
import type { MarketplaceListing } from "@/context/MarketplaceContext";
import "@/components/landing/LandingPage.css";

type PublicListingItem = MarketplaceListing & {
  sellerName?: string;
  sellerCompany?: string;
  coverageArea?: string;
};

type SiteContent = {
  hero: {
    pillText: string;
    headline: string;
    highlight: string;
    subtitle: string;
    primaryCtaText: string;
    secondaryCtaText: string;
    trustBadge1: string;
    trustBadge2: string;
    trustBadge3: string;
  };
  contact: {
    pillText: string;
    headline: string;
    subtitle: string;
    email: string;
    phone: string;
    location: string;
  };
  cta: {
    headline: string;
    subtitle: string;
    btn1Text: string;
    btn2Text: string;
  };
};

const OFFICIAL_EMAIL = "info.solarscope@gmail.com";

// Known legacy placeholder/fabricated contact strings to omit if still in DB
const LEGACY_FABRICATED_PHONES = new Set(["+92-51-8849200"]);
const LEGACY_FABRICATED_LOCATIONS = new Set(["Blue Area, Islamabad, Pakistan"]);

const DEFAULT_SITE_CONTENT: SiteContent = {
  hero: {
    pillText: "Rooftop Solar Planning & Marketplace",
    headline: "Design. Estimate.",
    highlight: "Power Your Future.",
    subtitle:
      "Plan rooftop solar layouts, review preliminary energy estimates, and explore solar products and services in one workspace.",
    primaryCtaText: "Start Free Project",
    secondaryCtaText: "Explore Marketplace",
    trustBadge1: "Satellite Rooftop CAD",
    trustBadge2: "Preliminary Energy Estimates",
    trustBadge3: "Solar Products & Services",
  },
  contact: {
    pillText: "About / Contact",
    headline: "Get in Touch With SolarScope",
    subtitle:
      "Have questions about rooftop planning, preliminary feasibility estimates, or listing solar products and services? Send us a message.",
    email: OFFICIAL_EMAIL,
    phone: "",
    location: "",
  },
  cta: {
    headline: "Ready to Plan Your Solar Project?",
    subtitle:
      "Create an account to design rooftop layouts, review preliminary estimates, and save your feasibility reports.",
    btn1Text: "Create Account",
    btn2Text: "Sign In",
  },
};

function formatPriceDisplay(price: string | number | undefined): string {
  const num = Number(String(price ?? "").replace(/[^0-9.]/g, ""));
  if (Number.isFinite(num) && num > 0) {
    return `PKR ${num.toLocaleString("en-PK")}`;
  }
  const raw = String(price ?? "").trim();
  return raw || "Price on request";
}

export default function HomePage() {
  const auth = useContext(AuthContext);
  const isAuthenticated = Boolean(auth?.isAuthenticated);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [siteContent, setSiteContent] = useState<SiteContent>(DEFAULT_SITE_CONTENT);

  // Live marketplace preview from existing backend
  const [previewListings, setPreviewListings] = useState<PublicListingItem[]>([]);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState(false);

  // Contact form feedback state
  const [contactSubmitted, setContactSubmitted] = useState(false);

  const heroRef = useRef<HTMLDivElement>(null);

  const startProjectHref = isAuthenticated ? "/projects/new" : "/register";
  const launchWorkspaceHref = isAuthenticated ? "/projects" : "/login?next=/projects";

  // Load safe public site content (ignoring legacy unsupported defaults)
  useEffect(() => {
    fetch("/api/site-content")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.content) return;
        const incoming = data.content;
        setSiteContent((prev) => {
          const nextPhone =
            incoming.contact?.phone &&
            !LEGACY_FABRICATED_PHONES.has(String(incoming.contact.phone).trim())
              ? String(incoming.contact.phone).trim()
              : prev.contact.phone;
          const nextLocation =
            incoming.contact?.location &&
            !LEGACY_FABRICATED_LOCATIONS.has(String(incoming.contact.location).trim())
              ? String(incoming.contact.location).trim()
              : prev.contact.location;

          return {
            ...prev,
            contact: {
              ...prev.contact,
              email: incoming.contact?.email
                ? String(incoming.contact.email).trim()
                : prev.contact.email,
              phone: nextPhone,
              location: nextLocation,
            },
          };
        });
      })
      .catch(() => {});
  }, []);

  // Load real active listings from existing /api/marketplace backend
  useEffect(() => {
    let active = true;
    fetch("/api/marketplace")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Request failed"))))
      .then((data) => {
        if (!active) return;
        const items: PublicListingItem[] = Array.isArray(data?.listings)
          ? data.listings.filter((item: PublicListingItem) => item.status === "ACTIVE")
          : [];
        setPreviewListings(items);
        setPreviewError(false);
      })
      .catch(() => {
        if (!active) return;
        setPreviewListings([]);
        setPreviewError(true);
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Handle sticky nav background
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Subtle GSAP animations when CDN is available
  useEffect(() => {
    let isMounted = true;

    const loadScript = (src: string): Promise<void> =>
      new Promise((resolve, reject) => {
        if (document.querySelector(`script[src="${src}"]`)) {
          resolve();
          return;
        }
        const s = document.createElement("script");
        s.src = src;
        s.async = true;
        s.onload = () => resolve();
        s.onerror = (e) => reject(e);
        document.head.appendChild(s);
      });

    Promise.all([
      loadScript("https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js"),
      loadScript("https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/ScrollTrigger.min.js"),
    ])
      .then(() => {
        if (!isMounted) return;
        const gsap = window.gsap;
        const ScrollTrigger = window.ScrollTrigger;
        if (!gsap || !ScrollTrigger) return;

        gsap.registerPlugin(ScrollTrigger);
        const DEFAULT_EASE = "power3.out";

        const heroTl = gsap.timeline({ defaults: { ease: DEFAULT_EASE } });
        heroTl.fromTo(
          ".lp-hero-bg img",
          { scale: 1.1 },
          { scale: 1.0, duration: 2.0, ease: "power2.out" },
          0
        );
        heroTl
          .fromTo(".lp-hero-pill", { y: -16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6 }, 0.1)
          .fromTo(".lp-hero-h1", { y: 32, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8 }, "-=0.35")
          .fromTo(".lp-hero-sub", { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7 }, "-=0.45")
          .fromTo(
            ".lp-hero-ctas > *",
            { y: 20, opacity: 0 },
            { y: 0, opacity: 1, stagger: 0.1, duration: 0.6 },
            "-=0.35"
          );

        const imgSections = document.querySelectorAll<HTMLElement>(".lp-imgbg-section");
        imgSections.forEach((sec) => {
          const img = sec.querySelector<HTMLElement>(".lp-imgbg-bg img");
          if (img) {
            gsap.fromTo(
              img,
              { yPercent: -6 },
              {
                yPercent: 6,
                ease: "none",
                scrollTrigger: {
                  trigger: sec,
                  start: "top bottom",
                  end: "bottom top",
                  scrub: 1.2,
                },
              }
            );
          }
        });
      })
      .catch(() => {
        // Fallback CSS remains active if CDN is unreachable
      });

    return () => {
      isMounted = false;
      const ScrollTrigger = window.ScrollTrigger;
      if (ScrollTrigger) {
        ScrollTrigger.getAll().forEach((trigger) => trigger.kill());
      }
    };
  }, []);

  // Derive real seller summary from active database listings (no fabricated sellers)
  const sellerSummaries = Array.from(
    previewListings.reduce((map, item) => {
      const key = String(item.sellerCompany || item.sellerName || item.ownerId || "").trim();
      if (!key) return map;
      const current = map.get(key) || {
        name: item.sellerCompany || item.sellerName || "SolarScope Seller",
        products: 0,
        services: 0,
        location: item.coverageArea || "",
      };
      if (item.kind === "PRODUCT") current.products += 1;
      else current.services += 1;
      if (!current.location && item.coverageArea) current.location = item.coverageArea;
      map.set(key, current);
      return map;
    }, new Map<string, { name: string; products: number; services: number; location: string }>()).values()
  ).slice(0, 3);

  const featuredListings = previewListings.slice(0, 6);

  const faqs = [
    {
      q: "How accurate are SolarScope energy estimates?",
      a: "SolarScope provides preliminary energy and financial estimates based on your rooftop layout capacity and standard calculation assumptions. Actual generation varies with equipment, weather, shading, installation, and utility conditions. Always have a qualified solar professional review estimates before purchase or installation.",
    },
    {
      q: "Can I design a rooftop layout for my property?",
      a: "Yes. After signing in, you can search for a property address on satellite imagery, outline the usable roof boundary, mark restricted areas such as tanks or skylights, and arrange solar panels with orientation and spacing controls.",
    },
    {
      q: "Can I browse products without an account?",
      a: "Yes. Browsing the Solar Marketplace, viewing product and service details, comparing sellers, and viewing available installment plans are intended for public access without login. Creating an account is required when you want to save solar projects, place orders, or manage seller listings.",
    },
    {
      q: "How can I compare solar sellers?",
      a: "Use the Compare Sellers section to explore active sellers side by side using database-backed information such as seller name, available products, product prices, available services, service pricing (if provided), and location (if provided).",
    },
    {
      q: "How do installment plans work?",
      a: "Sellers can publish optional installment plans linked to their listed products, including down payment, duration, interest rate (if applicable), and monthly installment amount. Buyers review plans publicly and sign in to select a plan with an order. Online payment processing is not included.",
    },
    {
      q: "Can I export a feasibility report?",
      a: "Yes. Every saved project includes a feasibility report view summarizing the configured layout, preliminary generation, estimated system cost, projected savings, and simple payback period, which can be printed or exported as a PDF.",
    },
  ];

  function handleContactSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setContactSubmitted(true);
    event.currentTarget.reset();
  }

  return (
    <div className="lp-root">
      {/* ── UPDATED TOP NAVIGATION ── */}
      <header className={`lp-nav${scrolled ? " lp-nav--scrolled" : ""}`}>
        <div className="lp-nav-inner">
          <Link href="/" className="lp-brand">
            <span className="lp-brand-icon">
              <Sun size={20} aria-hidden="true" />
            </span>
            <span className="lp-brand-name">SolarScope</span>
          </Link>

          <nav className="lp-nav-links" aria-label="Main navigation">
            <a href="#home" className="lp-nav-link">Home</a>
            <a href="#platform" className="lp-nav-link">Platform</a>
            <a href="#how-it-works" className="lp-nav-link">How It Works</a>
            <Link href="/marketplace" className="lp-nav-link">Marketplace</Link>
            <Link href="/compare-sellers" className="lp-nav-link">Compare Sellers</Link>
            <a href="#contact" className="lp-nav-link">About / Contact</a>
          </nav>

          <div className="lp-nav-actions">
            <Link href="/login" className="lp-nav-btn-ghost">
              Sign In
            </Link>
            <Link href="/register" className="lp-nav-btn-gold">
              Get Started
            </Link>
          </div>

          <button
            type="button"
            className="lp-mobile-toggle"
            onClick={() => setMobileOpen((open) => !open)}
            aria-label="Toggle navigation"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>

        {mobileOpen && (
          <div className="lp-mobile-menu">
            <a href="#home" className="lp-mobile-link" onClick={() => setMobileOpen(false)}>
              Home
            </a>
            <a href="#platform" className="lp-mobile-link" onClick={() => setMobileOpen(false)}>
              Platform
            </a>
            <a href="#how-it-works" className="lp-mobile-link" onClick={() => setMobileOpen(false)}>
              How It Works
            </a>
            <Link href="/marketplace" className="lp-mobile-link" onClick={() => setMobileOpen(false)}>
              Marketplace
            </Link>
            <Link href="/compare-sellers" className="lp-mobile-link" onClick={() => setMobileOpen(false)}>
              Compare Sellers
            </Link>
            <a href="#contact" className="lp-mobile-link" onClick={() => setMobileOpen(false)}>
              About / Contact
            </a>
            <div className="lp-mobile-actions">
              <Link href="/login" className="lp-nav-btn-ghost" onClick={() => setMobileOpen(false)}>
                Sign In
              </Link>
              <Link href="/register" className="lp-nav-btn-gold" onClick={() => setMobileOpen(false)}>
                Get Started
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* ══════════════════════════════════════════
          SECTION 1 — HERO
      ══════════════════════════════════════════ */}
      <section id="home" className="lp-hero" ref={heroRef}>
        <div className="lp-hero-bg">
          <Image
            src="/images/hero-banner.jpg"
            alt="Solar rooftop cityscape aerial view"
            fill
            style={{ objectFit: "cover" }}
            priority
            unoptimized
          />
          <div className="lp-hero-overlay" />
        </div>

        <div className="lp-hero-content lp-hero-visible">
          <div className="lp-container">
            <div className="lp-hero-pill">
              <Sparkles size={14} aria-hidden="true" />
              <span>{siteContent.hero.pillText}</span>
            </div>
            <h1 className="lp-hero-h1">
              {siteContent.hero.headline}
              <br />
              <span className="lp-gold">{siteContent.hero.highlight}</span>
            </h1>
            <p className="lp-hero-sub">{siteContent.hero.subtitle}</p>
            <div className="lp-hero-ctas">
              <Link href={startProjectHref} className="lp-btn-gold-lg">
                {siteContent.hero.primaryCtaText} <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <Link href="/marketplace" className="lp-btn-ghost-lg">
                {siteContent.hero.secondaryCtaText}
              </Link>
            </div>
            <div className="lp-hero-trust">
              <span>
                <CheckCircle size={15} aria-hidden="true" /> {siteContent.hero.trustBadge1}
              </span>
              <span>
                <CheckCircle size={15} aria-hidden="true" /> {siteContent.hero.trustBadge2}
              </span>
              <span>
                <CheckCircle size={15} aria-hidden="true" /> {siteContent.hero.trustBadge3}
              </span>
            </div>
          </div>
        </div>

        <div className="lp-hero-scroll" aria-hidden="true">
          <ChevronDown size={24} />
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 2 — PLATFORM OVERVIEW
      ══════════════════════════════════════════ */}
      <section id="platform" className="lp-white-section">
        <div className="lp-container">
          <div className="lp-section-head">
            <div className="lp-section-pill">Platform Overview</div>
            <h2 className="lp-section-h2">Three Core Solutions. One Solar Workspace.</h2>
            <p className="lp-section-sub">
              Bring rooftop planning, preliminary feasibility estimates, and solar equipment discovery together in a single workspace.
            </p>
          </div>
          <div className="lp-features-grid">
            {[
              {
                icon: <LayoutGrid size={22} aria-hidden="true" />,
                tag: "Engineering",
                title: "Rooftop CAD & Solar Design",
                desc: "Map properties on satellite imagery, define roof boundaries and restricted zones, and arrange panel layouts with orientation and spacing controls.",
                href: "#rooftop-cad",
                cta: "Explore Rooftop CAD",
              },
              {
                icon: <Calculator size={22} aria-hidden="true" />,
                tag: "Feasibility",
                title: "Energy & Financial Feasibility",
                desc: "Review preliminary energy generation, system cost, estimated electricity savings, and payback estimates calculated from your project layout.",
                href: "#financials",
                cta: "View Estimates",
              },
              {
                icon: <ShoppingBag size={22} aria-hidden="true" />,
                tag: "Marketplace",
                title: "Solar Products & Services Marketplace",
                desc: "Browse seller-listed solar panels, inverters, batteries, accessories, and solar services, and compare offerings side by side.",
                href: "#marketplace",
                cta: "Preview Marketplace",
              },
            ].map((item) => (
              <div key={item.title} className="lp-feature-card">
                <div className="lp-feature-icon">{item.icon}</div>
                <span className="lp-feature-tag">{item.tag}</span>
                <h3 className="lp-feature-title">{item.title}</h3>
                <p className="lp-feature-desc">{item.desc}</p>
                <a href={item.href} className="lp-solution-link">
                  <span>{item.cta}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 3 — HOW IT WORKS
      ══════════════════════════════════════════ */}
      <section id="how-it-works" className="lp-stats">
        <div className="lp-container">
          <div className="lp-section-head">
            <div className="lp-section-pill lp-pill-light">How It Works</div>
            <h2 className="lp-section-h2 lp-white">From Rooftop to Feasibility Report</h2>
            <p className="lp-section-sub lp-sub-light">
              Move from property location to a structured preliminary feasibility report in four clear steps.
            </p>
          </div>
          <div className="lp-steps-grid">
            {[
              {
                num: "01",
                icon: <MapPin size={24} aria-hidden="true" />,
                title: "Locate a Rooftop",
                desc: "Search for a property and identify the usable rooftop area on satellite imagery.",
              },
              {
                num: "02",
                icon: <LayoutGrid size={24} aria-hidden="true" />,
                title: "Plan Panel Layout",
                desc: "Define roof boundaries, restricted areas, and solar panel placement with spacing controls.",
              },
              {
                num: "03",
                icon: <Calculator size={24} aria-hidden="true" />,
                title: "Review Energy Estimates",
                desc: "Review preliminary generation, estimated system cost, and projected electricity savings.",
              },
              {
                num: "04",
                icon: <FileText size={24} aria-hidden="true" />,
                title: "Generate Feasibility Report",
                desc: "Prepare and export a structured project report for review and planning.",
              },
            ].map((s) => (
              <div key={s.num} className="lp-step-card">
                <span className="lp-step-num" aria-hidden="true">{s.num}</span>
                <div className="lp-step-icon">{s.icon}</div>
                <h3 className="lp-step-title">{s.title}</h3>
                <p className="lp-step-desc">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 4 — ROOFTOP CAD
      ══════════════════════════════════════════ */}
      <section id="rooftop-cad" className="lp-imgbg-section">
        <div className="lp-imgbg-bg">
          <Image
            src="/images/bg-installation.jpg"
            alt="Rooftop solar layout planning"
            fill
            style={{ objectFit: "cover" }}
            unoptimized
          />
          <div className="lp-imgbg-overlay" />
        </div>
        <div className="lp-container lp-imgbg-inner">
          <div className="lp-section-pill lp-pill-light">Rooftop CAD</div>
          <h2 className="lp-section-h2 lp-white">
            Interactive Rooftop CAD &amp; Solar Layout Engine
          </h2>
          <p className="lp-section-sub lp-sub-light">
            Outline your roof directly on satellite imagery, configure solar arrays, and validate layouts before generating preliminary estimates.
          </p>
          <div className="lp-feature-cards-row">
            {[
              {
                icon: <MapPin size={22} aria-hidden="true" />,
                title: "Satellite Property Mapping",
                desc: "Locate your building with address search or decimal coordinates on satellite imagery.",
              },
              {
                icon: <Compass size={22} aria-hidden="true" />,
                title: "Roof Boundary Definition",
                desc: "Trace usable roof edges by placing and adjusting polygon corners directly on the map.",
              },
              {
                icon: <ShieldAlert size={22} aria-hidden="true" />,
                title: "Restricted Area Marking",
                desc: "Exclude water tanks, skylights, chimneys, and walkways so panels stay clear.",
              },
              {
                icon: <LayoutGrid size={22} aria-hidden="true" />,
                title: "Panel Placement",
                desc: "Populate compliant solar arrays automatically and fine-tune individual panel positions.",
              },
              {
                icon: <Sun size={22} aria-hidden="true" />,
                title: "Panel Orientation and Spacing",
                desc: "Switch between portrait and landscape modes and adjust setbacks and row spacing.",
              },
              {
                icon: <CheckCircle size={22} aria-hidden="true" />,
                title: "Preliminary Layout Validation",
                desc: "Check for boundary overlaps, restricted-zone collisions, and panel interference.",
              },
            ].map((f) => (
              <div key={f.title} className="lp-feat-card-glass">
                <div className="lp-feat-card-icon">{f.icon}</div>
                <h3 className="lp-feat-card-title">{f.title}</h3>
                <p className="lp-feat-card-desc">{f.desc}</p>
              </div>
            ))}
          </div>
          <Link href={launchWorkspaceHref} className="lp-btn-gold-lg lp-mt-40">
            Launch Solar Workspace <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 5 — ENERGY & FINANCIAL ESTIMATES
      ══════════════════════════════════════════ */}
      <section id="financials" className="lp-imgbg-section">
        <div className="lp-imgbg-bg">
          <Image
            src="/images/bg-solar-farm.jpg"
            alt="Solar panels generating clean energy"
            fill
            style={{ objectFit: "cover" }}
            unoptimized
          />
          <div className="lp-imgbg-overlay lp-overlay-dark" />
        </div>
        <div className="lp-container lp-imgbg-inner">
          <div className="lp-section-pill lp-pill-light">Energy &amp; Financial Estimates</div>
          <h2 className="lp-section-h2 lp-white">
            Understand Your Solar Project Before Investing
          </h2>
          <p className="lp-section-sub lp-sub-light">
            Every estimate in SolarScope is calculated dynamically from your saved rooftop project rather than fixed marketing figures.
          </p>
          <div className="lp-est-cards">
            {[
              {
                title: "Estimated Energy Generation",
                lbl: "Preliminary annual kilowatt-hour (kWh) output derived from your designed system capacity (kWp).",
                icon: <Zap size={22} aria-hidden="true" />,
              },
              {
                title: "Estimated System Cost",
                lbl: "Preliminary capital cost estimate calculated from your configured solar array size and project assumptions.",
                icon: <DollarSign size={22} aria-hidden="true" />,
              },
              {
                title: "Estimated Electricity Savings",
                lbl: "Projected annual savings based on estimated energy generation and assumed electricity tariff rates.",
                icon: <TrendingUp size={22} aria-hidden="true" />,
              },
              {
                title: "Estimated Payback Period",
                lbl: "Simple payback estimate comparing preliminary system cost against projected annual electricity savings.",
                icon: <Calculator size={22} aria-hidden="true" />,
              },
              {
                title: "Battery Backup Estimates",
                lbl: "Optional storage capacity selection during layout planning to review backup sizing for your project.",
                icon: <BatteryCharging size={22} aria-hidden="true" />,
              },
            ].map((item) => (
              <div key={item.title} className="lp-est-card">
                <div className="lp-est-icon">{item.icon}</div>
                <h3 className="lp-est-title">{item.title}</h3>
                <p className="lp-est-lbl">{item.lbl}</p>
              </div>
            ))}
          </div>
          <p className="lp-est-disclaimer">
            Estimates are preliminary and based on project design assumptions. Actual performance depends on equipment, shading, weather, installation, and utility conditions.
          </p>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 6 — MARKETPLACE PREVIEW
      ══════════════════════════════════════════ */}
      <section id="marketplace" className="lp-imgbg-section">
        <div className="lp-imgbg-bg">
          <Image
            src="/images/hero-banner.jpg"
            alt="Solar products and services marketplace"
            fill
            style={{ objectFit: "cover" }}
            unoptimized
          />
          <div className="lp-imgbg-overlay" />
        </div>
        <div className="lp-container lp-imgbg-inner">
          <div className="lp-section-pill lp-pill-light">Marketplace Preview</div>
          <h2 className="lp-section-h2 lp-white">Explore Solar Products &amp; Services</h2>
          <p className="lp-section-sub lp-sub-light">
            Browse active solar equipment, accessories, and services published directly by SolarScope sellers.
          </p>

          <div className="lp-category-row" aria-label="Marketplace categories">
            {[
              { label: "Solar Panels", href: "/marketplace?category=Solar+panels" },
              { label: "Inverters", href: "/marketplace?category=Inverters" },
              { label: "Batteries", href: "/marketplace?category=Batteries" },
              { label: "Accessories", href: "/marketplace?category=Accessories" },
              { label: "Solar Services", href: "/marketplace?kind=SERVICE" },
            ].map((cat) => (
              <Link key={cat.label} href={cat.href} className="lp-category-chip">
                {cat.label}
              </Link>
            ))}
          </div>

          {previewLoading ? (
            <div className="lp-mp-empty">
              <div className="lp-mp-empty-icon">
                <Package size={24} aria-hidden="true" />
              </div>
              <h3>Loading Marketplace Listings</h3>
              <p>Fetching currently active solar products and services from the database…</p>
            </div>
          ) : featuredListings.length > 0 ? (
            <div className="lp-products-grid">
              {featuredListings.map((item) => {
                const isProduct = item.kind === "PRODUCT";
                const outOfStock = isProduct && Number(item.stock ?? 0) <= 0;
                return (
                  <article key={item.id} className="lp-product-card">
                    <div className={`lp-product-badge${isProduct ? "" : " lp-badge-blue"}`}>
                      {isProduct ? "Product" : "Service"}
                    </div>
                    <div className="lp-product-img-wrap">
                      <Image
                        src={getListingImage(item)}
                        alt={item.title}
                        fill
                        style={{ objectFit: "cover" }}
                        unoptimized
                      />
                    </div>
                    <div className="lp-product-body">
                      <div className="lp-product-type">{item.category}</div>
                      <h3 className="lp-product-name">{item.title}</h3>
                      <div className="lp-product-meta">
                        <span>{item.sellerCompany || item.sellerName || "SolarScope Seller"}</span>
                        {isProduct ? (
                          <span
                            className={`lp-product-stock${outOfStock ? " lp-product-stock--out" : ""}`}
                          >
                            {outOfStock ? "Out of stock" : `In stock (${item.stock})`}
                          </span>
                        ) : item.coverageArea ? (
                          <span>{item.coverageArea}</span>
                        ) : null}
                      </div>
                      <div className="lp-product-price">{formatPriceDisplay(item.price)}</div>
                      <Link href={`/marketplace/${encodeURIComponent(item.id)}`} className="lp-product-btn">
                        View Details
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="lp-mp-empty">
              <div className="lp-mp-empty-icon">
                <ShoppingBag size={24} aria-hidden="true" />
              </div>
              <h3>
                {previewError
                  ? "Marketplace Preview Currently Unavailable"
                  : "No Active Listings Published Yet"}
              </h3>
              <p>
                {previewError
                  ? "Active seller listings could not be loaded right now. Please check back once the marketplace database is connected."
                  : "SolarScope only displays real listings published by sellers. Once sellers add products or services, they will appear here automatically."}
              </p>
            </div>
          )}

          <div className="lp-mp-cta-row">
            <p>
              Browse solar panels, inverters, batteries, accessories, and solar services in one place.
            </p>
            <Link href="/marketplace" className="lp-btn-gold-lg">
              Explore Full Marketplace <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 7 — SELLER COMPARISON PREVIEW
      ══════════════════════════════════════════ */}
      <section id="compare-sellers" className="lp-white-section">
        <div className="lp-container">
          <div className="lp-section-head">
            <div className="lp-section-pill">Seller Comparison</div>
            <h2 className="lp-section-h2">Find and Compare Solar Sellers</h2>
            <p className="lp-section-sub">
              Explore available sellers and compare their published products, services, and pricing using actual database information.
            </p>
          </div>

          <div className="lp-compare-grid">
            {[
              {
                icon: <Store size={20} aria-hidden="true" />,
                title: "Seller Name & Store",
                desc: "Discover active sellers publishing solar hardware or services on SolarScope.",
              },
              {
                icon: <Package size={20} aria-hidden="true" />,
                title: "Products & Pricing",
                desc: "Compare listed solar panels, inverters, batteries, accessories, and seller-entered prices.",
              },
              {
                icon: <Wrench size={20} aria-hidden="true" />,
                title: "Services & Location",
                desc: "Review available solar services, service pricing (if provided), and coverage area.",
              },
            ].map((item) => (
              <div key={item.title} className="lp-compare-card">
                <div className="lp-compare-icon">{item.icon}</div>
                <h3 className="lp-compare-title">{item.title}</h3>
                <p className="lp-compare-desc">{item.desc}</p>
              </div>
            ))}
          </div>

          {sellerSummaries.length > 0 && (
            <div className="lp-compare-grid">
              {sellerSummaries.map((seller) => (
                <div key={seller.name} className="lp-compare-card">
                  <h3 className="lp-compare-title">{seller.name}</h3>
                  <p className="lp-compare-desc">
                    {seller.products} product{seller.products === 1 ? "" : "s"} · {seller.services} service{seller.services === 1 ? "" : "s"}
                    {seller.location ? ` · ${seller.location}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="lp-compare-cta-bar">
            <p>
              Compare seller offerings side by side before reaching out or placing an order. No fabricated ratings or unverified badges.
            </p>
            <Link href="/compare-sellers" className="lp-btn-gold-lg">
              Compare Sellers <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 8 — WHY SOLARSCOPE
      ══════════════════════════════════════════ */}
      <section id="features" className="lp-white-section" style={{ paddingTop: 0 }}>
        <div className="lp-container">
          <div className="lp-section-head">
            <div className="lp-section-pill">Why SolarScope</div>
            <h2 className="lp-section-h2">
              Designed for Solar Planning. Built for Transparency.
            </h2>
            <p className="lp-section-sub">
              Practical planning tools and seller-provided listings designed to keep assumptions clear and visible.
            </p>
          </div>
          <div className="lp-why-grid">
            {[
              {
                icon: <LayoutGrid size={22} aria-hidden="true" />,
                title: "Rooftop Planning Tools",
                desc: "Draw roof boundaries, mark restricted areas, and arrange panel layouts directly on satellite imagery.",
              },
              {
                icon: <Calculator size={22} aria-hidden="true" />,
                title: "Preliminary Energy Estimates",
                desc: "Generate transparent generation, cost, savings, and payback estimates based on your project design.",
              },
              {
                icon: <ShoppingBag size={22} aria-hidden="true" />,
                title: "Solar Marketplace",
                desc: "Explore active solar panels, inverters, batteries, accessories, and solar services in one catalog.",
              },
              {
                icon: <Scale size={22} aria-hidden="true" />,
                title: "Seller Product and Service Listings",
                desc: "View actual seller-entered names, descriptions, pricing, stock status, and service details.",
              },
              {
                icon: <FileText size={22} aria-hidden="true" />,
                title: "Project Feasibility Reports",
                desc: "Summarize your layout configuration and preliminary financial estimates in printable PDF reports.",
              },
              {
                icon: <Sun size={22} aria-hidden="true" />,
                title: "Centralized Solar Planning Workspace",
                desc: "Keep rooftop designs, project calculations, and solar equipment exploration together.",
              },
            ].map((w) => (
              <div key={w.title} className="lp-why-card">
                <div className="lp-why-icon">{w.icon}</div>
                <h3 className="lp-why-title">{w.title}</h3>
                <p className="lp-why-desc">{w.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 9 — FREQUENTLY ASKED QUESTIONS
      ══════════════════════════════════════════ */}
      <section id="faq" className="lp-imgbg-section">
        <div className="lp-imgbg-bg">
          <Image
            src="/images/bg-installation.jpg"
            alt="Solar planning FAQ"
            fill
            style={{ objectFit: "cover" }}
            unoptimized
          />
          <div className="lp-imgbg-overlay lp-overlay-blue" />
        </div>
        <div className="lp-container lp-imgbg-inner">
          <div className="lp-section-pill lp-pill-light">Knowledge Base</div>
          <h2 className="lp-section-h2 lp-white">Frequently Asked Questions</h2>
          <p className="lp-section-sub lp-sub-light">
            Clear answers about rooftop solar planning, preliminary estimates, and browsing sellers.
          </p>

          <div className="lp-faq-list">
            {faqs.map((f, i) => (
              <div
                key={f.q}
                className={`lp-faq-item${openFaq === i ? " lp-faq-open" : ""}`}
              >
                <button
                  type="button"
                  className="lp-faq-q"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                >
                  <span>{f.q}</span>
                  <ChevronDown
                    size={18}
                    className={`lp-faq-chevron${openFaq === i ? " lp-faq-chevron-open" : ""}`}
                    aria-hidden="true"
                  />
                </button>
                {openFaq === i && (
                  <div className="lp-faq-a">
                    <p>{f.a}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 10 — CONTACT
      ══════════════════════════════════════════ */}
      <section id="contact" className="lp-white-section">
        <div className="lp-container">
          <div className="lp-contact-grid">
            <div className="lp-contact-info">
              <div className="lp-section-pill">{siteContent.contact.pillText}</div>
              <h2 className="lp-contact-h2">{siteContent.contact.headline}</h2>
              <p className="lp-contact-sub">{siteContent.contact.subtitle}</p>

              <div className="lp-contact-details">
                <div className="lp-contact-row">
                  <div className="lp-contact-icon">
                    <Mail size={18} aria-hidden="true" />
                  </div>
                  <div>
                    <div className="lp-contact-label">Email</div>
                    <div className="lp-contact-val">{siteContent.contact.email}</div>
                  </div>
                </div>

                {siteContent.contact.phone && (
                  <div className="lp-contact-row">
                    <div className="lp-contact-icon">
                      <Phone size={18} aria-hidden="true" />
                    </div>
                    <div>
                      <div className="lp-contact-label">Phone</div>
                      <div className="lp-contact-val">{siteContent.contact.phone}</div>
                    </div>
                  </div>
                )}

                {siteContent.contact.location && (
                  <div className="lp-contact-row">
                    <div className="lp-contact-icon">
                      <MapPin size={18} aria-hidden="true" />
                    </div>
                    <div>
                      <div className="lp-contact-label">Location</div>
                      <div className="lp-contact-val">{siteContent.contact.location}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <form className="lp-contact-form" onSubmit={handleContactSubmit}>
              <h3 className="lp-form-title">Send a Message</h3>
              {contactSubmitted && (
                <div className="lp-form-status" role="status" aria-live="polite">
                  Thank you. Your inquiry has been noted. You can also reach us directly at {siteContent.contact.email}.
                </div>
              )}
              <div className="lp-form-row">
                <div className="lp-form-field">
                  <label htmlFor="contact-name" className="lp-form-label">Full Name</label>
                  <input
                    id="contact-name"
                    className="lp-form-input"
                    type="text"
                    required
                    placeholder="Your name"
                  />
                </div>
                <div className="lp-form-field">
                  <label htmlFor="contact-email" className="lp-form-label">Email Address</label>
                  <input
                    id="contact-email"
                    className="lp-form-input"
                    type="email"
                    required
                    placeholder="you@example.com"
                  />
                </div>
              </div>
              <div className="lp-form-field">
                <label htmlFor="contact-subject" className="lp-form-label">Subject or City</label>
                <input
                  id="contact-subject"
                  className="lp-form-input"
                  type="text"
                  required
                  placeholder="e.g. Rooftop solar planning inquiry"
                />
              </div>
              <div className="lp-form-field">
                <label htmlFor="contact-message" className="lp-form-label">Message</label>
                <textarea
                  id="contact-message"
                  className="lp-form-textarea"
                  rows={4}
                  required
                  placeholder="Share details about your question or project…"
                />
              </div>
              <button type="submit" className="lp-form-submit">
                Submit Message <ArrowRight size={16} aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          FINAL CTA
      ══════════════════════════════════════════ */}
      <section className="lp-imgbg-section lp-cta-section">
        <div className="lp-imgbg-bg">
          <Image
            src="/images/bg-solar-farm.jpg"
            alt="Solar power panels landscape"
            fill
            style={{ objectFit: "cover" }}
            unoptimized
          />
          <div className="lp-imgbg-overlay lp-overlay-dark" />
        </div>
        <div className="lp-container lp-imgbg-inner lp-cta-inner">
          <div className="lp-cta-icon-wrap">
            <Sun size={36} aria-hidden="true" />
          </div>
          <h2 className="lp-cta-h2">{siteContent.cta.headline}</h2>
          <p className="lp-cta-sub">{siteContent.cta.subtitle}</p>
          <div className="lp-hero-ctas">
            <Link href="/register" className="lp-btn-gold-lg">
              {siteContent.cta.btn1Text} <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link href="/login" className="lp-btn-ghost-lg">
              {siteContent.cta.btn2Text}
            </Link>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SECTION 11 — FOOTER
      ══════════════════════════════════════════ */}
      <footer className="lp-footer">
        <div className="lp-container">
          <div className="lp-footer-grid">
            <div className="lp-footer-brand-col">
              <Link href="/" className="lp-brand lp-footer-brand">
                <span className="lp-brand-icon">
                  <Sun size={18} aria-hidden="true" />
                </span>
                <span className="lp-brand-name">SolarScope</span>
              </Link>
              <p className="lp-footer-desc">
                Rooftop solar layout planning, preliminary energy feasibility estimates, and solar marketplace discovery.
              </p>
            </div>

            <div className="lp-footer-col">
              <h4 className="lp-footer-col-title">Platform</h4>
              <nav className="lp-footer-links" aria-label="Platform links">
                <a href="#rooftop-cad" className="lp-footer-link">Rooftop CAD</a>
                <a href="#financials" className="lp-footer-link">Energy Modeling</a>
                <a href="#how-it-works" className="lp-footer-link">How It Works</a>
              </nav>
            </div>

            <div className="lp-footer-col">
              <h4 className="lp-footer-col-title">Marketplace</h4>
              <nav className="lp-footer-links" aria-label="Marketplace links">
                <Link href="/marketplace?kind=PRODUCT" className="lp-footer-link">Products</Link>
                <Link href="/marketplace?kind=SERVICE" className="lp-footer-link">Services</Link>
                <Link href="/compare-sellers" className="lp-footer-link">Compare Sellers</Link>
                <Link href="/installment-plans" className="lp-footer-link">Installment Plans</Link>
              </nav>
            </div>

            <div className="lp-footer-col">
              <h4 className="lp-footer-col-title">Account</h4>
              <nav className="lp-footer-links" aria-label="Account links">
                <Link href="/register" className="lp-footer-link">Create Account</Link>
                <Link href="/login" className="lp-footer-link">Sign In</Link>
              </nav>
            </div>

            <div className="lp-footer-col">
              <h4 className="lp-footer-col-title">Contact</h4>
              <nav className="lp-footer-links" aria-label="Contact links">
                <a href={`mailto:${siteContent.contact.email}`} className="lp-footer-link">
                  {siteContent.contact.email}
                </a>
                {siteContent.contact.phone && (
                  <span className="lp-footer-link">{siteContent.contact.phone}</span>
                )}
                {siteContent.contact.location && (
                  <span className="lp-footer-link">{siteContent.contact.location}</span>
                )}
                <a href="#contact" className="lp-footer-link">Contact Form</a>
              </nav>
            </div>
          </div>

          <div className="lp-footer-bottom">
            <span>© {new Date().getFullYear()} SolarScope. All rights reserved.</span>
            <span>Preliminary solar planning estimates should be reviewed by a qualified professional.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
