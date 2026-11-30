import type {MapleDatabase, SqlExecutor} from './client.ts';

interface MigrationDefinition {
  version: string;
  name: string;
  noTransaction?: boolean;
  statements?: (dialect: 'sqlite' | 'postgres') => string[];
  run?: (tx: SqlExecutor) => Promise<void>;
}

const SUPPORT_TICKETS_EXTRA_COLUMNS: {name: string; ddl: string}[] = [
  {name: 'ticket_code', ddl: `ticket_code TEXT`},
  {name: 'ticket_number', ddl: `ticket_number INTEGER`},
  {name: 'priority', ddl: `priority TEXT NOT NULL DEFAULT 'normal'`},
  {name: 'resolved_at', ddl: `resolved_at TEXT`},
  {name: 'closed_at', ddl: `closed_at TEXT`},
  {name: 'sla_due_at', ddl: `sla_due_at TEXT`},
  {name: 'first_response_at', ddl: `first_response_at TEXT`},
  {name: 'last_customer_reply_at', ddl: `last_customer_reply_at TEXT`},
  {name: 'last_staff_reply_at', ddl: `last_staff_reply_at TEXT`},
];

const SUPPORT_PLATFORM_TABLE_AND_SEED_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS support_articles (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    summary TEXT NOT NULL,
    body TEXT NOT NULL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    is_published INTEGER NOT NULL DEFAULT 1,
    helpful_yes INTEGER NOT NULL DEFAULT 0,
    helpful_no INTEGER NOT NULL DEFAULT 0,
    author_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
    author_handle TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS support_ticket_messages (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    author_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
    author_handle TEXT NOT NULL,
    author_type TEXT NOT NULL CHECK (author_type IN ('customer', 'agent', 'system')),
    is_internal_note INTEGER NOT NULL DEFAULT 0,
    body TEXT NOT NULL,
    email_sent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS support_csat_responses (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL UNIQUE REFERENCES support_tickets(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS support_settings (
    id TEXT PRIMARY KEY,
    auto_assign_enabled INTEGER NOT NULL DEFAULT 1,
    default_sla_hours INTEGER NOT NULL DEFAULT 24,
    auto_close_resolved_days INTEGER NOT NULL DEFAULT 7,
    csat_enabled INTEGER NOT NULL DEFAULT 1,
    email_notifications_enabled INTEGER NOT NULL DEFAULT 1,
    updated_by_user_id TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS support_agent_permissions (
    user_id TEXT PRIMARY KEY REFERENCES maple_users(id) ON DELETE CASCADE,
    can_reply INTEGER NOT NULL DEFAULT 1,
    can_assign INTEGER NOT NULL DEFAULT 1,
    can_manage_kb INTEGER NOT NULL DEFAULT 1,
    can_view_analytics INTEGER NOT NULL DEFAULT 1,
    can_manage_rules INTEGER NOT NULL DEFAULT 0,
    can_manage_settings INTEGER NOT NULL DEFAULT 0,
    is_available_for_assignment INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS support_automation_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    trigger_type TEXT NOT NULL CHECK (trigger_type IN ('ticket_created', 'hourly_sla', 'resolved_idle')),
    condition_json TEXT NOT NULL,
    action_json TEXT NOT NULL,
    last_run_at TEXT,
    execution_count INTEGER NOT NULL DEFAULT 0,
    created_by_user_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS support_cron_locks (
    lock_name TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    locked_until TEXT NOT NULL,
    last_started_at TEXT NOT NULL,
    last_completed_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS support_cron_runs (
    id TEXT PRIMARY KEY,
    trigger_source TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'skipped_duplicate', 'failed')),
    rules_evaluated INTEGER NOT NULL DEFAULT 0,
    actions_applied INTEGER NOT NULL DEFAULT 0,
    retries_attempted INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS support_audit_logs (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT,
    actor_handle TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_support_articles_cat_pub ON support_articles(category, is_published)`,
  `CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_created ON support_ticket_messages(ticket_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_priority ON support_tickets(priority)`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned ON support_tickets(assigned_staff_id)`,
  `CREATE INDEX IF NOT EXISTS idx_support_audit_logs_created ON support_audit_logs(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_support_cron_runs_started ON support_cron_runs(started_at)`,
  `INSERT INTO support_settings (id, auto_assign_enabled, default_sla_hours, auto_close_resolved_days, csat_enabled, email_notifications_enabled, updated_by_user_id, updated_at)
   VALUES ('default', 1, 24, 7, 1, 1, NULL, '2026-11-01T00:00:00.000Z')
   ON CONFLICT (id) DO NOTHING`,
  `INSERT INTO support_articles (id, slug, title, category, summary, body, tags_json, is_published, helpful_yes, helpful_no, author_user_id, author_handle, created_at, updated_at)
   VALUES (
     'kb_discord_linking',
     'link-discord-and-unlock-server-roles',
     'How to Link Your Discord Account & Sync Server Roles',
     'Discord Linking',
     'Connect Discord via /link or your Maple Account security page to unlock Discord Linked and Minecraft Linked server roles automatically.',
     '1. Sign in to your Maple Account at mapleclient.net/account or run /link inside the official Maple Discord server.\\n2. When linking via Discord OAuth2, review the requested identify and guilds.join permissions so Maple Bot can add you to the official server if needed.\\n3. Once linked, Maple automatically assigns the Discord Linked role. If your Microsoft / Minecraft Java account is also verified, Maple assigns the Minecraft Linked role as well.\\n4. Need to disconnect? Use Account -> Connections -> Unlink or run /unlink in Discord.',
     '["discord","linking","roles","oauth"]',
     1, 0, 0, NULL, 'MapleStaff', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'
   ) ON CONFLICT (id) DO NOTHING`,
  `INSERT INTO support_articles (id, slug, title, category, summary, body, tags_json, is_published, helpful_yes, helpful_no, author_user_id, author_handle, created_at, updated_at)
   VALUES (
     'kb_microsoft_minecraft_verify',
     'verify-minecraft-java-via-microsoft',
     'Verifying Your Minecraft Java Edition Profile',
     'Account & Login',
     'Troubleshoot Microsoft sign-in, Xbox Live authentication, and Minecraft Java profile ownership verification.',
     '1. Open Account -> Connections and choose Connect Microsoft / Minecraft.\\n2. Sign in with the Microsoft account that owns Minecraft: Java Edition.\\n3. Maple verifies Xbox Live XSTS and Minecraft ownership tokens server-side and displays your verified Minecraft skin head across the site.\\n4. Your Minecraft head takes top avatar priority ahead of your Discord avatar and email initial.',
     '["minecraft","microsoft","oauth","avatar"]',
     1, 0, 0, NULL, 'MapleStaff', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'
   ) ON CONFLICT (id) DO NOTHING`,
  `INSERT INTO support_articles (id, slug, title, category, summary, body, tags_json, is_published, helpful_yes, helpful_no, author_user_id, author_handle, created_at, updated_at)
   VALUES (
     'kb_shards_pricing_tiers',
     'maple-shards-bundles-and-discount-schedule',
     'Maple Shards Bundles, Pricing & Launch Discount Windows',
     'Payments & Maple Shards',
     'Review official Shards tiers (1,200 to 12,000 Shards) and how the launch discount schedule transitions.',
     'Maple Shards bundles are offered in four standard tiers:\\n• 1,200 Shards — 7.00 USD base\\n• 3,000 Shards — 17.50 USD base\\n• 6,000 Shards — 34.00 USD base\\n• 12,000 Shards — 65.50 USD base\\n\\nLaunch discount phases start at 40% off, step down to 30% off after 3 days, and move to 20% off after 6 days. If a payment has not credited within 5 minutes, submit a ticket with your Transaction ID and payer email.',
     '["shards","billing","pricing","discount"]',
     1, 0, 0, NULL, 'MapleStaff', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'
   ) ON CONFLICT (id) DO NOTHING`,
  `INSERT INTO support_articles (id, slug, title, category, summary, body, tags_json, is_published, helpful_yes, helpful_no, author_user_id, author_handle, created_at, updated_at)
   VALUES (
     'kb_password_recovery',
     'reset-password-and-email-requirements',
     'Password Requirements & Account Recovery',
     'Account & Login',
     'Learn Maple password security rules and what to do if password reset or email verification links expire.',
     'Every Maple email password requires at least 8 characters and at least one special character (such as !, @, #, $, or %).\\n\\nIf you request a password reset, single-use links remain valid for 30 minutes. Verification links remain valid for 24 hours. Check your spam folder for emails from support@mapleclient.net, or submit a support ticket from your registered email.',
     '["password","email","security","recovery"]',
     1, 0, 0, NULL, 'MapleStaff', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'
   ) ON CONFLICT (id) DO NOTHING`,
  `INSERT INTO support_articles (id, slug, title, category, summary, body, tags_json, is_published, helpful_yes, helpful_no, author_user_id, author_handle, created_at, updated_at)
   VALUES (
     'kb_beta_launcher_diagnostics',
     'beta-tester-access-and-launcher-diagnostics',
     'Beta Tester Access & Client Diagnostics',
     'Launcher & Client Bug',
     'How Beta Tester access unlocks launcher downloads and what details to include in client bug reports.',
     'Beta Tester downloads require active beta access approved by Maple Staff.\\n\\nWhen reporting a launcher crash or FPS/module issue, include your operating system, Minecraft version, Java runtime, and exact steps to reproduce so engineers can triage quickly.',
     '["beta","launcher","crash","diagnostics"]',
     1, 0, 0, NULL, 'MapleStaff', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'
   ) ON CONFLICT (id) DO NOTHING`,
  `INSERT INTO support_automation_rules (id, name, description, enabled, trigger_type, condition_json, action_json, last_run_at, execution_count, created_by_user_id, created_at, updated_at)
   VALUES (
     'rule_billing_priority',
     'Prioritize Billing & Payment Inquiries',
     'Automatically raises payment or chargeback tickets to high priority upon creation.',
     1,
     'ticket_created',
     '{"category":"Payments & Maple Shards","keywords":["chargeback","refund","missing shards","urgent"]}',
     '{"setPriority":"high","addSystemNote":"Auto-triaged as High priority for payment review."}',
     NULL, 0, NULL, '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'
   ) ON CONFLICT (id) DO NOTHING`,
  `INSERT INTO support_automation_rules (id, name, description, enabled, trigger_type, condition_json, action_json, last_run_at, execution_count, created_by_user_id, created_at, updated_at)
   VALUES (
     'rule_sla_escalation',
     'Escalate Overdue Unresolved Tickets',
     'Escalates open or in-progress tickets past their SLA target during scheduled support automation runs.',
     1,
     'hourly_sla',
     '{"pastSlaDue":true}',
     '{"setPriority":"urgent","addSystemNote":"Automated SLA escalation: ticket exceeded target response window."}',
     NULL, 0, NULL, '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'
   ) ON CONFLICT (id) DO NOTHING`,
];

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
  {
    version: '0010',
    name: 'maple_support_platform',
    statements: () => [
      `CREATE TABLE IF NOT EXISTS support_ticket_seq (
        seq_key TEXT PRIMARY KEY,
        next_num INTEGER NOT NULL DEFAULT 1
      )`,
      `CREATE TABLE IF NOT EXISTS support_roles (
        slug TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        permissions_json TEXT NOT NULL,
        priority_order INTEGER NOT NULL DEFAULT 10,
        is_system INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_teams (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        default_category_slug TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_staff_members (
        user_id TEXT PRIMARY KEY REFERENCES maple_users(id) ON DELETE CASCADE,
        role_slug TEXT NOT NULL,
        team_id TEXT,
        availability TEXT NOT NULL DEFAULT 'online' CHECK (availability IN ('online', 'offline', 'away')),
        max_concurrent_tickets INTEGER NOT NULL DEFAULT 25,
        signature_text TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        assigned_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_categories (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        icon_name TEXT NOT NULL DEFAULT 'LifeBuoy',
        default_team_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_subcategories (
        id TEXT PRIMARY KEY,
        category_id TEXT NOT NULL REFERENCES support_categories(id) ON DELETE CASCADE,
        slug TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        default_priority TEXT NOT NULL DEFAULT 'normal',
        default_team_id TEXT,
        required_fields_json TEXT NOT NULL DEFAULT '[]',
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (category_id, slug)
      )`,
      `CREATE TABLE IF NOT EXISTS support_custom_fields (
        id TEXT PRIMARY KEY,
        field_key TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        field_type TEXT NOT NULL CHECK (field_type IN ('text', 'textarea', 'select', 'checkbox', 'url', 'version')),
        placeholder TEXT,
        help_text TEXT,
        options_json TEXT NOT NULL DEFAULT '[]',
        category_id TEXT,
        subcategory_id TEXT,
        required INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_ticket_statuses (
        slug TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        color_token TEXT NOT NULL DEFAULT 'neutral',
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_customer_visible INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1
      )`,
      `CREATE TABLE IF NOT EXISTS support_ticket_priorities (
        slug TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        color_token TEXT NOT NULL DEFAULT 'neutral',
        sla_first_response_hours INTEGER NOT NULL DEFAULT 24,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
      )`,
      `ALTER TABLE support_tickets ADD COLUMN ticket_code TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN category_slug TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN subcategory_id TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN subcategory_name TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal'`,
      `ALTER TABLE support_tickets ADD COLUMN workflow_status TEXT NOT NULL DEFAULT 'new'`,
      `ALTER TABLE support_tickets ADD COLUMN assigned_team_id TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN assigned_agent_id TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN customer_minecraft_username TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN customer_maple_handle TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN dynamic_fields_json TEXT NOT NULL DEFAULT '{}'`,
      `ALTER TABLE support_tickets ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'`,
      `ALTER TABLE support_tickets ADD COLUMN escalated INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE support_tickets ADD COLUMN escalated_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN escalation_reason TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN merged_into_ticket_id TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN first_response_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN last_customer_reply_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN last_agent_reply_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN last_public_activity_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN solved_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN solved_reason TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN closed_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN inactivity_stage INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE support_tickets ADD COLUMN inactivity_next_run_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN inactivity_stopped_reason TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN csat_due_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN csat_sent_at TEXT`,
      `ALTER TABLE support_tickets ADD COLUMN csat_cancelled INTEGER NOT NULL DEFAULT 0`,
      `UPDATE support_tickets SET ticket_code = id WHERE ticket_code IS NULL`,
      `UPDATE support_tickets SET workflow_status = CASE status WHEN 'open' THEN 'new' WHEN 'in_progress' THEN 'pending' WHEN 'resolved' THEN 'solved' WHEN 'closed' THEN 'closed' ELSE 'new' END`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_support_tickets_code ON support_tickets(ticket_code)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_workflow_status ON support_tickets(workflow_status)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned_agent ON support_tickets(assigned_agent_id)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned_team ON support_tickets(assigned_team_id)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_inactivity_next ON support_tickets(inactivity_next_run_at)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_csat_due ON support_tickets(csat_due_at)`,
      `CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        author_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
        author_name TEXT NOT NULL,
        author_handle TEXT,
        author_type TEXT NOT NULL CHECK (author_type IN ('customer', 'agent', 'system')),
        visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'internal')),
        body TEXT NOT NULL,
        formatting TEXT NOT NULL DEFAULT 'plain',
        attachments_json TEXT NOT NULL DEFAULT '[]',
        is_automated INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_ticket ON support_ticket_messages(ticket_id, created_at)`,
      `CREATE TABLE IF NOT EXISTS support_attachments (
        id TEXT PRIMARY KEY,
        ticket_id TEXT REFERENCES support_tickets(id) ON DELETE CASCADE,
        message_id TEXT,
        article_id TEXT,
        uploader_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
        original_name TEXT NOT NULL,
        safe_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        extension TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        content_base64 TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket ON support_attachments(ticket_id)`,
      `CREATE INDEX IF NOT EXISTS idx_support_attachments_article ON support_attachments(article_id)`,
      `CREATE TABLE IF NOT EXISTS support_ticket_links (
        id TEXT PRIMARY KEY,
        source_ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        target_ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        link_type TEXT NOT NULL CHECK (link_type IN ('related', 'duplicate', 'merged')),
        created_by_user_id TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_ticket_links_source ON support_ticket_links(source_ticket_id)`,
      `CREATE TABLE IF NOT EXISTS support_ticket_activities (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        actor_user_id TEXT,
        actor_name TEXT NOT NULL,
        activity_type TEXT NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'internal')),
        summary TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_ticket_activities_ticket ON support_ticket_activities(ticket_id, created_at)`,
      `CREATE TABLE IF NOT EXISTS support_canned_messages (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        shortcut TEXT NOT NULL,
        category_slug TEXT,
        visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'internal')),
        body TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        usage_count INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_by_user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_email_templates (
        id TEXT PRIMARY KEY,
        template_key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        subject_template TEXT NOT NULL,
        body_template TEXT NOT NULL,
        is_enabled INTEGER NOT NULL DEFAULT 1,
        updated_by_user_id TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_email_logs (
        id TEXT PRIMARY KEY,
        ticket_id TEXT,
        template_key TEXT NOT NULL,
        recipient_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'preview', 'failed', 'skipped')),
        provider TEXT NOT NULL,
        error_message TEXT,
        dedupe_key TEXT,
        created_at TEXT NOT NULL,
        sent_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_email_logs_ticket ON support_email_logs(ticket_id)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_support_email_logs_dedupe ON support_email_logs(dedupe_key) WHERE dedupe_key IS NOT NULL`,
      `CREATE TABLE IF NOT EXISTS support_kb_categories (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        icon_name TEXT NOT NULL DEFAULT 'BookOpen',
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_kb_articles (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        excerpt TEXT NOT NULL,
        content TEXT NOT NULL,
        category_id TEXT NOT NULL REFERENCES support_kb_categories(id) ON DELETE CASCADE,
        section_name TEXT NOT NULL DEFAULT 'General',
        tags_json TEXT NOT NULL DEFAULT '[]',
        attachments_json TEXT NOT NULL DEFAULT '[]',
        related_article_ids_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
        is_popular INTEGER NOT NULL DEFAULT 0,
        views_count INTEGER NOT NULL DEFAULT 0,
        helpful_yes INTEGER NOT NULL DEFAULT 0,
        helpful_no INTEGER NOT NULL DEFAULT 0,
        author_user_id TEXT,
        author_name TEXT NOT NULL,
        published_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_kb_articles_status ON support_kb_articles(status, updated_at)`,
      `CREATE TABLE IF NOT EXISTS support_kb_votes (
        id TEXT PRIMARY KEY,
        article_id TEXT NOT NULL REFERENCES support_kb_articles(id) ON DELETE CASCADE,
        voter_key TEXT NOT NULL,
        vote TEXT NOT NULL CHECK (vote IN ('yes', 'no')),
        created_at TEXT NOT NULL,
        UNIQUE (article_id, voter_key)
      )`,
      `CREATE TABLE IF NOT EXISTS support_automation_rules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        trigger_event TEXT NOT NULL CHECK (trigger_event IN ('ticket_created', 'customer_reply', 'agent_reply', 'schedule_tick')),
        conditions_json TEXT NOT NULL DEFAULT '[]',
        actions_json TEXT NOT NULL DEFAULT '[]',
        priority_order INTEGER NOT NULL DEFAULT 10,
        run_once_per_ticket INTEGER NOT NULL DEFAULT 1,
        is_enabled INTEGER NOT NULL DEFAULT 1,
        last_run_at TEXT,
        run_count INTEGER NOT NULL DEFAULT 0,
        created_by_user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_automation_runs (
        id TEXT PRIMARY KEY,
        rule_id TEXT NOT NULL REFERENCES support_automation_rules(id) ON DELETE CASCADE,
        rule_name TEXT NOT NULL,
        ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('matched_executed', 'skipped_duplicate', 'failed')),
        details_json TEXT NOT NULL DEFAULT '{}',
        error_message TEXT,
        executed_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_automation_runs_rule_ticket ON support_automation_runs(rule_id, ticket_id)`,
      `CREATE TABLE IF NOT EXISTS support_csat_feedback (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL UNIQUE REFERENCES support_tickets(id) ON DELETE CASCADE,
        user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
        agent_user_id TEXT,
        rating INTEGER NOT NULL,
        issue_resolved TEXT NOT NULL CHECK (issue_resolved IN ('yes', 'partial', 'no')),
        agent_rating INTEGER NOT NULL,
        feedback_text TEXT,
        suggestions_text TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_customer_notes (
        id TEXT PRIMARY KEY,
        customer_user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        author_user_id TEXT,
        author_handle TEXT NOT NULL,
        note TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_customer_tags (
        customer_user_id TEXT PRIMARY KEY REFERENCES maple_users(id) ON DELETE CASCADE,
        tags_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        color_token TEXT NOT NULL DEFAULT 'orange',
        description TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_audit_logs (
        id TEXT PRIMARY KEY,
        actor_user_id TEXT,
        actor_handle TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        ip_address TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_audit_logs_created ON support_audit_logs(created_at)`,
      `CREATE TABLE IF NOT EXISTS support_settings (
        setting_key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_by_user_id TEXT,
        updated_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: '0011',
    name: 'support_cron_reliability',
    statements: () => [
      `CREATE TABLE IF NOT EXISTS support_cron_locks (
        lock_name TEXT PRIMARY KEY,
        owner_token TEXT NOT NULL,
        locked_until TEXT NOT NULL,
        acquired_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS support_cron_runs (
        id TEXT PRIMARY KEY,
        trigger_source TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'partial_failure', 'skipped_concurrent', 'failed')),
        started_at TEXT NOT NULL,
        finished_at TEXT,
        duration_ms INTEGER,
        summary_json TEXT NOT NULL DEFAULT '{}',
        errors_json TEXT NOT NULL DEFAULT '[]'
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_cron_runs_started ON support_cron_runs(started_at)`,
    ],
  },
  {
    version: '0012',
    name: 'sequential_ticket_numbers',
    noTransaction: true,
    run: async (tx) => {
      await ensureTableColumns(tx, 'support_tickets', [
        {name: 'ticket_code', ddl: `ticket_code TEXT`},
        {name: 'ticket_number', ddl: `ticket_number INTEGER`},
      ]);
      await ensureSequentialTicketNumbers(tx, {convertLegacy: true, forceResyncSeq: true});
    },
  },
  {
    version: '0013',
    name: 'reset_fake_kb_metrics',
    statements: () => [
      `UPDATE support_kb_articles
       SET views_count = 0,
           is_popular = 0
       WHERE id IN (
         'kba_link_minecraft',
         'kba_fps_tuning',
         'kba_crash_logs',
         'kba_store_tebex',
         'kba_discord_sync',
         'kba_launcher_install'
       )`,
      `UPDATE support_kb_articles
       SET helpful_yes = (
             SELECT COUNT(*) FROM support_kb_votes v
             WHERE v.article_id = support_kb_articles.id AND v.vote = 'yes'
           ),
           helpful_no = (
             SELECT COUNT(*) FROM support_kb_votes v
             WHERE v.article_id = support_kb_articles.id AND v.vote = 'no'
           )`,
    ],
  },
  {
    version: '0014',
    name: 'email_reply_template_cleanup_and_field_validation',
    noTransaction: true,
    run: async (tx) => {
      await ensureTableColumns(tx, 'support_custom_fields', [
        {name: 'validation_json', ddl: `validation_json TEXT NOT NULL DEFAULT '{}'`},
      ]);
      await runSchemaStep(
        tx,
        'cleanup_agent_public_reply_template',
        `UPDATE support_email_templates
         SET description = 'Sent to the customer when an agent posts a public reply. Only {{reply_message}} is placed inside the gray reply box.',
             body_template = '{{reply_message}}'
         WHERE template_key = 'agent_public_reply'
           AND (
             body_template LIKE '%Hello {{customer_name}}%'
             OR body_template LIKE '%You can view the full conversation%'
             OR body_template LIKE '%replied to your ticket%'
           )`,
      );
    },
  },
  {
    version: '0015',
    name: 'editable_reply_above_below_sections',
    run: async (tx) => {
      await tx.execute(
        `UPDATE support_email_templates
         SET description = $1,
             body_template = $2
         WHERE template_key = 'agent_public_reply'
           AND TRIM(body_template) = '{{reply_message}}'`,
        [
          'Sent to the customer when an agent posts a public reply. Text above {{reply_message}} renders above the gray reply box, only {{reply_message}} renders inside the gray box, and text below renders underneath.',
          'Hello {{customer_name}},\n\nYour support request ({{ticket_id}}) has received a new reply from {{agent_name}} on Maple Support.\n\n{{reply_message}}\n\nNeed to add more details? Click the button below to view your ticket and respond.',
        ],
      );
    },
  },
];

const SUPPORT_BASE_TABLE_DDL = `CREATE TABLE IF NOT EXISTS support_tickets (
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
)`;

const SUPPORT_TABLE_REQUIRED_COLUMNS: Record<string, {name: string; ddl: string; isIntBool?: boolean; defaultVal?: string}[]> = {
  support_tickets: SUPPORT_TICKETS_EXTRA_COLUMNS.map((c) => ({...c})),
  support_articles: [
    {name: 'slug', ddl: `slug TEXT`},
    {name: 'title', ddl: `title TEXT NOT NULL DEFAULT ''`},
    {name: 'category', ddl: `category TEXT NOT NULL DEFAULT 'General Support'`},
    {name: 'summary', ddl: `summary TEXT NOT NULL DEFAULT ''`},
    {name: 'body', ddl: `body TEXT NOT NULL DEFAULT ''`},
    {name: 'tags_json', ddl: `tags_json TEXT NOT NULL DEFAULT '[]'`},
    {name: 'is_published', ddl: `is_published INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'helpful_yes', ddl: `helpful_yes INTEGER NOT NULL DEFAULT 0`},
    {name: 'helpful_no', ddl: `helpful_no INTEGER NOT NULL DEFAULT 0`},
    {name: 'author_user_id', ddl: `author_user_id TEXT`},
    {name: 'author_handle', ddl: `author_handle TEXT`},
    {name: 'created_at', ddl: `created_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
    {name: 'updated_at', ddl: `updated_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
  ],
  support_ticket_messages: [
    {name: 'author_user_id', ddl: `author_user_id TEXT`},
    {name: 'author_handle', ddl: `author_handle TEXT NOT NULL DEFAULT 'MapleUser'`},
    {name: 'author_type', ddl: `author_type TEXT NOT NULL DEFAULT 'customer'`},
    {name: 'is_internal_note', ddl: `is_internal_note INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
    {name: 'body', ddl: `body TEXT NOT NULL DEFAULT ''`},
    {name: 'email_sent', ddl: `email_sent INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
    {name: 'created_at', ddl: `created_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
  ],
  support_settings: [
    {name: 'auto_assign_enabled', ddl: `auto_assign_enabled INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'default_sla_hours', ddl: `default_sla_hours INTEGER NOT NULL DEFAULT 24`},
    {name: 'auto_close_resolved_days', ddl: `auto_close_resolved_days INTEGER NOT NULL DEFAULT 7`},
    {name: 'csat_enabled', ddl: `csat_enabled INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'email_notifications_enabled', ddl: `email_notifications_enabled INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'updated_by_user_id', ddl: `updated_by_user_id TEXT`},
    {name: 'updated_at', ddl: `updated_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
  ],
  support_agent_permissions: [
    {name: 'can_reply', ddl: `can_reply INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'can_assign', ddl: `can_assign INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'can_manage_kb', ddl: `can_manage_kb INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'can_view_analytics', ddl: `can_view_analytics INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'can_manage_rules', ddl: `can_manage_rules INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
    {name: 'can_manage_settings', ddl: `can_manage_settings INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
    {name: 'is_available_for_assignment', ddl: `is_available_for_assignment INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'updated_at', ddl: `updated_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
  ],
  support_automation_rules: [
    {name: 'description', ddl: `description TEXT`},
    {name: 'enabled', ddl: `enabled INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
    {name: 'trigger_type', ddl: `trigger_type TEXT NOT NULL DEFAULT 'ticket_created'`},
    {name: 'condition_json', ddl: `condition_json TEXT NOT NULL DEFAULT '{}'`},
    {name: 'action_json', ddl: `action_json TEXT NOT NULL DEFAULT '{}'`},
    {name: 'last_run_at', ddl: `last_run_at TEXT`},
    {name: 'execution_count', ddl: `execution_count INTEGER NOT NULL DEFAULT 0`},
    {name: 'created_by_user_id', ddl: `created_by_user_id TEXT`},
    {name: 'created_at', ddl: `created_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
    {name: 'updated_at', ddl: `updated_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
  ],
  support_cron_runs: [
    {name: 'rules_evaluated', ddl: `rules_evaluated INTEGER NOT NULL DEFAULT 0`},
    {name: 'actions_applied', ddl: `actions_applied INTEGER NOT NULL DEFAULT 0`},
    {name: 'retries_attempted', ddl: `retries_attempted INTEGER NOT NULL DEFAULT 0`},
    {name: 'error_message', ddl: `error_message TEXT`},
    {name: 'started_at', ddl: `started_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
    {name: 'finished_at', ddl: `finished_at TEXT`},
  ],
  support_audit_logs: [
    {name: 'actor_user_id', ddl: `actor_user_id TEXT`},
    {name: 'actor_handle', ddl: `actor_handle TEXT NOT NULL DEFAULT 'System'`},
    {name: 'metadata_json', ddl: `metadata_json TEXT NOT NULL DEFAULT '{}'`},
    {name: 'created_at', ddl: `created_at TEXT NOT NULL DEFAULT '2026-11-01T00:00:00.000Z'`},
  ],
  support_custom_fields: [
    {name: 'validation_json', ddl: `validation_json TEXT NOT NULL DEFAULT '{}'`},
  ],
};

function formatDbErrorMeta(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err);
  const e = err as {code?: unknown; message?: unknown; detail?: unknown; table?: unknown; column?: unknown};
  const parts: string[] = [];
  if (e.code) parts.push(`code=${String(e.code)}`);
  if (e.table) parts.push(`table=${String(e.table)}`);
  if (e.column) parts.push(`column=${String(e.column)}`);
  if (e.message) parts.push(`message=${String(e.message)}`);
  if (e.detail) parts.push(`detail=${String(e.detail)}`);
  return parts.join(' ');
}

async function runSchemaStep(
  exec: SqlExecutor,
  label: string,
  sql: string,
  options: {fatal?: boolean} = {},
): Promise<boolean> {
  try {
    await exec.execute(sql);
    return true;
  } catch (err) {
    console.error(`[Maple DB] Support schema step "${label}" failed (${formatDbErrorMeta(err)})`);
    if (options.fatal) {
      throw err;
    }
    return false;
  }
}

async function ensureTableColumns(
  exec: SqlExecutor,
  tableName: string,
  columns: {name: string; ddl: string; isIntBool?: boolean; defaultVal?: string}[],
): Promise<void> {
  if (exec.dialect === 'postgres') {
    try {
      const existingRows = await exec.queryAll<{column_name: string; data_type: string}>(
        `SELECT column_name, data_type
         FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = $1`,
        [tableName],
      );
      const colMap = new Map(existingRows.map((r) => [r.column_name, r.data_type]));
      for (const col of columns) {
        const existingType = colMap.get(col.name);
        if (!existingType) {
          await runSchemaStep(
            exec,
            `add_${tableName}_${col.name}`,
            `ALTER TABLE ${tableName} ADD COLUMN IF NOT EXISTS ${col.ddl}`,
          );
        } else if (col.isIntBool && existingType.toLowerCase() === 'boolean') {
          const def = col.defaultVal ?? '0';
          await runSchemaStep(
            exec,
            `convert_${tableName}_${col.name}_to_int`,
            `ALTER TABLE ${tableName}
             ALTER COLUMN ${col.name} DROP DEFAULT,
             ALTER COLUMN ${col.name} TYPE INTEGER USING (CASE WHEN ${col.name} THEN 1 ELSE 0 END),
             ALTER COLUMN ${col.name} SET DEFAULT ${def}`,
          );
        }
      }
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('information_schema')) {
        throw err;
      }
      // Falls through to SQLite PRAGMA inspection when a test harness wraps SQLite with dialect='postgres'.
    }
  }

  const existingCols = await exec.queryAll<{name: string}>(`PRAGMA table_info(${tableName})`);
  const colNames = new Set(existingCols.map((c) => c.name));
  for (const col of columns) {
    if (!colNames.has(col.name)) {
      await runSchemaStep(
        exec,
        `add_${tableName}_${col.name}`,
        `ALTER TABLE ${tableName} ADD COLUMN ${col.ddl}`,
      );
    }
  }
}

async function ensureSequentialTicketNumbers(
  exec: SqlExecutor,
  options: {convertLegacy?: boolean; forceResyncSeq?: boolean} = {},
): Promise<void> {
  await runSchemaStep(
    exec,
    'create_support_ticket_seq_table',
    `CREATE TABLE IF NOT EXISTS support_ticket_seq (
      seq_key TEXT PRIMARY KEY,
      next_num INTEGER NOT NULL DEFAULT 1
    )`,
  );
  await runSchemaStep(
    exec,
    'create_support_tickets_number_idx',
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_support_tickets_number ON support_tickets(ticket_number) WHERE ticket_number IS NOT NULL`,
  );

  const rows = await exec.queryAll<{
    id: string;
    ticket_code: string | null;
    ticket_number: number | null;
    created_at: string;
  }>(`SELECT id, ticket_code, ticket_number, created_at FROM support_tickets ORDER BY created_at ASC, id ASC`);

  let maxNum = 0;
  const assignedNumbers = new Set<number>();
  const rowsNeedingNumber: typeof rows = [];

  for (const r of rows) {
    const existingNum = r.ticket_number !== null && r.ticket_number !== undefined ? Number(r.ticket_number) : NaN;
    const hasSequentialCode = typeof r.ticket_code === 'string' && /^#[1-9]\d*$/.test(r.ticket_code);
    if (
      Number.isInteger(existingNum) &&
      existingNum > 0 &&
      !assignedNumbers.has(existingNum) &&
      (!options.convertLegacy || hasSequentialCode)
    ) {
      assignedNumbers.add(existingNum);
      if (existingNum > maxNum) maxNum = existingNum;
      if (!hasSequentialCode) {
        await exec.execute(`UPDATE support_tickets SET ticket_code = $1 WHERE id = $2`, [
          `#${existingNum}`,
          r.id,
        ]);
      }
    } else {
      rowsNeedingNumber.push(r);
    }
  }

  for (const r of rowsNeedingNumber) {
    maxNum += 1;
    while (assignedNumbers.has(maxNum)) {
      maxNum += 1;
    }
    assignedNumbers.add(maxNum);
    await exec.execute(
      `UPDATE support_tickets SET ticket_number = $1, ticket_code = $2 WHERE id = $3`,
      [maxNum, `#${maxNum}`, r.id],
    );
  }

  const desiredNext = Math.max(1, maxNum + 1);
  if (options.forceResyncSeq) {
    await exec.execute(
      `INSERT INTO support_ticket_seq (seq_key, next_num)
       VALUES ('default', $1)
       ON CONFLICT (seq_key) DO UPDATE SET next_num = EXCLUDED.next_num`,
      [desiredNext],
    );
  } else {
    await exec.execute(
      `INSERT INTO support_ticket_seq (seq_key, next_num) VALUES ('default', $1) ON CONFLICT DO NOTHING`,
      [desiredNext],
    );
    const seqRow = await exec.queryOne<{next_num: number}>(
      `SELECT next_num FROM support_ticket_seq WHERE seq_key = 'default'`,
    );
    if (!seqRow || Number(seqRow.next_num) < desiredNext) {
      await exec.execute(
        `UPDATE support_ticket_seq SET next_num = $1 WHERE seq_key = 'default'`,
        [desiredNext],
      );
    }
  }
}

async function ensureSupportPlatformSchema(exec: SqlExecutor): Promise<void> {
  await runSchemaStep(exec, 'create_support_tickets', SUPPORT_BASE_TABLE_DDL, {fatal: true});

  const tableStatements = SUPPORT_PLATFORM_TABLE_AND_SEED_STATEMENTS.filter((sql) =>
    sql.trimStart().startsWith('CREATE TABLE'),
  );
  for (let i = 0; i < tableStatements.length; i++) {
    await runSchemaStep(exec, `create_support_table_${i}`, tableStatements[i], {fatal: true});
  }

  for (const [tableName, columns] of Object.entries(SUPPORT_TABLE_REQUIRED_COLUMNS)) {
    await ensureTableColumns(exec, tableName, columns);
  }

  const indexStatements = SUPPORT_PLATFORM_TABLE_AND_SEED_STATEMENTS.filter((sql) =>
    sql.trimStart().startsWith('CREATE INDEX'),
  );
  for (let i = 0; i < indexStatements.length; i++) {
    await runSchemaStep(exec, `create_support_index_${i}`, indexStatements[i]);
  }

  const settingsSeed = SUPPORT_PLATFORM_TABLE_AND_SEED_STATEMENTS.find((sql) =>
    sql.trimStart().startsWith('INSERT INTO support_settings'),
  );
  if (settingsSeed) {
    await runSchemaStep(exec, 'seed_support_settings', settingsSeed);
  }

  const articleCountRow = await exec.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM support_articles`,
  );
  if (Number(articleCountRow?.cnt ?? 0) === 0) {
    const articleSeeds = SUPPORT_PLATFORM_TABLE_AND_SEED_STATEMENTS.filter((sql) =>
      sql.trimStart().startsWith('INSERT INTO support_articles'),
    );
    for (let i = 0; i < articleSeeds.length; i++) {
      await runSchemaStep(exec, `seed_support_article_${i}`, articleSeeds[i]);
    }
  }

  const ruleCountRow = await exec.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM support_automation_rules`,
  );
  if (Number(ruleCountRow?.cnt ?? 0) === 0) {
    const ruleSeeds = SUPPORT_PLATFORM_TABLE_AND_SEED_STATEMENTS.filter((sql) =>
      sql.trimStart().startsWith('INSERT INTO support_automation_rules'),
    );
    for (let i = 0; i < ruleSeeds.length; i++) {
      await runSchemaStep(exec, `seed_support_rule_${i}`, ruleSeeds[i]);
    }
  }

  await ensureSequentialTicketNumbers(exec, {convertLegacy: true, forceResyncSeq: false});
}

interface MigrationDefinitionWithTxFlag extends MigrationDefinition {
  noTransaction?: boolean;
}

const MIGRATIONS_AFTER_0005: MigrationDefinitionWithTxFlag[] = [
  {
    version: '0006',
    name: 'maple_support_platform',
    noTransaction: true,
    run: async (tx) => {
      await ensureSupportPlatformSchema(tx);
    },
  },
  {
    version: '0007',
    name: 'maple_support_platform_ensure',
    noTransaction: true,
    run: async (tx) => {
      await ensureSupportPlatformSchema(tx);
    },
  },
];

const ALL_MIGRATIONS: MigrationDefinitionWithTxFlag[] = [
  ...MIGRATIONS,
  ...MIGRATIONS_AFTER_0005,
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

  for (const migration of ALL_MIGRATIONS) {
    if (appliedSet.has(migration.version)) continue;
    if (migration.noTransaction) {
      if (migration.run) {
        await migration.run(db);
      }
      await db.execute(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3) ON CONFLICT (version) DO NOTHING`,
        [migration.version, migration.name, new Date().toISOString()],
      );
    } else {
      await db.transaction(async (tx) => {
        if (migration.run) {
          await migration.run(tx);
        } else if (migration.statements) {
          const statements = migration.statements(tx.dialect);
          for (const sql of statements) {
            await tx.execute(sql);
          }
        }
        await tx.execute(
          `INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)`,
          [migration.version, migration.name, new Date().toISOString()],
        );
      });
    }
    newlyApplied.push(`${migration.version}_${migration.name}`);
  }

  // Defensive check: ensure Support Platform schema exists even if another branch/deployment
  // previously stamped migration version numbers into schema_migrations with partial tables.
  await ensureSupportPlatformSchema(db);

  return newlyApplied;
}
