import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { validateRequestSession } from "@/lib/auth/session";
import {
  ensureInstallmentPlanTables,
  ensureMarketplaceOrderTables,
  parseNumericPrice,
} from "@/lib/marketplace/server";
import { validateAndCalculateInstallment } from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

const ORDER_ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["CONFIRMED", "REJECTED", "CANCELLED"],
  CONFIRMED: ["PROCESSING"],
  PROCESSING: ["COMPLETED"],
};

function parseOrderId(raw: string): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function validatePhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, "").length;
  return /^[+()\d\s-]{7,20}$/.test(phone) && digits >= 7 && digits <= 15;
}

// GET /api/marketplace/orders/[id] — View order details (owner buyer, owner seller, or admin)
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await validateRequestSession(request);
    if (!session.ok) {
      return NextResponse.json(
        { success: false, code: session.code, error: session.message },
        { status: session.httpStatus }
      );
    }

    const orderId = parseOrderId(params.id);
    if (!orderId) {
      return NextResponse.json({ success: false, error: "Invalid order ID." }, { status: 400 });
    }

    await ensureMarketplaceOrderTables();
    await ensureInstallmentPlanTables();

    const res = await query(
      `SELECT o.*, p.product_name as "productTitle", p.category as "productCategory",
              p.stock_quantity as "productStock",
              b.full_name as "buyerName", b.email as "buyerEmail",
              s.full_name as "sellerName", s.organization as "sellerCompany",
              ip.plan_title as "installmentPlanTitle"
       FROM product_orders o
       LEFT JOIN products p ON o.product_id = p.id
       LEFT JOIN users b ON o.buyer_id = b.id
       LEFT JOIN users s ON o.seller_id = s.id
       LEFT JOIN installment_plans ip ON o.installment_plan_id = ip.id
       WHERE o.id = $1
       LIMIT 1`,
      [orderId]
    );

    if (res.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    const order = res.rows[0];
    const uid = Number(session.user.id);
    const isAdmin = session.user.role === "ADMIN";
    const isBuyerOwner = session.user.role === "BUYER" && Number(order.buyer_id) === uid;
    const isSellerOwner = session.user.role === "SELLER" && Number(order.seller_id) === uid;

    if (!isAdmin && !isBuyerOwner && !isSellerOwner) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You do not have permission to view this order." },
        { status: 403 }
      );
    }

    return NextResponse.json({ success: true, order });
  } catch (error: any) {
    console.error("GET /api/marketplace/orders/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load order details." },
      { status: 500 }
    );
  }
}

// PATCH /api/marketplace/orders/[id] — Edit order (buyer while PENDING) or update status (seller/admin)
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await validateRequestSession(request);
    if (!session.ok) {
      return NextResponse.json(
        { success: false, code: session.code, error: session.message },
        { status: session.httpStatus }
      );
    }

    const orderId = parseOrderId(params.id);
    if (!orderId) {
      return NextResponse.json({ success: false, error: "Invalid order ID." }, { status: 400 });
    }

    await ensureMarketplaceOrderTables();
    await ensureInstallmentPlanTables();

    const existingRes = await query<{
      id: number;
      buyer_id: number;
      seller_id: number;
      product_id: number;
      quantity: number;
      unit_price: string;
      total_price: string;
      delivery_address: string;
      contact_phone: string;
      notes: string | null;
      status: string;
      installment_plan_id: number | null;
      installment_down_payment: string | null;
      installment_duration_months: number | null;
      installment_interest_rate: string | null;
    }>(
      `SELECT id, buyer_id, seller_id, product_id, quantity, unit_price, total_price,
              delivery_address, contact_phone, notes, status,
              installment_plan_id, installment_down_payment,
              installment_duration_months, installment_interest_rate
       FROM product_orders
       WHERE id = $1
       LIMIT 1`,
      [orderId]
    );

    if (existingRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    const existing = existingRes.rows[0];
    const uid = Number(session.user.id);
    const isAdmin = session.user.role === "ADMIN";
    const isBuyerOwner = session.user.role === "BUYER" && Number(existing.buyer_id) === uid;
    const isSellerOwner = session.user.role === "SELLER" && Number(existing.seller_id) === uid;

    if (!isAdmin && !isBuyerOwner && !isSellerOwner) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You can only edit your own orders." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const currentStatus = String(existing.status || "PENDING").toUpperCase();

    // Seller or Admin status transition
    if (body?.status !== undefined && (isSellerOwner || isAdmin)) {
      const nextStatus = typeof body.status === "string" ? body.status.trim().toUpperCase() : "";
      if (nextStatus !== currentStatus) {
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

        await query(`UPDATE product_orders SET status = $1, updated_at = NOW() WHERE id = $2`, [
          nextStatus,
          orderId,
        ]);

        if (currentStatus === "PENDING" && (nextStatus === "REJECTED" || nextStatus === "CANCELLED")) {
          await query(
            `UPDATE products SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2`,
            [Number(existing.quantity), Number(existing.product_id)]
          );
        }

        // If only status was supplied, return immediately
        if (
          body.quantity === undefined &&
          body.deliveryAddress === undefined &&
          body.contactPhone === undefined &&
          body.notes === undefined
        ) {
          return NextResponse.json({
            success: true,
            message: `Order status updated to ${nextStatus}.`,
            status: nextStatus,
          });
        }
      }
    }

    // Buyer (or Admin) editing order details
    if (!isBuyerOwner && !isAdmin) {
      return NextResponse.json(
        { success: false, error: "Only the buyer or an admin can edit order details." },
        { status: 403 }
      );
    }

    if (isBuyerOwner && currentStatus !== "PENDING") {
      return NextResponse.json(
        {
          success: false,
          error: `Only PENDING orders can be edited. This order is currently ${currentStatus}.`,
        },
        { status: 400 }
      );
    }

    const nextQty = body?.quantity !== undefined ? Number(body.quantity) : Number(existing.quantity);
    if (!Number.isInteger(nextQty) || nextQty < 1) {
      return NextResponse.json(
        { success: false, error: "Quantity must be a whole number of at least 1." },
        { status: 400 }
      );
    }

    const nextAddress =
      body?.deliveryAddress !== undefined
        ? String(body.deliveryAddress || "").trim()
        : existing.delivery_address;
    if (nextAddress.length < 10) {
      return NextResponse.json(
        { success: false, error: "Please provide a complete delivery address (at least 10 characters)." },
        { status: 400 }
      );
    }

    const nextPhone =
      body?.contactPhone !== undefined
        ? String(body.contactPhone || "").trim()
        : existing.contact_phone;
    if (!validatePhone(nextPhone)) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid contact phone number (7 to 15 digits)." },
        { status: 400 }
      );
    }

    const nextNotes =
      body?.notes !== undefined
        ? String(body.notes || "").trim() || null
        : existing.notes;

    const oldQty = Number(existing.quantity);
    const qtyDelta = nextQty - oldQty;

    if (qtyDelta > 0) {
      const stockRes = await query(
        `UPDATE products
         SET stock_quantity = stock_quantity - $1, updated_at = NOW()
         WHERE id = $2 AND stock_quantity >= $1
         RETURNING stock_quantity`,
        [qtyDelta, Number(existing.product_id)]
      );
      if (stockRes.rows.length === 0) {
        return NextResponse.json(
          { success: false, error: "Insufficient stock available for the requested quantity increase." },
          { status: 409 }
        );
      }
    } else if (qtyDelta < 0) {
      await query(
        `UPDATE products
         SET stock_quantity = stock_quantity + $1, updated_at = NOW()
         WHERE id = $2`,
        [Math.abs(qtyDelta), Number(existing.product_id)]
      );
    }

    const unitPrice = parseNumericPrice(existing.unit_price);
    const totalPrice = unitPrice * nextQty;

    let updateRes;
    if (existing.installment_plan_id && existing.installment_duration_months && qtyDelta !== 0) {
      const perUnitDown = Number(existing.installment_down_payment || 0) / Math.max(1, oldQty);
      const calc = validateAndCalculateInstallment({
        productPrice: totalPrice,
        downPayment: perUnitDown * nextQty,
        durationMonths: Number(existing.installment_duration_months),
        annualInterestRate: Number(existing.installment_interest_rate || 0),
      });

      if (calc.ok) {
        updateRes = await query(
          `UPDATE product_orders
           SET quantity = $1,
               total_price = $2,
               delivery_address = $3,
               contact_phone = $4,
               notes = $5,
               installment_down_payment = $6,
               installment_financed_amount = $7,
               installment_monthly_amount = $8,
               installment_total_payable = $9,
               updated_at = NOW()
           WHERE id = $10
           RETURNING *`,
          [
            nextQty,
            totalPrice,
            nextAddress,
            nextPhone,
            nextNotes,
            calc.breakdown.downPayment,
            calc.breakdown.financedAmount,
            calc.breakdown.monthlyInstallment,
            calc.breakdown.totalCostWithDownPayment,
            orderId,
          ]
        );
      } else {
        updateRes = await query(
          `UPDATE product_orders
           SET quantity = $1, total_price = $2, delivery_address = $3,
               contact_phone = $4, notes = $5, updated_at = NOW()
           WHERE id = $6
           RETURNING *`,
          [nextQty, totalPrice, nextAddress, nextPhone, nextNotes, orderId]
        );
      }
    } else {
      updateRes = await query(
        `UPDATE product_orders
         SET quantity = $1, total_price = $2, delivery_address = $3,
             contact_phone = $4, notes = $5, updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [nextQty, totalPrice, nextAddress, nextPhone, nextNotes, orderId]
      );
    }

    return NextResponse.json({
      success: true,
      message: "Order updated successfully.",
      order: updateRes.rows[0],
    });
  } catch (error: any) {
    console.error("PATCH /api/marketplace/orders/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update order." },
      { status: 500 }
    );
  }
}

// DELETE /api/marketplace/orders/[id] — Delete order (owner buyer for PENDING/REJECTED/CANCELLED, or admin)
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await validateRequestSession(request);
    if (!session.ok) {
      return NextResponse.json(
        { success: false, code: session.code, error: session.message },
        { status: session.httpStatus }
      );
    }

    const orderId = parseOrderId(params.id);
    if (!orderId) {
      return NextResponse.json({ success: false, error: "Invalid order ID." }, { status: 400 });
    }

    await ensureMarketplaceOrderTables();

    const existingRes = await query<{
      id: number;
      buyer_id: number;
      seller_id: number;
      product_id: number;
      quantity: number;
      status: string;
    }>(
      `SELECT id, buyer_id, seller_id, product_id, quantity, status
       FROM product_orders
       WHERE id = $1
       LIMIT 1`,
      [orderId]
    );

    if (existingRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    const existing = existingRes.rows[0];
    const uid = Number(session.user.id);
    const isAdmin = session.user.role === "ADMIN";
    const isBuyerOwner = session.user.role === "BUYER" && Number(existing.buyer_id) === uid;

    if (!isAdmin && !isBuyerOwner) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You can only delete your own orders." },
        { status: 403 }
      );
    }

    const currentStatus = String(existing.status || "PENDING").toUpperCase();
    if (!isAdmin && !["PENDING", "REJECTED", "CANCELLED"].includes(currentStatus)) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete an order that is currently ${currentStatus}. Only PENDING, REJECTED, or CANCELLED orders can be deleted.`,
        },
        { status: 400 }
      );
    }

    await query(`DELETE FROM product_orders WHERE id = $1`, [orderId]);

    // Restore reserved stock if order was still pending
    if (currentStatus === "PENDING") {
      await query(
        `UPDATE products SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2`,
        [Number(existing.quantity), Number(existing.product_id)]
      );
    }

    return NextResponse.json({
      success: true,
      message: "Order deleted successfully.",
      deletedId: orderId,
    });
  } catch (error: any) {
    console.error("DELETE /api/marketplace/orders/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete order." },
      { status: 500 }
    );
  }
}
