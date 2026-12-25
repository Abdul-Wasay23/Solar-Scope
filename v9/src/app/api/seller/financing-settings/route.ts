import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { validateRequestSession } from "@/lib/auth/session";
import { ensureInstallmentPlanTables } from "@/lib/marketplace/server";
import {
  formatSellerCode,
  normalizeDownPaymentPercentages,
} from "@/lib/marketplace/installments";

export const dynamic = "force-dynamic";

// GET /api/seller/financing-settings — Fetch seller's installation availability & accepted down payment percentages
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

    const { searchParams } = new URL(request.url);
    const requestedSellerId = searchParams.get("sellerId");
    const targetId =
      requestedSellerId && session.user.role === "ADMIN"
        ? Number(requestedSellerId)
        : Number(session.user.id);

    if (!Number.isInteger(targetId) || targetId <= 0) {
      return NextResponse.json({ success: false, error: "Invalid seller ID." }, { status: 400 });
    }

    if (session.user.role !== "SELLER" && session.user.role !== "ADMIN") {
      return NextResponse.json(
        { success: false, error: "Only seller accounts can access seller financing settings." },
        { status: 403 }
      );
    }

    const res = await query<{
      id: number;
      full_name: string;
      organization: string | null;
      installation_available: boolean | null;
      accepted_down_payment_percentages: number[] | null;
    }>(
      `SELECT id, full_name, organization,
              COALESCE(installation_available, FALSE) as installation_available,
              COALESCE(accepted_down_payment_percentages, ARRAY[]::INT[]) as accepted_down_payment_percentages
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [targetId]
    );

    if (res.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Seller not found." }, { status: 404 });
    }

    const row = res.rows[0];
    return NextResponse.json({
      success: true,
      settings: {
        sellerId: String(row.id),
        sellerCode: formatSellerCode(row.id),
        sellerName: row.organization && row.organization.trim() ? row.organization.trim() : row.full_name,
        installationAvailable: Boolean(row.installation_available),
        acceptedDownPaymentPercentages: normalizeDownPaymentPercentages(
          row.accepted_down_payment_percentages
        ),
      },
    });
  } catch (error: any) {
    console.error("GET /api/seller/financing-settings error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load financing settings." },
      { status: 500 }
    );
  }
}

// PATCH /api/seller/financing-settings — Save seller's installation availability & accepted down payment percentages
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
        { success: false, error: "Only seller accounts can update financing settings." },
        { status: 403 }
      );
    }

    await ensureInstallmentPlanTables();

    const body = await request.json();
    const targetId = Number(session.user.id);

    const hasInstallFlag = typeof body?.installationAvailable === "boolean";
    const hasPercentages = Array.isArray(body?.acceptedDownPaymentPercentages);

    if (!hasInstallFlag && !hasPercentages) {
      return NextResponse.json(
        { success: false, error: "Provide installationAvailable and/or acceptedDownPaymentPercentages." },
        { status: 400 }
      );
    }

    let normalizedPercentages: number[] | null = null;
    if (hasPercentages) {
      const rawList = body.acceptedDownPaymentPercentages as unknown[];
      normalizedPercentages = normalizeDownPaymentPercentages(rawList);
      if (rawList.length > 0 && normalizedPercentages.length !== rawList.length) {
        return NextResponse.json(
          {
            success: false,
            error: "All down payment percentages must be whole numbers between 1% and 95%.",
          },
          { status: 400 }
        );
      }
    }

    const res = await query<{
      id: number;
      installation_available: boolean;
      accepted_down_payment_percentages: number[];
    }>(
      `UPDATE users
       SET installation_available = COALESCE($1, installation_available),
           accepted_down_payment_percentages = COALESCE($2::INT[], accepted_down_payment_percentages),
           updated_at = NOW()
       WHERE id = $3
       RETURNING id,
                 COALESCE(installation_available, FALSE) as installation_available,
                 COALESCE(accepted_down_payment_percentages, ARRAY[]::INT[]) as accepted_down_payment_percentages`,
      [hasInstallFlag ? body.installationAvailable : null, normalizedPercentages, targetId]
    );

    if (res.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Seller account not found." }, { status: 404 });
    }

    const row = res.rows[0];
    return NextResponse.json({
      success: true,
      message: "Seller financing settings saved successfully.",
      settings: {
        sellerId: String(row.id),
        sellerCode: formatSellerCode(row.id),
        installationAvailable: Boolean(row.installation_available),
        acceptedDownPaymentPercentages: normalizeDownPaymentPercentages(
          row.accepted_down_payment_percentages
        ),
      },
    });
  } catch (error: any) {
    console.error("PATCH /api/seller/financing-settings error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to save financing settings." },
      { status: 500 }
    );
  }
}
