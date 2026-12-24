-- Maple Website — Manual Production Migration 0029
-- Cosmetics Management, Inventory Controls, Free Claim Campaigns, Claim Audit Logs, and Change History
--
-- SAFETY NOTES:
--   - 100% additive & idempotent (IF NOT EXISTS on every column, table, and index).
--   - Does NOT drop, rename, truncate, or modify any existing cosmetics, purchases, or ownership records.
--   - Default values preserve exact behavior of all existing store_cosmetic_catalog rows.
--   - Review and run against your target Neon PostgreSQL database during a maintenance window or
--     let the app's startup migration runner apply it automatically on deploy.
--
-- VERIFY TARGET DATABASE FIRST:
--   SELECT current_database(), current_user, inet_server_addr();

BEGIN;

-- 1. Extend store_cosmetic_catalog with optional pricing, inventory, scheduling, ownership & notes fields
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS is_free INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS price_currency TEXT NOT NULL DEFAULT 'LEAF';
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS promo_price_shards INTEGER;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS promo_price_usd_cents INTEGER;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS promo_starts_at TEXT;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS promo_ends_at TEXT;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS purchase_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS giftable INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS availability_mode TEXT NOT NULL DEFAULT 'unlimited';
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS max_total_purchases INTEGER;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS purchases_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS max_purchases_per_account INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS max_total_claims INTEGER;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS claims_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS auto_close_at_limit INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS manually_disabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS publish_starts_at TEXT;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS publish_ends_at TEXT;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS claim_starts_at TEXT;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS claim_ends_at TEXT;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS equippable INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS allow_duplicate_ownership INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS ownership_duration_type TEXT NOT NULL DEFAULT 'permanent';
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS ownership_duration_days INTEGER;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS retain_after_campaign_end INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_cosmetic_catalog ADD COLUMN IF NOT EXISTS staff_notes TEXT NOT NULL DEFAULT '';

-- 2. Free cosmetic claim campaigns
CREATE TABLE IF NOT EXISTS cosmetic_claim_campaigns (
  id TEXT PRIMARY KEY,
  cosmetic_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  visibility TEXT NOT NULL DEFAULT 'public',
  max_total_claims INTEGER,
  claims_count INTEGER NOT NULL DEFAULT 0,
  per_account_limit INTEGER NOT NULL DEFAULT 1,
  starts_at TEXT,
  ends_at TEXT,
  auto_close_at_limit INTEGER NOT NULL DEFAULT 1,
  required_role TEXT,
  require_verified_minecraft INTEGER NOT NULL DEFAULT 1,
  require_maple_plus INTEGER NOT NULL DEFAULT 0,
  eligibility_rules_json TEXT NOT NULL DEFAULT '{}',
  retain_after_end INTEGER NOT NULL DEFAULT 1,
  emergency_paused INTEGER NOT NULL DEFAULT 0,
  paused_reason TEXT,
  created_by_user_id TEXT,
  updated_by_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_campaigns_cosmetic
  ON cosmetic_claim_campaigns(cosmetic_id, status);
CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_campaigns_status
  ON cosmetic_claim_campaigns(status, emergency_paused);

-- 3. Claim attempt audit log (successful + rejected claims — strictly private, never exposed publicly)
CREATE TABLE IF NOT EXISTS cosmetic_claim_logs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  cosmetic_id TEXT NOT NULL,
  user_id TEXT,
  minecraft_uuid TEXT,
  outcome TEXT NOT NULL,
  rejection_reason TEXT,
  entitlement_grant_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_logs_campaign_time
  ON cosmetic_claim_logs(campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_logs_campaign_user
  ON cosmetic_claim_logs(campaign_id, user_id, outcome);
CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_logs_campaign_mc
  ON cosmetic_claim_logs(campaign_id, minecraft_uuid, outcome);
CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_logs_outcome_time
  ON cosmetic_claim_logs(outcome, created_at DESC);

-- 4. Detailed cosmetic & campaign change history
CREATE TABLE IF NOT EXISTS cosmetic_change_history (
  id TEXT PRIMARY KEY,
  cosmetic_id TEXT,
  campaign_id TEXT,
  actor_user_id TEXT,
  actor_handle TEXT NOT NULL,
  action_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  changes_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cosmetic_change_history_created
  ON cosmetic_change_history(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cosmetic_change_history_cosmetic
  ON cosmetic_change_history(cosmetic_id, created_at DESC);

-- 5. Record migration in schema_migrations (matches server/db/migrations.ts version 0029)
INSERT INTO schema_migrations (version, name, applied_at)
VALUES ('0029', 'cosmetics_management_and_campaigns', NOW()::text)
ON CONFLICT (version) DO NOTHING;

COMMIT;
