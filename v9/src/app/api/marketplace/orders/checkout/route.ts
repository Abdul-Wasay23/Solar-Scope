import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { validateRequestSession } from "@/lib/auth/session";
import {
  ensureInstallmentPlanTables,
  ensureMarketplaceOrderTables,
  parseListingId,
  parseNumericPrice,
} from "@/lib/marketplace/server";

export const dynamic = "force-dynamic";

const PHONE_REGEX = /^[+()\d\s-]{7,20}$/;

type CheckoutItemInput = {
  productId?: unknown;
  quantity?: unknown;
};

// POST /api/marketplace/orders/checkout — validate & place multi-item cart orders atomically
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
        { success: false, error: "Only buyer accounts can place orders." },
        { status: 403 }
      );
    }

    await ensureMarketplaceOrderTables();
    await ensureInstallmentPlanTables();

    const body = await request.json();
    const rawItems: CheckoutItemInput[] = Array.isArray(body?.items) ? body.items : [];
    const deliveryAddress =
      typeof body?.deliveryAddress === "string" ? body.deliveryAddress.trim() : "";
    const contactPhone =
      typeof body?.contactPhone === "string" ? body.contactPhone.trim() : "";
    const notes = typeof body?.notes === "string" ? body.notes.trim() || null : null;

    if (rawItems.length === 0) {
      return NextResponse.json(
        { success: false, error: "Your cart is empty. Add at least one product before placing an order." },
        { status: 400 }
      );
    }

    if (deliveryAddress.length < 10) {
      return NextResponse.json(
        { success: false, error: "Please provide a complete delivery address (at least 10 characters)." },
        { status: 400 }
      );
    }

    const digitCount = contactPhone.replace(/\D/g, "").length;
    if (!PHONE_REGEX.test(contactPhone) || digitCount < 7 || digitCount > 15) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid contact phone number (7 to 15 digits)." },
        { status: 400 }
      );
    }

    // Deduplicate & validate items structure first
    const qtyByNumericId = new Map<number, number>();
    for (const item of rawItems) {
      const parsed = parseListingId(String(item?.productId || ""));
      if (!parsed || parsed.kind !== "PRODUCT") {
        return NextResponse.json(
          { success: false, error: "One or more items in your cart are invalid." },
          { status: 400 }
        );
      }
      const qty = Number(item?.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
        return NextResponse.json(
          { success: false, error: "Each item quantity must be a whole number between 1 and 1000." },
          { status: 400 }
        );
      }
      qtyByNumericId.set(
        parsed.numericId,
        (qtyByNumericId.get(parsed.numericId) || 0) + qty
      );
    }

    const numericIds = Array.from(qtyByNumericId.keys());
    const prodRes = await query<{
      id: number;
      seller_id: number;
      product_name: string;
      unit_price: string;
      stock_quantity: number;
      is_active: boolean;
      seller_status: string | null;
    }>(
      `SELECT p.id, p.seller_id, p.product_name, p.unit_price, p.stock_quantity, p.is_active,
              COALESCE(u.account_status, 'ACTIVE') as seller_status
       FROM products p
       JOIN users u ON p.seller_id = u.id
       WHERE p.id = ANY($1::bigint[])`,
      [numericIds]
    );

    if (prodRes.rows.length !== numericIds.length) {
      return NextResponse.json(
        { success: false, error: "One or more products in your cart are no longer available." },
        { status: 404 }
      );
    }

    // Validate availability & stock for ALL items before decrementing anything
    const validatedLines: {
      productId: number;
      sellerId: number;
      title: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
    }[] = [];

    for (const prod of prodRes.rows) {
      const qty = qtyByNumericId.get(Number(prod.id)) || 0;
      if (!prod.is_active || prod.seller_status !== "ACTIVE") {
        return NextResponse.json(
          { success: false, error: `"${prod.product_name}" is currently unavailable.` },
          { status: 409 }
        );
      }
      if (Number(prod.stock_quantity) < qty) {
        return NextResponse.json(
          {
            success: false,
            error:
              Number(prod.stock_quantity) <= 0
                ? `"${prod.product_name}" is currently out of stock.`
                : `Only ${prod.stock_quantity} unit(s) of "${prod.product_name}" remain in stock.`,
          },
          { status: 409 }
        );
      }
      const unitPrice = parseNumericPrice(prod.unit_price);
      if (unitPrice <= 0) {
        return NextResponse.json(
          { success: false, error: `"${prod.product_name}" does not have a valid price.` },
          { status: 400 }
        );
      }
      validatedLines.push({
        productId: Number(prod.id),
        sellerId: Number(prod.seller_id),
        title: prod.product_name,
        quantity: qty,
        unitPrice,
        totalPrice: unitPrice * qty,
      });
    }

    // Decrement stock & insert orders (rollback decrements if any step fails)
    const decremented: { productId: number; quantity: number }[] = [];
    const createdOrders: any[] = [];

    try {
      for (const line of validatedLines) {
        const stockRes = await query(
          `UPDATE products
           SET stock_quantity = stock_quantity - $1, updated_at = NOW()
           WHERE id = $2 AND stock_quantity >= $1
           RETURNING stock_quantity`,
          [line.quantity, line.productId]
        );
        if (stockRes.rows.length === 0) {
          throw new Error(`Insufficient stock for "${line.title}".`);
        }
        decremented.push({ productId: line.productId, quantity: line.quantity });

        const insertRes = await query(
          `INSERT INTO product_orders (
             buyer_id, seller_id, product_id, quantity, unit_price, total_price,
             delivery_address, contact_phone, notes, status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING')
           RETURNING id, product_id, seller_id, quantity, unit_price, total_price, status, created_at`,
          [
            Number(session.user.id),
            line.sellerId,
            line.productId,
            line.quantity,
            line.unitPrice,
            line.totalPrice,
            deliveryAddress,
            contactPhone,
            notes,
          ]
        );
        createdOrders.push({
          ...insertRes.rows[0],
          productTitle: line.title,
        });
      }
    } catch (innerErr: any) {
      for (const dec of decremented) {
        await query(
          `UPDATE products SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2`,
          [dec.quantity, dec.productId]
        ).catch(() => {});
      }
      return NextResponse.json(
        { success: false, error: innerErr?.message || "Order placement failed due to stock conflict." },
        { status: 409 }
      );
    }

    const grandTotal = validatedLines.reduce((sum, l) => sum + l.totalPrice, 0);

    return NextResponse.json(
      {
        success: true,
        message: `${createdOrders.length} order(s) placed successfully.`,
        grandTotal,
        orders: createdOrders,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/marketplace/orders/checkout error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Checkout failed." },
      { status: 500 }
    );
  }
}
