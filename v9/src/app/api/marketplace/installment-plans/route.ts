import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ensureAccountStatusSchema } from "@/lib/auth/accountStatus";
import { validateRequestSession } from "@/lib/auth/session";
import { ensureInstallmentPlanTables, parseNumericPrice } from "@/lib/marketplace/server";
import {
  validateAndCalculateInstallment,
  type PublicInstallmentPlan,
} from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

function mapPlanRow(row: any): PublicInstallmentPlan | null {
  const effectiveCost =
    row.estimated_system_cost !== null && row.estimated_system_cost !== undefined
      ? Number(row.estimated_system_cost)
      : parseNumericPrice(row.unit_price);
  const effectiveCapacity =
    row.system_capacity_kw !== null && row.system_capacity_kw !== undefined
      ? Number(row.system_capacity_kw)
      : 0;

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
    systemCapacityKw: effectiveCapacity,
    estimatedSystemCost: effectiveCost,
    productTitle: row.product_name || null,
    productCategory: row.product_category || null,
    productBrand: row.product_brand || null,
    productImageUrl: row.image_url || null,
    productStock: row.stock_quantity !== undefined && row.stock_quantity !== null ? Number(row.stock_quantity) : 0,
    productStatus: row.product_is_active === false ? "INACTIVE" : "ACTIVE",
    sellerName: row.seller_name || "SolarScope Seller",
    sellerCompany: row.seller_company || null,
    sellerCity: row.seller_city || null,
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
}

// GET /api/marketplace/installment-plans — Solar System Financing Plans
export async function GET(request: NextRequest) {
  try {
    await ensureAccountStatusSchema();
    await ensureInstallmentPlanTables();

    const { searchParams } = new URL(request.url);
    const mine = searchParams.get("mine") === "true";
    const sellerIdParam = searchParams.get("sellerId");
    const capacityParam = searchParams.get("capacityKw");
    const search = searchParams.get("search")?.trim().toLowerCase() || "";

    const whereParts: string[] = [];
    const params: any[] = [];

    if (mine) {
      const session = await validateRequestSession(request);
      if (!session.ok) {
        return NextResponse.json(
          { success: false, code: session.code, error: session.message },
          { status: session.httpStatus }
        );
      }
      if (session.user.role !== "SELLER" && session.user.role !== "ADMIN") {
        return NextResponse.json(
          { success: false, error: "Only seller accounts can manage financing plans." },
          { status: 403 }
        );
      }
      if (session.user.role === "SELLER") {
        params.push(Number(session.user.id));
        whereParts.push(`ip.seller_id = $${params.length}`);
      }
    } else {
      whereParts.push(
        `ip.is_active = TRUE`,
        `COALESCE(u.account_status, 'ACTIVE') = 'ACTIVE'`,
        `COALESCE(u.is_active, TRUE) = TRUE`
      );
    }

    if (sellerIdParam && !mine) {
      const num = Number(sellerIdParam);
      if (Number.isInteger(num) && num > 0) {
        params.push(num);
        whereParts.push(`ip.seller_id = $${params.length}`);
      }
    }

    const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";

    const res = await query(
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
         p.image_url,
         p.is_active as product_is_active,
         u.full_name as seller_name,
         u.organization as seller_company,
         u.city as seller_city
       FROM installment_plans ip
       LEFT JOIN products p ON ip.product_id = p.id
       JOIN users u ON ip.seller_id = u.id
       ${whereSql}
       ORDER BY ip.system_capacity_kw ASC NULLS LAST, ip.created_at DESC`,
      params
    );

    let plans = res.rows
      .map(mapPlanRow)
      .filter((p): p is PublicInstallmentPlan => p !== null);

    if (capacityParam) {
      const capNum = Number(capacityParam);
      if (Number.isFinite(capNum) && capNum > 0) {
        plans = plans.filter((p) => Math.abs(p.systemCapacityKw - capNum) <= 1.5);
      }
    }

    if (search) {
      plans = plans.filter((p) =>
        [
          p.planTitle,
          p.productTitle,
          p.sellerName,
          p.sellerCompany,
          p.sellerCity,
          p.description,
          p.systemCapacityKw > 0 ? `${p.systemCapacityKw} kw` : "",
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(search)
      );
    }

    return NextResponse.json({ success: true, plans });
  } catch (error: any) {
    console.error("GET /api/marketplace/installment-plans error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load financing plans." },
      { status: 500 }
    );
  }
}

// POST /api/marketplace/installment-plans — Seller creates a predefined Solar System Financing Plan
export async function POST(request: NextRequest) {
  try {
    const session = await validateRequestSession(request);
    if (!session.ok) {
      return NextResponse.json(
        { success: false, code: session.code, error: session.message },
        { status: session.httpStatus }
      );
    }
    if (session.user.role !== "SELLER") {
      return NextResponse.json(
        { success: false, error: "Only seller accounts can create financing plans." },
        { status: 403 }
      );
    }

    await ensureInstallmentPlanTables();

    const body = await request.json();
    const {
      planTitle,
      description,
      systemCapacityKw,
      estimatedSystemCost,
      downPayment,
      durationMonths,
      annualInterestRate,
      isActive = true,
    } = body;

    const cleanTitle = typeof planTitle === "string" ? planTitle.trim() : "";
    if (cleanTitle.length < 3) {
      return NextResponse.json(
        { success: false, error: "Plan title must be at least 3 characters." },
        { status: 400 }
      );
    }

    const capacityNum = Number(systemCapacityKw);
    if (!Number.isFinite(capacityNum) || capacityNum <= 0 || capacityNum > 1000) {
      return NextResponse.json(
        { success: false, error: "System capacity must be a positive number (kW)." },
        { status: 400 }
      );
    }

    const costNum = Number(estimatedSystemCost);
    if (!Number.isFinite(costNum) || costNum <= 0) {
      return NextResponse.json(
        { success: false, error: "Estimated total system cost must be a positive number." },
        { status: 400 }
      );
    }

    const calc = validateAndCalculateInstallment({
      productPrice: costNum,
      downPayment: Number(downPayment),
      durationMonths: Number(durationMonths),
      annualInterestRate:
        annualInterestRate === "" || annualInterestRate === undefined || annualInterestRate === null
          ? 0
          : Number(annualInterestRate),
    });

    if (!calc.ok) {
      return NextResponse.json({ success: false, error: calc.error }, { status: 400 });
    }

    const cleanDesc = typeof description === "string" ? description.trim() : "";

    const insertRes = await query(
      `INSERT INTO installment_plans (
         seller_id, product_id, plan_title, description,
         system_capacity_kw, estimated_system_cost,
         down_payment, duration_months, annual_interest_rate, is_active
       ) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, seller_id, product_id, plan_title, description,
                 system_capacity_kw, estimated_system_cost,
                 down_payment, duration_months, annual_interest_rate,
                 is_active, created_at, updated_at`,
      [
        Number(session.user.id),
        cleanTitle,
        cleanDesc || null,
        capacityNum,
        costNum,
        calc.breakdown.downPayment,
        calc.breakdown.durationMonths,
        calc.breakdown.annualInterestRate,
        Boolean(isActive),
      ]
    );

    const row = insertRes.rows[0];
    const plan = mapPlanRow({
      ...row,
      seller_name: session.user.fullName,
      seller_company: null,
      seller_city: null,
    });

    return NextResponse.json(
      { success: true, message: "Financing plan created successfully.", plan },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/marketplace/installment-plans error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create financing plan." },
      { status: 500 }
    );
  }
}
