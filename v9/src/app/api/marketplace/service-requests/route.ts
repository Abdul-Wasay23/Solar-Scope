import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { validateRequestSession } from "@/lib/auth/session";
import { ensureMarketplaceOrderTables, parseListingId } from "@/lib/marketplace/server";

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

    let res;
    if (session.user.role === "ADMIN") {
      res = await query(
        `SELECT r.*, s.service_name as "serviceTitle", b.full_name as "buyerName", b.email as "buyerEmail", u.full_name as "sellerName"
         FROM service_requests r
         LEFT JOIN services s ON r.service_id = s.id
         LEFT JOIN users b ON r.buyer_id = b.id
         LEFT JOIN users u ON r.seller_id = u.id
         ORDER BY r.created_at DESC`
      );
    } else if (session.user.role === "SELLER") {
      res = await query(
        `SELECT r.*, s.service_name as "serviceTitle", b.full_name as "buyerName", b.email as "buyerEmail"
         FROM service_requests r
         LEFT JOIN services s ON r.service_id = s.id
         LEFT JOIN users b ON r.buyer_id = b.id
         WHERE r.seller_id = $1
         ORDER BY r.created_at DESC`,
        [Number(session.user.id)]
      );
    } else {
      res = await query(
        `SELECT r.*, s.service_name as "serviceTitle", u.full_name as "sellerName", u.organization as "sellerCompany"
         FROM service_requests r
         LEFT JOIN services s ON r.service_id = s.id
         LEFT JOIN users u ON r.seller_id = u.id
         WHERE r.buyer_id = $1
         ORDER BY r.created_at DESC`,
        [Number(session.user.id)]
      );
    }

    return NextResponse.json({ success: true, requests: res.rows });
  } catch (error: any) {
    console.error("GET /api/marketplace/service-requests error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load service requests." },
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
        { success: false, error: "Only buyer accounts can submit service requests." },
        { status: 403 }
      );
    }

    await ensureMarketplaceOrderTables();

    const body = await request.json();
    const { serviceId, preferredDate, siteAddress, contactPhone, notes } = body;

    const parsed = parseListingId(String(serviceId || ""));
    if (!parsed || parsed.kind !== "SERVICE") {
      return NextResponse.json({ success: false, error: "Valid service ID is required." }, { status: 400 });
    }

    const cleanAddress = typeof siteAddress === "string" ? siteAddress.trim() : "";
    const cleanPhone = typeof contactPhone === "string" ? contactPhone.trim() : "";
    if (cleanAddress.length < 10) {
      return NextResponse.json(
        { success: false, error: "Please enter a complete site address (at least 10 characters)." },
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
    if (typeof preferredDate === "string" && preferredDate.trim() !== "") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate.trim())) {
        return NextResponse.json(
          { success: false, error: "Preferred date must be a valid YYYY-MM-DD date." },
          { status: 400 }
        );
      }
    }

    const servRes = await query<{
      id: number;
      seller_id: number;
      base_fee: string;
      is_active: boolean;
    }>(
      `SELECT s.id, s.seller_id, s.base_fee, s.is_active
       FROM services s
       JOIN users u ON s.seller_id = u.id
       WHERE s.id = $1 AND s.is_active = TRUE AND COALESCE(u.account_status, 'ACTIVE') = 'ACTIVE'
       LIMIT 1`,
      [parsed.numericId]
    );

    if (servRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Service is unavailable or not found." }, { status: 404 });
    }

    const serv = servRes.rows[0];
    const cleanDate =
      typeof preferredDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(preferredDate.trim())
        ? preferredDate.trim()
        : null;

    const insertRes = await query(
      `INSERT INTO service_requests (
         buyer_id, seller_id, service_id, preferred_date, site_address,
         contact_phone, notes, quoted_fee, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING')
       RETURNING id, preferred_date, status, quoted_fee, created_at`,
      [
        Number(session.user.id),
        Number(serv.seller_id),
        serv.id,
        cleanDate,
        cleanAddress,
        cleanPhone,
        typeof notes === "string" ? notes.trim() || null : null,
        serv.base_fee || null,
      ]
    );

    return NextResponse.json(
      {
        success: true,
        message: "Service request submitted successfully.",
        request: insertRes.rows[0],
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/marketplace/service-requests error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to submit service request." },
      { status: 500 }
    );
  }
}

const SERVICE_ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["ACCEPTED", "REJECTED"],
  ACCEPTED: ["SCHEDULED"],
  SCHEDULED: ["IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETED"],
};

// PATCH /api/marketplace/service-requests — Seller accepts/rejects or updates progress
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
        { success: false, error: "Only sellers can update service request status." },
        { status: 403 }
      );
    }

    await ensureMarketplaceOrderTables();

    const body = await request.json();
    const requestId = Number(body?.requestId);
    const nextStatus = typeof body?.status === "string" ? body.status.trim().toUpperCase() : "";

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return NextResponse.json({ success: false, error: "Valid request ID is required." }, { status: 400 });
    }

    const reqRes = await query<{ id: number; seller_id: number; status: string }>(
      `SELECT id, seller_id, status FROM service_requests WHERE id = $1 LIMIT 1`,
      [requestId]
    );

    if (reqRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Service request not found." }, { status: 404 });
    }

    const record = reqRes.rows[0];
    if (session.user.role === "SELLER" && Number(record.seller_id) !== Number(session.user.id)) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You can only manage requests for your own services." },
        { status: 403 }
      );
    }

    const currentStatus = String(record.status || "PENDING").toUpperCase();
    const allowed = SERVICE_ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(nextStatus)) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot change request status from ${currentStatus} to ${nextStatus}. Allowed next step(s): ${allowed.length ? allowed.join(", ") : "None"}.`,
        },
        { status: 400 }
      );
    }

    await query(
      `UPDATE service_requests SET status = $1, updated_at = NOW() WHERE id = $2`,
      [nextStatus, requestId]
    );

    return NextResponse.json({
      success: true,
      message: `Service request status updated to ${nextStatus}.`,
      status: nextStatus,
    });
  } catch (error: any) {
    console.error("PATCH /api/marketplace/service-requests error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update service request status." },
      { status: 500 }
    );
  }
}
