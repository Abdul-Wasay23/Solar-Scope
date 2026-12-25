import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { validateRequestSession } from "@/lib/auth/session";
import {
  ensureInstallmentPlanTables,
  ensureMarketplaceOrderTables,
  parseListingId,
  parseNumericPrice,
} from "@/lib/marketplace/server";
import { validateAndCalculateInstallment } from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await validateRequestSession(request);
    if (!session.ok) {
      return NextResponse.json(
        { success: false, code: session.code, error: session.message },
        { status: session.httpStatus }
      );
    }

    await ensureMarketplaceOrderTables();
    await ensureInstallmentPlanTables();

    let res;
    if (session.user.role === "ADMIN") {
      res = await query(
        `SELECT o.*, p.product_name as "productTitle", b.full_name as "buyerName", b.email as "buyerEmail",
                s.full_name as "sellerName", ip.plan_title as "installmentPlanTitle"
         FROM product_orders o
         LEFT JOIN products p ON o.product_id = p.id
         LEFT JOIN users b ON o.buyer_id = b.id
         LEFT JOIN users s ON o.seller_id = s.id
         LEFT JOIN installment_plans ip ON o.installment_plan_id = ip.id
         ORDER BY o.created_at DESC`
      );
    } else if (session.user.role === "SELLER") {
      res = await query(
        `SELECT o.*, p.product_name as "productTitle", b.full_name as "buyerName", b.email as "buyerEmail",
                ip.plan_title as "installmentPlanTitle"
         FROM product_orders o
         LEFT JOIN products p ON o.product_id = p.id
         LEFT JOIN users b ON o.buyer_id = b.id
         LEFT JOIN installment_plans ip ON o.installment_plan_id = ip.id
         WHERE o.seller_id = $1
         ORDER BY o.created_at DESC`,
        [Number(session.user.id)]
      );
    } else {
      res = await query(
        `SELECT o.*, p.product_name as "productTitle", s.full_name as "sellerName",
                s.organization as "sellerCompany", ip.plan_title as "installmentPlanTitle"
         FROM product_orders o
         LEFT JOIN products p ON o.product_id = p.id
         LEFT JOIN users s ON o.seller_id = s.id
         LEFT JOIN installment_plans ip ON o.installment_plan_id = ip.id
         WHERE o.buyer_id = $1
         ORDER BY o.created_at DESC`,
        [Number(session.user.id)]
      );
    }

    return NextResponse.json({ success: true, orders: res.rows });
  } catch (error: any) {
    console.error("GET /api/marketplace/orders error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load orders." },
      { status: 500 }
    );
  }
}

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
        { success: false, error: "Only buyer accounts can place product orders." },
        { status: 403 }
      );
    }

    await ensureMarketplaceOrderTables();
    await ensureInstallmentPlanTables();

    const body = await request.json();
    const { productId, quantity, deliveryAddress, contactPhone, notes, installmentPlanId } = body;

    const parsed = parseListingId(String(productId || ""));
    if (!parsed || parsed.kind !== "PRODUCT") {
      return NextResponse.json({ success: false, error: "Valid product ID is required." }, { status: 400 });
    }

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      return NextResponse.json({ success: false, error: "Quantity must be a whole number of at least 1." }, { status: 400 });
    }

    const cleanAddress = typeof deliveryAddress === "string" ? deliveryAddress.trim() : "";
    const cleanPhone = typeof contactPhone === "string" ? contactPhone.trim() : "";
    if (cleanAddress.length < 10) {
      return NextResponse.json(
        { success: false, error: "Please provide a complete delivery address (at least 10 characters)." },
        { status: 400 }
      );
    }
    const phoneDigits = cleanPhone.replace(/\D/g, "").length;
    if (!/^[+()\d\s-]{7,20}$/.test(cleanPhone) || phoneDigits < 7 || phoneDigits > 15) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid contact phone number (7 to 15 digits)." },
        { status: 400 }
      );
    }

    // Look up product strictly from PostgreSQL (never trust client price)
    const prodRes = await query<{
      id: number;
      seller_id: number;
      product_name: string;
      unit_price: string;
      stock_quantity: number;
      is_active: boolean;
    }>(
      `SELECT p.id, p.seller_id, p.product_name, p.unit_price, p.stock_quantity, p.is_active
       FROM products p
       JOIN users u ON p.seller_id = u.id
       WHERE p.id = $1 AND p.is_active = TRUE AND COALESCE(u.account_status, 'ACTIVE') = 'ACTIVE'
       LIMIT 1`,
      [parsed.numericId]
    );

    if (prodRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Product is unavailable or not found." }, { status: 404 });
    }

    const prod = prodRes.rows[0];
    if (Number(prod.stock_quantity) < qty) {
      return NextResponse.json(
        {
          success: false,
          error:
            Number(prod.stock_quantity) <= 0
              ? "This product is currently out of stock."
              : `Only ${prod.stock_quantity} unit(s) available in stock.`,
        },
        { status: 409 }
      );
    }

    const unitPrice = parseNumericPrice(prod.unit_price);
    const totalPrice = unitPrice * qty;

    // If buyer selected an installment plan, validate & calculate strictly on backend BEFORE reserving stock
    let planSnapshot: {
      planId: number;
      downPayment: number;
      financedAmount: number;
      durationMonths: number;
      interestRate: number;
      monthlyAmount: number;
      totalPayable: number;
    } | null = null;

    if (installmentPlanId !== undefined && installmentPlanId !== null && String(installmentPlanId).trim() !== "") {
      const numericPlanId = Number(String(installmentPlanId).replace(/^plan-/i, "").trim());
      if (!Number.isInteger(numericPlanId) || numericPlanId <= 0) {
        return NextResponse.json(
          { success: false, error: "Invalid installment plan selected." },
          { status: 400 }
        );
      }

      const planRes = await query<{
        id: number;
        seller_id: number;
        product_id: number;
        down_payment: string;
        duration_months: number;
        annual_interest_rate: string;
        is_active: boolean;
      }>(
        `SELECT id, seller_id, product_id, down_payment, duration_months, annual_interest_rate, is_active
         FROM installment_plans
         WHERE id = $1
         LIMIT 1`,
        [numericPlanId]
      );

      if (planRes.rows.length === 0) {
        return NextResponse.json(
          { success: false, error: "Selected installment plan was not found." },
          { status: 404 }
        );
      }

      const planRow = planRes.rows[0];
      if (!planRow.is_active) {
        return NextResponse.json(
          { success: false, error: "Selected installment plan is no longer active." },
          { status: 409 }
        );
      }

      if (
        Number(planRow.product_id) !== Number(prod.id) ||
        Number(planRow.seller_id) !== Number(prod.seller_id)
      ) {
        return NextResponse.json(
          { success: false, error: "Selected installment plan does not apply to this product." },
          { status: 400 }
        );
      }

      const calc = validateAndCalculateInstallment({
        productPrice: totalPrice,
        downPayment: Number(planRow.down_payment) * qty,
        durationMonths: Number(planRow.duration_months),
        annualInterestRate: Number(planRow.annual_interest_rate),
      });

      if (!calc.ok) {
        return NextResponse.json(
          { success: false, error: calc.error },
          { status: 400 }
        );
      }

      planSnapshot = {
        planId: Number(planRow.id),
        downPayment: calc.breakdown.downPayment,
        financedAmount: calc.breakdown.financedAmount,
        durationMonths: calc.breakdown.durationMonths,
        interestRate: calc.breakdown.annualInterestRate,
        monthlyAmount: calc.breakdown.monthlyInstallment,
        totalPayable: calc.breakdown.totalCostWithDownPayment,
      };
    }

    // Atomically reserve stock
    const stockRes = await query(
      `UPDATE products
       SET stock_quantity = stock_quantity - $1, updated_at = NOW()
       WHERE id = $2 AND stock_quantity >= $1
       RETURNING stock_quantity`,
      [qty, prod.id]
    );
    if (stockRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, error: "Insufficient stock available to fulfill this order." },
        { status: 409 }
      );
    }

    const insertRes = planSnapshot
      ? await query(
          `INSERT INTO product_orders (
             buyer_id, seller_id, product_id, quantity, unit_price, total_price,
             delivery_address, contact_phone, notes, status,
             installment_plan_id, installment_down_payment, installment_financed_amount,
             installment_duration_months, installment_interest_rate,
             installment_monthly_amount, installment_total_payable
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING', $10, $11, $12, $13, $14, $15, $16)
           RETURNING id, quantity, unit_price, total_price, status, created_at,
                     installment_plan_id, installment_down_payment, installment_financed_amount,
                     installment_duration_months, installment_interest_rate,
                     installment_monthly_amount, installment_total_payable`,
          [
            Number(session.user.id),
            Number(prod.seller_id),
            prod.id,
            qty,
            unitPrice,
            totalPrice,
            cleanAddress,
            cleanPhone,
            typeof notes === "string" ? notes.trim() || null : null,
            planSnapshot.planId,
            planSnapshot.downPayment,
            planSnapshot.financedAmount,
            planSnapshot.durationMonths,
            planSnapshot.interestRate,
            planSnapshot.monthlyAmount,
            planSnapshot.totalPayable,
          ]
        )
      : await query(
          `INSERT INTO product_orders (
             buyer_id, seller_id, product_id, quantity, unit_price, total_price,
             delivery_address, contact_phone, notes, status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING')
           RETURNING id, quantity, unit_price, total_price, status, created_at`,
          [
            Number(session.user.id),
            Number(prod.seller_id),
            prod.id,
            qty,
            unitPrice,
            totalPrice,
            cleanAddress,
            cleanPhone,
            typeof notes === "string" ? notes.trim() || null : null,
          ]
        );

    return NextResponse.json(
      {
        success: true,
        message: "Order submitted successfully.",
        remainingStock: Number(stockRes.rows[0].stock_quantity),
        order: insertRes.rows[0],
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/marketplace/orders error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to place order." },
      { status: 500 }
    );
  }
}

const ORDER_ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["CONFIRMED", "REJECTED"],
  CONFIRMED: ["PROCESSING"],
  PROCESSING: ["COMPLETED"],
};

// PATCH /api/marketplace/orders — Seller accepts/rejects or advances status
export async function PATCH(request: NextRequest) {
  try {
    const session = await validateRequestSession(request);
    if (!session.ok) {
      return NextResponse.json(
        { success: false, code: session.code, error: session.message },
        { status: session.httpStatus }
      );
    }

    if (session.user.role !== "SELLER" && session.user.role !== "ADMIN") {
      return NextResponse.json(
        { success: false, error: "Only sellers can update order status." },
        { status: 403 }
      );
    }

    await ensureMarketplaceOrderTables();

    const body = await request.json();
    const orderId = Number(body?.orderId);
    const nextStatus = typeof body?.status === "string" ? body.status.trim().toUpperCase() : "";

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json({ success: false, error: "Valid order ID is required." }, { status: 400 });
    }

    const orderRes = await query<{
      id: number;
      seller_id: number;
      product_id: number;
      quantity: number;
      status: string;
    }>(
      `SELECT id, seller_id, product_id, quantity, status FROM product_orders WHERE id = $1 LIMIT 1`,
      [orderId]
    );

    if (orderRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    const order = orderRes.rows[0];
    if (session.user.role === "SELLER" && Number(order.seller_id) !== Number(session.user.id)) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You can only manage orders for your own products." },
        { status: 403 }
      );
    }

    const currentStatus = String(order.status || "PENDING").toUpperCase();
    const allowed = ORDER_ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(nextStatus)) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot change order status from ${currentStatus} to ${nextStatus}. Allowed next step(s): ${allowed.length ? allowed.join(", ") : "None"}.`,
        },
        { status: 400 }
      );
    }

    await query(
      `UPDATE product_orders SET status = $1, updated_at = NOW() WHERE id = $2`,
      [nextStatus, orderId]
    );

    // Restore product stock when a seller rejects a pending order
    if (currentStatus === "PENDING" && nextStatus === "REJECTED") {
      await query(
        `UPDATE products SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2`,
        [Number(order.quantity), Number(order.product_id)]
      );
    }

    return NextResponse.json({
      success: true,
      message: `Order status updated to ${nextStatus}.`,
      status: nextStatus,
    });
  } catch (error: any) {
    console.error("PATCH /api/marketplace/orders error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update order status." },
      { status: 500 }
    );
  }
}
