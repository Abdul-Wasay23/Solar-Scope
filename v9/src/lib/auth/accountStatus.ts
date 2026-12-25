import { query } from "@/lib/db";

export type AccountStatusDb = "ACTIVE" | "SUSPENDED" | "BLOCKED";
export type AccountStatusLabel = "Active" | "Suspended" | "Blocked";

const STATUS_MAP: Record<string, AccountStatusDb> = {
  ACTIVE: "ACTIVE",
  SUSPENDED: "SUSPENDED",
  BLOCKED: "BLOCKED",
};

/**
 * Strictly parses only the three supported statuses: ACTIVE, SUSPENDED, BLOCKED.
 * Rejects legacy "Pending" or unknown values by returning null.
 */
export function parseAccountStatus(value: unknown): AccountStatusDb | null {
  if (typeof value !== "string") return null;
  return STATUS_MAP[value.trim().toUpperCase()] ?? null;
}

export function toStatusLabel(status: AccountStatusDb): AccountStatusLabel {
  if (status === "SUSPENDED") return "Suspended";
  if (status === "BLOCKED") return "Blocked";
  return "Active";
}

export function resolveAccountStatus(row: {
  account_status?: string | null;
  is_active?: boolean | null;
}): AccountStatusDb {
  const parsed = parseAccountStatus(row.account_status);
  if (parsed) return parsed;
  return row.is_active === false ? "SUSPENDED" : "ACTIVE";
}

export function getAccountStatusError(
  status: AccountStatusDb,
  reason?: string | null
): { code: "ACCOUNT_SUSPENDED" | "ACCOUNT_BLOCKED"; message: string } {
  const cleanReason = reason && reason.trim() ? reason.trim() : "";
  if (status === "BLOCKED") {
    return {
      code: "ACCOUNT_BLOCKED",
      message: cleanReason
        ? `Your account has been blocked by an administrator. Access to SolarScope is denied. Reason: ${cleanReason}`
        : "Your account has been blocked by an administrator. Access to SolarScope is denied.",
    };
  }
  return {
    code: "ACCOUNT_SUSPENDED",
    message: cleanReason
      ? `Your account has been suspended by an administrator. Reason: ${cleanReason} Please contact support to request reactivation.`
      : "Your account has been suspended by an administrator. Please contact support to request reactivation.",
  };
}

let schemaInitialized = false;

/**
 * Idempotently upgrades existing PostgreSQL databases with account_status,
 * status_reason, status_updated_at, token_version, and admin_activity_logs.
 */
export async function ensureAccountStatusSchema(): Promise<void> {
  if (schemaInitialized || process.env.NODE_ENV === "test") return;

  try {
    await query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS account_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        ADD COLUMN IF NOT EXISTS status_reason TEXT,
        ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0
    `);

    await query(`
      UPDATE users
      SET account_status = 'SUSPENDED'
      WHERE is_active = FALSE AND account_status = 'ACTIVE'
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS admin_activity_logs (
        id BIGSERIAL PRIMARY KEY,
        admin_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
        admin_email VARCHAR(255) NOT NULL,
        action VARCHAR(100) NOT NULL,
        target_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
        target_user_email VARCHAR(255) NOT NULL,
        target_user_name VARCHAR(255),
        previous_status VARCHAR(20),
        new_status VARCHAR(20),
        reason TEXT,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await query(`
      CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created_at
      ON admin_activity_logs(created_at DESC)
    `);

    schemaInitialized = true;
  } catch (err) {
    console.error("Failed to ensure account status schema:", err);
  }
}

export async function logAdminActivity(entry: {
  adminUserId?: number | null;
  adminEmail: string;
  action: string;
  targetUserId?: number | null;
  targetUserEmail: string;
  targetUserName?: string | null;
  previousStatus?: AccountStatusDb | null;
  newStatus?: AccountStatusDb | null;
  reason?: string | null;
}): Promise<void> {
  await ensureAccountStatusSchema();
  await query(
    `INSERT INTO admin_activity_logs (
       admin_user_id,
       admin_email,
       action,
       target_user_id,
       target_user_email,
       target_user_name,
       previous_status,
       new_status,
       reason
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      entry.adminUserId ?? null,
      entry.adminEmail,
      entry.action,
      entry.targetUserId ?? null,
      entry.targetUserEmail,
      entry.targetUserName ?? null,
      entry.previousStatus ?? null,
      entry.newStatus ?? null,
      entry.reason ?? null,
    ]
  );
}
