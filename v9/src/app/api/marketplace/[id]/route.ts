import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ensureAccountStatusSchema } from "@/lib/auth/accountStatus";
import { readSessionTokenFromRequest, validateRequestSession } from "@/lib/auth/session";
import { ensureInstallmentPlanTables, parseListingId } from "@/lib/marketplace/server";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await ensureAccountStatusSchema();
    await ensureInstallmentPlanTables();

    const parsed = parseListingId(params.id);
    if (!parsed) {
      return NextResponse.json(
        { success: false, error: "Invalid listing identifier." },
        { status: 400 }
      );
    }

    let viewer: { id: string; role: "BUYER" | "SELLER" | "ADMIN" } | null = null;
    if (readSessionTokenFromRequest(request)) {
      const session = await validateRequestSession(request);
      if (session.ok) {
        viewer = { id: session.user.id, role: session.user.role };
      }
    }

    if (parsed.kind === "PRODUCT") {
      const res = await query(
        `SELECT
           p.id,
           p.seller_id as "ownerId",
           'PRODUCT' as kind,
           p.product_name as title,
           COALESCE(p.category, 'Solar panels') as category,
           COALESCE(p.description, '') as description,
           COALESCE(p.unit_price::text, '0') as price,
           COALESCE(p.stock_quantity, 0) as stock,
           p.image_url as "imageDataUrl",
           p.brand,
           CASE WHEN p.is_active = FALSE THEN 'INACTIVE' ELSE 'ACTIVE' END as status,
           p.created_at as "createdAt",
           p.updated_at as "updatedAt",
           u.full_name as "sellerName",
           u.email as "sellerEmail",
           u.organization as "sellerCompany",
           u.phone_number as "sellerPhone",
           u.city as "sellerCity",
           u.professional_title as "sellerRole",
           u.account_status as "sellerAccountStatus",
           u.is_active as "sellerIsActive"
         FROM products p
         LEFT JOIN users u ON p.seller_id = u.id
         WHERE p.id = $1
         LIMIT 1`,
        [parsed.numericId]
      );

      if (res.rows.length === 0) {
        return NextResponse.json({ success: false, error: "Product not found." }, { status: 404 });
      }

      const row = res.rows[0];
      const isPubliclyVisible =
        row.status === "ACTIVE" &&
        (row.sellerAccountStatus ?? "ACTIVE") === "ACTIVE" &&
        row.sellerIsActive !== false;
      const isOwner = viewer && String(row.ownerId) === String(viewer.id);
      const isAdmin = viewer?.role === "ADMIN";

      if (!isPubliclyVisible && !isOwner && !isAdmin) {
        return NextResponse.json({ success: false, error: "Product not found." }, { status: 404 });
      }

      // Installment plans are now offered at the Solar System level on seller storefronts
      return NextResponse.json({
        success: true,
        listing: {
          id: `prod-${row.id}`,
          rawId: Number(row.id),
          ownerId: String(row.ownerId),
          kind: "PRODUCT",
          title: row.title,
          category: row.category,
          description: row.description,
          price: row.price,
          stock: Number(row.stock ?? 0),
          imageDataUrl: row.imageDataUrl,
          brand: row.brand,
          status: row.status,
          hasInstallmentPlan: false,
          sellerName: row.sellerName,
          sellerEmail: row.sellerEmail,
          sellerCompany: row.sellerCompany,
          sellerPhone: row.sellerPhone,
          sellerCity: row.sellerCity,
          sellerRole: row.sellerRole,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        },
        installmentPlans: [],
      });
    } else {
      const res = await query(
        `SELECT
           s.id,
           s.seller_id as "ownerId",
           'SERVICE' as kind,
           s.service_name as title,
           COALESCE(s.category, 'Installation') as category,
           COALESCE(s.description, '') as description,
           COALESCE(s.base_fee::text, '0') as price,
           s.image_url as "imageDataUrl",
           COALESCE(s.coverage_area, '') as "coverageArea",
           CASE WHEN s.is_active = FALSE THEN 'INACTIVE' ELSE 'ACTIVE' END as status,
           s.created_at as "createdAt",
           s.updated_at as "updatedAt",
           u.full_name as "sellerName",
           u.email as "sellerEmail",
           u.organization as "sellerCompany",
           u.phone_number as "sellerPhone",
           u.city as "sellerCity",
           u.professional_title as "sellerRole",
           u.account_status as "sellerAccountStatus",
           u.is_active as "sellerIsActive"
         FROM services s
         LEFT JOIN users u ON s.seller_id = u.id
         WHERE s.id = $1
         LIMIT 1`,
        [parsed.numericId]
      );

      if (res.rows.length === 0) {
        return NextResponse.json({ success: false, error: "Service not found." }, { status: 404 });
      }

      const row = res.rows[0];
      const isPubliclyVisible =
        row.status === "ACTIVE" &&
        (row.sellerAccountStatus ?? "ACTIVE") === "ACTIVE" &&
        row.sellerIsActive !== false;
      const isOwner = viewer && String(row.ownerId) === String(viewer.id);
      const isAdmin = viewer?.role === "ADMIN";

      if (!isPubliclyVisible && !isOwner && !isAdmin) {
        return NextResponse.json({ success: false, error: "Service not found." }, { status: 404 });
      }

      return NextResponse.json({
        success: true,
        listing: {
          id: `serv-${row.id}`,
          rawId: Number(row.id),
          ownerId: String(row.ownerId),
          kind: "SERVICE",
          title: row.title,
          category: row.category,
          description: row.description,
          price: row.price,
          imageDataUrl: row.imageDataUrl,
          coverageArea: row.coverageArea,
          status: row.status,
          hasInstallmentPlan: false,
          sellerName: row.sellerName,
          sellerEmail: row.sellerEmail,
          sellerCompany: row.sellerCompany,
          sellerPhone: row.sellerPhone,
          sellerCity: row.sellerCity,
          sellerRole: row.sellerRole,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        },
      });
    }
  } catch (error: any) {
    console.error("GET /api/marketplace/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load listing details." },
      { status: 500 }
    );
  }
}
