-- ============================================================================
-- SolarScope Database Schema
-- Database: solarscope_db
-- Target: PostgreSQL 14+ with PostGIS
-- ============================================================================

-- 1. Enable PostGIS and pgcrypto Extensions
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 2. Core Authentication & User Management (ACTIVE)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) UNIQUE NOT NULL,
    description TEXT,
    permissions JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    full_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    phone_number VARCHAR(50),
    organization VARCHAR(255) DEFAULT 'SolarScope Engineering Solutions',
    professional_title VARCHAR(255) DEFAULT 'Senior PV Systems Designer',
    city VARCHAR(255) DEFAULT 'Karachi, Pakistan',
    password_hash VARCHAR(255) NOT NULL,
    google_sub VARCHAR(255) UNIQUE,
    is_active BOOLEAN DEFAULT TRUE,
    is_email_verified BOOLEAN DEFAULT FALSE,
    account_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'SUSPENDED', 'BLOCKED')),
    status_reason TEXT,
    status_updated_at TIMESTAMPTZ,
    token_version INT NOT NULL DEFAULT 0,
    installation_available BOOLEAN NOT NULL DEFAULT FALSE,
    accepted_down_payment_percentages INT[] NOT NULL DEFAULT ARRAY[]::INT[],
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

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
);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created_at ON admin_activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_target_user ON admin_activity_logs(target_user_id);

CREATE TABLE IF NOT EXISTS otp_verifications (
    id BIGSERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    code_hash VARCHAR(255) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INT DEFAULT 0,
    is_verified BOOLEAN DEFAULT FALSE,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    token_hash VARCHAR(255) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used BOOLEAN NOT NULL DEFAULT FALSE,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_roles (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id INT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    assigned_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_user_role UNIQUE (user_id, role_id)
);

-- Authentication Indexes
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_otp_email ON otp_verifications(email);
CREATE INDEX IF NOT EXISTS idx_pwd_reset_tokens_email ON password_reset_tokens(email);
CREATE INDEX IF NOT EXISTS idx_pwd_reset_tokens_token_hash ON password_reset_tokens(token_hash);

-- Seed 3 Core Roles (Admin, Buyer/User, Seller)
INSERT INTO roles (name, description, permissions)
VALUES
    ('buyer', 'Standard buyer: solar PV project planning, purchasing, and service requests', '{"can_plan": true, "can_buy": true}'::jsonb),
    ('seller', 'Solar marketplace vendor: product, accessory, and installment listings', '{"can_sell": true}'::jsonb),
    ('admin', 'Platform administrator: system management and moderation', '{"is_admin": true}'::jsonb)
ON CONFLICT (name) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Dynamic Site Content CMS (ACTIVE)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS site_content (
    section_key VARCHAR(100) PRIMARY KEY,
    content JSONB NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- 4. Marketplace Subsystem: Products & Services (ACTIVE)
-- Note: Service Provider and Seller are unified into seller_id -> users(id)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS products (
    id BIGSERIAL PRIMARY KEY,
    seller_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_name VARCHAR(255) NOT NULL,
    category VARCHAR(100) NOT NULL,
    brand VARCHAR(100),
    description TEXT,
    unit_price VARCHAR(100) NOT NULL,
    stock_quantity INT DEFAULT 10,
    image_url TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS services (
    id BIGSERIAL PRIMARY KEY,
    seller_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    service_name VARCHAR(255) NOT NULL,
    category VARCHAR(100) NOT NULL,
    description TEXT,
    base_fee VARCHAR(100) NOT NULL,
    coverage_area VARCHAR(255) DEFAULT 'Karachi & Nationwide',
    image_url TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_id);
CREATE INDEX IF NOT EXISTS idx_services_seller ON services(seller_id);

-- ----------------------------------------------------------------------------
-- 5. Marketplace Orders & Service Requests (Module 2)
-- ----------------------------------------------------------------------------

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
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'CANCELLED')),
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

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
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED')),
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_product_orders_buyer ON product_orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_product_orders_seller ON product_orders(seller_id);
CREATE INDEX IF NOT EXISTS idx_service_requests_buyer ON service_requests(buyer_id);
CREATE INDEX IF NOT EXISTS idx_service_requests_seller ON service_requests(seller_id);

-- ----------------------------------------------------------------------------
-- 6. Solar System Financing Plans & Custom Requests (Redesigned)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS installment_plans (
    id BIGSERIAL PRIMARY KEY,
    seller_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id BIGINT REFERENCES products(id) ON DELETE SET NULL,
    plan_title VARCHAR(150) NOT NULL,
    description TEXT,
    system_capacity_kw NUMERIC(8, 2),
    estimated_system_cost NUMERIC(14, 2),
    down_payment NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (down_payment >= 0),
    duration_months INT NOT NULL CHECK (duration_months > 0 AND duration_months <= 120),
    annual_interest_rate NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (annual_interest_rate >= 0 AND annual_interest_rate <= 100),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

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
    preferred_down_payment_percentage INT,
    preferred_duration_months INT,
    request_installation BOOLEAN NOT NULL DEFAULT FALSE,
    financing_mode VARCHAR(30) NOT NULL DEFAULT 'CUSTOM' CHECK (financing_mode IN ('EXISTING_PLAN', 'SELLER_PRODUCTS', 'CUSTOM')),
    selected_products JSONB,
    estimated_monthly_installment NUMERIC(14, 2),
    estimated_remaining_balance NUMERIC(14, 2),
    estimated_interest_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
    contact_phone VARCHAR(50),
    notes TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'OFFER_SENT', 'ACCEPTED', 'REJECTED', 'DECLINED')),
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
);

CREATE INDEX IF NOT EXISTS idx_installment_plans_seller ON installment_plans(seller_id);
CREATE INDEX IF NOT EXISTS idx_installment_plans_product ON installment_plans(product_id);
CREATE INDEX IF NOT EXISTS idx_installment_plans_active ON installment_plans(is_active);
CREATE INDEX IF NOT EXISTS idx_financing_requests_buyer ON financing_requests(buyer_id);
CREATE INDEX IF NOT EXISTS idx_financing_requests_seller ON financing_requests(seller_id);
CREATE INDEX IF NOT EXISTS idx_financing_requests_status ON financing_requests(status);

ALTER TABLE product_orders
    ADD COLUMN IF NOT EXISTS installment_plan_id BIGINT REFERENCES installment_plans(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS installment_down_payment NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS installment_financed_amount NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS installment_duration_months INT,
    ADD COLUMN IF NOT EXISTS installment_interest_rate NUMERIC(6, 2),
    ADD COLUMN IF NOT EXISTS installment_monthly_amount NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS installment_total_payable NUMERIC(14, 2);
