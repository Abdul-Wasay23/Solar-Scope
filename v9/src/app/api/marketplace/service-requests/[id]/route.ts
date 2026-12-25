import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { validateRequestSession } from "@/lib/auth/session";
import { ensureMarketplaceOrderTables } from "@/lib/marketplace/server";

export const dynamic = "force-dynamic";

const SERVICE_ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["ACCEPTED", "REJECTED", "CANCELLED"],
  ACCEPTED: ["SCHEDULED"],
  SCHEDULED: ["IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETED"],
};

function parseRequestId(raw: string): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function validatePhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, "").length;
  return /^[+()\d\s-]{7,20}$/.test(phone) && digits >= 7 && digits <= 15;
}

// GET /api/marketplace/service-requests/[id] — View details (owner buyer, owner seller, or admin)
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

    const requestId = parseRequestId(params.id);
    if (!requestId) {
      return NextResponse.json({ success: false, error: "Invalid service request ID." }, { status: 400 });
    }

    await ensureMarketplaceOrderTables();

    const res = await query(
      `SELECT r.*, s.service_name as "serviceTitle", s.category as "serviceCategory",
              s.coverage_area as "coverageArea",
              b.full_name as "buyerName", b.email as "buyerEmail",
              u.full_name as "sellerName", u.organization as "sellerCompany"
       FROM service_requests r
       LEFT JOIN services s ON r.service_id = s.id
       LEFT JOIN users b ON r.buyer_id = b.id
       LEFT JOIN users u ON r.seller_id = u.id
       WHERE r.id = $1
       LIMIT 1`,
      [requestId]
    );

    if (res.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Service request not found." }, { status: 404 });
    }

    const record = res.rows[0];
    const uid = Number(session.user.id);
    const isAdmin = session.user.role === "ADMIN";
    const isBuyerOwner = session.user.role === "BUYER" && Number(record.buyer_id) === uid;
    const isSellerOwner = session.user.role === "SELLER" && Number(record.seller_id) === uid;

    if (!isAdmin && !isBuyerOwner && !isSellerOwner) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You do not have permission to view this service request." },
        { status: 403 }
      );
    }

    return NextResponse.json({ success: true, request: record });
  } catch (error: any) {
    console.error("GET /api/marketplace/service-requests/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load service request details." },
      { status: 500 }
    );
  }
}

// PATCH /api/marketplace/service-requests/[id] — Edit request (buyer while PENDING) or update status (seller/admin)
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

    const requestId = parseRequestId(params.id);
    if (!requestId) {
      return NextResponse.json({ success: false, error: "Invalid service request ID." }, { status: 400 });
    }

    await ensureMarketplaceOrderTables();

    const existingRes = await query<{
      id: number;
      buyer_id: number;
      seller_id: number;
      service_id: number;
      preferred_date: string | null;
      site_address: string;
      contact_phone: string;
      notes: string | null;
      quoted_fee: string | null;
      status: string;
    }>(
      `SELECT id, buyer_id, seller_id, service_id, preferred_date, site_address,
              contact_phone, notes, quoted_fee, status
       FROM service_requests
       WHERE id = $1
       LIMIT 1`,
      [requestId]
    );

    if (existingRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Service request not found." }, { status: 404 });
    }

    const existing = existingRes.rows[0];
    const uid = Number(session.user.id);
    const isAdmin = session.user.role === "ADMIN";
    const isBuyerOwner = session.user.role === "BUYER" && Number(existing.buyer_id) === uid;
    const isSellerOwner = session.user.role === "SELLER" && Number(existing.seller_id) === uid;

    if (!isAdmin && !isBuyerOwner && !isSellerOwner) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You can only manage your own service requests." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const currentStatus = String(existing.status || "PENDING").toUpperCase();

    // Seller or Admin status update (and optional quotedFee)
    if ((isSellerOwner || isAdmin) && (body?.status !== undefined || body?.quotedFee !== undefined)) {
      const nextStatus =
        typeof body.status === "string" && body.status.trim()
          ? body.status.trim().toUpperCase()
          : currentStatus;

      if (nextStatus !== currentStatus) {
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
      }

      const nextQuotedFee =
        body.quotedFee !== undefined
          ? String(body.quotedFee || "").trim() || null
          : existing.quoted_fee;

      const sellerOnlyUpdate =
        body.preferredDate === undefined &&
        body.siteAddress === undefined &&
        body.contactPhone === undefined &&
        body.notes === undefined;

      if (sellerOnlyUpdate) {
        const upd = await query(
          `UPDATE service_requests
           SET status = $1, quoted_fee = $2, updated_at = NOW()
           WHERE id = $3
           RETURNING *`,
          [nextStatus, nextQuotedFee, requestId]
        );
        return NextResponse.json({
          success: true,
          message: `Service request updated (${nextStatus}).`,
          status: nextStatus,
          request: upd.rows[0],
        });
      }
    }

    // Buyer (or Admin) editing request details
    if (!isBuyerOwner && !isAdmin) {
      return NextResponse.json(
        { success: false, error: "Only the buyer or an admin can edit service request details." },
        { status: 403 }
      );
    }

    if (isBuyerOwner && currentStatus !== "PENDING") {
      return NextResponse.json(
        {
          success: false,
          error: `Only PENDING service requests can be edited. This request is currently ${currentStatus}.`,
        },
        { status: 400 }
      );
    }

    const nextAddress =
      body?.siteAddress !== undefined
        ? String(body.siteAddress || "").trim()
        : existing.site_address;
    if (nextAddress.length < 10) {
      return NextResponse.json(
        { success: false, error: "Please enter a complete site address (at least 10 characters)." },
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

    let nextDate = existing.preferred_date ? String(existing.preferred_date).slice(0, 10) : null;
    if (body?.preferredDate !== undefined) {
      const rawDate = String(body.preferredDate || "").trim();
      if (rawDate === "") {
        nextDate = null;
      } else if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        return NextResponse.json(
          { success: false, error: "Preferred date must be a valid YYYY-MM-DD date." },
          { status: 400 }
        );
      } else {
        nextDate = rawDate;
      }
    }

    const nextNotes =
      body?.notes !== undefined
        ? String(body.notes || "").trim() || null
        : existing.notes;

    const updateRes = await query(
      `UPDATE service_requests
       SET preferred_date = $1,
           site_address = $2,
           contact_phone = $3,
           notes = $4,
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [nextDate, nextAddress, nextPhone, nextNotes, requestId]
    );

    return NextResponse.json({
      success: true,
      message: "Service request updated successfully.",
      request: updateRes.rows[0],
    });
  } catch (error: any) {
    console.error("PATCH /api/marketplace/service-requests/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update service request." },
      { status: 500 }
    );
  }
}

// DELETE /api/marketplace/service-requests/[id] — Delete request (owner buyer for PENDING/REJECTED/CANCELLED, or admin)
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

    const requestId = parseRequestId(params.id);
    if (!requestId) {
      return NextResponse.json({ success: false, error: "Invalid service request ID." }, { status: 400 });
    }

    await ensureMarketplaceOrderTables();

    const existingRes = await query<{
      id: number;
      buyer_id: number;
      seller_id: number;
      status: string;
    }>(
      `SELECT id, buyer_id, seller_id, status FROM service_requests WHERE id = $1 LIMIT 1`,
      [requestId]
    );

    if (existingRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: "Service request not found." }, { status: 404 });
    }

    const existing = existingRes.rows[0];
    const uid = Number(session.user.id);
    const isAdmin = session.user.role === "ADMIN";
    const isBuyerOwner = session.user.role === "BUYER" && Number(existing.buyer_id) === uid;

    if (!isAdmin && !isBuyerOwner) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: You can only delete your own service requests." },
        { status: 403 }
      );
    }

    const currentStatus = String(existing.status || "PENDING").toUpperCase();
    if (!isAdmin && !["PENDING", "REJECTED", "CANCELLED"].includes(currentStatus)) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete a service request that is currently ${currentStatus}. Only PENDING, REJECTED, or CANCELLED requests can be deleted.`,
        },
        { status: 400 }
      );
    }

    await query(`DELETE FROM service_requests WHERE id = $1`, [requestId]);

    return NextResponse.json({
      success: true,
      message: "Service request deleted successfully.",
      deletedId: requestId,
    });
  } catch (error: any) {
    console.error("DELETE /api/marketplace/service-requests/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete service request." },
      { status: 500 }
    );
  }
}
