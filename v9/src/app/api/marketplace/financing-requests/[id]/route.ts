import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { validateRequestSession } from "@/lib/auth/session";
import { ensureInstallmentPlanTables } from "@/lib/marketplace/server";
import { validateAndCalculateInstallment } from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

// PATCH /api/marketplace/financing-requests/[id]
// - Seller: action = "SEND_OFFER" | "DECLINE"
// - Buyer:  action = "ACCEPT" | "REJECT"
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

    await ensureInstallmentPlanTables();

    const requestId = Number(params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return NextResponse.json({ success: false, error: "Invalid request ID." }, { status: 400 });
    }

    const existingRes = await query<{
      id: number;
      buyer_id: number;
      seller_id: number;
      status: string;
      estimated_system_cost: string;
    }>(
      `SELECT id, buyer_id, seller_id, status, estimated_system_cost
       FROM financing_requests WHERE id = $1 LIMIT 1`,
      [requestId]
    );
    if (existingRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Financing request not found." }, { status: 404 });
    }

    const record = existingRes.rows[0];
    const currentStatus = String(record.status || "PENDING").toUpperCase();
    const body = await request.json();
    const action = typeof body?.action === "string" ? body.action.trim().toUpperCase() : "";

    // Seller actions: SEND_OFFER or DECLINE
    if (action === "SEND_OFFER" || action === "DECLINE") {
      if (session.user.role !== "SELLER" || Number(record.seller_id) !== Number(session.user.id)) {
        return NextResponse.json(
          { success: false, error: "Unauthorized: Only the assigned seller can respond to this request." },
          { status: 403 }
        );
      }

      if (currentStatus !== "PENDING") {
        return NextResponse.json(
          { success: false, error: `Cannot respond to a request currently in status ${currentStatus}.` },
          { status: 400 }
        );
      }

      if (action === "DECLINE") {
        await query(
          `UPDATE financing_requests
           SET status = 'DECLINED', offer_notes = $1, responded_at = NOW(), updated_at = NOW()
           WHERE id = $2`,
          [typeof body?.offerNotes === "string" ? body.offerNotes.trim() || null : null, requestId]
        );
        return NextResponse.json({
          success: true,
          message: "Financing request declined.",
          status: "DECLINED",
        });
      }

      // Validate and compute customized offer on backend
      const offerTotalCost =
        body?.offerTotalCost !== undefined && body?.offerTotalCost !== ""
          ? Number(body.offerTotalCost)
          : Number(record.estimated_system_cost);
      const calc = validateAndCalculateInstallment({
        productPrice: offerTotalCost,
        downPayment: Number(body?.offerDownPayment),
        durationMonths: Number(body?.offerDurationMonths),
        annualInterestRate:
          body?.offerInterestRate === undefined || body?.offerInterestRate === ""
            ? 0
            : Number(body.offerInterestRate),
      });

      if (!calc.ok) {
        return NextResponse.json({ success: false, error: calc.error }, { status: 400 });
      }

      await query(
        `UPDATE financing_requests
         SET status = 'OFFER_SENT',
             offer_total_cost = $1,
             offer_down_payment = $2,
             offer_financed_amount = $3,
             offer_duration_months = $4,
             offer_interest_rate = $5,
             offer_monthly_installment = $6,
             offer_total_payable = $7,
             offer_notes = $8,
             offer_sent_at = NOW(),
             updated_at = NOW()
         WHERE id = $9`,
        [
          calc.breakdown.productPrice,
          calc.breakdown.downPayment,
          calc.breakdown.financedAmount,
          calc.breakdown.durationMonths,
          calc.breakdown.annualInterestRate,
          calc.breakdown.monthlyInstallment,
          calc.breakdown.totalCostWithDownPayment,
          typeof body?.offerNotes === "string" ? body.offerNotes.trim() || null : null,
          requestId,
        ]
      );

      return NextResponse.json({
        success: true,
        message: "Custom financing offer sent to the buyer.",
        status: "OFFER_SENT",
        breakdown: calc.breakdown,
      });
    }

    // Buyer actions: ACCEPT or REJECT offer
    if (action === "ACCEPT" || action === "REJECT") {
      if (session.user.role !== "BUYER" || Number(record.buyer_id) !== Number(session.user.id)) {
        return NextResponse.json(
          { success: false, error: "Unauthorized: Only the buyer who submitted this request can respond to the offer." },
          { status: 403 }
        );
      }

      if (currentStatus !== "OFFER_SENT") {
        return NextResponse.json(
          { success: false, error: "Only an active sent offer can be accepted or rejected." },
          { status: 400 }
        );
      }

      const nextStatus = action === "ACCEPT" ? "ACCEPTED" : "REJECTED";
      await query(
        `UPDATE financing_requests
         SET status = $1, responded_at = NOW(), updated_at = NOW()
         WHERE id = $2`,
        [nextStatus, requestId]
      );

      return NextResponse.json({
        success: true,
        message: `Financing offer ${nextStatus.toLowerCase()}.`,
        status: nextStatus,
      });
    }

    return NextResponse.json({ success: false, error: "Unsupported financing action." }, { status: 400 });
  } catch (error: any) {
    console.error("PATCH /api/marketplace/financing-requests/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update financing request." },
      { status: 500 }
    );
  }
}
