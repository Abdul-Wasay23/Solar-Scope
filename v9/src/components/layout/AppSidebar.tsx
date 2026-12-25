"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import {
  Sun,
  Home,
  LayoutDashboard,
  FolderKanban,
  UserRound,
  Package,
  Calendar,
  ShoppingBag,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import "./AppSidebar.css";

export type AppSidebarProps = {
  isOpen: boolean;
  onClose: () => void;
};

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  exact?: boolean;
};

export default function AppSidebar({ isOpen, onClose }: AppSidebarProps) {
  const pathname = usePathname();
  const { user } = useAuth();
  const isSeller = user?.role === "SELLER";
  const isAdmin = user?.role === "ADMIN";

  const navItems: NavItem[] = [
    {
      label: "Home / Homepage",
      href: "/",
      icon: Home,
      exact: true,
    },
    {
      label: isAdmin ? "Admin Dashboard" : isSeller ? "Seller Dashboard" : "Dashboard",
      href: isAdmin ? "/admin" : isSeller ? "/seller" : "/dashboard",
      icon: LayoutDashboard,
      exact: isSeller || isAdmin,
    },
    ...(isAdmin
      ? [{ label: "Accounts & Listings", href: "/admin", icon: UserRound, exact: true }]
      : isSeller
        ? [
            { label: "Products & Services", href: "/seller", icon: Package, exact: true },
            { label: "Product Orders", href: "/seller/orders", icon: ShoppingBag },
            { label: "Service Requests", href: "/seller/service-requests", icon: Wrench },
            { label: "Solar Financing", href: "/seller/installments", icon: Calendar },
            { label: "Solar Projects", href: "/projects", icon: FolderKanban },
          ]
        : [
            { label: "Projects", href: "/projects", icon: FolderKanban },
            { label: "My Orders", href: "/orders", icon: ShoppingBag },
            { label: "My Service Requests", href: "/service-requests", icon: Wrench },
            { label: "My Financing", href: "/financing", icon: Calendar },
          ]),
    ...(!isAdmin
      ? [
          {
            label: "Profile Settings",
            href: "/settings/profile",
            icon: UserRound,
          },
        ]
      : []),
  ];

  return (
    <>
      <button
        type="button"
        className={`ss-sidebar-overlay ${isOpen ? "is-visible" : ""}`}
        onClick={onClose}
        aria-label="Close navigation menu"
        tabIndex={isOpen ? 0 : -1}
      />

      <aside
        id="app-sidebar"
        className={`ss-sidebar ${isOpen ? "is-open" : ""}`}
        aria-label="Main navigation"
      >
        <div className="ss-sidebar-brand">
          <Link href="/" className="ss-brand-link" onClick={onClose}>
            <span className="ss-brand-icon">
              <Sun size={22} />
            </span>
            <span className="ss-brand-name">SolarScope</span>
          </Link>

          <button
            type="button"
            className="ss-sidebar-close"
            onClick={onClose}
            aria-label="Close sidebar"
          >
            <X size={20} />
          </button>
        </div>

        <div className="ss-sidebar-section">
          <p className="ss-sidebar-label">WORKSPACE</p>

          <nav className="ss-sidebar-nav">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact
                ? pathname === item.href
                : pathname === item.href ||
                  (item.href !== "/" && pathname?.startsWith(`${item.href}/`));

              return (
                <Link
                  key={`${item.href}-${item.label}`}
                  href={item.href}
                  onClick={onClose}
                  className={`ss-nav-link ${isActive ? "is-active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon size={18} strokeWidth={2} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="ss-sidebar-footer">
          <div className="ss-sidebar-footer-icon">
            <Sun size={18} />
          </div>
          <div>
            <p className="ss-sidebar-footer-title">SolarScope v1</p>
            <p className="ss-sidebar-footer-text">
              {isAdmin
                ? "Platform Administration"
                : isSeller
                  ? "Marketplace Workspace"
                  : "Solar Planning Workspace"}
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}
