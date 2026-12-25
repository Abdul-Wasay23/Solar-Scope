import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ensureAccountStatusSchema } from "@/lib/auth/accountStatus";
import { ensureInstallmentPlanTables, parseNumericPrice } from "@/lib/marketplace/server";
import {
  formatSellerCode,
  normalizeDownPaymentPercentages,
  validateAndCalculateInstallment,
} from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

// GET /api/marketplace/sellers/[id] — public seller profile with offerings & active installment plans
export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  try {
    await ensureAccountStatusSchema();
    await ensureInstallmentPlanTables();

    const rawId = String(params.id || "").replace(/^SS-/i, "").trim();
    const sellerId = Number(rawId);
    if (!Number.isInteger(sellerId) || sellerId <= 0) {
      return NextResponse.json(
        { success: false, error: "Invalid seller identifier." },
        { status: 400 }
      );
    }

    const sellerRes = await query<{
      id: number;
      full_name: string;
      email: string;
      phone_number: string | null;
      organization: string | null;
      city: string | null;
      installation_available: boolean | null;
      accepted_down_payment_percentages: number[] | null;
      created_at: Date;
    }>(
      `SELECT u.id, u.full_name, u.email, u.phone_number, u.organization, u.city,
              COALESCE(u.installation_available, FALSE) as installation_available,
              COALESCE(u.accepted_down_payment_percentages, ARRAY[]::INT[]) as accepted_down_payment_percentages,
              u.created_at
       FROM users u
       LEFT JOIN user_roles ur ON u.id = ur.user_id
       LEFT JOIN roles r ON ur.role_id = r.id
       WHERE u.id = $1
         AND COALESCE(u.account_status, 'ACTIVE') = 'ACTIVE'
         AND COALESCE(u.is_active, TRUE) = TRUE
         AND (
           LOWER(COALESCE(r.name, '')) = 'seller'
           OR EXISTS (SELECT 1 FROM products p WHERE p.seller_id = u.id AND p.is_active = TRUE)
           OR EXISTS (SELECT 1 FROM services s WHERE s.seller_id = u.id AND s.is_active = TRUE)
           OR EXISTS (SELECT 1 FROM installment_plans ip WHERE ip.seller_id = u.id AND ip.is_active = TRUE)
         )
       LIMIT 1`,
      [sellerId]
    );

    if (sellerRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, error: "Seller not found." },
        { status: 404 }
      );
    }

    const sellerRow = sellerRes.rows[0];

    const [productsRes, servicesRes, plansRes] = await Promise.all([
      query(
        `SELECT
           p.id,
           p.seller_id as "ownerId",
           'PRODUCT' as kind,
           p.product_name as title,
           COALESCE(p.category, 'Solar panels') as category,
           COALESCE(p.description, '') as description,
           COALESCE(p.unit_price::text, '0') as price,
           COALESCE(p.stock_quantity, 0) as stock,
           p.image_url as "imageDataUrl",
           p.brand,
           'ACTIVE' as status,
           FALSE as "hasInstallmentPlan",
           p.created_at as "createdAt",
           p.updated_at as "updatedAt"
         FROM products p
         WHERE p.seller_id = $1 AND p.is_active = TRUE
         ORDER BY p.created_at DESC`,
        [sellerId]
      ),
      query(
        `SELECT
           s.id,
           s.seller_id as "ownerId",
           'SERVICE' as kind,
           s.service_name as title,
           COALESCE(s.category, 'Installation') as category,
           COALESCE(s.description, '') as description,
           COALESCE(s.base_fee::text, '0') as price,
           s.image_url as "imageDataUrl",
           COALESCE(s.coverage_area, '') as "coverageArea",
           'ACTIVE' as status,
           s.created_at as "createdAt",
           s.updated_at as "updatedAt"
         FROM services s
         WHERE s.seller_id = $1 AND s.is_active = TRUE
         ORDER BY s.created_at DESC`,
        [sellerId]
      ),
      query(
        `SELECT
           ip.id,
           ip.seller_id,
           ip.product_id,
           ip.plan_title,
           ip.description,
           ip.system_capacity_kw,
           ip.estimated_system_cost,
           ip.down_payment,
           ip.duration_months,
           ip.annual_interest_rate,
           ip.is_active,
           ip.created_at,
           ip.updated_at,
           p.product_name,
           p.category as product_category,
           p.brand as product_brand,
           p.unit_price,
           p.stock_quantity,
           p.image_url
         FROM installment_plans ip
         LEFT JOIN products p ON ip.product_id = p.id
         WHERE ip.seller_id = $1
           AND ip.is_active = TRUE
         ORDER BY ip.system_capacity_kw ASC NULLS LAST, ip.created_at DESC`,
        [sellerId]
      ),
    ]);

    const storeName =
      sellerRow.organization && sellerRow.organization.trim()
        ? sellerRow.organization.trim()
        : sellerRow.full_name;

    const products = productsRes.rows.map((row) => ({
      ...row,
      id: `prod-${row.id}`,
      rawId: Number(row.id),
      ownerId: String(row.ownerId),
      stock: Number(row.stock ?? 0),
      sellerName: sellerRow.full_name,
      sellerCompany: storeName,
      sellerCity: sellerRow.city || undefined,
    }));

    const services = servicesRes.rows.map((row) => ({
      ...row,
      id: `serv-${row.id}`,
      rawId: Number(row.id),
      ownerId: String(row.ownerId),
      sellerName: sellerRow.full_name,
      sellerCompany: storeName,
      sellerCity: sellerRow.city || undefined,
    }));

    const installmentPlans = plansRes.rows
      .map((row) => {
        const effectiveCost =
          row.estimated_system_cost !== null && row.estimated_system_cost !== undefined
            ? Number(row.estimated_system_cost)
            : parseNumericPrice(row.unit_price);
        if (!Number.isFinite(effectiveCost) || effectiveCost <= 0) return null;

        const calc = validateAndCalculateInstallment({
          productPrice: effectiveCost,
          downPayment: Number(row.down_payment),
          durationMonths: Number(row.duration_months),
          annualInterestRate: Number(row.annual_interest_rate),
        });
        if (!calc.ok) return null;
        return {
          id: `plan-${row.id}`,
          rawId: Number(row.id),
          sellerId: String(row.seller_id),
          productId: row.product_id ? `prod-${row.product_id}` : null,
          rawProductId: row.product_id ? Number(row.product_id) : null,
          planTitle: row.plan_title,
          description: row.description || "",
          systemCapacityKw: Number(row.system_capacity_kw || 0),
          estimatedSystemCost: calc.breakdown.productPrice,
          productTitle: row.product_name || null,
          productCategory: row.product_category || null,
          productBrand: row.product_brand || null,
          productImageUrl: row.image_url || null,
          productStock: row.stock_quantity !== undefined && row.stock_quantity !== null ? Number(row.stock_quantity) : 0,
          productStatus: "ACTIVE" as const,
          sellerName: sellerRow.full_name,
          sellerCompany: storeName,
          sellerCity: sellerRow.city || null,
          isActive: Boolean(row.is_active),
          totalProductPrice: calc.breakdown.productPrice,
          downPayment: calc.breakdown.downPayment,
          financedAmount: calc.breakdown.financedAmount,
          durationMonths: calc.breakdown.durationMonths,
          annualInterestRate: calc.breakdown.annualInterestRate,
          monthlyInstallment: calc.breakdown.monthlyInstallment,
          totalInterest: calc.breakdown.totalInterest,
          totalInstallmentPayable: calc.breakdown.totalInstallmentPayable,
          totalCostWithDownPayment: calc.breakdown.totalCostWithDownPayment,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      })
      .filter(Boolean);

    return NextResponse.json({
      success: true,
      seller: {
        id: String(sellerRow.id),
        sellerCode: formatSellerCode(sellerRow.id),
        name: sellerRow.full_name,
        storeName,
        email: sellerRow.email,
        phone: sellerRow.phone_number || null,
        city: sellerRow.city || null,
        installationAvailable: Boolean(sellerRow.installation_available),
        acceptedDownPaymentPercentages: normalizeDownPaymentPercentages(
          sellerRow.accepted_down_payment_percentages
        ),
        memberSince: sellerRow.created_at,
      },
      products,
      services,
      installmentPlans,
    });
  } catch (error: any) {
    console.error("GET /api/marketplace/sellers/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load seller details." },
      { status: 500 }
    );
  }
}
