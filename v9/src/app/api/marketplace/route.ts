import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ensureAccountStatusSchema } from "@/lib/auth/accountStatus";
import {
  checkUserRestrictionByIdentity,
  readSessionTokenFromRequest,
  validateRequestSession,
} from "@/lib/auth/session";
import { ensureInstallmentPlanTables } from "@/lib/marketplace/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await ensureAccountStatusSchema();
    await ensureInstallmentPlanTables();

    const { searchParams } = new URL(request.url);
    const sellerId = searchParams.get("sellerId");
    const sellerEmail = searchParams.get("sellerEmail");
    const kind = searchParams.get("kind"); // 'PRODUCT' | 'SERVICE' | null
    const search = searchParams.get("search")?.toLowerCase().trim() || "";
    const publicOnly = searchParams.get("public") === "true";

    // Determine caller visibility:
    // - public=true OR unauthenticated/BUYER => active listings from active sellers only
    // - authenticated ADMIN (without public=true) => all listings
    // - authenticated SELLER (without public=true) => active listings + their own inactive listings
    let sessionUser: { id: string; role: "BUYER" | "SELLER" | "ADMIN" } | null = null;
    if (!publicOnly && readSessionTokenFromRequest(request)) {
      const session = await validateRequestSession(request);
      if (session.ok) {
        sessionUser = { id: session.user.id, role: session.user.role };
      }
    }

    // 1. Resolve sellerId from sellerEmail if provided
    let resolvedSellerId = sellerId;
    if (!resolvedSellerId && sellerEmail) {
      const userRes = await query(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
        [sellerEmail]
      );
      if (userRes.rows.length > 0) {
        resolvedSellerId = String(userRes.rows[0].id);
      }
    }

    const listings: any[] = [];

    // Helper to build visibility clause
    const buildVisibilityClause = (alias: string, params: any[]) => {
      if (sessionUser?.role === "ADMIN") {
        return "";
      }
      if (sessionUser?.role === "SELLER") {
        params.push(Number(sessionUser.id));
        return `(${alias}.is_active = TRUE AND COALESCE(u.account_status, 'ACTIVE') = 'ACTIVE' AND COALESCE(u.is_active, TRUE) = TRUE OR ${alias}.seller_id = $${params.length})`;
      }
      return `${alias}.is_active = TRUE AND COALESCE(u.account_status, 'ACTIVE') = 'ACTIVE' AND COALESCE(u.is_active, TRUE) = TRUE`;
    };

    // 2. Fetch Products
    if (!kind || kind === "PRODUCT") {
      const params: any[] = [];
      const whereParts: string[] = [];

      if (resolvedSellerId && !isNaN(Number(resolvedSellerId))) {
        params.push(Number(resolvedSellerId));
        whereParts.push(`p.seller_id = $${params.length}`);
      }
      const visibility = buildVisibilityClause("p", params);
      if (visibility) whereParts.push(visibility);

      const whereSql = whereParts.length > 0 ? ` WHERE ${whereParts.join(" AND ")}` : "";
      const prodQuery = `
        SELECT 
          p.id,
          p.seller_id as "ownerId",
          'PRODUCT' as kind,
          p.product_name as title,
          COALESCE(p.category, 'Solar Panels') as category,
          COALESCE(p.description, '') as description,
          COALESCE(p.unit_price::text, '0') as price,
          COALESCE(p.stock_quantity, 0) as stock,
          p.image_url as "imageDataUrl",
          p.brand,
          CASE WHEN p.is_active = FALSE THEN 'INACTIVE' ELSE 'ACTIVE' END as status,
          FALSE as "hasInstallmentPlan",
          p.created_at as "createdAt",
          p.updated_at as "updatedAt",
          u.full_name as "sellerName",
          u.email as "sellerEmail",
          u.organization as "sellerCompany",
          u.phone_number as "sellerPhone",
          u.city as "sellerCity",
          u.professional_title as "sellerRole"
        FROM products p
        LEFT JOIN users u ON p.seller_id = u.id
        ${whereSql}
        ORDER BY p.created_at DESC
      `;

      const prodRes = await query(prodQuery, params);
      for (const row of prodRes.rows) {
        listings.push({
          ...row,
          ownerId: String(row.ownerId),
          id: `prod-${row.id}`,
          rawId: Number(row.id),
          stock: Number(row.stock ?? 0),
          hasInstallmentPlan: Boolean(row.hasInstallmentPlan),
        });
      }
    }

    // 3. Fetch Services
    if (!kind || kind === "SERVICE") {
      const params: any[] = [];
      const whereParts: string[] = [];

      if (resolvedSellerId && !isNaN(Number(resolvedSellerId))) {
        params.push(Number(resolvedSellerId));
        whereParts.push(`s.seller_id = $${params.length}`);
      }
      const visibility = buildVisibilityClause("s", params);
      if (visibility) whereParts.push(visibility);

      const whereSql = whereParts.length > 0 ? ` WHERE ${whereParts.join(" AND ")}` : "";
      const servQuery = `
        SELECT 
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
          u.professional_title as "sellerRole"
        FROM services s
        LEFT JOIN users u ON s.seller_id = u.id
        ${whereSql}
        ORDER BY s.created_at DESC
      `;

      const servRes = await query(servQuery, params);
      for (const row of servRes.rows) {
        listings.push({
          ...row,
          ownerId: String(row.ownerId),
          id: `serv-${row.id}`,
          rawId: Number(row.id),
          hasInstallmentPlan: false,
        });
      }
    }

    // 4. In-memory text search filtering if search param is provided
    let filtered = listings;
    if (search) {
      filtered = listings.filter(
        (item) =>
          item.title?.toLowerCase().includes(search) ||
          item.description?.toLowerCase().includes(search) ||
          item.category?.toLowerCase().includes(search) ||
          item.brand?.toLowerCase().includes(search) ||
          item.sellerName?.toLowerCase().includes(search) ||
          item.sellerCompany?.toLowerCase().includes(search) ||
          item.coverageArea?.toLowerCase().includes(search)
      );
    }

    // Sort newest first
    filtered.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    return NextResponse.json({
      success: true,
      listings: filtered,
      total: filtered.length,
    });
  } catch (error: any) {
    console.error("GET /api/marketplace error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load marketplace listings" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    let authenticatedUser: { id: string; role: "BUYER" | "SELLER" | "ADMIN" } | null = null;
    if (readSessionTokenFromRequest(request)) {
      const session = await validateRequestSession(request);
      if (!session.ok) {
        return NextResponse.json(
          { success: false, code: session.code, error: session.message },
          { status: session.httpStatus }
        );
      }
      if (session.user.role !== "SELLER" && session.user.role !== "ADMIN") {
        return NextResponse.json(
          { success: false, error: "Only seller accounts can create marketplace listings." },
          { status: 403 }
        );
      }
      authenticatedUser = { id: session.user.id, role: session.user.role };
    }

    const body = await request.json();
    const {
      ownerId,
      ownerEmail,
      kind,
      title,
      category,
      description,
      price,
      stock,
      imageDataUrl,
      coverageArea,
      brand,
      status,
    } = body;

    if (authenticatedUser?.role === "SELLER") {
      // Prevent sellers from spoofing another seller's ownerId
      if (ownerId && String(ownerId) !== String(authenticatedUser.id)) {
        return NextResponse.json(
          { success: false, error: "Unauthorized: You can only create listings for your own account." },
          { status: 403 }
        );
      }
    } else if (ownerId || ownerEmail) {
      const restriction = await checkUserRestrictionByIdentity({
        userId: ownerId,
        email: ownerEmail,
      });
      if (restriction.restricted) {
        return NextResponse.json(
          { success: false, code: restriction.code, error: restriction.message },
          { status: 403 }
        );
      }
    }

    if (!title || typeof title !== "string" || title.trim().length < 3) {
      return NextResponse.json(
        { success: false, error: "Listing title is required and must be at least 3 characters." },
        { status: 400 }
      );
    }

    if (!kind || (kind !== "PRODUCT" && kind !== "SERVICE")) {
      return NextResponse.json(
        { success: false, error: "Listing kind must be either 'PRODUCT' or 'SERVICE'." },
        { status: 400 }
      );
    }

    const rawPriceClean = String(price || "").replace(/[^0-9.]/g, "");
    const priceNum = parseFloat(rawPriceClean);
    if (isNaN(priceNum) || priceNum <= 0) {
      return NextResponse.json(
        { success: false, error: "Price must be a valid positive number greater than 0 PKR." },
        { status: 400 }
      );
    }

    let stockNum = 0;
    if (kind === "PRODUCT") {
      const rawStockClean = String(stock ?? "0").replace(/[^0-9]/g, "");
      stockNum = parseInt(rawStockClean, 10);
      if (isNaN(stockNum) || stockNum < 0) {
        return NextResponse.json(
          { success: false, error: "Stock quantity must be a non-negative whole number (0 or higher)." },
          { status: 400 }
        );
      }
    }

    // Resolve owner ID (always bind to session user when authenticated as SELLER)
    let sellerIdNum: number | null = null;
    if (authenticatedUser?.role === "SELLER") {
      sellerIdNum = Number(authenticatedUser.id);
    } else if (ownerId && !isNaN(Number(ownerId))) {
      sellerIdNum = Number(ownerId);
    } else if (ownerEmail) {
      const uRes = await query(`SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [ownerEmail]);
      if (uRes.rows.length > 0) {
        sellerIdNum = Number(uRes.rows[0].id);
      }
    }

    if (!sellerIdNum) {
      const sellerRes = await query(`
        SELECT u.id FROM users u 
        JOIN user_roles ur ON u.id = ur.user_id 
        JOIN roles r ON ur.role_id = r.id 
        WHERE r.name = 'seller' 
        LIMIT 1
      `);
      if (sellerRes.rows.length > 0) {
        sellerIdNum = Number(sellerRes.rows[0].id);
      } else {
        const fallbackUser = await query(`SELECT id FROM users ORDER BY id ASC LIMIT 1`);
        if (fallbackUser.rows.length > 0) {
          sellerIdNum = Number(fallbackUser.rows[0].id);
        }
      }
    }
    const isActive = status !== "INACTIVE";

    if (kind === "PRODUCT") {
      const insertRes = await query(
        `INSERT INTO products (
          seller_id, product_name, category, brand, description, unit_price, stock_quantity, image_url, is_active, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
        RETURNING id, product_name, category, brand, description, unit_price, stock_quantity, image_url, is_active, created_at, updated_at`,
        [
          sellerIdNum,
          title.trim(),
          category || "Solar panels",
          brand ? String(brand).trim() : null,
          description || "",
          priceNum,
          stockNum,
          imageDataUrl || null,
          isActive,
        ]
      );

      const row = insertRes.rows[0];
      return NextResponse.json({
        success: true,
        listing: {
          id: `prod-${row.id}`,
          rawId: Number(row.id),
          ownerId: String(sellerIdNum),
          kind: "PRODUCT",
          title: row.product_name,
          category: row.category,
          brand: row.brand,
          description: row.description,
          price: String(row.unit_price),
          stock: Number(row.stock_quantity),
          imageDataUrl: row.image_url,
          status: row.is_active ? "ACTIVE" : "INACTIVE",
          hasInstallmentPlan: false,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
      });
    } else {
      const insertRes = await query(
        `INSERT INTO services (
          seller_id, service_name, category, description, base_fee, coverage_area, image_url, is_active, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        RETURNING id, service_name, category, description, base_fee, coverage_area, image_url, is_active, created_at, updated_at`,
        [
          sellerIdNum,
          title.trim(),
          category || "Installation",
          description || "",
          String(priceNum),
          coverageArea ? String(coverageArea).trim() : null,
          imageDataUrl || null,
          isActive,
        ]
      );

      const row = insertRes.rows[0];
      return NextResponse.json({
        success: true,
        listing: {
          id: `serv-${row.id}`,
          rawId: Number(row.id),
          ownerId: String(sellerIdNum),
          kind: "SERVICE",
          title: row.service_name,
          category: row.category,
          description: row.description,
          price: String(row.base_fee),
          coverageArea: row.coverage_area || "",
          imageDataUrl: row.image_url,
          status: row.is_active ? "ACTIVE" : "INACTIVE",
          hasInstallmentPlan: false,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
      });
    }
  } catch (error: any) {
    console.error("POST /api/marketplace error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create listing" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    let authenticatedUser: { id: string; role: "BUYER" | "SELLER" | "ADMIN" } | null = null;
    if (readSessionTokenFromRequest(request)) {
      const session = await validateRequestSession(request);
      if (!session.ok) {
        return NextResponse.json(
          { success: false, code: session.code, error: session.message },
          { status: session.httpStatus }
        );
      }
      if (session.user.role !== "SELLER" && session.user.role !== "ADMIN") {
        return NextResponse.json(
          { success: false, error: "Only seller or admin accounts can update listings." },
          { status: 403 }
        );
      }
      authenticatedUser = { id: session.user.id, role: session.user.role };
    }

    const body = await request.json();
    const {
      id,
      ownerId,
      ownerEmail,
      title,
      category,
      brand,
      description,
      price,
      stock,
      coverageArea,
      status,
      imageDataUrl,
    } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: "Listing ID is required" }, { status: 400 });
    }

    if (!authenticatedUser && (ownerId || ownerEmail)) {
      const restriction = await checkUserRestrictionByIdentity({
        userId: ownerId,
        email: ownerEmail,
      });
      if (restriction.restricted) {
        return NextResponse.json(
          { success: false, code: restriction.code, error: restriction.message },
          { status: 403 }
        );
      }
    }

    // Resolve enforcing sellerId
    let sellerIdNum: number | null = null;
    if (authenticatedUser?.role === "SELLER") {
      sellerIdNum = Number(authenticatedUser.id);
    } else if (authenticatedUser?.role === "ADMIN") {
      sellerIdNum = null; // Admin can moderate any listing
    } else if (ownerId && !isNaN(Number(ownerId))) {
      sellerIdNum = Number(ownerId);
    } else if (ownerEmail) {
      const uRes = await query(`SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [ownerEmail]);
      if (uRes.rows.length > 0) {
        sellerIdNum = Number(uRes.rows[0].id);
      }
    }

    if (title !== undefined && (typeof title !== "string" || title.trim().length < 3)) {
      return NextResponse.json(
        { success: false, error: "Listing title must be at least 3 characters." },
        { status: 400 }
      );
    }

    let priceNum: number | undefined = undefined;
    if (price !== undefined) {
      const parsed = parseFloat(String(price).replace(/[^0-9.]/g, ""));
      if (isNaN(parsed) || parsed <= 0) {
        return NextResponse.json(
          { success: false, error: "Price must be a valid positive number greater than 0 PKR." },
          { status: 400 }
        );
      }
      priceNum = parsed;
    }

    let stockNum: number | undefined = undefined;
    if (stock !== undefined) {
      const parsed = parseInt(String(stock).replace(/[^0-9]/g, ""), 10);
      if (isNaN(parsed) || parsed < 0) {
        return NextResponse.json(
          { success: false, error: "Stock quantity must be a non-negative whole number (0 or higher)." },
          { status: 400 }
        );
      }
      stockNum = parsed;
    }

    const isActive = status !== undefined ? status === "ACTIVE" : undefined;

    if (id.startsWith("prod-") || !id.startsWith("serv-")) {
      const rawId = id.replace("prod-", "");
      const checkRes = await query(`SELECT id, seller_id FROM products WHERE id = $1`, [rawId]);
      if (checkRes.rows.length === 0) {
        return NextResponse.json({ success: false, error: "Product not found" }, { status: 404 });
      }
      if (sellerIdNum !== null && Number(checkRes.rows[0].seller_id) !== sellerIdNum) {
        return NextResponse.json({ success: false, error: "Unauthorized: You can only edit your own products" }, { status: 403 });
      }

      await query(
        `UPDATE products SET
          product_name = COALESCE($1, product_name),
          category = COALESCE($2, category),
          brand = COALESCE($3, brand),
          description = COALESCE($4, description),
          unit_price = COALESCE($5, unit_price),
          stock_quantity = COALESCE($6, stock_quantity),
          image_url = CASE WHEN $7::text IS NOT NULL THEN $7 ELSE image_url END,
          is_active = COALESCE($8, is_active),
          updated_at = NOW()
        WHERE id = $9`,
        [
          title ? title.trim() : null,
          category || null,
          brand !== undefined ? brand : null,
          description !== undefined ? description : null,
          priceNum !== undefined ? priceNum : null,
          stockNum !== undefined ? stockNum : null,
          imageDataUrl !== undefined ? imageDataUrl : null,
          isActive !== undefined ? isActive : null,
          rawId,
        ]
      );

      return NextResponse.json({ success: true, message: "Product updated successfully" });
    } else {
      const rawId = id.replace("serv-", "");
      const checkRes = await query(`SELECT id, seller_id FROM services WHERE id = $1`, [rawId]);
      if (checkRes.rows.length === 0) {
        return NextResponse.json({ success: false, error: "Service not found" }, { status: 404 });
      }
      if (sellerIdNum !== null && Number(checkRes.rows[0].seller_id) !== sellerIdNum) {
        return NextResponse.json({ success: false, error: "Unauthorized: You can only edit your own services" }, { status: 403 });
      }

      await query(
        `UPDATE services SET
          service_name = COALESCE($1, service_name),
          category = COALESCE($2, category),
          description = COALESCE($3, description),
          base_fee = COALESCE($4, base_fee),
          coverage_area = COALESCE($5, coverage_area),
          image_url = CASE WHEN $6::text IS NOT NULL THEN $6 ELSE image_url END,
          is_active = COALESCE($7, is_active),
          updated_at = NOW()
        WHERE id = $8`,
        [
          title ? title.trim() : null,
          category || null,
          description !== undefined ? description : null,
          priceNum !== undefined ? priceNum : null,
          coverageArea !== undefined ? coverageArea : null,
          imageDataUrl !== undefined ? imageDataUrl : null,
          isActive !== undefined ? isActive : null,
          rawId,
        ]
      );

      return NextResponse.json({ success: true, message: "Service updated successfully" });
    }
  } catch (error: any) {
    console.error("PATCH /api/marketplace error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update listing" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    let authenticatedUser: { id: string; role: "BUYER" | "SELLER" | "ADMIN" } | null = null;
    if (readSessionTokenFromRequest(request)) {
      const session = await validateRequestSession(request);
      if (!session.ok) {
        return NextResponse.json(
          { success: false, code: session.code, error: session.message },
          { status: session.httpStatus }
        );
      }
      if (session.user.role !== "SELLER" && session.user.role !== "ADMIN") {
        return NextResponse.json(
          { success: false, error: "Only seller or admin accounts can delete listings." },
          { status: 403 }
        );
      }
      authenticatedUser = { id: session.user.id, role: session.user.role };
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const sellerId = searchParams.get("sellerId");
    const sellerEmail = searchParams.get("sellerEmail");

    if (!id) {
      return NextResponse.json({ success: false, error: "Listing ID is required" }, { status: 400 });
    }

    if (!authenticatedUser && (sellerId || sellerEmail)) {
      const restriction = await checkUserRestrictionByIdentity({
        userId: sellerId,
        email: sellerEmail,
      });
      if (restriction.restricted) {
        return NextResponse.json(
          { success: false, code: restriction.code, error: restriction.message },
          { status: 403 }
        );
      }
    }

    let sellerIdNum: number | null = null;
    if (authenticatedUser?.role === "SELLER") {
      sellerIdNum = Number(authenticatedUser.id);
    } else if (authenticatedUser?.role === "ADMIN") {
      sellerIdNum = null;
    } else if (sellerId && !isNaN(Number(sellerId))) {
      sellerIdNum = Number(sellerId);
    } else if (sellerEmail) {
      const uRes = await query(`SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [sellerEmail]);
      if (uRes.rows.length > 0) {
        sellerIdNum = Number(uRes.rows[0].id);
      }
    }

    if (id.startsWith("prod-")) {
      const rawId = id.replace("prod-", "");
      const check = await query(`SELECT seller_id FROM products WHERE id = $1`, [rawId]);
      if (check.rows.length === 0) {
        return NextResponse.json({ success: false, error: "Product not found" }, { status: 404 });
      }
      if (sellerIdNum !== null && Number(check.rows[0].seller_id) !== sellerIdNum) {
        return NextResponse.json({ success: false, error: "Unauthorized: You can only delete your own products" }, { status: 403 });
      }
      await query(`DELETE FROM products WHERE id = $1`, [rawId]);
    } else if (id.startsWith("serv-")) {
      const rawId = id.replace("serv-", "");
      const check = await query(`SELECT seller_id FROM services WHERE id = $1`, [rawId]);
      if (check.rows.length === 0) {
        return NextResponse.json({ success: false, error: "Service not found" }, { status: 404 });
      }
      if (sellerIdNum !== null && Number(check.rows[0].seller_id) !== sellerIdNum) {
        return NextResponse.json({ success: false, error: "Unauthorized: You can only delete your own services" }, { status: 403 });
      }
      await query(`DELETE FROM services WHERE id = $1`, [rawId]);
    } else {
      if (sellerIdNum !== null) {
        await query(`DELETE FROM products WHERE id = $1 AND seller_id = $2`, [id, sellerIdNum]);
        await query(`DELETE FROM services WHERE id = $1 AND seller_id = $2`, [id, sellerIdNum]);
      } else {
        await query(`DELETE FROM products WHERE id = $1`, [id]);
        await query(`DELETE FROM services WHERE id = $1`, [id]);
      }
    }

    return NextResponse.json({ success: true, message: "Listing deleted" });
  } catch (error: any) {
    console.error("DELETE /api/marketplace error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete listing" },
      { status: 500 }
    );
  }
}
