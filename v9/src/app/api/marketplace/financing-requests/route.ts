import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { validateRequestSession } from "@/lib/auth/session";
import {
  ensureInstallmentPlanTables,
  parseListingId,
  parseNumericPrice,
} from "@/lib/marketplace/server";
import {
  calculateDownPaymentAmount,
  normalizeDownPaymentPercentages,
  validateAndCalculateInstallment,
} from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

type FinancingMode = "EXISTING_PLAN" | "SELLER_PRODUCTS" | "CUSTOM";

type SavedSelectedProduct = {
  productId: string;
  rawProductId: number;
  title: string;
  brand: string | null;
  unitPrice: number;
  quantity: number;
  subtotal: number;
};

// GET /api/marketplace/financing-requests — Buyer sees own requests; Seller sees incoming requests
export async function GET(request: NextRequest) {
  try {
    const session = await validateRequestSession(request);
    if (!session.ok) {
      return NextResponse.json(
        { success: false, code: session.code, error: session.message },
        { status: session.httpStatus }
      );
    }

    await ensureInstallmentPlanTables();

    let res;
    if (session.user.role === "ADMIN") {
      res = await query(
        `SELECT fr.*, b.full_name as "buyerName", b.email as "buyerEmail",
                s.full_name as "sellerName", s.organization as "sellerCompany",
                COALESCE(s.installation_available, FALSE) as "sellerInstallationAvailable",
                COALESCE(s.accepted_down_payment_percentages, ARRAY[]::INT[]) as "sellerAcceptedDownPayments",
                ip.plan_title as "sourcePlanTitle"
         FROM financing_requests fr
         LEFT JOIN users b ON fr.buyer_id = b.id
         LEFT JOIN users s ON fr.seller_id = s.id
         LEFT JOIN installment_plans ip ON fr.source_plan_id = ip.id
         ORDER BY fr.created_at DESC`
      );
    } else if (session.user.role === "SELLER") {
      res = await query(
        `SELECT fr.*, b.full_name as "buyerName", b.email as "buyerEmail",
                COALESCE(s.installation_available, FALSE) as "sellerInstallationAvailable",
                COALESCE(s.accepted_down_payment_percentages, ARRAY[]::INT[]) as "sellerAcceptedDownPayments",
                ip.plan_title as "sourcePlanTitle"
         FROM financing_requests fr
         LEFT JOIN users b ON fr.buyer_id = b.id
         LEFT JOIN users s ON fr.seller_id = s.id
         LEFT JOIN installment_plans ip ON fr.source_plan_id = ip.id
         WHERE fr.seller_id = $1
         ORDER BY fr.created_at DESC`,
        [Number(session.user.id)]
      );
    } else {
      res = await query(
        `SELECT fr.*, s.full_name as "sellerName", s.organization as "sellerCompany",
                COALESCE(s.installation_available, FALSE) as "sellerInstallationAvailable",
                COALESCE(s.accepted_down_payment_percentages, ARRAY[]::INT[]) as "sellerAcceptedDownPayments",
                ip.plan_title as "sourcePlanTitle"
         FROM financing_requests fr
         LEFT JOIN users s ON fr.seller_id = s.id
         LEFT JOIN installment_plans ip ON fr.source_plan_id = ip.id
         WHERE fr.buyer_id = $1
         ORDER BY fr.created_at DESC`,
        [Number(session.user.id)]
      );
    }

    return NextResponse.json({ success: true, requests: res.rows });
  } catch (error: any) {
    console.error("GET /api/marketplace/financing-requests error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load financing requests." },
      { status: 500 }
    );
  }
}

// POST /api/marketplace/financing-requests — Buyer submits financing request (Existing Plan, Seller Products, or Custom)
export async function POST(request: NextRequest) {
  try {
    const session = await validateRequestSession(request);
    if (!session.ok) {
      return NextResponse.json(
        { success: false, code: session.code, error: session.message },
        { status: session.httpStatus }
      );
    }
    if (session.user.role !== "BUYER") {
      return NextResponse.json(
        { success: false, error: "Only buyer accounts can submit financing requests." },
        { status: 403 }
      );
    }

    await ensureInstallmentPlanTables();

    const body = await request.json();
    const sellerIdNum = Number(body?.sellerId);
    const sourcePlanIdRaw = body?.sourcePlanId
      ? Number(String(body.sourcePlanId).replace(/^plan-/i, "").trim())
      : null;

    const rawMode =
      typeof body?.financingMode === "string"
        ? body.financingMode.trim().toUpperCase()
        : sourcePlanIdRaw
          ? "EXISTING_PLAN"
          : Array.isArray(body?.selectedProducts) && body.selectedProducts.length > 0
            ? "SELLER_PRODUCTS"
            : "CUSTOM";

    if (!["EXISTING_PLAN", "SELLER_PRODUCTS", "CUSTOM"].includes(rawMode)) {
      return NextResponse.json(
        { success: false, error: "Invalid financing request mode." },
        { status: 400 }
      );
    }
    const financingMode = rawMode as FinancingMode;

    const preferredDownPaymentRaw =
      body?.preferredDownPayment === undefined ||
      body?.preferredDownPayment === null ||
      body?.preferredDownPayment === ""
        ? null
        : Number(body.preferredDownPayment);
    const preferredDurationRaw =
      body?.preferredDurationMonths === undefined ||
      body?.preferredDurationMonths === null ||
      body?.preferredDurationMonths === ""
        ? null
        : Number(body.preferredDurationMonths);
    const preferredDownPaymentPercentageRaw =
      body?.preferredDownPaymentPercentage === undefined ||
      body?.preferredDownPaymentPercentage === null ||
      body?.preferredDownPaymentPercentage === ""
        ? null
        : Number(body.preferredDownPaymentPercentage);
    const requestInstallation = Boolean(body?.requestInstallation);

    if (!Number.isInteger(sellerIdNum) || sellerIdNum <= 0) {
      return NextResponse.json({ success: false, error: "Please select a valid seller." }, { status: 400 });
    }

    if (
      preferredDurationRaw !== null &&
      (!Number.isInteger(preferredDurationRaw) || preferredDurationRaw < 1 || preferredDurationRaw > 120)
    ) {
      return NextResponse.json(
        { success: false, error: "Preferred duration must be a whole number between 1 and 120 months." },
        { status: 400 }
      );
    }

    // Verify seller exists and fetch live installation + down payment preferences
    const sellerCheck = await query<{
      id: number;
      installation_available: boolean | null;
      accepted_down_payment_percentages: number[] | null;
    }>(
      `SELECT u.id,
              COALESCE(u.installation_available, FALSE) as installation_available,
              COALESCE(u.accepted_down_payment_percentages, ARRAY[]::INT[]) as accepted_down_payment_percentages
       FROM users u
       JOIN user_roles ur ON u.id = ur.user_id
       JOIN roles r ON ur.role_id = r.id
       WHERE u.id = $1 AND LOWER(r.name) = 'seller' AND COALESCE(u.account_status, 'ACTIVE') = 'ACTIVE'
       LIMIT 1`,
      [sellerIdNum]
    );
    if (sellerCheck.rows.length === 0) {
      return NextResponse.json(
        { success: false, error: "Selected seller was not found or is inactive." },
        { status: 404 }
      );
    }

    const sellerRow = sellerCheck.rows[0];
    const sellerInstallEnabled = Boolean(sellerRow.installation_available);
    const sellerAcceptedPercentages = normalizeDownPaymentPercentages(
      sellerRow.accepted_down_payment_percentages
    );

    if (requestInstallation && !sellerInstallEnabled) {
      return NextResponse.json(
        { success: false, error: "The selected seller does not currently offer installation." },
        { status: 400 }
      );
    }

    // Mode-specific authoritative resolution (do NOT mix plans and products)
    let systemCapacityKw = Number(body?.systemCapacityKw);
    let estimatedSystemCost = Number(body?.estimatedSystemCost);
    let finalSourcePlanId: number | null = null;
    let finalSelectedProducts: SavedSelectedProduct[] | null = null;
    let finalDownPaymentPct: number | null = null;
    let finalDownPaymentAmount: number | null = preferredDownPaymentRaw;
    let finalDurationMonths: number | null = preferredDurationRaw;
    let finalInterestRate = 0;
    let finalRemainingBalance: number | null = null;
    let finalMonthlyInstallment: number | null = null;
    let defaultProjectLabel = "";

    if (financingMode === "EXISTING_PLAN") {
      if (!sourcePlanIdRaw || !Number.isInteger(sourcePlanIdRaw) || sourcePlanIdRaw <= 0) {
        return NextResponse.json(
          { success: false, error: "Please select one of the seller's active financing plans." },
          { status: 400 }
        );
      }

      const planRes = await query<{
        id: number;
        seller_id: number;
        plan_title: string;
        system_capacity_kw: string | null;
        estimated_system_cost: string | null;
        down_payment: string;
        duration_months: number;
        annual_interest_rate: string;
        is_active: boolean;
        unit_price: string | null;
      }>(
        `SELECT ip.id, ip.seller_id, ip.plan_title, ip.system_capacity_kw,
                ip.estimated_system_cost, ip.down_payment, ip.duration_months,
                ip.annual_interest_rate, ip.is_active, p.unit_price
         FROM installment_plans ip
         LEFT JOIN products p ON ip.product_id = p.id
         WHERE ip.id = $1
         LIMIT 1`,
        [sourcePlanIdRaw]
      );

      if (planRes.rows.length === 0) {
        return NextResponse.json(
          { success: false, error: "Selected financing plan was not found." },
          { status: 404 }
        );
      }

      const plan = planRes.rows[0];
      if (!plan.is_active) {
        return NextResponse.json(
          { success: false, error: "Selected financing plan is no longer active." },
          { status: 409 }
        );
      }
      if (Number(plan.seller_id) !== sellerIdNum) {
        return NextResponse.json(
          { success: false, error: "Selected financing plan does not belong to this seller." },
          { status: 403 }
        );
      }

      const planCost =
        plan.estimated_system_cost !== null && plan.estimated_system_cost !== undefined
          ? Number(plan.estimated_system_cost)
          : parseNumericPrice(plan.unit_price);
      const calc = validateAndCalculateInstallment({
        productPrice: planCost,
        downPayment: Number(plan.down_payment),
        durationMonths: Number(plan.duration_months),
        annualInterestRate: Number(plan.annual_interest_rate),
      });
      if (!calc.ok) {
        return NextResponse.json({ success: false, error: calc.error }, { status: 400 });
      }

      finalSourcePlanId = Number(plan.id);
      systemCapacityKw = Number(plan.system_capacity_kw) > 0 ? Number(plan.system_capacity_kw) : Math.max(0.5, Number(systemCapacityKw) || 1);
      estimatedSystemCost = calc.breakdown.productPrice;
      finalDownPaymentAmount = calc.breakdown.downPayment;
      finalDownPaymentPct = null;
      finalDurationMonths = calc.breakdown.durationMonths;
      finalInterestRate = calc.breakdown.annualInterestRate;
      finalRemainingBalance = calc.breakdown.financedAmount;
      finalMonthlyInstallment = calc.breakdown.monthlyInstallment;
      defaultProjectLabel = plan.plan_title;
    } else {
      // SELLER_PRODUCTS or CUSTOM
      if (financingMode === "SELLER_PRODUCTS") {
        const rawItems = Array.isArray(body?.selectedProducts) ? body.selectedProducts : [];
        if (rawItems.length === 0) {
          return NextResponse.json(
            { success: false, error: "Please select at least one product from this seller." },
            { status: 400 }
          );
        }

        const requestedByProduct = new Map<number, number>();
        for (const item of rawItems) {
          const parsed = parseListingId(String(item?.productId || ""));
          const numericId = parsed && parsed.kind === "PRODUCT" ? parsed.numericId : Number(item?.rawProductId);
          const qty = Number(item?.quantity);
          if (!Number.isInteger(numericId) || numericId <= 0) {
            return NextResponse.json(
              { success: false, error: "One or more selected products are invalid." },
              { status: 400 }
            );
          }
          if (!Number.isInteger(qty) || qty < 1) {
            return NextResponse.json(
              { success: false, error: "Product quantities must be whole numbers of at least 1." },
              { status: 400 }
            );
          }
          requestedByProduct.set(numericId, (requestedByProduct.get(numericId) || 0) + qty);
        }

        const productIds = Array.from(requestedByProduct.keys());
        const prodRes = await query<{
          id: number;
          seller_id: number;
          product_name: string;
          brand: string | null;
          unit_price: string;
          stock_quantity: number;
          is_active: boolean;
        }>(
          `SELECT id, seller_id, product_name, brand, unit_price, stock_quantity, is_active
           FROM products
           WHERE id = ANY($1::bigint[])`,
          [productIds]
        );

        const prodMap = new Map(prodRes.rows.map((r) => [Number(r.id), r]));
        const resolvedItems: SavedSelectedProduct[] = [];
        let summedTotal = 0;

        for (const [pid, qty] of Array.from(requestedByProduct.entries())) {
          const prod = prodMap.get(pid);
          if (!prod || !prod.is_active) {
            return NextResponse.json(
              { success: false, error: `Product #${pid} is unavailable or not found.` },
              { status: 404 }
            );
          }
          if (Number(prod.seller_id) !== sellerIdNum) {
            return NextResponse.json(
              { success: false, error: "All selected products must belong to the selected seller." },
              { status: 403 }
            );
          }
          const stock = Number(prod.stock_quantity ?? 0);
          if (qty > stock) {
            return NextResponse.json(
              {
                success: false,
                error:
                  stock <= 0
                    ? `"${prod.product_name}" is currently out of stock.`
                    : `Only ${stock} unit(s) of "${prod.product_name}" available in stock.`,
              },
              { status: 409 }
            );
          }

          const unitPrice = parseNumericPrice(prod.unit_price);
          const subtotal = Math.round((unitPrice * qty + Number.EPSILON) * 100) / 100;
          summedTotal += subtotal;
          resolvedItems.push({
            productId: `prod-${prod.id}`,
            rawProductId: Number(prod.id),
            title: prod.product_name,
            brand: prod.brand || null,
            unitPrice,
            quantity: qty,
            subtotal,
          });
        }

        if (summedTotal <= 0) {
          return NextResponse.json(
            { success: false, error: "Selected products must have a positive total price." },
            { status: 400 }
          );
        }

        finalSelectedProducts = resolvedItems;
        estimatedSystemCost = Math.round((summedTotal + Number.EPSILON) * 100) / 100;
        if (!Number.isFinite(systemCapacityKw) || systemCapacityKw <= 0) {
          systemCapacityKw = 1;
        }
        defaultProjectLabel = `Selected Solar Products (${resolvedItems.length} item${resolvedItems.length > 1 ? "s" : ""})`;
      } else {
        // CUSTOM mode
        if (!Number.isFinite(systemCapacityKw) || systemCapacityKw <= 0 || systemCapacityKw > 1000) {
          return NextResponse.json(
            { success: false, error: "System capacity must be a positive number (kW)." },
            { status: 400 }
          );
        }
        if (!Number.isFinite(estimatedSystemCost) || estimatedSystemCost <= 0) {
          return NextResponse.json(
            { success: false, error: "Estimated system cost must be a positive amount." },
            { status: 400 }
          );
        }
        defaultProjectLabel = `${systemCapacityKw} kW Solar System`;
      }

      // Validate down payment percentage against seller's enabled percentages
      if (preferredDownPaymentPercentageRaw !== null) {
        if (
          !Number.isInteger(preferredDownPaymentPercentageRaw) ||
          !sellerAcceptedPercentages.includes(preferredDownPaymentPercentageRaw)
        ) {
          return NextResponse.json(
            {
              success: false,
              error: "Selected down payment percentage is not enabled by this seller.",
            },
            { status: 400 }
          );
        }
        finalDownPaymentPct = preferredDownPaymentPercentageRaw;
        finalDownPaymentAmount = calculateDownPaymentAmount(
          estimatedSystemCost,
          preferredDownPaymentPercentageRaw
        );
      } else if (
        finalDownPaymentAmount !== null &&
        (!Number.isFinite(finalDownPaymentAmount) ||
          finalDownPaymentAmount < 0 ||
          finalDownPaymentAmount >= estimatedSystemCost)
      ) {
        return NextResponse.json(
          { success: false, error: "Preferred down payment must be non-negative and less than system cost." },
          { status: 400 }
        );
      }

      // Compute remaining balance & monthly installment estimate (excluding markup)
      const dpForCalc = finalDownPaymentAmount !== null ? finalDownPaymentAmount : 0;
      const durForCalc = finalDurationMonths !== null ? finalDurationMonths : 0;
      if (durForCalc > 0 && dpForCalc < estimatedSystemCost) {
        const calc = validateAndCalculateInstallment({
          productPrice: estimatedSystemCost,
          downPayment: dpForCalc,
          durationMonths: durForCalc,
          annualInterestRate: 0,
        });
        if (calc.ok) {
          finalRemainingBalance = calc.breakdown.financedAmount;
          finalMonthlyInstallment = calc.breakdown.monthlyInstallment;
        }
      }
    }

    const insertRes = await query(
      `INSERT INTO financing_requests (
         buyer_id, seller_id, source_plan_id, project_id, project_name,
         system_capacity_kw, estimated_system_cost,
         preferred_down_payment, preferred_down_payment_percentage,
         preferred_duration_months, request_installation,
         financing_mode, selected_products,
         estimated_monthly_installment, estimated_remaining_balance, estimated_interest_rate,
         contact_phone, notes, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, $16, $17, $18, 'PENDING')
       RETURNING id, status, financing_mode, system_capacity_kw, estimated_system_cost,
                 preferred_down_payment, preferred_down_payment_percentage,
                 preferred_duration_months, request_installation,
                 selected_products, estimated_monthly_installment,
                 estimated_remaining_balance, estimated_interest_rate, created_at`,
      [
        Number(session.user.id),
        sellerIdNum,
        finalSourcePlanId,
        typeof body?.projectId === "string" ? body.projectId.trim() || null : null,
        (typeof body?.projectName === "string" ? body.projectName.trim() : "") || defaultProjectLabel,
        systemCapacityKw,
        estimatedSystemCost,
        finalDownPaymentAmount,
        finalDownPaymentPct,
        finalDurationMonths,
        sellerInstallEnabled ? requestInstallation : false,
        financingMode,
        finalSelectedProducts ? JSON.stringify(finalSelectedProducts) : null,
        finalMonthlyInstallment,
        finalRemainingBalance,
        finalInterestRate,
        typeof body?.contactPhone === "string" ? body.contactPhone.trim() || null : null,
        typeof body?.notes === "string" ? body.notes.trim() || null : null,
      ]
    );

    return NextResponse.json(
      {
        success: true,
        message: "Financing request submitted successfully.",
        request: insertRes.rows[0],
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/marketplace/financing-requests error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to submit financing request." },
      { status: 500 }
    );
  }
}
