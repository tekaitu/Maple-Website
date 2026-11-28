import type {MapleDatabase, SqlExecutor} from './client.ts';

interface MigrationDefinition {
  version: string;
  name: string;
  statements: (dialect: 'sqlite' | 'postgres') => string[];
}

const MIGRATIONS: MigrationDefinition[] = [
  {
    version: '0001',
    name: 'initial_maple_auth_core',
    statements: () => [
      `CREATE TABLE IF NOT EXISTS maple_users (
        id TEXT PRIMARY KEY,
        handle TEXT NOT NULL,
        handle_lower TEXT NOT NULL UNIQUE,
        primary_email TEXT,
        primary_email_lower TEXT UNIQUE,
        email_verified INTEGER NOT NULL DEFAULT 0,
        shards_balance INTEGER NOT NULL DEFAULT 0,
        pending_shards_balance INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS auth_identities (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('email', 'discord', 'microsoft')),
        provider_subject TEXT NOT NULL,
        provider_label TEXT NOT NULL,
        password_hash TEXT,
        verified INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (provider, provider_subject),
        UNIQUE (user_id, provider)
      )`,
      `CREATE TABLE IF NOT EXISTS linked_discord_identities (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES maple_users(id) ON DELETE CASCADE,
        discord_user_id TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL,
        global_name TEXT NOT NULL,
        avatar_url TEXT,
        linked_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS linked_minecraft_identities (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES maple_users(id) ON DELETE CASCADE,
        microsoft_subject TEXT NOT NULL UNIQUE,
        minecraft_uuid TEXT NOT NULL UNIQUE,
        current_username TEXT NOT NULL,
        skin_url TEXT NOT NULL,
        skin_variant TEXT NOT NULL DEFAULT 'classic',
        ownership_verified INTEGER NOT NULL DEFAULT 1,
        verified_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        user_agent TEXT,
        ip_address TEXT,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS email_verifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        email_lower TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS password_resets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS oauth_states (
        state_hash TEXT PRIMARY KEY,
        provider TEXT NOT NULL CHECK (provider IN ('discord', 'microsoft')),
        mode TEXT NOT NULL CHECK (mode IN ('login', 'link')),
        code_verifier_enc TEXT NOT NULL,
        user_id TEXT REFERENCES maple_users(id) ON DELETE CASCADE,
        session_binding_hash TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_auth_identities_user_id ON auth_identities(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)`,
      `CREATE INDEX IF NOT EXISTS idx_email_verifications_user_id ON email_verifications(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_password_resets_user_id ON password_resets(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_oauth_states_expires_at ON oauth_states(expires_at)`,
    ],
  },
  {
    version: '0002',
    name: 'staff_payments_support_discord_bot',
    statements: () => [
      `ALTER TABLE maple_users ADD COLUMN role TEXT NOT NULL DEFAULT 'player'`,
      `ALTER TABLE maple_users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'`,
      `ALTER TABLE maple_users ADD COLUMN staff_note TEXT`,
      `ALTER TABLE maple_users ADD COLUMN beta_access INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE linked_discord_identities ADD COLUMN guild_member_verified INTEGER NOT NULL DEFAULT 0`,
      `CREATE TABLE IF NOT EXISTS payment_records (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
        player_handle TEXT NOT NULL,
        player_email TEXT,
        bundle_id TEXT NOT NULL,
        bundle_name TEXT NOT NULL,
        shards_amount INTEGER NOT NULL DEFAULT 0,
        amount_cents INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        provider TEXT NOT NULL DEFAULT 'manual_grant',
        provider_tx_id TEXT,
        payer_email TEXT,
        payment_method TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'refunded', 'disputed', 'failed')),
        shards_credited INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        reviewed_by_user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_tickets (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
        sender_name TEXT NOT NULL,
        sender_email TEXT NOT NULL,
        category TEXT NOT NULL,
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
        email_delivered INTEGER NOT NULL DEFAULT 0,
        assigned_staff_id TEXT,
        staff_reply_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS discord_link_codes (
        code TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_payment_records_user_id ON payment_records(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_payment_records_status ON payment_records(status)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_discord_link_codes_user_id ON discord_link_codes(user_id)`,
    ],
  },
  {
    version: '0003',
    name: 'discord_guild_join_tracking',
    statements: () => [
      `ALTER TABLE linked_discord_identities ADD COLUMN guilds_join_authorized INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE linked_discord_identities ADD COLUMN guild_join_status TEXT NOT NULL DEFAULT 'authorization_required'`,
      `ALTER TABLE linked_discord_identities ADD COLUMN guild_join_error TEXT`,
      `ALTER TABLE linked_discord_identities ADD COLUMN guild_join_updated_at TEXT`,
    ],
  },
  {
    version: '0004',
    name: 'discord_bot_link_sessions',
    statements: () => [
      `CREATE TABLE IF NOT EXISTS discord_bot_link_sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        discord_user_id TEXT NOT NULL,
        discord_username TEXT NOT NULL,
        discord_global_name TEXT NOT NULL,
        discord_avatar_url TEXT,
        guild_id TEXT,
        guild_member_verified INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        consumed_by_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_discord_bot_link_sessions_discord_id ON discord_bot_link_sessions(discord_user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_discord_bot_link_sessions_expires_at ON discord_bot_link_sessions(expires_at)`,
    ],
  },
  {
    version: '0005',
    name: 'admin_audit_logs',
    statements: () => [
      `CREATE TABLE IF NOT EXISTS admin_audit_logs (
        id TEXT PRIMARY KEY,
        actor_user_id TEXT NOT NULL,
        actor_handle TEXT NOT NULL,
        target_user_id TEXT NOT NULL,
        target_handle TEXT NOT NULL,
        action_type TEXT NOT NULL,
        previous_balance INTEGER NOT NULL,
        amount_removed INTEGER NOT NULL,
        new_balance INTEGER NOT NULL,
        reason TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target_user_id ON admin_audit_logs(target_user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor_user_id ON admin_audit_logs(actor_user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON admin_audit_logs(created_at)`,
    ],
  },
  {
    version: '0006',
    name: 'staff_accessibility_preferences',
    statements: () => [
      `CREATE TABLE IF NOT EXISTS staff_accessibility_preferences (
        user_id TEXT PRIMARY KEY REFERENCES maple_users(id) ON DELETE CASCADE,
        text_scale INTEGER NOT NULL DEFAULT 100,
        high_contrast INTEGER NOT NULL DEFAULT 0,
        reduced_motion INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: '0007',
    name: 'maple_plus_and_panel_email_access',
    statements: () => [
      `ALTER TABLE maple_users ADD COLUMN maple_plus_plan_id TEXT`,
      `ALTER TABLE maple_users ADD COLUMN maple_plus_expires_at TEXT`,
      `CREATE TABLE IF NOT EXISTS panel_access_emails (
        email_lower TEXT PRIMARY KEY,
        role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('moderator', 'staff', 'admin')),
        granted_by_user_id TEXT,
        granted_by_handle TEXT,
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: '0008',
    name: 'maple_plus_flag',
    statements: () => [
      `ALTER TABLE maple_users ADD COLUMN maple_plus INTEGER NOT NULL DEFAULT 0`,
      `UPDATE maple_users SET maple_plus = 1 WHERE maple_plus_expires_at IS NOT NULL`,
    ],
  },
  {
    version: '0009',
    name: 'tebex_checkout_webhooks_and_ledger',
    statements: () => [
      `ALTER TABLE payment_records ADD COLUMN verification_source TEXT NOT NULL DEFAULT 'staff_manual'`,
      `ALTER TABLE payment_records ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'pending'`,
      `ALTER TABLE payment_records ADD COLUMN tebex_basket_ident TEXT`,
      `ALTER TABLE payment_records ADD COLUMN tebex_package_id TEXT`,
      `ALTER TABLE payment_records ADD COLUMN tebex_recurring_reference TEXT`,
      `ALTER TABLE payment_records ADD COLUMN delivered_at TEXT`,
      `ALTER TABLE payment_records ADD COLUMN refunded_at TEXT`,
      `ALTER TABLE payment_records ADD COLUMN disputed_at TEXT`,
      `UPDATE payment_records SET verification_source = 'legacy_local', delivery_status = 'delivered' WHERE provider = 'maple_plus_subscription'`,
      `UPDATE payment_records SET delivery_status = 'delivered', delivered_at = updated_at WHERE status = 'completed' AND shards_credited = 1`,
      `UPDATE payment_records SET delivery_status = 'revoked' WHERE status IN ('refunded', 'disputed', 'failed')`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_records_tebex_tx_product ON payment_records(provider, provider_tx_id, bundle_id) WHERE provider_tx_id IS NOT NULL`,
      `CREATE TABLE IF NOT EXISTS tebex_product_mappings (
        product_id TEXT PRIMARY KEY,
        product_type TEXT NOT NULL CHECK (product_type IN ('shards_bundle', 'maple_plus', 'cosmetic')),
        tebex_package_id TEXT,
        active INTEGER NOT NULL DEFAULT 0,
        updated_by_user_id TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS tebex_checkout_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL,
        product_type TEXT NOT NULL CHECK (product_type IN ('shards_bundle', 'maple_plus', 'cosmetic')),
        tebex_package_id TEXT NOT NULL,
        tebex_basket_ident TEXT NOT NULL UNIQUE,
        checkout_url TEXT NOT NULL,
        expected_amount_cents INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        verification_token_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'completed', 'refunded', 'disputed', 'cancelled', 'expired')),
        tebex_transaction_id TEXT,
        tebex_recurring_reference TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_tebex_checkout_user_id ON tebex_checkout_sessions(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_tebex_checkout_tx_id ON tebex_checkout_sessions(tebex_transaction_id)`,
      `CREATE TABLE IF NOT EXISTS tebex_webhook_events (
        webhook_id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        signature_valid INTEGER NOT NULL DEFAULT 0,
        processing_status TEXT NOT NULL CHECK (processing_status IN ('processing', 'processed', 'ignored_duplicate', 'rejected', 'unmatched_account', 'failed')),
        tebex_transaction_id TEXT,
        tebex_recurring_reference TEXT,
        tebex_basket_ident TEXT,
        user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
        payment_record_id TEXT REFERENCES payment_records(id) ON DELETE SET NULL,
        error_message TEXT,
        raw_payload_json TEXT NOT NULL,
        received_at TEXT NOT NULL,
        processed_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_tebex_webhook_events_tx_id ON tebex_webhook_events(tebex_transaction_id)`,
      `CREATE INDEX IF NOT EXISTS idx_tebex_webhook_events_status ON tebex_webhook_events(processing_status)`,
      `CREATE TABLE IF NOT EXISTS shards_ledger (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        payment_record_id TEXT REFERENCES payment_records(id) ON DELETE SET NULL,
        entry_type TEXT NOT NULL CHECK (entry_type IN ('tebex_purchase', 'refund_reversal', 'dispute_hold', 'dispute_won_restore', 'dispute_lost_reversal', 'staff_adjustment', 'staff_clear')),
        delta_shards INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        reference_id TEXT NOT NULL,
        description TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_shards_ledger_user_id ON shards_ledger(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_shards_ledger_payment_id ON shards_ledger(payment_record_id)`,
      `CREATE TABLE IF NOT EXISTS financial_audit_logs (
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        source TEXT NOT NULL,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'tebex_webhook', 'staff', 'system')),
        actor_id TEXT,
        user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
        payment_record_id TEXT REFERENCES payment_records(id) ON DELETE SET NULL,
        tebex_transaction_id TEXT,
        tebex_webhook_id TEXT,
        product_id TEXT,
        tebex_package_id TEXT,
        amount_cents INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        details_json TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_financial_audit_user_id ON financial_audit_logs(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_financial_audit_payment_id ON financial_audit_logs(payment_record_id)`,
      `CREATE INDEX IF NOT EXISTS idx_financial_audit_created_at ON financial_audit_logs(created_at)`,
      `CREATE TABLE IF NOT EXISTS maple_plus_subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        plan_id TEXT NOT NULL CHECK (plan_id IN ('3m', '6m', '12m')),
        tebex_recurring_reference TEXT UNIQUE,
        initial_transaction_id TEXT UNIQUE,
        latest_transaction_id TEXT,
        payment_record_id TEXT REFERENCES payment_records(id) ON DELETE SET NULL,
        status TEXT NOT NULL CHECK (status IN ('active', 'cancel_pending', 'disputed', 'refunded', 'ended')),
        started_at TEXT NOT NULL,
        current_period_end TEXT NOT NULL,
        cancelled_at TEXT,
        ended_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_maple_plus_subs_user_id ON maple_plus_subscriptions(user_id)`,
      `CREATE TABLE IF NOT EXISTS maple_plus_tx_grants (
        transaction_id TEXT PRIMARY KEY,
        subscription_id TEXT NOT NULL REFERENCES maple_plus_subscriptions(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        plan_id TEXT NOT NULL,
        duration_days INTEGER NOT NULL,
        grant_type TEXT NOT NULL CHECK (grant_type IN ('initial', 'renewal', 'dispute_restore')),
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS owned_cosmetics (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        cosmetic_id TEXT NOT NULL,
        cosmetic_name TEXT NOT NULL,
        source_payment_id TEXT REFERENCES payment_records(id) ON DELETE SET NULL,
        tebex_transaction_id TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
        granted_at TEXT NOT NULL,
        revoked_at TEXT,
        UNIQUE (user_id, cosmetic_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_owned_cosmetics_user_id ON owned_cosmetics(user_id)`,
    ],
  },
];

async function ensureMigrationsTable(db: SqlExecutor): Promise<void> {
  await db.execute(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )`,
  );
}

export async function runMigrations(db: MapleDatabase): Promise<string[]> {
  await ensureMigrationsTable(db);
  const existingRows = await db.queryAll<{version: string}>(
    `SELECT version FROM schema_migrations ORDER BY version ASC`,
  );
  const appliedSet = new Set(existingRows.map((row) => row.version));
  const newlyApplied: string[] = [];

  for (const migration of MIGRATIONS) {
    if (appliedSet.has(migration.version)) continue;
    await db.transaction(async (tx) => {
      const statements = migration.statements(tx.dialect);
      for (const sql of statements) {
        await tx.execute(sql);
      }
      await tx.execute(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)`,
        [migration.version, migration.name, new Date().toISOString()],
      );
    });
    newlyApplied.push(`${migration.version}_${migration.name}`);
  }

  return newlyApplied;
}
