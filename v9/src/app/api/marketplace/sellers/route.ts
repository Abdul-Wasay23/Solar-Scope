import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ensureAccountStatusSchema } from "@/lib/auth/accountStatus";
import { ensureInstallmentPlanTables, parseNumericPrice } from "@/lib/marketplace/server";
import {
  formatSellerCode,
  normalizeDownPaymentPercentages,
  validateAndCalculateInstallment,
} from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

export type SellerFinancingPlanSummary = {
  id: string;
  planTitle: string;
  systemCapacityKw: number;
  estimatedSystemCost: number;
  downPayment: number;
  durationMonths: number;
  annualInterestRate: number;
  monthlyInstallment: number;
  totalCostWithDownPayment: number;
};

export type PublicSellerSummary = {
  id: string;
  sellerCode: string;
  dbId: number;
  name: string;
  storeName: string;
  city: string | null;
  installationAvailable: boolean;
  acceptedDownPaymentPercentages: number[];
  productCount: number;
  serviceCount: number;
  financingPlanCount: number;
  productCategories: string[];
  serviceCategories: string[];
  serviceRegions: string[];
  minProductPrice: number | null;
  maxProductPrice: number | null;
  minServicePrice: number | null;
  maxServicePrice: number | null;
  hasInstallmentPlans: boolean;
  financingPlans: SellerFinancingPlanSummary[];
  products: {
    id: string;
    title: string;
    category: string;
    brand: string | null;
    price: number;
    stock: number;
    imageDataUrl: string | null;
    hasInstallmentPlan: boolean;
  }[];
  services: {
    id: string;
    title: string;
    category: string;
    price: number;
    coverageArea: string | null;
    imageDataUrl: string | null;
  }[];
};

// GET /api/marketplace/sellers — public seller discovery & comparison data
export async function GET(request: NextRequest) {
  try {
    await ensureAccountStatusSchema();
    await ensureInstallmentPlanTables();

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim().toLowerCase() || "";
    const sellerNameQuery = searchParams.get("seller")?.trim().toLowerCase() || "";
    const productQuery = searchParams.get("product")?.trim().toLowerCase() || "";
    const serviceQuery = searchParams.get("service")?.trim().toLowerCase() || "";
    const productCategory = searchParams.get("productCategory")?.trim().toLowerCase() || "";
    const serviceCategory = searchParams.get("serviceCategory")?.trim().toLowerCase() || "";
    const locationQuery = searchParams.get("location")?.trim().toLowerCase() || "";

    // Fetch active sellers (only ACTIVE users with seller role or active listings)
    const sellersRes = await query<{
      id: number;
      full_name: string;
      organization: string | null;
      city: string | null;
      installation_available: boolean | null;
      accepted_down_payment_percentages: number[] | null;
    }>(
      `SELECT DISTINCT u.id, u.full_name, u.organization, u.city,
              COALESCE(u.installation_available, FALSE) as installation_available,
              COALESCE(u.accepted_down_payment_percentages, ARRAY[]::INT[]) as accepted_down_payment_percentages
       FROM users u
       LEFT JOIN user_roles ur ON u.id = ur.user_id
       LEFT JOIN roles r ON ur.role_id = r.id
       WHERE COALESCE(u.account_status, 'ACTIVE') = 'ACTIVE'
         AND COALESCE(u.is_active, TRUE) = TRUE
         AND (
           LOWER(COALESCE(r.name, '')) = 'seller'
           OR EXISTS (SELECT 1 FROM products p WHERE p.seller_id = u.id AND p.is_active = TRUE)
           OR EXISTS (SELECT 1 FROM services s WHERE s.seller_id = u.id AND s.is_active = TRUE)
           OR EXISTS (SELECT 1 FROM installment_plans ip WHERE ip.seller_id = u.id AND ip.is_active = TRUE)
         )
       ORDER BY u.id ASC`
    );

    const sellerIds = sellersRes.rows.map((r) => Number(r.id));
    if (sellerIds.length === 0) {
      return NextResponse.json({
        success: true,
        sellers: [],
        filters: { productCategories: [], serviceCategories: [], locations: [] },
      });
    }

    const productsRes = await query<{
      id: number;
      seller_id: number;
      product_name: string;
      category: string | null;
      brand: string | null;
      unit_price: string;
      stock_quantity: number;
      image_url: string | null;
    }>(
      `SELECT
         p.id,
         p.seller_id,
         p.product_name,
         p.category,
         p.brand,
         p.unit_price,
         p.stock_quantity,
         p.image_url
       FROM products p
       WHERE p.is_active = TRUE AND p.seller_id = ANY($1::bigint[])
       ORDER BY p.created_at DESC`,
      [sellerIds]
    );

    const servicesRes = await query<{
      id: number;
      seller_id: number;
      service_name: string;
      category: string | null;
      base_fee: string;
      coverage_area: string | null;
      image_url: string | null;
    }>(
      `SELECT
         s.id,
         s.seller_id,
         s.service_name,
         s.category,
         s.base_fee,
         s.coverage_area,
         s.image_url
       FROM services s
       WHERE s.is_active = TRUE AND s.seller_id = ANY($1::bigint[])
       ORDER BY s.created_at DESC`,
      [sellerIds]
    );

    const plansRes = await query<{
      id: number;
      seller_id: number;
      plan_title: string;
      system_capacity_kw: string | null;
      estimated_system_cost: string | null;
      down_payment: string;
      duration_months: number;
      annual_interest_rate: string;
      unit_price: string | null;
    }>(
      `SELECT
         ip.id,
         ip.seller_id,
         ip.plan_title,
         ip.system_capacity_kw,
         ip.estimated_system_cost,
         ip.down_payment,
         ip.duration_months,
         ip.annual_interest_rate,
         p.unit_price
       FROM installment_plans ip
       LEFT JOIN products p ON ip.product_id = p.id
       WHERE ip.is_active = TRUE AND ip.seller_id = ANY($1::bigint[])
       ORDER BY ip.system_capacity_kw ASC NULLS LAST, ip.created_at DESC`,
      [sellerIds]
    );

    const allProductCategories = new Set<string>();
    const allServiceCategories = new Set<string>();
    const allLocations = new Set<string>();

    const sellerMap = new Map<number, PublicSellerSummary>();
    for (const row of sellersRes.rows) {
      const dbId = Number(row.id);
      const cityClean = row.city && row.city.trim() ? row.city.trim() : null;
      if (cityClean) allLocations.add(cityClean);

      sellerMap.set(dbId, {
        id: String(dbId),
        sellerCode: formatSellerCode(dbId),
        dbId,
        name: row.full_name,
        storeName: row.organization && row.organization.trim() ? row.organization.trim() : row.full_name,
        city: cityClean,
        installationAvailable: Boolean(row.installation_available),
        acceptedDownPaymentPercentages: normalizeDownPaymentPercentages(
          row.accepted_down_payment_percentages
        ),
        productCount: 0,
        serviceCount: 0,
        financingPlanCount: 0,
        productCategories: [],
        serviceCategories: [],
        serviceRegions: [],
        minProductPrice: null,
        maxProductPrice: null,
        minServicePrice: null,
        maxServicePrice: null,
        hasInstallmentPlans: false,
        financingPlans: [],
        products: [],
        services: [],
      });
    }

    for (const p of productsRes.rows) {
      const seller = sellerMap.get(Number(p.seller_id));
      if (!seller) continue;
      const cat = (p.category || "Solar panels").trim();
      const price = parseNumericPrice(p.unit_price);
      seller.products.push({
        id: `prod-${p.id}`,
        title: p.product_name,
        category: cat,
        brand: p.brand || null,
        price,
        stock: Number(p.stock_quantity ?? 0),
        imageDataUrl: p.image_url || null,
        hasInstallmentPlan: false,
      });
      seller.productCount += 1;
      if (!seller.productCategories.includes(cat)) seller.productCategories.push(cat);
      allProductCategories.add(cat);
      if (price > 0) {
        seller.minProductPrice = seller.minProductPrice === null ? price : Math.min(seller.minProductPrice, price);
        seller.maxProductPrice = seller.maxProductPrice === null ? price : Math.max(seller.maxProductPrice, price);
      }
    }

    for (const s of servicesRes.rows) {
      const seller = sellerMap.get(Number(s.seller_id));
      if (!seller) continue;
      const cat = (s.category || "Installation").trim();
      const price = parseNumericPrice(s.base_fee);
      const area = s.coverage_area && s.coverage_area.trim() ? s.coverage_area.trim() : null;
      seller.services.push({
        id: `serv-${s.id}`,
        title: s.service_name,
        category: cat,
        price,
        coverageArea: area,
        imageDataUrl: s.image_url || null,
      });
      seller.serviceCount += 1;
      if (!seller.serviceCategories.includes(cat)) seller.serviceCategories.push(cat);
      allServiceCategories.add(cat);
      if (area && !seller.serviceRegions.includes(area)) {
        seller.serviceRegions.push(area);
        allLocations.add(area);
      }
      if (price > 0) {
        seller.minServicePrice = seller.minServicePrice === null ? price : Math.min(seller.minServicePrice, price);
        seller.maxServicePrice = seller.maxServicePrice === null ? price : Math.max(seller.maxServicePrice, price);
      }
    }

    for (const ip of plansRes.rows) {
      const seller = sellerMap.get(Number(ip.seller_id));
      if (!seller) continue;
      const cost =
        ip.estimated_system_cost !== null && ip.estimated_system_cost !== undefined
          ? Number(ip.estimated_system_cost)
          : parseNumericPrice(ip.unit_price);
      if (!Number.isFinite(cost) || cost <= 0) continue;

      const calc = validateAndCalculateInstallment({
        productPrice: cost,
        downPayment: Number(ip.down_payment),
        durationMonths: Number(ip.duration_months),
        annualInterestRate: Number(ip.annual_interest_rate),
      });
      if (!calc.ok) continue;

      seller.financingPlans.push({
        id: `plan-${ip.id}`,
        planTitle: ip.plan_title,
        systemCapacityKw: Number(ip.system_capacity_kw || 0),
        estimatedSystemCost: calc.breakdown.productPrice,
        downPayment: calc.breakdown.downPayment,
        durationMonths: calc.breakdown.durationMonths,
        annualInterestRate: calc.breakdown.annualInterestRate,
        monthlyInstallment: calc.breakdown.monthlyInstallment,
        totalCostWithDownPayment: calc.breakdown.totalCostWithDownPayment,
      });
      seller.financingPlanCount += 1;
      seller.hasInstallmentPlans = true;
    }

    // Only expose sellers who actually have active offerings or financing plans
    let sellers = Array.from(sellerMap.values()).filter(
      (s) => s.productCount > 0 || s.serviceCount > 0 || s.financingPlanCount > 0
    );

    // Apply backend search & filters accurately
    if (search) {
      sellers = sellers.filter((s) => {
        const matchSeller =
          s.name.toLowerCase().includes(search) ||
          s.storeName.toLowerCase().includes(search) ||
          (s.city || "").toLowerCase().includes(search);
        const matchProd = s.products.some(
          (p) =>
            p.title.toLowerCase().includes(search) ||
            p.category.toLowerCase().includes(search) ||
            (p.brand || "").toLowerCase().includes(search)
        );
        const matchServ = s.services.some(
          (sv) =>
            sv.title.toLowerCase().includes(search) ||
            sv.category.toLowerCase().includes(search) ||
            (sv.coverageArea || "").toLowerCase().includes(search)
        );
        return matchSeller || matchProd || matchServ;
      });
    }

    if (sellerNameQuery) {
      sellers = sellers.filter(
        (s) =>
          s.name.toLowerCase().includes(sellerNameQuery) ||
          s.storeName.toLowerCase().includes(sellerNameQuery)
      );
    }

    if (productQuery) {
      sellers = sellers.filter((s) =>
        s.products.some(
          (p) =>
            p.title.toLowerCase().includes(productQuery) ||
            (p.brand || "").toLowerCase().includes(productQuery)
        )
      );
    }

    if (serviceQuery) {
      sellers = sellers.filter((s) =>
        s.services.some((sv) => sv.title.toLowerCase().includes(serviceQuery))
      );
    }

    if (productCategory && productCategory !== "all") {
      sellers = sellers.filter((s) =>
        s.productCategories.some((c) => c.toLowerCase() === productCategory)
      );
    }

    if (serviceCategory && serviceCategory !== "all") {
      sellers = sellers.filter((s) =>
        s.serviceCategories.some((c) => c.toLowerCase() === serviceCategory)
      );
    }

    if (locationQuery && locationQuery !== "all") {
      sellers = sellers.filter((s) => {
        const cityMatch = (s.city || "").toLowerCase().includes(locationQuery);
        const regionMatch = s.serviceRegions.some((r) =>
          r.toLowerCase().includes(locationQuery)
        );
        return cityMatch || regionMatch;
      });
    }

    return NextResponse.json({
      success: true,
      sellers,
      filters: {
        productCategories: Array.from(allProductCategories).sort(),
        serviceCategories: Array.from(allServiceCategories).sort(),
        locations: Array.from(allLocations).sort(),
      },
    });
  } catch (error: any) {
    console.error("GET /api/marketplace/sellers error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load sellers." },
      { status: 500 }
    );
  }
}
