import { query } from "@/lib/db";

let marketplaceTablesReady = false;

export async function ensureMarketplaceOrderTables(): Promise<void> {
  if (marketplaceTablesReady || process.env.NODE_ENV === "test") return;

  try {
    await query(`
      CREATE TABLE IF NOT EXISTS product_orders (
        id BIGSERIAL PRIMARY KEY,
        buyer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        seller_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        quantity INT NOT NULL CHECK (quantity > 0),
        unit_price NUMERIC(14, 2) NOT NULL,
        total_price NUMERIC(14, 2) NOT NULL,
        delivery_address TEXT NOT NULL,
        contact_phone VARCHAR(50) NOT NULL,
        notes TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS service_requests (
        id BIGSERIAL PRIMARY KEY,
        buyer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        seller_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        service_id BIGINT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
        preferred_date DATE,
        site_address TEXT NOT NULL,
        contact_phone VARCHAR(50) NOT NULL,
        notes TEXT,
        quoted_fee VARCHAR(100),
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await query(`CREATE INDEX IF NOT EXISTS idx_product_orders_buyer ON product_orders(buyer_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_product_orders_seller ON product_orders(seller_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_service_requests_buyer ON service_requests(buyer_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_service_requests_seller ON service_requests(seller_id)`);

    marketplaceTablesReady = true;
  } catch (err) {
    console.error("Failed to ensure marketplace order tables:", err);
  }
}

export function parseListingId(rawId: string): { kind: "PRODUCT" | "SERVICE"; numericId: number } | null {
  if (!rawId || typeof rawId !== "string") return null;
  if (rawId.startsWith("prod-")) {
    const num = Number(rawId.slice(5));
    return Number.isInteger(num) && num > 0 ? { kind: "PRODUCT", numericId: num } : null;
  }
  if (rawId.startsWith("serv-")) {
    const num = Number(rawId.slice(5));
    return Number.isInteger(num) && num > 0 ? { kind: "SERVICE", numericId: num } : null;
  }
  return null;
}

export function parseNumericPrice(raw: unknown): number {
  const num = parseFloat(String(raw ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(num) ? num : 0;
}

let installmentTablesReady = false;

export async function ensureInstallmentPlanTables(): Promise<void> {
  if (installmentTablesReady || process.env.NODE_ENV === "test") return;

  try {
    await ensureMarketplaceOrderTables();

    await query(`
      CREATE TABLE IF NOT EXISTS installment_plans (
        id BIGSERIAL PRIMARY KEY,
        seller_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        plan_title VARCHAR(150) NOT NULL,
        description TEXT,
        down_payment NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (down_payment >= 0),
        duration_months INT NOT NULL CHECK (duration_months > 0 AND duration_months <= 120),
        annual_interest_rate NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (annual_interest_rate >= 0 AND annual_interest_rate <= 100),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await query(`CREATE INDEX IF NOT EXISTS idx_installment_plans_seller ON installment_plans(seller_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_installment_plans_product ON installment_plans(product_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_installment_plans_active ON installment_plans(is_active)`);

    // Non-destructive upgrade for redesigned Solar System Financing & Order/Service status workflows
    await query(`
      ALTER TABLE installment_plans
        ALTER COLUMN product_id DROP NOT NULL,
        ADD COLUMN IF NOT EXISTS system_capacity_kw NUMERIC(8, 2),
        ADD COLUMN IF NOT EXISTS estimated_system_cost NUMERIC(14, 2)
    `).catch(() => {});

    // Drop restrictive legacy CHECK constraints so PROCESSING, REJECTED, SCHEDULED, IN_PROGRESS are allowed
    await query(`ALTER TABLE product_orders DROP CONSTRAINT IF EXISTS product_orders_status_check`).catch(() => {});
    await query(`ALTER TABLE service_requests DROP CONSTRAINT IF EXISTS service_requests_status_check`).catch(() => {});

    await query(`
      ALTER TABLE product_orders
        ADD COLUMN IF NOT EXISTS installment_plan_id BIGINT REFERENCES installment_plans(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS installment_down_payment NUMERIC(14, 2),
        ADD COLUMN IF NOT EXISTS installment_financed_amount NUMERIC(14, 2),
        ADD COLUMN IF NOT EXISTS installment_duration_months INT,
        ADD COLUMN IF NOT EXISTS installment_interest_rate NUMERIC(6, 2),
        ADD COLUMN IF NOT EXISTS installment_monthly_amount NUMERIC(14, 2),
        ADD COLUMN IF NOT EXISTS installment_total_payable NUMERIC(14, 2)
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS financing_requests (
        id BIGSERIAL PRIMARY KEY,
        buyer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        seller_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        source_plan_id BIGINT REFERENCES installment_plans(id) ON DELETE SET NULL,
        project_id VARCHAR(100),
        project_name VARCHAR(200),
        system_capacity_kw NUMERIC(8, 2) NOT NULL CHECK (system_capacity_kw > 0),
        estimated_system_cost NUMERIC(14, 2) NOT NULL CHECK (estimated_system_cost > 0),
        preferred_down_payment NUMERIC(14, 2),
        preferred_duration_months INT,
        contact_phone VARCHAR(50),
        notes TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
        offer_total_cost NUMERIC(14, 2),
        offer_down_payment NUMERIC(14, 2),
        offer_financed_amount NUMERIC(14, 2),
        offer_duration_months INT,
        offer_interest_rate NUMERIC(6, 2),
        offer_monthly_installment NUMERIC(14, 2),
        offer_total_payable NUMERIC(14, 2),
        offer_notes TEXT,
        offer_sent_at TIMESTAMPTZ,
        responded_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await query(`CREATE INDEX IF NOT EXISTS idx_financing_requests_buyer ON financing_requests(buyer_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_financing_requests_seller ON financing_requests(seller_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_financing_requests_status ON financing_requests(status)`);

    // Non-destructive upgrade for seller installation availability & accepted down payment percentages
    await query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS installation_available BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS accepted_down_payment_percentages INT[] NOT NULL DEFAULT ARRAY[]::INT[]
    `).catch(() => {});

    await query(`
      ALTER TABLE financing_requests
        ADD COLUMN IF NOT EXISTS request_installation BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS preferred_down_payment_percentage INT,
        ADD COLUMN IF NOT EXISTS financing_mode VARCHAR(30) NOT NULL DEFAULT 'CUSTOM',
        ADD COLUMN IF NOT EXISTS selected_products JSONB,
        ADD COLUMN IF NOT EXISTS estimated_monthly_installment NUMERIC(14, 2),
        ADD COLUMN IF NOT EXISTS estimated_remaining_balance NUMERIC(14, 2),
        ADD COLUMN IF NOT EXISTS estimated_interest_rate NUMERIC(6, 2) NOT NULL DEFAULT 0
    `).catch(() => {});

    installmentTablesReady = true;
  } catch (err) {
    console.error("Failed to ensure installment plan tables:", err);
  }
}
