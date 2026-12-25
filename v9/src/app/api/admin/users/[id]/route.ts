import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { query } from "@/lib/db";
import { normalizePhoneNumber } from "@/lib/phone";
import {
  ensureAccountStatusSchema,
  logAdminActivity,
  parseAccountStatus,
  resolveAccountStatus,
  toStatusLabel,
} from "@/lib/auth/accountStatus";
import { validateRequestSession } from "@/lib/auth/session";

function parseDbId(rawId: string): number | null {
  const clean = rawId.replace(/^SS-/i, "").trim();
  const num = parseInt(clean, 10);
  return isNaN(num) ? null : num;
}

// GET /api/admin/users/[id]
export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  try {
    await ensureAccountStatusSchema();

    const dbId = parseDbId(params.id);
    if (!dbId) {
      return NextResponse.json({ message: "Invalid user ID." }, { status: 400 });
    }

    const res = await query<{
      id: number;
      full_name: string;
      email: string;
      phone_number: string | null;
      is_active: boolean;
      account_status: string | null;
      status_reason: string | null;
      status_updated_at: Date | null;
      created_at: Date;
      role_name: string | null;
    }>(
      `SELECT u.id, u.full_name, u.email, u.phone_number, u.is_active,
              u.account_status, u.status_reason, u.status_updated_at, u.created_at, r.name as role_name
       FROM users u
       LEFT JOIN user_roles ur ON u.id = ur.user_id
       LEFT JOIN roles r ON ur.role_id = r.id
       WHERE u.id = $1`,
      [dbId]
    );

    if (res.rows.length === 0) {
      return NextResponse.json({ message: "User not found." }, { status: 404 });
    }

    const u = res.rows[0];
    let role: "Buyer" | "Seller" | "Admin" = "Buyer";
    const dbRole = (u.role_name || "").toLowerCase();
    if (dbRole === "seller") role = "Seller";
    else if (dbRole === "admin") role = "Admin";

    const dbStatus = resolveAccountStatus(u);

    return NextResponse.json({
      user: {
        id: `SS-${u.id}`,
        dbId: u.id,
        name: u.full_name,
        email: u.email,
        role,
        status: toStatusLabel(dbStatus),
        statusReason: u.status_reason || "",
        statusUpdatedAt: u.status_updated_at || null,
        phone: u.phone_number || "",
        location: "",
        createdAt: u.created_at,
      },
    });
  } catch (error: any) {
    console.error("GET user by ID error:", error);
    return NextResponse.json({ message: "Failed to fetch user.", error: error.message }, { status: 500 });
  }
}

// PATCH /api/admin/users/[id] — update user role, status (Active/Suspended/Blocked), or details
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    await ensureAccountStatusSchema();

    const dbId = parseDbId(params.id);
    if (!dbId) {
      return NextResponse.json({ message: "Invalid user ID." }, { status: 400 });
    }

    const body = await request.json();
    const { name, email, role, status, reason, adminEmail, phone, password } = body;

    // Fetch current target user for status diff & activity log
    const currentRes = await query<{
      id: number;
      full_name: string;
      email: string;
      is_active: boolean;
      account_status: string | null;
      status_reason: string | null;
    }>(
      `SELECT id, full_name, email, is_active, account_status, status_reason
       FROM users WHERE id = $1 LIMIT 1`,
      [dbId]
    );
    if (currentRes.rows.length === 0) {
      return NextResponse.json({ message: "User not found." }, { status: 404 });
    }
    const targetUser = currentRes.rows[0];
    const previousStatus = resolveAccountStatus(targetUser);

    // 1. Validate status change BEFORE performing any DB mutations
    let nextStatus: "ACTIVE" | "SUSPENDED" | "BLOCKED" | null = null;
    const cleanReason = typeof reason === "string" ? reason.trim() : "";

    if (status !== undefined) {
      nextStatus = parseAccountStatus(status);
      if (!nextStatus) {
        return NextResponse.json(
          { message: "Invalid status. Only Active, Suspended, or Blocked are allowed." },
          { status: 400 }
        );
      }
      if ((nextStatus === "SUSPENDED" || nextStatus === "BLOCKED") && !cleanReason) {
        return NextResponse.json(
          { message: `A reason is required to mark an account as ${toStatusLabel(nextStatus)}.` },
          { status: 400 }
        );
      }
    }

    // 2. Update basic fields if provided
    if (name) {
      await query("UPDATE users SET full_name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2", [
        name.trim(),
        dbId,
      ]);
    }

    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      await query("UPDATE users SET email = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2", [
        email.trim().toLowerCase(),
        dbId,
      ]);
    }

    if (phone !== undefined) {
      await query("UPDATE users SET phone_number = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2", [
        normalizePhoneNumber(phone),
        dbId,
      ]);
    }

    if (password && String(password).trim().length >= 6) {
      const hash = await bcrypt.hash(String(password).trim(), 10);
      await query(
        "UPDATE users SET password_hash = $1, token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
        [hash, dbId]
      );
    }

    // 3. Apply status update + immediately revoke existing sessions by incrementing token_version
    const sessionCheck = await validateRequestSession(request);
    const actorEmail = sessionCheck.ok
      ? sessionCheck.user.email
      : typeof adminEmail === "string" && adminEmail.trim()
        ? adminEmail.trim()
        : "admin@solarscope";
    const actorId = sessionCheck.ok ? Number(sessionCheck.user.id) : null;

    if (nextStatus) {
      const isActive = nextStatus === "ACTIVE";
      const nextReason = isActive ? null : cleanReason;
      await query(
        `UPDATE users
         SET is_active = $1,
             account_status = $2,
             status_reason = $3,
             status_updated_at = CURRENT_TIMESTAMP,
             token_version = token_version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4`,
        [isActive, nextStatus, nextReason, dbId]
      );

      if (nextStatus !== previousStatus || (nextReason && nextReason !== targetUser.status_reason)) {
        const action =
          nextStatus === "SUSPENDED"
            ? "USER_SUSPENDED"
            : nextStatus === "BLOCKED"
              ? "USER_BLOCKED"
              : previousStatus === "BLOCKED"
                ? "USER_UNBLOCKED"
                : "USER_REACTIVATED";

        await logAdminActivity({
          adminUserId: actorId,
          adminEmail: actorEmail,
          action,
          targetUserId: dbId,
          targetUserEmail: targetUser.email,
          targetUserName: targetUser.full_name,
          previousStatus,
          newStatus: nextStatus,
          reason: nextReason || (isActive ? "Account reactivated by Admin" : null),
        });
      }
    }

    // 4. Update role in user_roles (strictly Buyer or Seller)
    if (role) {
      const targetRoleName = role.toLowerCase() === "seller" ? "seller" : "buyer";
      const roleRes = await query<{ id: number }>(
        "SELECT id FROM roles WHERE LOWER(name) = $1",
        [targetRoleName]
      );

      if (roleRes.rows.length > 0) {
        await query("DELETE FROM user_roles WHERE user_id = $1", [dbId]);
        await query(
          "INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)",
          [dbId, roleRes.rows[0].id]
        );
      }
    }

    return NextResponse.json({
      message: "User updated successfully.",
      status: nextStatus ? toStatusLabel(nextStatus) : toStatusLabel(previousStatus),
    });
  } catch (error: any) {
    console.error("PATCH user error:", error);
    return NextResponse.json({ message: "Failed to update user.", error: error.message }, { status: 500 });
  }
}

// DELETE /api/admin/users/[id] — separate Admin action to remove user from PostgreSQL
export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    await ensureAccountStatusSchema();

    const dbId = parseDbId(params.id);
    if (!dbId) {
      return NextResponse.json({ message: "Invalid user ID." }, { status: 400 });
    }

    const existingRes = await query<{
      id: number;
      full_name: string;
      email: string;
      is_active: boolean;
      account_status: string | null;
    }>(
      "SELECT id, full_name, email, is_active, account_status FROM users WHERE id = $1 LIMIT 1",
      [dbId]
    );
    if (existingRes.rows.length === 0) {
      return NextResponse.json({ message: "User not found." }, { status: 404 });
    }
    const targetUser = existingRes.rows[0];
    const prevStatus = resolveAccountStatus(targetUser);

    const sessionCheck = await validateRequestSession(request);
    const { searchParams } = new URL(request.url);
    const reasonParam = searchParams.get("reason")?.trim() || null;
    const adminEmailParam = searchParams.get("adminEmail")?.trim() || null;
    const actorEmail = sessionCheck.ok
      ? sessionCheck.user.email
      : adminEmailParam || "admin@solarscope";
    const actorId = sessionCheck.ok ? Number(sessionCheck.user.id) : null;

    await query("DELETE FROM users WHERE id = $1", [dbId]);

    await logAdminActivity({
      adminUserId: actorId,
      adminEmail: actorEmail,
      action: "USER_DELETED",
      targetUserId: null,
      targetUserEmail: targetUser.email,
      targetUserName: targetUser.full_name,
      previousStatus: prevStatus,
      newStatus: null,
      reason: reasonParam || "Account deleted by Admin",
    });

    return NextResponse.json({ message: "User deleted successfully from database." });
  } catch (error: any) {
    console.error("DELETE user error:", error);
    return NextResponse.json({ message: "Failed to delete user.", error: error.message }, { status: 500 });
  }
}
