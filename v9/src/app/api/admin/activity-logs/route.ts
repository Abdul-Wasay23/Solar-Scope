import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ensureAccountStatusSchema } from "@/lib/auth/accountStatus";

export const dynamic = "force-dynamic";

// GET /api/admin/activity-logs — list admin status & deletion activity logs
export async function GET(request: Request) {
  try {
    await ensureAccountStatusSchema();

    const { searchParams } = new URL(request.url);
    const limitParam = parseInt(searchParams.get("limit") || "100", 10);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 250) : 100;

    const res = await query<{
      id: string | number;
      admin_user_id: string | number | null;
      admin_email: string;
      action: string;
      target_user_id: string | number | null;
      target_user_email: string;
      target_user_name: string | null;
      previous_status: string | null;
      new_status: string | null;
      reason: string | null;
      created_at: Date;
    }>(
      `SELECT id, admin_user_id, admin_email, action, target_user_id,
              target_user_email, target_user_name, previous_status, new_status, reason, created_at
       FROM admin_activity_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    );

    const logs = res.rows.map((row) => ({
      id: String(row.id),
      adminUserId: row.admin_user_id ? String(row.admin_user_id) : null,
      adminEmail: row.admin_email,
      action: row.action,
      targetUserId: row.target_user_id ? `SS-${row.target_user_id}` : null,
      targetUserEmail: row.target_user_email,
      targetUserName: row.target_user_name || row.target_user_email,
      previousStatus: row.previous_status,
      newStatus: row.new_status,
      reason: row.reason,
      createdAt: row.created_at,
    }));

    return NextResponse.json({ logs }, { status: 200 });
  } catch (error: any) {
    console.error("GET /api/admin/activity-logs error:", error);
    return NextResponse.json(
      { message: "Failed to load admin activity logs.", error: error.message },
      { status: 500 }
    );
  }
}
