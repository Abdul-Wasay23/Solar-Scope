import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ensureAccountStatusSchema } from "@/lib/auth/accountStatus";
import { validateRequestSession } from "@/lib/auth/session";
import { ensureInstallmentPlanTables, parseNumericPrice } from "@/lib/marketplace/server";
import { validateAndCalculateInstallment } from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

function parsePlanId(raw: string): number | null {
  const clean = String(raw || "").replace(/^plan-/i, "").trim();
  const num = Number(clean);
  return Number.isInteger(num) && num > 0 ? num : null;
}

// PATCH /api/marketplace/installment-plans/[id] — Seller updates or toggles own system financing plan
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
    if (session.user.role !== "SELLER" && session.user.role !== "ADMIN") {
      return NextResponse.json(
        { success: false, error: "Only seller accounts can update financing plans." },
        { status: 403 }
      );
    }

    await ensureInstallmentPlanTables();
    await ensureAccountStatusSchema();

    const planId = parsePlanId(params.id);
    if (!planId) {
      return NextResponse.json({ success: false, error: "Invalid plan ID." }, { status: 400 });
    }

    const existingRes = await query<{
      id: number;
      seller_id: number;
      product_id: number | null;
      plan_title: string;
      description: string | null;
      system_capacity_kw: string | null;
      estimated_system_cost: string | null;
      down_payment: string;
      duration_months: number;
      annual_interest_rate: string;
      is_active: boolean;
      unit_price: string | null;
    }>(
      `SELECT ip.*, p.unit_price
       FROM installment_plans ip
       LEFT JOIN products p ON ip.product_id = p.id
       WHERE ip.id = $1
       LIMIT 1`,
      [planId]
    );

    if (existingRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Financing plan not found." }, { status: 404 });
    }

    const existing = existingRes.rows[0];
    if (session.user.role === "SELLER" && Number(existing.seller_id) !== Number(session.user.id)) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You can only update your own financing plans." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const nextTitle =
      body.planTitle !== undefined ? String(body.planTitle).trim() : existing.plan_title;
    if (nextTitle.length < 3) {
      return NextResponse.json(
        { success: false, error: "Plan title must be at least 3 characters." },
        { status: 400 }
      );
    }

    const nextCapacity =
      body.systemCapacityKw !== undefined
        ? Number(body.systemCapacityKw)
        : Number(existing.system_capacity_kw || 0);
    const nextCost =
      body.estimatedSystemCost !== undefined
        ? Number(body.estimatedSystemCost)
        : existing.estimated_system_cost !== null
          ? Number(existing.estimated_system_cost)
          : parseNumericPrice(existing.unit_price);

    if (!Number.isFinite(nextCost) || nextCost <= 0) {
      return NextResponse.json(
        { success: false, error: "Estimated total system cost must be positive." },
        { status: 400 }
      );
    }

    const nextDescription =
      body.description !== undefined ? String(body.description).trim() || null : existing.description;
    const nextDownPayment =
      body.downPayment !== undefined ? Number(body.downPayment) : Number(existing.down_payment);
    const nextDuration =
      body.durationMonths !== undefined ? Number(body.durationMonths) : Number(existing.duration_months);
    const nextInterestRate =
      body.annualInterestRate !== undefined
        ? body.annualInterestRate === "" || body.annualInterestRate === null
          ? 0
          : Number(body.annualInterestRate)
        : Number(existing.annual_interest_rate);
    const nextIsActive =
      body.isActive !== undefined ? Boolean(body.isActive) : Boolean(existing.is_active);

    const calc = validateAndCalculateInstallment({
      productPrice: nextCost,
      downPayment: nextDownPayment,
      durationMonths: nextDuration,
      annualInterestRate: nextInterestRate,
    });

    if (!calc.ok) {
      return NextResponse.json({ success: false, error: calc.error }, { status: 400 });
    }

    await query(
      `UPDATE installment_plans
       SET plan_title = $1,
           description = $2,
           system_capacity_kw = $3,
           estimated_system_cost = $4,
           down_payment = $5,
           duration_months = $6,
           annual_interest_rate = $7,
           is_active = $8,
           updated_at = NOW()
       WHERE id = $9`,
      [
        nextTitle,
        nextDescription,
        nextCapacity > 0 ? nextCapacity : null,
        nextCost,
        calc.breakdown.downPayment,
        calc.breakdown.durationMonths,
        calc.breakdown.annualInterestRate,
        nextIsActive,
        planId,
      ]
    );

    return NextResponse.json({
      success: true,
      message: "Financing plan updated successfully.",
      breakdown: calc.breakdown,
      isActive: nextIsActive,
    });
  } catch (error: any) {
    console.error("PATCH /api/marketplace/installment-plans/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update financing plan." },
      { status: 500 }
    );
  }
}

// DELETE /api/marketplace/installment-plans/[id]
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
    if (session.user.role !== "SELLER" && session.user.role !== "ADMIN") {
      return NextResponse.json(
        { success: false, error: "Only seller accounts can delete financing plans." },
        { status: 403 }
      );
    }

    await ensureInstallmentPlanTables();

    const planId = parsePlanId(params.id);
    if (!planId) {
      return NextResponse.json({ success: false, error: "Invalid plan ID." }, { status: 400 });
    }

    const existingRes = await query<{ id: number; seller_id: number }>(
      "SELECT id, seller_id FROM installment_plans WHERE id = $1 LIMIT 1",
      [planId]
    );
    if (existingRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Financing plan not found." }, { status: 404 });
    }
    if (
      session.user.role === "SELLER" &&
      Number(existingRes.rows[0].seller_id) !== Number(session.user.id)
    ) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You can only delete your own financing plans." },
        { status: 403 }
      );
    }

    await query("DELETE FROM installment_plans WHERE id = $1", [planId]);
    return NextResponse.json({ success: true, message: "Financing plan deleted." });
  } catch (error: any) {
    console.error("DELETE /api/marketplace/installment-plans/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete financing plan." },
      { status: 500 }
    );
  }
}
