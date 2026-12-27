-- Framino 2.0 Commerce & Entitlements PostgreSQL Schema (Migration 001)
-- Compatible with PostgreSQL 15+, Neon, Supabase, and Amazon RDS.
-- Idempotent DDL: safe to run on fresh or existing databases.

CREATE TABLE IF NOT EXISTS framino_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS framino_orders (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  provider_session_id TEXT NOT NULL DEFAULT '',
  provider_payment_id TEXT,
  provider_charge_id TEXT,
  checkout_url TEXT,
  sku TEXT NOT NULL,
  product_version TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'refunded', 'disputed')),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_framino_orders_buyer_email
  ON framino_orders (buyer_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_framino_orders_provider_session
  ON framino_orders (provider_session_id)
  WHERE provider_session_id <> '';

CREATE INDEX IF NOT EXISTS idx_framino_orders_provider_payment
  ON framino_orders (provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_framino_orders_provider_charge
  ON framino_orders (provider_charge_id)
  WHERE provider_charge_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS framino_webhook_events (
  event_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  order_id TEXT NOT NULL DEFAULT '',
  processed_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT uq_framino_webhook_provider_event UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS framino_pending_reversals (
  reversal_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('refunded', 'disputed')),
  order_id TEXT NOT NULL DEFAULT '',
  provider_payment_id TEXT,
  provider_charge_id TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  recorded_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_framino_pending_reversals_lookup
  ON framino_pending_reversals (provider, mode, order_id);

CREATE INDEX IF NOT EXISTS idx_framino_pending_reversals_payment
  ON framino_pending_reversals (provider, mode, provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_framino_pending_reversals_charge
  ON framino_pending_reversals (provider, mode, provider_charge_id)
  WHERE provider_charge_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS framino_entitlements (
  id TEXT PRIMARY KEY,
  buyer_email TEXT NOT NULL,
  sku TEXT NOT NULL,
  purchased_version TEXT NOT NULL,
  entitled_versions JSONB NOT NULL,
  offline_perpetual BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  order_id TEXT NOT NULL UNIQUE REFERENCES framino_orders (id) ON DELETE RESTRICT,
  license_id TEXT NOT NULL UNIQUE,
  granted_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoke_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_framino_entitlements_buyer_email
  ON framino_entitlements (buyer_email, granted_at DESC);

CREATE TABLE IF NOT EXISTS framino_licenses (
  license_id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL,
  sku TEXT NOT NULL,
  purchased_version TEXT NOT NULL,
  entitled_versions JSONB NOT NULL,
  holder_email TEXT NOT NULL,
  order_id TEXT NOT NULL REFERENCES framino_orders (id) ON DELETE RESTRICT,
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  issued_at TIMESTAMPTZ NOT NULL,
  offline_rights TEXT NOT NULL,
  key_fingerprint TEXT NOT NULL,
  algorithm TEXT NOT NULL,
  signature TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_framino_licenses_holder_email
  ON framino_licenses (holder_email);

CREATE TABLE IF NOT EXISTS framino_sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_framino_sessions_expires_at
  ON framino_sessions (expires_at);

CREATE TABLE IF NOT EXISTS framino_auth_challenges (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  attempts INTEGER NOT NULL DEFAULT 0,
  client_ip TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_framino_auth_challenges_email_created
  ON framino_auth_challenges (email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_framino_auth_challenges_ip_created
  ON framino_auth_challenges (client_ip, created_at DESC)
  WHERE client_ip <> '';

CREATE INDEX IF NOT EXISTS idx_framino_auth_challenges_expires_at
  ON framino_auth_challenges (expires_at);

CREATE TABLE IF NOT EXISTS framino_audit_log (
  seq BIGSERIAL PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL,
  type TEXT NOT NULL,
  detail JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_framino_audit_log_at
  ON framino_audit_log (at DESC);
