import type {MapleDatabase, SqlExecutor} from './client.ts';
import {
  LEGACY_SYNTHETIC_ROLE_BADGE_IDS,
  OFFICIAL_MAPLE_ICON_ASSETS,
} from '../../shared/mapleIcons.ts';
import {ECOSYSTEM_FEATURE_SEEDS} from '../../shared/ecosystemFeatures.ts';
import {deriveFallbackMapleShortId} from '../../shared/mapleShortId.ts';

export interface MigrationDefinition {
  version: string;
  name: string;
  transactional: boolean;
  /** Idempotent schema repair migrations are rechecked even after their ledger stamp exists. */
  repeatable?: boolean;
  statements?: (dialect: 'sqlite' | 'postgres') => string[];
  run?: (tx: SqlExecutor) => Promise<void>;
}

const SUPPORT_TICKETS_EXTRA_COLUMNS: {name: string; ddl: string; isIntBool?: boolean; defaultVal?: string}[] = [
  {name: 'ticket_code', ddl: `ticket_code TEXT`},
  {name: 'ticket_number', ddl: `ticket_number INTEGER`},
  {name: 'category_slug', ddl: `category_slug TEXT`},
  {name: 'subcategory_id', ddl: `subcategory_id TEXT`},
  {name: 'subcategory_name', ddl: `subcategory_name TEXT`},
  {name: 'priority', ddl: `priority TEXT NOT NULL DEFAULT 'normal'`},
  {name: 'workflow_status', ddl: `workflow_status TEXT NOT NULL DEFAULT 'new'`},
  {name: 'assigned_team_id', ddl: `assigned_team_id TEXT`},
  {name: 'assigned_agent_id', ddl: `assigned_agent_id TEXT`},
  {name: 'customer_minecraft_username', ddl: `customer_minecraft_username TEXT`},
  {name: 'customer_maple_handle', ddl: `customer_maple_handle TEXT`},
  {name: 'dynamic_fields_json', ddl: `dynamic_fields_json TEXT NOT NULL DEFAULT '{}'`},
  {name: 'tags_json', ddl: `tags_json TEXT NOT NULL DEFAULT '[]'`},
  {name: 'escalated', ddl: `escalated INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
  {name: 'escalated_at', ddl: `escalated_at TEXT`},
  {name: 'escalation_reason', ddl: `escalation_reason TEXT`},
  {name: 'merged_into_ticket_id', ddl: `merged_into_ticket_id TEXT`},
  {name: 'resolved_at', ddl: `resolved_at TEXT`},
  {name: 'closed_at', ddl: `closed_at TEXT`},
  {name: 'sla_due_at', ddl: `sla_due_at TEXT`},
  {name: 'first_response_at', ddl: `first_response_at TEXT`},
  {name: 'last_customer_reply_at', ddl: `last_customer_reply_at TEXT`},
  {name: 'last_staff_reply_at', ddl: `last_staff_reply_at TEXT`},
  {name: 'last_agent_reply_at', ddl: `last_agent_reply_at TEXT`},
  {name: 'last_public_activity_at', ddl: `last_public_activity_at TEXT`},
  {name: 'solved_at', ddl: `solved_at TEXT`},
  {name: 'solved_reason', ddl: `solved_reason TEXT`},
  {name: 'inactivity_stage', ddl: `inactivity_stage INTEGER NOT NULL DEFAULT 0`},
  {name: 'inactivity_next_run_at', ddl: `inactivity_next_run_at TEXT`},
  {name: 'inactivity_stopped_reason', ddl: `inactivity_stopped_reason TEXT`},
  {name: 'csat_due_at', ddl: `csat_due_at TEXT`},
  {name: 'csat_sent_at', ddl: `csat_sent_at TEXT`},
  {name: 'csat_cancelled', ddl: `csat_cancelled INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
];

export const MIGRATION_REGISTRY: MigrationDefinition[] = [
  {
    version: '0001',
    name: 'initial_maple_auth_core',
    transactional: true,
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
    transactional: true,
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
    transactional: true,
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
    transactional: true,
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
    transactional: true,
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
    transactional: true,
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
    transactional: true,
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
    transactional: true,
    statements: () => [
      `ALTER TABLE maple_users ADD COLUMN maple_plus INTEGER NOT NULL DEFAULT 0`,
      `UPDATE maple_users SET maple_plus = 1 WHERE maple_plus_expires_at IS NOT NULL`,
    ],
  },
  {
    version: '0009',
    name: 'tebex_checkout_webhooks_and_ledger',
    transactional: true,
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
    transactional: true,
    run: async (tx) => {
      await run0010MapleSupportPlatform(tx);
    },
  },
];

const SUPPORT_0010_STATEMENTS: string[] = [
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
        validation_json TEXT NOT NULL DEFAULT '{}',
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
];

MIGRATION_REGISTRY.push(
  {
    version: '0011',
    name: 'support_cron_reliability',
    transactional: true,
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
    transactional: true,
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
    name: 'reconcile_support_platform_schema',
    transactional: false,
    run: async (tx) => {
      await reconcileSupportPlatformSchema(tx);
    },
  },
  {
    version: '0014',
    name: 'support_custom_field_validation',
    transactional: true,
    run: async (tx) => {
      await ensureTableColumns(tx, 'support_custom_fields', SUPPORT_CUSTOM_FIELDS_EXTRA_COLUMNS);
    },
  },
  {
    version: '0015',
    name: 'cleanup_agent_public_reply_email_template',
    transactional: true,
    run: async (tx) => {
      const compactReplyTpl =
        'Hello {{customer_name}},\n\nYou have a new reply on your ticket ({{ticket_id}}):\n\n{{last_comment}}\n\nReply directly to this email if you need anything else.';
      await tx.execute(
        `UPDATE support_email_templates
         SET body_template = $1,
             updated_at = $2
         WHERE template_key = 'agent_public_reply'
           AND (
             body_template LIKE '%You can view the full conversation%'
             OR body_template LIKE '%@{{agent_name}}%'
             OR body_template LIKE '%@{{customer_name}}%'
             OR body_template LIKE '%{{button}}%'
             OR body_template LIKE '%{{action_button}}%'
           )`,
        [compactReplyTpl, new Date().toISOString()],
      );
    },
  },
  {
    version: '0016',
    name: 'agent_icons_and_cross_platform_punishments',
    transactional: false,
    run: async (tx) => {
      await ensureExtendedIconsAndPunishmentsSchema(tx);
    },
  },
  {
    version: '0017',
    name: 'uuid_centric_ecosystem_architecture',
    transactional: false,
    run: async (tx) => {
      await ensureUuidEcosystemSchema(tx);
      await backfillUuidEcosystemData(tx);
    },
  },
  {
    version: '0018',
    name: 'punishment_escalation_and_agent_pfps',
    transactional: false,
    run: async (tx) => {
      await ensurePunishmentEscalationAndAgentPfpsSchema(tx);
    },
  },
  {
    version: '0019',
    name: 'store_cosmetics_and_feature_flags',
    transactional: false,
    run: async (tx) => {
      await ensureTableColumns(tx, 'support_custom_fields', SUPPORT_CUSTOM_FIELDS_EXTRA_COLUMNS);
      await ensureStoreCosmeticsAndFeatureFlagsSchema(tx);
    },
  },
  {
    version: '0020',
    name: 'unified_entitlements_badges_client_api',
    transactional: false,
    run: async (tx) => {
      await ensureUnifiedPlatformSchema(tx);
    },
  },
  {
    version: '0021',
    name: 'reconcile_client_platform_schema',
    transactional: false,
    run: async (tx) => {
      await ensureStoreCosmeticsAndFeatureFlagsSchema(tx);
      await ensureUnifiedPlatformSchema(tx);
      await ensureTableColumns(tx, 'store_cosmetic_catalog', [
        {name: 'is_published', ddl: `is_published INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
      ]);
      await ensureTableColumns(tx, 'platform_feature_flags', [
        {name: 'is_beta', ddl: `is_beta INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
        {name: 'is_enabled', ddl: `is_enabled INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
        {name: 'is_system', ddl: `is_system INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
      ]);
      await ensureTableColumns(tx, 'maple_badge_catalog', [
        {name: 'is_purchasable', ddl: `is_purchasable INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
        {name: 'is_public', ddl: `is_public INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
        {name: 'is_active', ddl: `is_active INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
      ]);
      await ensureTableColumns(tx, 'minecraft_owned_badges', [
        {name: 'equipped', ddl: `equipped INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
      ]);
      await ensureTableColumns(tx, 'cosmetic_bundles', [
        {name: 'is_active', ddl: `is_active INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
      ]);
      await ensureTableColumns(tx, 'launcher_announcements', [
        {name: 'is_active', ddl: `is_active INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
      ]);
      await ensureTableColumns(tx, 'linked_minecraft_identities', [
        {name: 'ownership_verified', ddl: `ownership_verified INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
      ]);
      await ensureTableColumns(tx, 'minecraft_owned_cosmetics', [
        {name: 'equipped', ddl: `equipped INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
      ]);
    },
  },
  {
    version: '0022',
    name: 'expand_tebex_product_types',
    transactional: false,
    run: async (tx) => {
      await ensureExpandedTebexProductTypes(tx);
    },
  },
  {
    version: '0023',
    name: 'ecosystem_roles_badges_cosmetics_partners',
    transactional: false,
    run: async (tx) => {
      await ensureEcosystemTransformationSchema(tx);
    },
  },
  {
    version: '0024',
    name: 'partner_badge_campaigns',
    transactional: false,
    run: async (tx) => {
      await ensurePartnerBadgeCampaignsSchema(tx);
    },
  },
  {
    version: '0025',
    name: 'separate_maple_icons_and_empty_badges',
    transactional: false,
    run: async (tx) => {
      await ensureSeparateMapleIconsAndEmptyBadgesSchema(tx);
    },
  },
  {
    version: '0026',
    name: 'friends_presence_chat',
    transactional: false,
    run: async (tx) => {
      await ensureFriendsPresenceChatSchema(tx);
    },
  },
  {
    version: '0027',
    name: 'uninstall_feedback',
    transactional: true,
    statements: () => [
      `CREATE TABLE IF NOT EXISTS client_uninstall_feedback (
        id TEXT PRIMARY KEY,
        reasons_json TEXT NOT NULL,
        primary_reason TEXT NOT NULL,
        details TEXT,
        skipped INTEGER NOT NULL DEFAULT 0,
        client_version TEXT,
        launcher_version TEXT,
        os_platform TEXT,
        source TEXT NOT NULL DEFAULT 'web',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_uninstall_feedback_created
       ON client_uninstall_feedback(created_at DESC)`,
    ],
  },
  {
    version: '0028',
    name: 'r2_cosmetic_asset_metadata',
    transactional: false,
    run: async (tx) => {
      await ensureR2CosmeticAssetMetadataSchema(tx);
    },
  },
  {
    version: '0029',
    name: 'cosmetic_discounts_and_gifting',
    transactional: false,
    run: async (tx) => {
      await ensureCosmeticDiscountsAndGiftingSchema(tx);
    },
  },
  {
    version: '0030',
    name: 'punishment_types_ip_and_notifications',
    transactional: false,
    run: async (tx) => {
      await ensurePunishmentTypesIpAndNotificationsSchema(tx);
    },
  },
  {
    version: '0031',
    name: 'team_members_roster',
    transactional: false,
    run: async (tx) => {
      await ensureTeamMembersSchema(tx);
    },
  },
  {
    version: '0032',
    name: 'founder_role_and_tekaitu_ign',
    transactional: false,
    run: async (tx) => {
      await ensureFounderAndTekaituIgn(tx);
    },
  },
  {
    version: '0033',
    name: 'discord_imported_roles',
    transactional: false,
    run: async (tx) => {
      await ensureDiscordImportedRolesSchema(tx);
    },
  },
  {
    version: '0034',
    name: 'staff_country_flag_preferences',
    transactional: false,
    run: async (tx) => {
      await ensureStaffCountryFlagPreferencesSchema(tx);
    },
  },
  {
    version: '0035',
    name: 'support_last_comment_placeholder',
    transactional: true,
    run: async (tx) => {
      const now = new Date().toISOString();
      await tx.execute(
        `UPDATE support_email_templates
         SET body_template = REPLACE(body_template, '{{reply_message}}', '{{last_comment}}'),
             updated_at = $1
         WHERE body_template LIKE '%{{reply_message}}%'`,
        [now],
      );
      await tx.execute(
        `UPDATE support_email_templates
         SET description = $1,
             updated_at = $2
         WHERE template_key = 'agent_public_reply'`,
        [
          'Compact reply email without buttons. Text above {{last_comment}} renders above the gray reply box, and {{last_comment}} renders inside the gray box with the agent PFP, name, team, and UTC time at the top.',
          now,
        ],
      );
    },
  },
  {
    version: '0036',
    name: 'team_member_emote_key',
    transactional: false,
    run: async (tx) => {
      await ensureTeamMemberEmoteKeySchema(tx);
    },
  },
  {
    version: '0037',
    name: 'cosmetic_market_and_trades',
    transactional: true,
    statements: () => [
      `CREATE TABLE IF NOT EXISTS cosmetic_market_listings (
        id TEXT PRIMARY KEY,
        seller_uuid TEXT NOT NULL REFERENCES minecraft_entitlements(minecraft_uuid),
        cosmetic_id TEXT NOT NULL,
        cosmetic_name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'cosmetic',
        texture_url TEXT,
        price_shards INTEGER NOT NULL CHECK (price_shards > 0),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'cancelled')),
        buyer_uuid TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sold_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_market_listings_status_created ON cosmetic_market_listings(status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_market_listings_seller ON cosmetic_market_listings(seller_uuid, status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_market_listings_cosmetic ON cosmetic_market_listings(cosmetic_id, status)`,
      `CREATE TABLE IF NOT EXISTS cosmetic_trade_offers (
        id TEXT PRIMARY KEY,
        sender_uuid TEXT NOT NULL REFERENCES minecraft_entitlements(minecraft_uuid),
        recipient_uuid TEXT NOT NULL REFERENCES minecraft_entitlements(minecraft_uuid),
        offered_cosmetic_ids_json TEXT NOT NULL DEFAULT '[]',
        requested_cosmetic_ids_json TEXT NOT NULL DEFAULT '[]',
        offered_shards INTEGER NOT NULL DEFAULT 0 CHECK (offered_shards >= 0),
        requested_shards INTEGER NOT NULL DEFAULT 0 CHECK (requested_shards >= 0),
        note TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        resolved_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_trade_offers_recipient ON cosmetic_trade_offers(recipient_uuid, status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_trade_offers_sender ON cosmetic_trade_offers(sender_uuid, status, created_at DESC)`,
    ],
  },
  {
    version: '0038',
    name: 'community_announcements',
    transactional: true,
    statements: () => [
      `CREATE TABLE IF NOT EXISTS community_announcements (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'update', 'warning', 'event')),
        link_label TEXT,
        link_url TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        expires_at TEXT,
        created_by_user_id TEXT,
        created_by_handle TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_community_announcements_active_created ON community_announcements(is_active, created_at DESC)`,
    ],
  },
  {
    version: '0039',
    name: 'maple_shard_packages',
    transactional: true,
    statements: () => [
      `CREATE TABLE IF NOT EXISTS maple_shard_packages (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        shards_amount INTEGER NOT NULL,
        bonus_shards INTEGER NOT NULL DEFAULT 0,
        price_cents INTEGER NOT NULL,
        image_url TEXT,
        is_featured INTEGER NOT NULL DEFAULT 0,
        is_published INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        tebex_package_id TEXT,
        updated_by_user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_maple_shard_packages_pub_sort ON maple_shard_packages(is_published, sort_order ASC, shards_amount ASC)`,
    ],
  },
  {
    version: '0040',
    name: 'maple_plus_custom_status',
    transactional: true,
    statements: () => [
      `CREATE TABLE IF NOT EXISTS maple_custom_statuses (
        user_id TEXT PRIMARY KEY,
        minecraft_uuid TEXT,
        label TEXT NOT NULL,
        color_hex TEXT NOT NULL,
        mute_notifications INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_maple_custom_statuses_mc_uuid ON maple_custom_statuses(minecraft_uuid)`,
    ],
  },
  {
    version: '0041',
    name: 'dashboard_streaks_and_notifications',
    transactional: true,
    statements: () => [
      `CREATE TABLE IF NOT EXISTS maple_daily_streaks (
        user_id TEXT PRIMARY KEY,
        minecraft_uuid TEXT,
        current_streak INTEGER NOT NULL DEFAULT 0,
        longest_streak INTEGER NOT NULL DEFAULT 0,
        last_claim_date TEXT,
        last_claim_at TEXT,
        total_claims INTEGER NOT NULL DEFAULT 0,
        claimed_milestones_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_maple_daily_streaks_mc_uuid ON maple_daily_streaks(minecraft_uuid)`,
      `CREATE TABLE IF NOT EXISTS maple_dashboard_notification_reads (
        user_id TEXT NOT NULL,
        notification_id TEXT NOT NULL,
        read_at TEXT NOT NULL,
        PRIMARY KEY (user_id, notification_id)
      )`,
    ],
  },
  {
    version: '0042',
    name: 'launcher_only_streaks',
    transactional: false,
    run: async (tx) => {
      await ensureTableColumns(tx, 'maple_daily_streaks', [
        {name: 'last_launcher_open_date', ddl: `last_launcher_open_date TEXT`},
        {name: 'last_launcher_open_at', ddl: `last_launcher_open_at TEXT`},
        {name: 'total_launcher_opens', ddl: `total_launcher_opens INTEGER NOT NULL DEFAULT 0`},
      ]);
    },
  },
  {
    version: '0043',
    name: 'maple_partnerships_hub',
    transactional: true,
    statements: () => [
      `CREATE TABLE IF NOT EXISTS maple_partnership_org_types (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        is_enabled INTEGER NOT NULL DEFAULT 1,
        is_system INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 100,
        default_form_template_id TEXT,
        default_proposal_template_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_organizations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        org_type_slug TEXT NOT NULL,
        org_size TEXT NOT NULL,
        manual_classification_override INTEGER NOT NULL DEFAULT 0,
        override_note TEXT,
        partnership_level TEXT NOT NULL,
        website_url TEXT,
        representative_name TEXT,
        representative_title TEXT,
        representative_email TEXT,
        country TEXT,
        summary TEXT NOT NULL DEFAULT '',
        internal_notes TEXT NOT NULL DEFAULT '',
        assigned_rep_user_id TEXT,
        assigned_rep_handle TEXT,
        linked_partner_user_id TEXT,
        status TEXT NOT NULL DEFAULT 'prospect',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_orgs_type_size ON maple_partnership_organizations(org_type_slug, org_size)`,
      `CREATE INDEX IF NOT EXISTS idx_mp_orgs_status ON maple_partnership_organizations(status)`,
      `CREATE INDEX IF NOT EXISTS idx_mp_orgs_linked_user ON maple_partnership_organizations(linked_partner_user_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_form_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        org_types_json TEXT NOT NULL DEFAULT '[]',
        org_sizes_json TEXT NOT NULL DEFAULT '[]',
        fields_json TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        is_system INTEGER NOT NULL DEFAULT 0,
        created_by_user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_proposal_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        org_types_json TEXT NOT NULL DEFAULT '[]',
        org_sizes_json TEXT NOT NULL DEFAULT '[]',
        sections_json TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        is_system INTEGER NOT NULL DEFAULT 0,
        created_by_user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_invitations (
        id TEXT PRIMARY KEY,
        reference_code TEXT NOT NULL UNIQUE,
        organization_id TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        token_hint TEXT NOT NULL,
        org_type_slug TEXT NOT NULL,
        org_size TEXT NOT NULL,
        partnership_level TEXT NOT NULL,
        form_template_id TEXT NOT NULL,
        proposal_template_id TEXT,
        require_identity_verification INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        expires_at TEXT NOT NULL,
        first_viewed_at TEXT,
        last_viewed_at TEXT,
        view_count INTEGER NOT NULL DEFAULT 0,
        form_submitted_at TEXT,
        partner_accepted_at TEXT,
        maple_approved_at TEXT,
        maple_approved_by_user_id TEXT,
        maple_approved_by_handle TEXT,
        revoked_at TEXT,
        revoked_reason TEXT,
        created_by_user_id TEXT NOT NULL,
        created_by_handle TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_invites_org ON maple_partnership_invitations(organization_id)`,
      `CREATE INDEX IF NOT EXISTS idx_mp_invites_status ON maple_partnership_invitations(status)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_form_submissions (
        id TEXT PRIMARY KEY,
        invitation_id TEXT NOT NULL UNIQUE,
        organization_id TEXT NOT NULL,
        form_template_id TEXT NOT NULL,
        answers_json TEXT NOT NULL DEFAULT '{}',
        is_draft INTEGER NOT NULL DEFAULT 1,
        submitted_at TEXT,
        review_status TEXT NOT NULL DEFAULT 'pending',
        reviewer_notes TEXT,
        reviewed_by_user_id TEXT,
        reviewed_at TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_submissions_org ON maple_partnership_form_submissions(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_proposals (
        id TEXT PRIMARY KEY,
        invitation_id TEXT NOT NULL UNIQUE,
        organization_id TEXT NOT NULL,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        current_version INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'draft',
        maple_first_terms_json TEXT NOT NULL DEFAULT '{}',
        sections_json TEXT NOT NULL DEFAULT '[]',
        partner_response_note TEXT,
        partner_accepted_at TEXT,
        maple_approved_at TEXT,
        maple_approved_by_user_id TEXT,
        maple_approved_by_handle TEXT,
        rejected_at TEXT,
        rejection_reason TEXT,
        created_by_user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_proposals_org ON maple_partnership_proposals(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_proposal_versions (
        id TEXT PRIMARY KEY,
        proposal_id TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        title TEXT NOT NULL,
        sections_json TEXT NOT NULL DEFAULT '[]',
        maple_first_terms_json TEXT NOT NULL DEFAULT '{}',
        change_summary TEXT NOT NULL DEFAULT '',
        author_side TEXT NOT NULL,
        author_user_id TEXT,
        author_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(proposal_id, version_number)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_prop_versions_prop ON maple_partnership_proposal_versions(proposal_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_negotiations (
        id TEXT PRIMARY KEY,
        invitation_id TEXT NOT NULL,
        organization_id TEXT NOT NULL,
        proposal_id TEXT NOT NULL,
        section_key TEXT,
        entry_type TEXT NOT NULL,
        sender_side TEXT NOT NULL,
        sender_user_id TEXT,
        sender_name TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        resolution_status TEXT NOT NULL DEFAULT 'open',
        resolved_by_handle TEXT,
        resolved_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_neg_inv ON maple_partnership_negotiations(invitation_id)`,
      `CREATE INDEX IF NOT EXISTS idx_mp_neg_org ON maple_partnership_negotiations(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_agreements (
        id TEXT PRIMARY KEY,
        reference_code TEXT NOT NULL UNIQUE,
        invitation_id TEXT NOT NULL,
        organization_id TEXT NOT NULL,
        proposal_id TEXT NOT NULL,
        proposal_version INTEGER NOT NULL,
        title TEXT NOT NULL,
        terms_body TEXT NOT NULL,
        signing_mode TEXT NOT NULL DEFAULT 'formal_acceptance',
        status TEXT NOT NULL DEFAULT 'draft',
        effective_date TEXT,
        renewal_date TEXT,
        termination_notice_days INTEGER NOT NULL DEFAULT 30,
        maple_approved_at TEXT,
        maple_approved_by_user_id TEXT,
        maple_approved_by_handle TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_agree_org ON maple_partnership_agreements(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_agreement_acceptances (
        id TEXT PRIMARY KEY,
        agreement_id TEXT NOT NULL,
        organization_id TEXT NOT NULL,
        party_role TEXT NOT NULL,
        accepted_by_user_id TEXT,
        signer_name TEXT NOT NULL,
        signer_title TEXT NOT NULL,
        signer_email TEXT NOT NULL,
        signature_method TEXT NOT NULL,
        agreement_version INTEGER NOT NULL,
        acknowledgement_text TEXT NOT NULL,
        ip_hash TEXT,
        accepted_at TEXT NOT NULL,
        UNIQUE(agreement_id, party_role)
      )`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_active (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL UNIQUE,
        invitation_id TEXT NOT NULL,
        agreement_id TEXT NOT NULL,
        partnership_level TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        start_date TEXT NOT NULL,
        renewal_date TEXT,
        responsible_rep_user_id TEXT,
        responsible_rep_handle TEXT,
        summary TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_deliverables (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        active_partnership_id TEXT,
        owner_side TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        due_date TEXT,
        completion_note TEXT,
        completed_at TEXT,
        completed_by_name TEXT,
        created_by_handle TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_deliv_org ON maple_partnership_deliverables(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_documents (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        invitation_id TEXT,
        active_partnership_id TEXT,
        title TEXT NOT NULL,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'shared',
        storage_provider TEXT NOT NULL,
        storage_key TEXT,
        inline_base64 TEXT,
        sha256_hex TEXT NOT NULL,
        uploaded_by_side TEXT NOT NULL,
        uploaded_by_user_id TEXT,
        uploaded_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_docs_org ON maple_partnership_documents(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_updates (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        active_partnership_id TEXT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'update',
        author_user_id TEXT,
        author_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_updates_org ON maple_partnership_updates(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_messages (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        active_partnership_id TEXT,
        sender_side TEXT NOT NULL,
        sender_user_id TEXT,
        sender_name TEXT NOT NULL,
        body TEXT NOT NULL,
        is_read_by_maple INTEGER NOT NULL DEFAULT 0,
        is_read_by_partner INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_msgs_org ON maple_partnership_messages(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_support_requests (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        active_partnership_id TEXT,
        subject TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_by_name TEXT NOT NULL,
        resolution_note TEXT,
        resolved_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_support_org ON maple_partnership_support_requests(organization_id)`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_notifications (
        id TEXT PRIMARY KEY,
        organization_id TEXT,
        recipient_side TEXT NOT NULL,
        recipient_user_id TEXT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        link_path TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_staff_permissions (
        user_id TEXT PRIMARY KEY,
        handle TEXT NOT NULL,
        permissions_json TEXT NOT NULL DEFAULT '[]',
        is_owner INTEGER NOT NULL DEFAULT 0,
        granted_by_user_id TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_settings (
        id TEXT PRIMARY KEY,
        default_expiry_days INTEGER NOT NULL DEFAULT 14,
        exclusivity_default INTEGER NOT NULL DEFAULT 0,
        brand_auth_required INTEGER NOT NULL DEFAULT 1,
        default_signing_mode TEXT NOT NULL DEFAULT 'formal_acceptance',
        portal_headline TEXT NOT NULL DEFAULT 'An invitation to explore a partnership with Maple.',
        portal_intro TEXT NOT NULL DEFAULT 'Building Better Experiences, Together.',
        brand_policy_text TEXT NOT NULL DEFAULT 'No partner receives ownership, governance, or modification rights over Maple branding, software, platform infrastructure, or intellectual property.',
        updated_by_handle TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS maple_partnership_audit_logs (
        id TEXT PRIMARY KEY,
        organization_id TEXT,
        invitation_id TEXT,
        actor_side TEXT NOT NULL,
        actor_user_id TEXT,
        actor_name TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT,
        summary TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mp_audit_org ON maple_partnership_audit_logs(organization_id)`,
      `CREATE INDEX IF NOT EXISTS idx_mp_audit_created ON maple_partnership_audit_logs(created_at)`,
    ],
  },
  {
    version: '0044',
    name: 'cosmetic_independent_distribution_and_campaigns',
    transactional: false,
    run: async (exec: SqlExecutor) => {
      await ensureTableColumns(exec, 'store_cosmetic_catalog', [
        {name: 'is_free', ddl: `is_free INTEGER NOT NULL DEFAULT 0`},
        {name: 'price_currency', ddl: `price_currency TEXT NOT NULL DEFAULT 'LEAF'`},
        {name: 'promo_price_shards', ddl: `promo_price_shards INTEGER`},
        {name: 'promo_price_usd_cents', ddl: `promo_price_usd_cents INTEGER`},
        {name: 'promo_starts_at', ddl: `promo_starts_at TEXT`},
        {name: 'promo_ends_at', ddl: `promo_ends_at TEXT`},
        {name: 'purchase_enabled', ddl: `purchase_enabled INTEGER NOT NULL DEFAULT 1`},
        {name: 'giftable', ddl: `giftable INTEGER NOT NULL DEFAULT 1`},
        {name: 'availability_mode', ddl: `availability_mode TEXT NOT NULL DEFAULT 'unlimited'`},
        {name: 'max_total_purchases', ddl: `max_total_purchases INTEGER`},
        {name: 'purchases_count', ddl: `purchases_count INTEGER NOT NULL DEFAULT 0`},
        {name: 'max_purchases_per_account', ddl: `max_purchases_per_account INTEGER NOT NULL DEFAULT 1`},
        {name: 'max_total_claims', ddl: `max_total_claims INTEGER`},
        {name: 'claims_count', ddl: `claims_count INTEGER NOT NULL DEFAULT 0`},
        {name: 'auto_close_at_limit', ddl: `auto_close_at_limit INTEGER NOT NULL DEFAULT 1`},
        {name: 'manually_disabled', ddl: `manually_disabled INTEGER NOT NULL DEFAULT 0`},
        {name: 'publish_starts_at', ddl: `publish_starts_at TEXT`},
        {name: 'publish_ends_at', ddl: `publish_ends_at TEXT`},
        {name: 'claim_starts_at', ddl: `claim_starts_at TEXT`},
        {name: 'claim_ends_at', ddl: `claim_ends_at TEXT`},
        {name: 'equippable', ddl: `equippable INTEGER NOT NULL DEFAULT 1`},
        {name: 'allow_duplicate_ownership', ddl: `allow_duplicate_ownership INTEGER NOT NULL DEFAULT 0`},
        {name: 'ownership_duration_type', ddl: `ownership_duration_type TEXT NOT NULL DEFAULT 'permanent'`},
        {name: 'ownership_duration_days', ddl: `ownership_duration_days INTEGER`},
        {name: 'retain_after_campaign_end', ddl: `retain_after_campaign_end INTEGER NOT NULL DEFAULT 1`},
        {name: 'staff_notes', ddl: `staff_notes TEXT NOT NULL DEFAULT ''`},
        // Independent distribution controls (decoupled from store listing & pricing)
        {name: 'public_claim_enabled', ddl: `public_claim_enabled INTEGER NOT NULL DEFAULT 0`},
        {name: 'claim_visibility', ddl: `claim_visibility TEXT NOT NULL DEFAULT 'public'`},
        {name: 'claim_allowed_roles_json', ddl: `claim_allowed_roles_json TEXT NOT NULL DEFAULT '[]'`},
        {name: 'claim_allowed_uuids_json', ddl: `claim_allowed_uuids_json TEXT NOT NULL DEFAULT '[]'`},
        {name: 'claim_require_verified_mc', ddl: `claim_require_verified_mc INTEGER NOT NULL DEFAULT 1`},
        {name: 'claim_require_maple_plus', ddl: `claim_require_maple_plus INTEGER NOT NULL DEFAULT 0`},
        {name: 'auto_grant_on_eligible', ddl: `auto_grant_on_eligible INTEGER NOT NULL DEFAULT 0`},
        {name: 'store_listed', ddl: `store_listed INTEGER NOT NULL DEFAULT 1`},
      ]);

      await exec.execute(
        `CREATE TABLE IF NOT EXISTS cosmetic_claim_campaigns (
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
        )`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_cosmetic_campaigns_cosmetic
         ON cosmetic_claim_campaigns(cosmetic_id, status)`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_cosmetic_campaigns_status
         ON cosmetic_claim_campaigns(status, starts_at, ends_at)`,
      );

      await exec.execute(
        `CREATE TABLE IF NOT EXISTS cosmetic_claim_logs (
          id TEXT PRIMARY KEY,
          campaign_id TEXT,
          cosmetic_id TEXT NOT NULL,
          user_id TEXT,
          minecraft_uuid TEXT,
          outcome TEXT NOT NULL,
          rejection_reason TEXT,
          entitlement_grant_id TEXT,
          created_at TEXT NOT NULL
        )`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_logs_cosmetic
         ON cosmetic_claim_logs(cosmetic_id, created_at DESC)`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_logs_campaign
         ON cosmetic_claim_logs(campaign_id, outcome)`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_cosmetic_claim_logs_user
         ON cosmetic_claim_logs(user_id, cosmetic_id)`,
      );

      await exec.execute(
        `CREATE TABLE IF NOT EXISTS cosmetic_change_history (
          id TEXT PRIMARY KEY,
          cosmetic_id TEXT,
          campaign_id TEXT,
          actor_user_id TEXT,
          actor_handle TEXT NOT NULL,
          action_type TEXT NOT NULL,
          summary TEXT NOT NULL,
          changes_json TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL
        )`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_cosmetic_change_history_cosmetic
         ON cosmetic_change_history(cosmetic_id, created_at DESC)`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_cosmetic_change_history_created
         ON cosmetic_change_history(created_at DESC)`,
      );

      // Safe backfill: cosmetics explicitly priced at 0 with no USD price and no Tebex package
      // should be marked free & publicly claimable so legacy free items never render "Unavailable".
      await exec.execute(
        `UPDATE store_cosmetic_catalog
         SET is_free = 1,
             price_currency = 'FREE',
             public_claim_enabled = 1
         WHERE is_free = 0
           AND COALESCE(price_shards, 0) = 0
           AND (price_usd_cents IS NULL OR price_usd_cents = 0)
           AND (tebex_package_id IS NULL OR tebex_package_id = '')`,
      );

      // Ensure minecraft_entitlement_grants allows 'gift' and 'free_campaign_claim' sources
      // on both PostgreSQL (Neon) and SQLite databases.
      if (exec.dialect === 'postgres') {
        if (await tableExists(exec, 'minecraft_entitlement_grants')) {
          const constraints = await exec.queryAll<{conname: string}>(
            `SELECT c.conname
             FROM pg_constraint c
             JOIN pg_class t ON c.conrelid = t.oid
             JOIN pg_namespace n ON n.oid = t.relnamespace
             WHERE n.nspname = current_schema()
               AND t.relname = 'minecraft_entitlement_grants'
               AND c.contype = 'c'
               AND pg_get_constraintdef(c.oid) LIKE '%source%'`,
          );
          for (const row of constraints) {
            const safeName = row.conname.replace(/"/g, '""');
            await exec.execute(
              `ALTER TABLE "minecraft_entitlement_grants" DROP CONSTRAINT IF EXISTS "${safeName}"`,
            );
          }
          await exec.execute(
            `ALTER TABLE "minecraft_entitlement_grants"
             ADD CONSTRAINT "minecraft_entitlement_grants_source_check"
             CHECK (source IN ('tebex', 'admin_grant', 'shards_purchase', 'gift', 'migration', 'partner_plugin', 'free_campaign_claim'))`,
          );
        }
      } else {
        const grantsSchema = await exec.queryOne<{sql: string}>(
          `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'minecraft_entitlement_grants'`,
        );
        if (grantsSchema?.sql && !grantsSchema.sql.includes("'free_campaign_claim'")) {
          const existingCols = await getExistingColumnSet(exec, 'minecraft_entitlement_grants');
          const allCols = [
            'id', 'minecraft_uuid', 'entitlement_type', 'item_key', 'source', 'status',
            'tebex_transaction_id', 'tebex_package_id', 'payment_record_id', 'granted_by_user_id',
            'granted_at', 'expires_at', 'revoked_at', 'revoked_by_user_id', 'revoked_reason',
            'metadata_json', 'created_at', 'updated_at',
          ];
          const copyCols = allCols.filter((c) => existingCols.has(c));
          await exec.execute(`DROP TABLE IF EXISTS minecraft_entitlement_grants_v0044`);
          await exec.execute(
            `CREATE TABLE minecraft_entitlement_grants_v0044 (
              id TEXT PRIMARY KEY,
              minecraft_uuid TEXT NOT NULL,
              entitlement_type TEXT NOT NULL CHECK (entitlement_type IN ('maple_plus', 'cosmetic', 'cosmetic_bundle', 'badge', 'beta_access', 'creator_perk', 'partner_perk')),
              item_key TEXT NOT NULL,
              source TEXT NOT NULL CHECK (source IN ('tebex', 'admin_grant', 'shards_purchase', 'gift', 'migration', 'partner_plugin', 'free_campaign_claim')),
              status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
              tebex_transaction_id TEXT,
              tebex_package_id TEXT,
              payment_record_id TEXT,
              granted_by_user_id TEXT,
              granted_at TEXT NOT NULL,
              expires_at TEXT,
              revoked_at TEXT,
              revoked_by_user_id TEXT,
              revoked_reason TEXT,
              metadata_json TEXT NOT NULL DEFAULT '{}',
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            )`,
          );
          if (copyCols.length > 0) {
            const colList = copyCols.join(', ');
            await exec.execute(
              `INSERT INTO minecraft_entitlement_grants_v0044 (${colList}) SELECT ${colList} FROM minecraft_entitlement_grants`,
            );
          }
          await exec.execute(`DROP TABLE minecraft_entitlement_grants`);
          await exec.execute(`ALTER TABLE minecraft_entitlement_grants_v0044 RENAME TO minecraft_entitlement_grants`);
          await exec.execute(
            `CREATE INDEX IF NOT EXISTS idx_mc_grants_uuid_type ON minecraft_entitlement_grants(minecraft_uuid, entitlement_type, status)`,
          );
          await exec.execute(
            `CREATE INDEX IF NOT EXISTS idx_mc_grants_tx ON minecraft_entitlement_grants(tebex_transaction_id)`,
          );
        }
      }
    },
  },
  {
    version: '0045',
    name: 'user_social_links',
    transactional: true,
    async run(exec) {
      await exec.execute(
        `CREATE TABLE IF NOT EXISTS user_social_links (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          platform TEXT NOT NULL,
          handle TEXT NOT NULL,
          profile_url TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, platform)
        )`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_user_social_links_user ON user_social_links(user_id)`,
      );
    },
  },
  {
    version: '0046',
    name: 'short_maple_id_blacklist_and_ecosystem_flags',
    transactional: false,
    async run(exec) {
      await ensureTableColumns(exec, 'maple_users', [
        {name: 'maple_short_id', ddl: `maple_short_id TEXT`},
      ]);
      await exec.execute(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_maple_users_short_id ON maple_users(maple_short_id)`,
      );

      // Backfill short M-XXXXXX Maple IDs for all existing users without changing relational IDs.
      const existingIds = await exec.queryAll<{id: string; maple_short_id: string | null}>(
        `SELECT id, maple_short_id FROM maple_users`,
      );
      const usedShortIds = new Set<string>();
      for (const row of existingIds) {
        if (row.maple_short_id && row.maple_short_id.trim()) {
          usedShortIds.add(row.maple_short_id.trim().toUpperCase());
        }
      }
      for (const row of existingIds) {
        if (row.maple_short_id && row.maple_short_id.trim()) continue;
        let candidate = '';
        for (let attempt = 0; attempt < 32; attempt += 1) {
          const next = deriveFallbackMapleShortId(row.id, attempt);
          if (!usedShortIds.has(next)) {
            candidate = next;
            break;
          }
        }
        if (candidate) {
          usedShortIds.add(candidate);
          await exec.execute(
            `UPDATE maple_users SET maple_short_id = $1 WHERE id = $2`,
            [candidate, row.id],
          );
        }
      }

      // Daily rewards blacklist table.
      await exec.execute(
        `CREATE TABLE IF NOT EXISTS daily_reward_blacklist (
          user_id TEXT PRIMARY KEY,
          reason TEXT NOT NULL DEFAULT '',
          created_by_user_id TEXT,
          created_by_handle TEXT,
          created_at TEXT NOT NULL
        )`,
      );

      // Seed default-enabled ecosystem feature controls in platform_feature_flags.
      const nowIso = new Date().toISOString();
      for (const seed of ECOSYSTEM_FEATURE_SEEDS) {
        await exec.execute(
          `INSERT INTO platform_feature_flags (
             key, label, description, button_label, target_path, kind, sort_order,
             is_beta, is_enabled, is_system, updated_by_user_id, updated_by_handle,
             created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, 'feature', $6, 0, 1, 1, NULL, 'system', $7, $7)
           ON CONFLICT (key) DO NOTHING`,
          [
            seed.key,
            seed.label,
            seed.description,
            seed.buttonLabel,
            seed.targetPath,
            seed.sortOrder,
            nowIso,
          ],
        );
      }
    },
  },
  {
    version: '0047',
    name: 'site_homepage_config_and_assets',
    transactional: true,
    async run(exec) {
      await exec.execute(
        `CREATE TABLE IF NOT EXISTS site_homepage_config (
          id TEXT PRIMARY KEY,
          config_json TEXT NOT NULL,
          updated_by_user_id TEXT,
          updated_by_handle TEXT,
          updated_at TEXT NOT NULL
        )`,
      );
      await exec.execute(
        `CREATE TABLE IF NOT EXISTS site_homepage_assets (
          slot TEXT PRIMARY KEY,
          mime_type TEXT NOT NULL,
          data_base64 TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          updated_by_handle TEXT,
          updated_at TEXT NOT NULL
        )`,
      );
    },
  },
  {
    version: '0048',
    name: 'server_banners',
    transactional: true,
    async run(exec) {
      await exec.execute(
        `CREATE TABLE IF NOT EXISTS server_banners (
          id TEXT PRIMARY KEY,
          address TEXT NOT NULL UNIQUE,
          label TEXT NOT NULL DEFAULT '',
          mime_type TEXT NOT NULL,
          data_base64 TEXT NOT NULL,
          content_hash TEXT NOT NULL,
          width INTEGER NOT NULL,
          height INTEGER NOT NULL,
          size_bytes INTEGER NOT NULL,
          updated_by_handle TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`,
      );
    },
  },
  {
    version: '0049',
    name: 'client_presence',
    transactional: true,
    async run(exec) {
      await exec.execute(
        `CREATE TABLE IF NOT EXISTS maple_client_presence (
          minecraft_uuid TEXT NOT NULL,
          session_id TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          PRIMARY KEY (minecraft_uuid, session_id)
        )`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_client_presence_expires ON maple_client_presence(expires_at)`,
      );
    },
  },
  {
    version: '0050',
    name: 'play_sessions',
    transactional: true,
    async run(exec) {
      await exec.execute(
        `CREATE TABLE IF NOT EXISTS maple_play_sessions (
          minecraft_uuid TEXT NOT NULL,
          session_id TEXT NOT NULL,
          minecraft_version TEXT NOT NULL,
          loader TEXT NOT NULL,
          started_at TEXT NOT NULL,
          played_until TEXT NOT NULL,
          played_seconds INTEGER NOT NULL,
          counted_seconds INTEGER NOT NULL DEFAULT 0,
          ended INTEGER NOT NULL DEFAULT 0,
          server_address TEXT,
          reported_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (minecraft_uuid, session_id)
        )`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_play_sessions_player ON maple_play_sessions(minecraft_uuid, started_at)`,
      );
    },
  },
  {
    version: '0051',
    name: 'support_kb_visuals',
    transactional: false,
    async run(exec) {
      if (await tableExists(exec, 'support_kb_categories')) {
        await ensureTableColumns(exec, 'support_kb_categories', [
          {name: 'image_url', ddl: `image_url TEXT`},
        ]);
      }
      if (await tableExists(exec, 'support_kb_articles')) {
        await ensureTableColumns(exec, 'support_kb_articles', [
          {name: 'icon_name', ddl: `icon_name TEXT`},
          {name: 'image_url', ddl: `image_url TEXT`},
        ]);
      }
    },
  },
  {
    version: '0052',
    name: 'maple_moderation_platform',
    transactional: false,
    async run(exec) {
      await ensureMapleModerationSchema(exec);
    },
  },
  {
    version: '0053',
    name: 'discord_report_punishment_link',
    transactional: false,
    async run(exec) {
      await ensureDiscordReportPunishmentLinkSchema(exec);
    },
  },
  {
    version: '0054',
    name: 'oauth_state_nonce',
    transactional: false,
    async run(exec) {
      await ensureOAuthStateNonceSchema(exec);
    },
  },
  {
    version: '0055',
    name: 'support_category_require_auth',
    transactional: false,
    async run(exec) {
      await ensureSupportCategoryRequireAuthSchema(exec);
    },
  },
  {
    version: '0056',
    name: 'versioned_cosmetic_runtime_packages',
    transactional: true,
    async run(exec) {
      await ensureVersionedCosmeticRuntimePackagesSchema(exec);
    },
  },
  {
    version: '0057',
    name: 'cosmetic_r2_object_lifecycle_and_cache_state',
    transactional: true,
    async run(exec) {
      await ensureCosmeticR2LifecycleSchema(exec);
    },
  },
  {
    version: '0058',
    name: 'cosmetic_ownership_expiry',
    transactional: true,
    async run(exec) {
      await ensureCosmeticOwnershipExpirySchema(exec);
    },
  },
  {
    version: '0059',
    name: 'reconcile_support_and_cosmetic_migration_history',
    transactional: true,
    repeatable: true,
    async run(exec) {
      await reconcileSupportAndCosmeticMigrationHistory(exec);
    },
  },
  {
    version: '0060',
    name: 'cosmetic_runtime_package_drafts_and_history',
    transactional: true,
    repeatable: true,
    statements: () => [
      `CREATE TABLE IF NOT EXISTS store_cosmetic_runtime_package_drafts (
        cosmetic_id TEXT PRIMARY KEY REFERENCES store_cosmetic_catalog(id) ON DELETE CASCADE,
        source_asset_id TEXT NOT NULL,
        draft_json TEXT NOT NULL,
        updated_by_user_id TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS store_cosmetic_runtime_package_events (
        id TEXT PRIMARY KEY,
        cosmetic_id TEXT NOT NULL,
        event_type TEXT NOT NULL CHECK (event_type IN ('published', 'rollback')),
        package_version TEXT NOT NULL,
        previous_package_version TEXT,
        actor_user_id TEXT,
        created_at TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}'
      )`,
      `INSERT INTO store_cosmetic_runtime_package_events
       (id, cosmetic_id, event_type, package_version, previous_package_version, actor_user_id, created_at, details_json)
       SELECT 'published:' || p.cosmetic_id || ':' || p.package_version,
              p.cosmetic_id, 'published', p.package_version, NULL, p.created_by_user_id, p.created_at, '{}'
       FROM store_cosmetic_runtime_packages p
       WHERE NOT EXISTS (
         SELECT 1 FROM store_cosmetic_runtime_package_events e
         WHERE e.cosmetic_id = p.cosmetic_id AND e.event_type = 'published' AND e.package_version = p.package_version
       )`,
      `CREATE INDEX IF NOT EXISTS idx_cosmetic_runtime_package_events_created
       ON store_cosmetic_runtime_package_events(cosmetic_id, created_at DESC)`,
    ],
  },
);

const SUPPORT_STAFF_EXTRA_COLUMNS = [
  {name: 'avatar_icon_id', ddl: `avatar_icon_id TEXT`},
  {name: 'avatar_icon_url', ddl: `avatar_icon_url TEXT`},
  {name: 'display_name', ddl: `display_name TEXT`},
];

const SUPPORT_CUSTOM_FIELDS_EXTRA_COLUMNS = [
  {name: 'validation_json', ddl: `validation_json TEXT NOT NULL DEFAULT '{}'`},
];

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
  options: {fatal?: boolean} = {},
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
            options,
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
            options,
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
        options,
      );
    }
  }
}

async function getExistingColumnSet(exec: SqlExecutor, tableName: string): Promise<Set<string>> {
  if (exec.dialect === 'postgres') {
    try {
      const rows = await exec.queryAll<{column_name: string}>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = $1`,
        [tableName],
      );
      return new Set(rows.map((r) => r.column_name));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('information_schema')) {
        throw err;
      }
    }
  }
  const cols = await exec.queryAll<{name: string}>(`PRAGMA table_info(${tableName})`);
  return new Set(cols.map((c) => c.name));
}

async function run0010MapleSupportPlatform(exec: SqlExecutor): Promise<void> {
  const createStatements = SUPPORT_0010_STATEMENTS.filter((sql) =>
    sql.trimStart().startsWith('CREATE TABLE'),
  );
  for (const sql of createStatements) {
    await exec.execute(sql);
  }

  await ensureTableColumns(exec, 'support_tickets', SUPPORT_TICKETS_EXTRA_COLUMNS);
  await ensureTableColumns(exec, 'support_settings', [
    {name: 'setting_key', ddl: `setting_key TEXT`},
    {name: 'value_json', ddl: `value_json TEXT NOT NULL DEFAULT '{}'`},
    {name: 'updated_by_user_id', ddl: `updated_by_user_id TEXT`},
    {name: 'updated_at', ddl: `updated_at TEXT NOT NULL DEFAULT ''`},
  ]);
  await ensureTableColumns(exec, 'support_ticket_messages', [
    {name: 'author_name', ddl: `author_name TEXT NOT NULL DEFAULT 'Support'`},
    {name: 'author_handle', ddl: `author_handle TEXT`},
    {name: 'visibility', ddl: `visibility TEXT NOT NULL DEFAULT 'public'`},
    {name: 'formatting', ddl: `formatting TEXT NOT NULL DEFAULT 'plain'`},
    {name: 'attachments_json', ddl: `attachments_json TEXT NOT NULL DEFAULT '[]'`},
    {name: 'is_automated', ddl: `is_automated INTEGER NOT NULL DEFAULT 0`},
    {name: 'updated_at', ddl: `updated_at TEXT NOT NULL DEFAULT ''`},
  ]);

  const msgCols = await getExistingColumnSet(exec, 'support_ticket_messages');
  if (msgCols.has('author_handle')) {
    await exec.execute(
      `UPDATE support_ticket_messages
       SET author_name = CASE WHEN author_name = '' OR author_name = 'Support' THEN COALESCE(NULLIF(author_handle, ''), 'Support') ELSE author_name END,
           updated_at = CASE WHEN updated_at = '' THEN COALESCE(created_at, '') ELSE updated_at END`,
    );
  }
  if (msgCols.has('is_internal_note')) {
    await exec.execute(
      `UPDATE support_ticket_messages
       SET visibility = CASE WHEN is_internal_note = 1 THEN 'internal' ELSE 'public' END`,
    );
  }

  await exec.execute(`UPDATE support_tickets SET ticket_code = id WHERE ticket_code IS NULL`);
  await exec.execute(
    `UPDATE support_tickets
     SET workflow_status = CASE status
       WHEN 'open' THEN 'new'
       WHEN 'in_progress' THEN 'pending'
       WHEN 'resolved' THEN 'solved'
       WHEN 'closed' THEN 'closed'
       ELSE 'new'
     END`,
  );

  const indexStatements = SUPPORT_0010_STATEMENTS.filter(
    (sql) =>
      sql.trimStart().startsWith('CREATE INDEX') ||
      sql.trimStart().startsWith('CREATE UNIQUE INDEX'),
  );
  for (const sql of indexStatements) {
    await exec.execute(sql);
  }
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_support_settings_setting_key ON support_settings(setting_key)`,
  );
}

interface PgColumnMeta {
  [key: string]: unknown;
  column_name: string;
  is_nullable: string;
  column_default: string | null;
  data_type: string;
}

const RECONCILE_TABLE_REQUIRED_COLUMNS: Record<
  string,
  {primaryKeys: Set<string>; columns: {name: string; ddl: string}[]}
> = {
  support_settings: {
    primaryKeys: new Set(['setting_key']),
    columns: [
      {name: 'setting_key', ddl: `TEXT`},
      {name: 'value_json', ddl: `TEXT NOT NULL DEFAULT '{}'`},
      {name: 'updated_by_user_id', ddl: `TEXT`},
      {name: 'updated_at', ddl: `TEXT NOT NULL DEFAULT ''`},
    ],
  },
  support_automation_rules: {
    primaryKeys: new Set(['id']),
    columns: [
      {name: 'id', ddl: `TEXT`},
      {name: 'name', ddl: `TEXT NOT NULL DEFAULT ''`},
      {name: 'description', ddl: `TEXT NOT NULL DEFAULT ''`},
      {name: 'trigger_event', ddl: `TEXT NOT NULL DEFAULT 'ticket_created'`},
      {name: 'conditions_json', ddl: `TEXT NOT NULL DEFAULT '[]'`},
      {name: 'actions_json', ddl: `TEXT NOT NULL DEFAULT '[]'`},
      {name: 'priority_order', ddl: `INTEGER NOT NULL DEFAULT 10`},
      {name: 'run_once_per_ticket', ddl: `INTEGER NOT NULL DEFAULT 1`},
      {name: 'is_enabled', ddl: `INTEGER NOT NULL DEFAULT 1`},
      {name: 'last_run_at', ddl: `TEXT`},
      {name: 'run_count', ddl: `INTEGER NOT NULL DEFAULT 0`},
      {name: 'created_by_user_id', ddl: `TEXT`},
      {name: 'created_at', ddl: `TEXT NOT NULL DEFAULT ''`},
      {name: 'updated_at', ddl: `TEXT NOT NULL DEFAULT ''`},
    ],
  },
  support_ticket_messages: {
    primaryKeys: new Set(['id']),
    columns: [
      {name: 'author_name', ddl: `TEXT NOT NULL DEFAULT 'Support'`},
      {name: 'author_handle', ddl: `TEXT`},
      {name: 'visibility', ddl: `TEXT NOT NULL DEFAULT 'public'`},
      {name: 'formatting', ddl: `TEXT NOT NULL DEFAULT 'plain'`},
      {name: 'attachments_json', ddl: `TEXT NOT NULL DEFAULT '[]'`},
      {name: 'is_automated', ddl: `INTEGER NOT NULL DEFAULT 0`},
      {name: 'updated_at', ddl: `TEXT NOT NULL DEFAULT ''`},
    ],
  },
  support_cron_locks: {
    primaryKeys: new Set(['lock_name']),
    columns: [
      {name: 'lock_name', ddl: `TEXT`},
      {name: 'owner_token', ddl: `TEXT NOT NULL DEFAULT ''`},
      {name: 'locked_until', ddl: `TEXT NOT NULL DEFAULT ''`},
      {name: 'acquired_at', ddl: `TEXT NOT NULL DEFAULT ''`},
    ],
  },
  support_cron_runs: {
    primaryKeys: new Set(['id']),
    columns: [
      {name: 'id', ddl: `TEXT`},
      {name: 'trigger_source', ddl: `TEXT NOT NULL DEFAULT 'cron_http'`},
      {name: 'status', ddl: `TEXT NOT NULL DEFAULT 'running'`},
      {name: 'started_at', ddl: `TEXT NOT NULL DEFAULT ''`},
      {name: 'finished_at', ddl: `TEXT`},
      {name: 'duration_ms', ddl: `INTEGER`},
      {name: 'summary_json', ddl: `TEXT NOT NULL DEFAULT '{}'`},
      {name: 'errors_json', ddl: `TEXT NOT NULL DEFAULT '[]'`},
    ],
  },
  support_audit_logs: {
    primaryKeys: new Set(['id']),
    columns: [
      {name: 'details_json', ddl: `TEXT NOT NULL DEFAULT '{}'`},
      {name: 'ip_address', ddl: `TEXT`},
    ],
  },
  support_tickets: {
    primaryKeys: new Set(['id']),
    columns: SUPPORT_TICKETS_EXTRA_COLUMNS.map((c) => ({
      name: c.name,
      ddl: c.ddl.slice(c.name.length + 1),
    })),
  },
  support_custom_fields: {
    primaryKeys: new Set(['id']),
    columns: SUPPORT_CUSTOM_FIELDS_EXTRA_COLUMNS.map((c) => ({
      name: c.name,
      ddl: c.ddl.slice(c.name.length + 1),
    })),
  },
};

function defaultSqlLiteralForPgColumn(colName: string, dataType: string): string {
  const lowerType = dataType.toLowerCase();
  if (lowerType.includes('int') || lowerType === 'numeric' || lowerType === 'bigint' || lowerType === 'smallint') {
    return '0';
  }
  if (lowerType === 'boolean') {
    return 'false';
  }
  if (colName.endsWith('_json')) {
    return `'{}'`;
  }
  return `''`;
}

async function tableExists(exec: SqlExecutor, name: string): Promise<boolean> {
  if (exec.dialect === 'postgres') {
    try {
      const r = await exec.queryOne<{ok: number}>(
        `SELECT 1 AS ok FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1`,
        [name],
      );
      return Boolean(r);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('information_schema')) throw err;
    }
  }
  const r = await exec.queryOne<{name: string}>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = $1`,
    [name],
  );
  return Boolean(r);
}

async function tableExistsOrMockedPostgresColumns(exec: SqlExecutor, name: string): Promise<boolean> {
  if (await tableExists(exec, name)) return true;
  if (exec.dialect === 'postgres') {
    try {
      const col = await exec.queryOne<{column_name: string}>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = $1
         LIMIT 1`,
        [name],
      );
      return Boolean(col);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('information_schema')) throw err;
    }
  }
  return false;
}

async function resetLegacyFakeKbCounts(exec: SqlExecutor): Promise<void> {
  if (
    (await tableExists(exec, 'support_kb_articles')) &&
    (await tableExists(exec, 'support_kb_votes'))
  ) {
    await exec.execute(
      `UPDATE support_kb_articles
       SET views_count = 0,
           helpful_yes = 0,
           helpful_no = 0,
           is_popular = 0
       WHERE id IN (
         'kba_link_minecraft',
         'kba_fps_tuning',
         'kba_crash_logs',
         'kba_store_tebex',
         'kba_discord_sync',
         'kba_launcher_install'
       )
       AND NOT EXISTS (
         SELECT 1 FROM support_kb_votes v WHERE v.article_id = support_kb_articles.id
       )`,
    );
  }
}

async function reconcileSupportPlatformSchema(exec: SqlExecutor): Promise<void> {
  if (exec.dialect !== 'postgres') {
    await ensureTableColumns(exec, 'support_tickets', SUPPORT_TICKETS_EXTRA_COLUMNS);
    await ensureTableColumns(exec, 'support_custom_fields', SUPPORT_CUSTOM_FIELDS_EXTRA_COLUMNS);
    await ensureTableColumns(exec, 'support_staff_members', SUPPORT_STAFF_EXTRA_COLUMNS);
    await resetLegacyFakeKbCounts(exec);
    return;
  }

  let hasInformationSchema = true;
  for (const [tableName, spec] of Object.entries(RECONCILE_TABLE_REQUIRED_COLUMNS)) {
    let existingCols: PgColumnMeta[];
    try {
      existingCols = await exec.queryAll<PgColumnMeta>(
        `SELECT column_name, is_nullable, column_default, data_type
         FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = $1`,
        [tableName],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('information_schema')) {
        hasInformationSchema = false;
        break;
      }
      throw err;
    }

    const colMap = new Map(existingCols.map((c) => [c.column_name, c]));

    // 1. Add missing current columns safely
    for (const reqCol of spec.columns) {
      if (!colMap.has(reqCol.name)) {
        await exec.execute(`ALTER TABLE ${tableName} ADD COLUMN IF NOT EXISTS ${reqCol.name} ${reqCol.ddl}`);
      }
    }

    // 2. Relax legacy NOT NULL columns lacking DEFAULTs (without dropping legacy data)
    for (const col of existingCols) {
      if (spec.primaryKeys.has(col.column_name)) continue;
      if (col.is_nullable === 'NO' && col.column_default === null) {
        const defVal = defaultSqlLiteralForPgColumn(col.column_name, col.data_type);
        await exec.execute(
          `ALTER TABLE ${tableName} ALTER COLUMN ${col.column_name} SET DEFAULT ${defVal}, ALTER COLUMN ${col.column_name} DROP NOT NULL`,
        );
      }
    }

    // 3. Backfill support_audit_logs.details_json from legacy metadata_json when present
    if (tableName === 'support_audit_logs' && colMap.has('metadata_json')) {
      await exec.execute(
        `UPDATE support_audit_logs
         SET details_json = COALESCE(NULLIF(details_json, ''), metadata_json, '{}')
         WHERE details_json IS NULL OR details_json = '' OR details_json = '{}'`,
      );
    }
  }

  if (!hasInformationSchema) {
    await ensureTableColumns(exec, 'support_tickets', SUPPORT_TICKETS_EXTRA_COLUMNS);
    await ensureTableColumns(exec, 'support_custom_fields', SUPPORT_CUSTOM_FIELDS_EXTRA_COLUMNS);
    await ensureTableColumns(exec, 'support_staff_members', SUPPORT_STAFF_EXTRA_COLUMNS);
    return;
  }

  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_support_settings_setting_key ON support_settings(setting_key)`,
  );

  // 4. Reconcile support_ticket_messages.author_type CHECK constraint (preserve unrelated CHECK constraints)
  const msgChecks = await exec.queryAll<{conname: string; def: string}>(
    `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
     FROM pg_constraint c
     JOIN pg_class rel ON rel.oid = c.conrelid
     JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
     WHERE nsp.nspname = current_schema() AND rel.relname = 'support_ticket_messages' AND c.contype = 'c'`,
  );
  const authorTypeChecks = msgChecks.filter((c) => c.def.includes('author_type'));
  const hasCompatibleAuthorCheck =
    authorTypeChecks.length > 0 &&
    authorTypeChecks.every(
      (c) =>
        c.def.includes("'agent'") &&
        c.def.includes("'customer'") &&
        c.def.includes("'staff'") &&
        c.def.includes("'system'"),
    );
  if (authorTypeChecks.length > 0 && !hasCompatibleAuthorCheck) {
    for (const c of authorTypeChecks) {
      const safeName = c.conname.replace(/"/g, '');
      await exec.execute(
        `ALTER TABLE support_ticket_messages DROP CONSTRAINT IF EXISTS "${safeName}"`,
      );
    }
    await exec.execute(
      `ALTER TABLE support_ticket_messages ADD CONSTRAINT chk_support_ticket_messages_author_type CHECK (author_type IN ('customer', 'agent', 'staff', 'system'))`,
    );
  }

  // 5. Reconcile support_cron_runs.status CHECK constraint
  const cronChecks = await exec.queryAll<{conname: string; def: string}>(
    `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
     FROM pg_constraint c
     JOIN pg_class rel ON rel.oid = c.conrelid
     JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
     WHERE nsp.nspname = current_schema() AND rel.relname = 'support_cron_runs' AND c.contype = 'c'`,
  );
  const statusChecks = cronChecks.filter((c) => c.def.includes('status'));
  const hasCompatibleCronCheck =
    statusChecks.length > 0 &&
    statusChecks.every(
      (c) =>
        c.def.includes("'running'") &&
        c.def.includes("'completed'") &&
        c.def.includes("'partial_failure'") &&
        c.def.includes("'skipped_concurrent'") &&
        c.def.includes("'failed'"),
    );
  if (statusChecks.length > 0 && !hasCompatibleCronCheck) {
    for (const c of statusChecks) {
      const safeName = c.conname.replace(/"/g, '');
      await exec.execute(
        `ALTER TABLE support_cron_runs DROP CONSTRAINT IF EXISTS "${safeName}"`,
      );
    }
    await exec.execute(
      `ALTER TABLE support_cron_runs ADD CONSTRAINT chk_support_cron_runs_status CHECK (status IN ('running', 'completed', 'partial_failure', 'skipped_concurrent', 'failed'))`,
    );
  }

  await resetLegacyFakeKbCounts(exec);
}

async function ensureSequentialTicketNumbers(
  exec: SqlExecutor,
  options: {convertLegacy?: boolean; forceResyncSeq?: boolean} = {},
): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS support_ticket_seq (
      seq_key TEXT PRIMARY KEY,
      next_num INTEGER NOT NULL DEFAULT 1
    )`,
  );
  await exec.execute(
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

export const SEEDED_AGENT_PFP_ICONS = [
  {
    id: 'icon_maple_mascot',
    name: 'Maple Panda',
    imageUrl: '/assets/aistudio/5dfc1b01-fa79-45a1-9219-bc7eac3a89e1_efa849ab.png',
  },
  {
    id: 'icon_duck_chat',
    name: 'Support Duckling',
    imageUrl: '/assets/aistudio/888b6a11-6b85-4754-86cc-55e93ebc060a_39e1bc21.png',
  },
  {
    id: 'icon_cloud_bunny',
    name: 'Cloud Bunny',
    imageUrl: '/assets/aistudio/5044cc6f-b487-483e-b26b-488e40699e0e_bb447a3a.png',
  },
  {
    id: 'icon_waterfall_dino',
    name: 'Moss Dino',
    imageUrl: '/assets/aistudio/623c1b4a-00ee-4b3d-b9a8-a9e559c46d5f_884a0884.png',
  },
  {
    id: 'icon_snow_penguin',
    name: 'Frost Penguin',
    imageUrl: '/assets/aistudio/fa34e2dc-6a1d-4328-b2a9-e7308b301b05_b90e98fd.png',
  },
  {
    id: 'icon_lantern_bear',
    name: 'Lantern Bear',
    imageUrl: '/assets/aistudio/544ce2c4-4e7d-4abf-9e07-f7713d0e1ac6_e87978d2.png',
  },
] as const;

export const SEEDED_PUNISHMENT_REASONS: {
  id: string;
  platform: 'discord' | 'account' | 'support';
  label: string;
  description: string;
  sortOrder: number;
  escalationSteps: {
    offenseNumber: number;
    punishmentType:
      | 'warning'
      | 'mute'
      | 'temp_ban'
      | 'perm_ban'
      | 'block'
      | 'temp_block'
      | 'blacklist';
    durationMinutes: number | null;
    label: string;
  }[];
}[] = [
  {
    id: 'pr_discord_swearing',
    platform: 'discord',
    label: 'Swearing / Profanity',
    description: 'Inappropriate language or excessive swearing in Discord channels.',
    sortOrder: 5,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Official Warning'},
      {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 30, label: '30-Minute Discord Timeout'},
      {offenseNumber: 3, punishmentType: 'mute', durationMinutes: 120, label: '2-Hour Discord Timeout'},
      {offenseNumber: 4, punishmentType: 'mute', durationMinutes: 1440, label: '24-Hour Discord Timeout'},
      {offenseNumber: 5, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Discord Ban'},
    ],
  },
  {
    id: 'pr_discord_spam',
    platform: 'discord',
    label: 'Spam / Flooding',
    description: 'Excessive pings, copypasta flooding, or repetitive off-topic messages.',
    sortOrder: 10,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Official Warning'},
      {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 60, label: '1-Hour Discord Timeout'},
      {offenseNumber: 3, punishmentType: 'mute', durationMinutes: 1440, label: '24-Hour Discord Timeout'},
      {offenseNumber: 4, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Discord Ban'},
      {offenseNumber: 5, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Discord Ban'},
    ],
  },
  {
    id: 'pr_discord_harassment',
    platform: 'discord',
    label: 'Harassment / Hate Speech',
    description: 'Targeted abuse, slurs, or severe disrespect toward community members or staff.',
    sortOrder: 20,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'mute', durationMinutes: 1440, label: '24-Hour Timeout'},
      {offenseNumber: 2, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Discord Ban'},
      {offenseNumber: 3, punishmentType: 'temp_ban', durationMinutes: 43200, label: '30-Day Discord Ban'},
      {offenseNumber: 4, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Ban'},
    ],
  },
  {
    id: 'pr_discord_scam',
    platform: 'discord',
    label: 'Phishing / Scam Links',
    description: 'Sharing malicious links, fake Nitro offers, or account-stealing lures.',
    sortOrder: 30,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'temp_ban', durationMinutes: 43200, label: '30-Day Discord Ban'},
      {offenseNumber: 2, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Discord Ban'},
    ],
  },
  {
    id: 'pr_account_cheating',
    platform: 'account',
    label: 'Unfair Advantage / Cheating',
    description: 'Modified combat packets, unauthorized macros, or third-party injection tools on Maple.',
    sortOrder: 10,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'temp_block', durationMinutes: 10080, label: '7-Day Maple Account Block'},
      {offenseNumber: 2, punishmentType: 'temp_block', durationMinutes: 43200, label: '30-Day Maple Account Block'},
      {offenseNumber: 3, punishmentType: 'temp_block', durationMinutes: 129600, label: '90-Day Maple Account Block'},
      {offenseNumber: 4, punishmentType: 'block', durationMinutes: null, label: 'Permanent Maple Account Block'},
    ],
  },
  {
    id: 'pr_account_exploit',
    platform: 'account',
    label: 'Cosmetic / Store Exploit',
    description: 'Abusing entitlement bugs, skin spoofing, or duplicating shard/cosmetic state.',
    sortOrder: 20,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'temp_block', durationMinutes: 10080, label: '7-Day Maple Account Block'},
      {offenseNumber: 2, punishmentType: 'temp_block', durationMinutes: 43200, label: '30-Day Maple Account Block'},
      {offenseNumber: 3, punishmentType: 'block', durationMinutes: null, label: 'Permanent Maple Account Block'},
    ],
  },
  {
    id: 'pr_account_conduct',
    platform: 'account',
    label: 'Account Misconduct / Toxicity',
    description: 'Abusive language, inappropriate profile content, or disruptive behavior on Maple Account.',
    sortOrder: 30,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Maple Account Warning'},
      {offenseNumber: 2, punishmentType: 'temp_block', durationMinutes: 1440, label: '24-Hour Maple Account Block'},
      {offenseNumber: 3, punishmentType: 'temp_block', durationMinutes: 10080, label: '7-Day Maple Account Block'},
      {offenseNumber: 4, punishmentType: 'block', durationMinutes: null, label: 'Permanent Maple Account Block'},
    ],
  },
  {
    id: 'pr_account_impersonation',
    platform: 'account',
    label: 'Impersonation / Fake Profile',
    description: 'Impersonating Maple Staff, creators, or misleading Maple handles.',
    sortOrder: 40,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Maple Account Warning'},
      {offenseNumber: 2, punishmentType: 'temp_block', durationMinutes: 10080, label: '7-Day Maple Account Block'},
      {offenseNumber: 3, punishmentType: 'temp_block', durationMinutes: 43200, label: '30-Day Maple Account Block'},
      {offenseNumber: 4, punishmentType: 'block', durationMinutes: null, label: 'Permanent Maple Account Block'},
    ],
  },
  {
    id: 'pr_account_chargeback',
    platform: 'account',
    label: 'Chargeback / Payment Fraud',
    description: 'Unauthorized payment reversals or fraudulent Tebex disputes.',
    sortOrder: 50,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'temp_block', durationMinutes: 43200, label: '30-Day Maple Account Block'},
      {offenseNumber: 2, punishmentType: 'block', durationMinutes: null, label: 'Permanent Maple Account Block'},
    ],
  },
  {
    id: 'pr_account_abuse',
    platform: 'account',
    label: 'Platform / API Abuse',
    description: 'Automated scraping, credential stuffing, or abusing Maple Website/Client endpoints.',
    sortOrder: 60,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'temp_block', durationMinutes: 1440, label: '24-Hour Maple Account Block'},
      {offenseNumber: 2, punishmentType: 'temp_block', durationMinutes: 10080, label: '7-Day Maple Account Block'},
      {offenseNumber: 3, punishmentType: 'temp_block', durationMinutes: 43200, label: '30-Day Maple Account Block'},
      {offenseNumber: 4, punishmentType: 'block', durationMinutes: null, label: 'Permanent Maple Account Block'},
    ],
  },
  {
    id: 'pr_support_ticket_spam',
    platform: 'support',
    label: 'Ticket Spam / Flooding',
    description: 'Submitting duplicate or junk support requests repeatedly after staff notice.',
    sortOrder: 10,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'blacklist', durationMinutes: 1440, label: '24-Hour Support Blacklist'},
      {offenseNumber: 2, punishmentType: 'blacklist', durationMinutes: 10080, label: '7-Day Support Blacklist'},
      {offenseNumber: 3, punishmentType: 'blacklist', durationMinutes: 43200, label: '30-Day Support Blacklist'},
      {offenseNumber: 4, punishmentType: 'blacklist', durationMinutes: 129600, label: '90-Day Support Blacklist'},
    ],
  },
  {
    id: 'pr_support_staff_abuse',
    platform: 'support',
    label: 'Staff Harassment in Tickets',
    description: 'Threats, slurs, or abusive behavior directed at Maple Support agents.',
    sortOrder: 20,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'blacklist', durationMinutes: 4320, label: '3-Day Support Blacklist'},
      {offenseNumber: 2, punishmentType: 'blacklist', durationMinutes: 20160, label: '14-Day Support Blacklist'},
      {offenseNumber: 3, punishmentType: 'blacklist', durationMinutes: 129600, label: '90-Day Support Blacklist'},
    ],
  },
  {
    id: 'pr_support_fraud_evidence',
    platform: 'support',
    label: 'Forged Evidence / False Claims',
    description: 'Submitting doctored receipts, fake screenshots, or fabricated appeal claims.',
    sortOrder: 30,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'blacklist', durationMinutes: 10080, label: '7-Day Support Blacklist'},
      {offenseNumber: 2, punishmentType: 'blacklist', durationMinutes: 43200, label: '30-Day Support Blacklist'},
      {offenseNumber: 3, punishmentType: 'blacklist', durationMinutes: 129600, label: '90-Day Support Blacklist'},
    ],
  },
];

async function seedAgentPfpIcons(exec: SqlExecutor): Promise<void> {
  const nowIso = new Date().toISOString();
  for (const icon of SEEDED_AGENT_PFP_ICONS) {
    await exec.execute(
      `INSERT INTO support_agent_icons (id, name, mime_type, content_base64, image_url, is_active, created_by_user_id, created_at, updated_at)
       VALUES ($1, $2, 'image/png', NULL, $3, 1, NULL, $4, $4)
       ON CONFLICT (id) DO UPDATE SET
         name = CASE WHEN support_agent_icons.created_by_user_id IS NULL THEN EXCLUDED.name ELSE support_agent_icons.name END,
         image_url = CASE WHEN support_agent_icons.content_base64 IS NULL THEN EXCLUDED.image_url ELSE support_agent_icons.image_url END,
         updated_at = EXCLUDED.updated_at`,
      [icon.id, icon.name, icon.imageUrl, nowIso],
    );
  }
  await exec.execute(
    `UPDATE support_staff_members
     SET avatar_icon_url = $1
     WHERE avatar_icon_url = '/assets/aistudio/image_efa849ab.png'`,
    [SEEDED_AGENT_PFP_ICONS[0].imageUrl],
  );
}

async function seedDefaultPunishmentReasons(exec: SqlExecutor): Promise<void> {
  const nowIso = new Date().toISOString();
  for (const r of SEEDED_PUNISHMENT_REASONS) {
    const existingLabel = await exec.queryOne<{id: string}>(
      `SELECT id FROM maple_punishment_reasons WHERE platform = $1 AND LOWER(label) = LOWER($2) LIMIT 1`,
      [r.platform, r.label],
    );
    if (existingLabel) continue;
    await exec.execute(
      `INSERT INTO maple_punishment_reasons (
         id, platform, label, description, escalation_steps_json, sort_order, is_active, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        r.id,
        r.platform,
        r.label,
        r.description,
        JSON.stringify(r.escalationSteps),
        r.sortOrder,
        nowIso,
        nowIso,
      ],
    );
  }
}

async function ensureExtendedIconsAndPunishmentsSchema(exec: SqlExecutor): Promise<void> {
  await runSchemaStep(
    exec,
    'create_support_agent_icons',
    `CREATE TABLE IF NOT EXISTS support_agent_icons (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/png',
      content_base64 TEXT,
      image_url TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    {fatal: true},
  );

  await ensureTableColumns(exec, 'support_staff_members', SUPPORT_STAFF_EXTRA_COLUMNS);
  await seedAgentPfpIcons(exec);

  await runSchemaStep(
    exec,
    'create_maple_punishment_seq',
    `CREATE TABLE IF NOT EXISTS maple_punishment_seq (
      seq_key TEXT PRIMARY KEY,
      next_num INTEGER NOT NULL DEFAULT 1
    )`,
    {fatal: true},
  );
  await exec.execute(
    `INSERT INTO maple_punishment_seq (seq_key, next_num) VALUES ('default', 1) ON CONFLICT DO NOTHING`,
  );

  await runSchemaStep(
    exec,
    'create_maple_punishment_reasons',
    `CREATE TABLE IF NOT EXISTS maple_punishment_reasons (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL CHECK (platform IN ('discord', 'account', 'support')),
      label TEXT NOT NULL,
      description TEXT,
      escalation_steps_json TEXT NOT NULL DEFAULT '[]',
      max_offense_policy_json TEXT NOT NULL DEFAULT '{"mode":"repeat_last"}',
      sort_order INTEGER NOT NULL DEFAULT 10,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (platform, label)
    )`,
    {fatal: true},
  );
  await seedDefaultPunishmentReasons(exec);

  await runSchemaStep(
    exec,
    'create_maple_punishments',
    `CREATE TABLE IF NOT EXISTS maple_punishments (
      id TEXT PRIMARY KEY,
      punishment_number INTEGER,
      punishment_code TEXT UNIQUE,
      link_group_id TEXT NOT NULL,
      target_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      target_handle TEXT,
      target_email TEXT,
      target_discord_id TEXT,
      target_discord_username TEXT,
      target_minecraft_uuid TEXT,
      target_minecraft_username TEXT,
      punishment_type TEXT NOT NULL CHECK (punishment_type IN ('warning', 'mute', 'kick', 'temp_ban', 'perm_ban', 'block', 'temp_block', 'chat_block', 'blacklist')),
      platform TEXT NOT NULL CHECK (platform IN ('discord', 'account', 'support')),
      reason_id TEXT,
      offense_number INTEGER NOT NULL DEFAULT 1,
      reasons_json TEXT NOT NULL DEFAULT '[]',
      reason_text TEXT NOT NULL,
      duration_minutes INTEGER,
      expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'appealed')),
      issued_by_user_id TEXT,
      issued_by_handle TEXT NOT NULL,
      revoked_by_user_id TEXT,
      revoked_by_handle TEXT,
      revoked_reason TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    {fatal: true},
  );

  await runSchemaStep(
    exec,
    'create_maple_punishments_group_idx',
    `CREATE INDEX IF NOT EXISTS idx_maple_punishments_group ON maple_punishments(link_group_id)`,
  );
  await runSchemaStep(
    exec,
    'create_maple_punishments_user_idx',
    `CREATE INDEX IF NOT EXISTS idx_maple_punishments_user ON maple_punishments(target_user_id)`,
  );
  await runSchemaStep(
    exec,
    'create_maple_punishments_discord_idx',
    `CREATE INDEX IF NOT EXISTS idx_maple_punishments_discord ON maple_punishments(target_discord_id)`,
  );
  await runSchemaStep(
    exec,
    'create_maple_punishments_mc_idx',
    `CREATE INDEX IF NOT EXISTS idx_maple_punishments_mc ON maple_punishments(target_minecraft_uuid)`,
  );
  await runSchemaStep(
    exec,
    'create_maple_punishments_platform_idx',
    `CREATE INDEX IF NOT EXISTS idx_maple_punishments_platform ON maple_punishments(platform, status)`,
  );

  await runSchemaStep(
    exec,
    'create_maple_punishment_evidences',
    `CREATE TABLE IF NOT EXISTS maple_punishment_evidences (
      id TEXT PRIMARY KEY,
      punishment_id TEXT NOT NULL REFERENCES maple_punishments(id) ON DELETE CASCADE,
      evidence_type TEXT NOT NULL CHECK (evidence_type IN ('file', 'image', 'text', 'video', 'link', 'log', 'url', 'note')),
      title TEXT NOT NULL,
      url TEXT,
      note TEXT,
      original_name TEXT,
      mime_type TEXT,
      content_base64 TEXT,
      size_bytes INTEGER,
      added_by_user_id TEXT,
      added_by_handle TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    {fatal: true},
  );
  await runSchemaStep(
    exec,
    'create_maple_punishment_evidences_pun_idx',
    `CREATE INDEX IF NOT EXISTS idx_maple_punishment_evidences_pun ON maple_punishment_evidences(punishment_id)`,
  );
}

async function ensurePunishmentEscalationAndAgentPfpsSchema(exec: SqlExecutor): Promise<void> {
  await ensureExtendedIconsAndPunishmentsSchema(exec);

  // Ensure reason_id and offense_number exist even on older pre-0018 tables
  await ensureTableColumns(exec, 'maple_punishments', [
    {name: 'reason_id', ddl: `reason_id TEXT`},
    {name: 'offense_number', ddl: `offense_number INTEGER NOT NULL DEFAULT 1`},
  ]);

  if (exec.dialect === 'sqlite') {
    const masterRows = await exec.queryAll<{name: string; sql: string}>(
      `SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN ('maple_punishments', 'maple_punishment_evidences')`,
    );
    const punSql = masterRows.find((r) => r.name === 'maple_punishments')?.sql ?? '';
    const evSql = masterRows.find((r) => r.name === 'maple_punishment_evidences')?.sql ?? '';
    const needsPunSwap = Boolean(punSql) && !punSql.includes("'support'");
    const needsEvSwap = Boolean(evSql) && (!evSql.includes("'video'") || needsPunSwap);

    if (needsPunSwap || needsEvSwap) {
      await exec.execute(`PRAGMA foreign_keys = OFF`);
      try {
        if (needsPunSwap) {
          await exec.execute(`DROP TABLE IF EXISTS maple_punishments_v0018`);
          await exec.execute(
            `CREATE TABLE maple_punishments_v0018 (
              id TEXT PRIMARY KEY,
              punishment_number INTEGER,
              punishment_code TEXT UNIQUE,
              link_group_id TEXT NOT NULL,
              target_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
              target_handle TEXT,
              target_email TEXT,
              target_discord_id TEXT,
              target_discord_username TEXT,
              target_minecraft_uuid TEXT,
              target_minecraft_username TEXT,
              punishment_type TEXT NOT NULL CHECK (punishment_type IN ('warning', 'mute', 'kick', 'temp_ban', 'perm_ban')),
              platform TEXT NOT NULL CHECK (platform IN ('discord', 'client', 'website', 'support')),
              reason_id TEXT,
              offense_number INTEGER NOT NULL DEFAULT 1,
              reasons_json TEXT NOT NULL DEFAULT '[]',
              reason_text TEXT NOT NULL,
              duration_minutes INTEGER,
              expires_at TEXT,
              status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'appealed')),
              issued_by_user_id TEXT,
              issued_by_handle TEXT NOT NULL,
              revoked_by_user_id TEXT,
              revoked_by_handle TEXT,
              revoked_reason TEXT,
              revoked_at TEXT,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            )`,
          );
          await exec.execute(
            `INSERT INTO maple_punishments_v0018 (
               id, punishment_number, punishment_code, link_group_id, target_user_id, target_handle,
               target_email, target_discord_id, target_discord_username, target_minecraft_uuid,
               target_minecraft_username, punishment_type, platform, reason_id, offense_number,
               reasons_json, reason_text, duration_minutes, expires_at, status,
               issued_by_user_id, issued_by_handle, revoked_by_user_id, revoked_by_handle,
               revoked_reason, revoked_at, created_at, updated_at
             )
             SELECT
               id, punishment_number, punishment_code, link_group_id, target_user_id, target_handle,
               target_email, target_discord_id, target_discord_username, target_minecraft_uuid,
               target_minecraft_username, punishment_type, platform, reason_id, COALESCE(offense_number, 1),
               reasons_json, reason_text, duration_minutes, expires_at, status,
               issued_by_user_id, issued_by_handle, revoked_by_user_id, revoked_by_handle,
               revoked_reason, revoked_at, created_at, updated_at
             FROM maple_punishments`,
          );
        }

        if (needsEvSwap) {
          await exec.execute(`DROP TABLE IF EXISTS maple_punishment_evidences_v0018`);
          await exec.execute(
            `CREATE TABLE maple_punishment_evidences_v0018 (
              id TEXT PRIMARY KEY,
              punishment_id TEXT NOT NULL REFERENCES maple_punishments(id) ON DELETE CASCADE,
              evidence_type TEXT NOT NULL CHECK (evidence_type IN ('file', 'image', 'text', 'video', 'link', 'log', 'url', 'note')),
              title TEXT NOT NULL,
              url TEXT,
              note TEXT,
              original_name TEXT,
              mime_type TEXT,
              content_base64 TEXT,
              size_bytes INTEGER,
              added_by_user_id TEXT,
              added_by_handle TEXT NOT NULL,
              created_at TEXT NOT NULL
            )`,
          );
          await exec.execute(
            `INSERT INTO maple_punishment_evidences_v0018 (
               id, punishment_id, evidence_type, title, url, note, original_name,
               mime_type, content_base64, size_bytes, added_by_user_id, added_by_handle, created_at
             )
             SELECT
               id, punishment_id, evidence_type, title, url, note, original_name,
               mime_type, content_base64, size_bytes, added_by_user_id, added_by_handle, created_at
             FROM maple_punishment_evidences`,
          );
        }

        if (needsEvSwap) {
          await exec.execute(`DROP TABLE maple_punishment_evidences`);
        }
        if (needsPunSwap) {
          await exec.execute(`DROP TABLE maple_punishments`);
          await exec.execute(`ALTER TABLE maple_punishments_v0018 RENAME TO maple_punishments`);
          await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_group ON maple_punishments(link_group_id)`);
          await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_user ON maple_punishments(target_user_id)`);
          await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_discord ON maple_punishments(target_discord_id)`);
          await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_mc ON maple_punishments(target_minecraft_uuid)`);
          await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_platform ON maple_punishments(platform, status)`);
        }
        if (needsEvSwap) {
          await exec.execute(`ALTER TABLE maple_punishment_evidences_v0018 RENAME TO maple_punishment_evidences`);
          await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishment_evidences_pun ON maple_punishment_evidences(punishment_id)`);
        }
      } finally {
        await exec.execute(`PRAGMA foreign_keys = ON`);
      }
    }
  } else {
    // PostgreSQL CHECK constraints widening (idempotent; safely ignored on mocked SQLite harnesses)
    let pgConstraintReady = false;
    try {
      const punChecks = await exec.queryAll<{conname: string; def: string}>(
        `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
         FROM pg_constraint c
         JOIN pg_class rel ON rel.oid = c.conrelid
         JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
         WHERE nsp.nspname = current_schema() AND rel.relname = 'maple_punishments' AND c.contype = 'c'`,
      );
      pgConstraintReady = true;
      const platformChecks = punChecks.filter((c) => c.def.includes('platform'));
      if (platformChecks.length > 0 && !platformChecks.every((c) => c.def.includes("'support'"))) {
        for (const c of platformChecks) {
          await exec.execute(
            `ALTER TABLE maple_punishments DROP CONSTRAINT IF EXISTS "${c.conname.replace(/"/g, '')}"`,
          );
        }
        await exec.execute(
          `ALTER TABLE maple_punishments ADD CONSTRAINT maple_punishments_platform_check CHECK (platform IN ('discord', 'client', 'website', 'support'))`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('pg_constraint')) {
        throw err;
      }
    }

    if (pgConstraintReady) {
      const evChecks = await exec.queryAll<{conname: string; def: string}>(
        `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
         FROM pg_constraint c
         JOIN pg_class rel ON rel.oid = c.conrelid
         JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
         WHERE nsp.nspname = current_schema() AND rel.relname = 'maple_punishment_evidences' AND c.contype = 'c'`,
      );
      const typeChecks = evChecks.filter((c) => c.def.includes('evidence_type'));
      if (typeChecks.length > 0 && !typeChecks.every((c) => c.def.includes("'video'"))) {
        for (const c of typeChecks) {
          await exec.execute(
            `ALTER TABLE maple_punishment_evidences DROP CONSTRAINT IF EXISTS "${c.conname.replace(/"/g, '')}"`,
          );
        }
        await exec.execute(
          `ALTER TABLE maple_punishment_evidences ADD CONSTRAINT maple_punishment_evidences_evidence_type_check CHECK (evidence_type IN ('file', 'image', 'text', 'video', 'link', 'log', 'url', 'note'))`,
        );
      }
    }
  }

  // Ensure compact no-button default body on untouched seeded agent_public_reply template
  await exec.execute(
    `UPDATE support_email_templates
     SET body_template = $1,
         description = $2,
         updated_at = $3
     WHERE template_key = 'agent_public_reply'
       AND body_template LIKE '%{{button}}%'`,
    [
      'Hello {{customer_name}},\n\nYou have a new reply on your ticket ({{ticket_id}}):\n\n{{last_comment}}\n\nReply directly to this email if you need anything else.',
      'Compact reply email without buttons. Text above {{last_comment}} renders above the gray reply box, and {{last_comment}} renders inside the gray box with the agent PFP, name, team, and UTC time at the top.',
      new Date().toISOString(),
    ],
  );
}

async function ensureUuidEcosystemSchema(exec: SqlExecutor): Promise<void> {
  await ensureTableColumns(exec, 'maple_users', [
    {name: 'maple_account_completed', ddl: `maple_account_completed INTEGER NOT NULL DEFAULT 0`},
    {name: 'maple_account_completed_at', ddl: `maple_account_completed_at TEXT`},
    {name: 'synced_settings_json', ddl: `synced_settings_json TEXT`},
  ]);

  await runSchemaStep(
    exec,
    'create_minecraft_entitlements',
    `CREATE TABLE IF NOT EXISTS minecraft_entitlements (
      minecraft_uuid TEXT PRIMARY KEY,
      current_username TEXT,
      skin_url TEXT,
      skin_variant TEXT DEFAULT 'classic',
      beta_access INTEGER NOT NULL DEFAULT 0,
      maple_plus INTEGER NOT NULL DEFAULT 0,
      maple_plus_plan_id TEXT,
      maple_plus_expires_at TEXT,
      shards_balance INTEGER NOT NULL DEFAULT 0,
      pending_shards_balance INTEGER NOT NULL DEFAULT 0,
      synced_settings_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    {fatal: true},
  );

  await runSchemaStep(
    exec,
    'create_minecraft_shards_ledger',
    `CREATE TABLE IF NOT EXISTS minecraft_shards_ledger (
      id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL REFERENCES minecraft_entitlements(minecraft_uuid),
      initiated_by_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      payment_record_id TEXT REFERENCES payment_records(id) ON DELETE SET NULL,
      entry_type TEXT NOT NULL,
      delta_shards INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      reference_id TEXT NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    {fatal: true},
  );
  await runSchemaStep(
    exec,
    'create_minecraft_shards_ledger_idx',
    `CREATE INDEX IF NOT EXISTS idx_mc_shards_ledger_uuid ON minecraft_shards_ledger(minecraft_uuid, created_at DESC)`,
  );

  await runSchemaStep(
    exec,
    'create_minecraft_maple_plus_subscriptions',
    `CREATE TABLE IF NOT EXISTS minecraft_maple_plus_subscriptions (
      id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL REFERENCES minecraft_entitlements(minecraft_uuid),
      initiated_by_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      plan_id TEXT NOT NULL,
      tebex_recurring_reference TEXT UNIQUE,
      initial_transaction_id TEXT UNIQUE,
      latest_transaction_id TEXT,
      payment_record_id TEXT REFERENCES payment_records(id) ON DELETE SET NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      current_period_end TEXT NOT NULL,
      cancelled_at TEXT,
      ended_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    {fatal: true},
  );
  await runSchemaStep(
    exec,
    'create_minecraft_maple_plus_subs_idx',
    `CREATE INDEX IF NOT EXISTS idx_mc_maple_plus_subs_uuid ON minecraft_maple_plus_subscriptions(minecraft_uuid, status)`,
  );

  await runSchemaStep(
    exec,
    'create_minecraft_maple_plus_tx_grants',
    `CREATE TABLE IF NOT EXISTS minecraft_maple_plus_tx_grants (
      transaction_id TEXT PRIMARY KEY,
      subscription_id TEXT NOT NULL REFERENCES minecraft_maple_plus_subscriptions(id) ON DELETE CASCADE,
      minecraft_uuid TEXT NOT NULL REFERENCES minecraft_entitlements(minecraft_uuid),
      plan_id TEXT NOT NULL,
      duration_days INTEGER NOT NULL,
      grant_type TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    )`,
    {fatal: true},
  );

  await runSchemaStep(
    exec,
    'create_minecraft_owned_cosmetics',
    `CREATE TABLE IF NOT EXISTS minecraft_owned_cosmetics (
      id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL REFERENCES minecraft_entitlements(minecraft_uuid),
      cosmetic_id TEXT NOT NULL,
      cosmetic_name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'cosmetic',
      equipped INTEGER NOT NULL DEFAULT 0,
      texture_url TEXT,
      source_payment_id TEXT,
      tebex_transaction_id TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      granted_at TEXT NOT NULL,
      revoked_at TEXT,
      UNIQUE (minecraft_uuid, cosmetic_id)
    )`,
    {fatal: true},
  );
  await runSchemaStep(
    exec,
    'create_minecraft_owned_cosmetics_idx',
    `CREATE INDEX IF NOT EXISTS idx_mc_owned_cosmetics_uuid ON minecraft_owned_cosmetics(minecraft_uuid, status)`,
  );

  await runSchemaStep(
    exec,
    'create_identity_ownership_audit_logs',
    `CREATE TABLE IF NOT EXISTS identity_ownership_audit_logs (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      minecraft_uuid TEXT,
      microsoft_subject TEXT,
      username TEXT,
      actor_user_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`,
    {fatal: true},
  );
  await runSchemaStep(
    exec,
    'create_identity_audit_uuid_idx',
    `CREATE INDEX IF NOT EXISTS idx_identity_audit_uuid ON identity_ownership_audit_logs(minecraft_uuid, created_at DESC)`,
  );
  await runSchemaStep(
    exec,
    'create_identity_audit_user_idx',
    `CREATE INDEX IF NOT EXISTS idx_identity_audit_user ON identity_ownership_audit_logs(user_id, created_at DESC)`,
  );

  await runSchemaStep(
    exec,
    'create_legacy_pending_entitlement_claims',
    `CREATE TABLE IF NOT EXISTS legacy_pending_entitlement_claims (
      id TEXT PRIMARY KEY,
      source_user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
      claim_type TEXT NOT NULL CHECK (claim_type IN ('shards', 'maple_plus', 'cosmetic', 'beta_access')),
      shards_amount INTEGER NOT NULL DEFAULT 0,
      pending_shards_amount INTEGER NOT NULL DEFAULT 0,
      maple_plus_plan_id TEXT,
      maple_plus_expires_at TEXT,
      cosmetic_id TEXT,
      cosmetic_name TEXT,
      source_payment_id TEXT,
      source_recurring_ref TEXT,
      status TEXT NOT NULL DEFAULT 'pending_claim' CHECK (status IN ('pending_claim', 'claimed', 'cancelled')),
      claimed_minecraft_uuid TEXT,
      claimed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    {fatal: true},
  );
  await runSchemaStep(
    exec,
    'create_legacy_claims_user_idx',
    `CREATE INDEX IF NOT EXISTS idx_legacy_claims_user ON legacy_pending_entitlement_claims(source_user_id, status)`,
  );

  await runSchemaStep(
    exec,
    'create_launcher_sessions',
    `CREATE TABLE IF NOT EXISTS launcher_sessions (
      id TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      minecraft_uuid TEXT NOT NULL,
      minecraft_username TEXT NOT NULL,
      user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      access_token_hash TEXT NOT NULL UNIQUE,
      refresh_token_hash TEXT NOT NULL UNIQUE,
      access_expires_at TEXT NOT NULL,
      refresh_expires_at TEXT NOT NULL,
      rotated_from_id TEXT,
      revoked_at TEXT,
      revoke_reason TEXT,
      device_label TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    )`,
    {fatal: true},
  );
  await runSchemaStep(
    exec,
    'create_launcher_sessions_uuid_idx',
    `CREATE INDEX IF NOT EXISTS idx_launcher_sessions_uuid ON launcher_sessions(minecraft_uuid, revoked_at)`,
  );
  await runSchemaStep(
    exec,
    'create_launcher_sessions_family_idx',
    `CREATE INDEX IF NOT EXISTS idx_launcher_sessions_family ON launcher_sessions(family_id)`,
  );

  await ensureTableColumns(exec, 'tebex_checkout_sessions', [
    {name: 'minecraft_uuid', ddl: `minecraft_uuid TEXT`},
    {name: 'initiated_by_user_id', ddl: `initiated_by_user_id TEXT`},
  ]);
  await ensureTableColumns(exec, 'payment_records', [
    {name: 'minecraft_uuid', ddl: `minecraft_uuid TEXT`},
    {name: 'initiated_by_user_id', ddl: `initiated_by_user_id TEXT`},
  ]);
  await ensureTableColumns(exec, 'tebex_webhook_events', [
    {name: 'minecraft_uuid', ddl: `minecraft_uuid TEXT`},
  ]);
  await ensureTableColumns(exec, 'financial_audit_logs', [
    {name: 'minecraft_uuid', ddl: `minecraft_uuid TEXT`},
  ]);
  await ensureTableColumns(exec, 'support_tickets', [
    {name: 'customer_minecraft_uuid', ddl: `customer_minecraft_uuid TEXT`},
  ]);
}

export async function backfillUuidEcosystemData(exec: SqlExecutor): Promise<void> {
  const nowIso = new Date().toISOString();

  const hasAuthIdentities = await tableExists(exec, 'auth_identities');
  const hasLinkedMc = await tableExists(exec, 'linked_minecraft_identities');

  // 1. Mark pre-existing email-registered, staff/admin, or ticket-owning users as completed Maple Accounts.
  await exec.execute(
    hasAuthIdentities
      ? `UPDATE maple_users
         SET maple_account_completed = 1,
             maple_account_completed_at = COALESCE(maple_account_completed_at, created_at, $1)
         WHERE maple_account_completed = 0
           AND (
             role IN ('admin', 'staff', 'moderator')
             OR EXISTS (
               SELECT 1 FROM auth_identities ai
               WHERE ai.user_id = maple_users.id AND ai.provider = 'email'
             )
             OR EXISTS (
               SELECT 1 FROM support_tickets st
               WHERE st.user_id = maple_users.id
             )
           )`
      : `UPDATE maple_users
         SET maple_account_completed = 1,
             maple_account_completed_at = COALESCE(maple_account_completed_at, created_at, $1)
         WHERE maple_account_completed = 0
           AND (
             role IN ('admin', 'staff', 'moderator')
             OR EXISTS (
               SELECT 1 FROM support_tickets st
               WHERE st.user_id = maple_users.id
             )
           )`,
    [nowIso],
  );

  if (!hasLinkedMc) {
    return;
  }

  // 2. Migrate verified Minecraft users into canonical UUID-centric entitlement tables.
  type VerifiedUserRow = {
    user_id: string;
    minecraft_uuid: string;
    current_username: string;
    skin_url: string | null;
    skin_variant: string | null;
    beta_access: number | boolean;
    maple_plus: number | boolean;
    maple_plus_plan_id: string | null;
    maple_plus_expires_at: string | null;
    shards_balance: number;
    pending_shards_balance: number;
    synced_settings_json: string | null;
    created_at: string;
  };

  const verifiedUsers = await exec.queryAll<VerifiedUserRow>(
    `SELECT
       u.id AS user_id,
       m.minecraft_uuid,
       m.current_username,
       m.skin_url,
       m.skin_variant,
       u.beta_access,
       u.maple_plus,
       u.maple_plus_plan_id,
       u.maple_plus_expires_at,
       u.shards_balance,
       u.pending_shards_balance,
       u.synced_settings_json,
       u.created_at
     FROM linked_minecraft_identities m
     INNER JOIN maple_users u ON u.id = m.user_id
     WHERE m.ownership_verified = 1`,
  );

  for (const row of verifiedUsers) {
    const mcUuid = row.minecraft_uuid.trim().toLowerCase().replace(/-/g, '');
    if (!/^[0-9a-f]{32}$/.test(mcUuid)) continue;

    await exec.execute(
      `INSERT INTO minecraft_entitlements (
         minecraft_uuid, current_username, skin_url, skin_variant,
         beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at,
         shards_balance, pending_shards_balance, synced_settings_json, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (minecraft_uuid) DO NOTHING`,
      [
        mcUuid,
        row.current_username,
        row.skin_url,
        row.skin_variant ?? 'classic',
        row.beta_access === true || row.beta_access === 1 ? 1 : 0,
        row.maple_plus === true || row.maple_plus === 1 ? 1 : 0,
        row.maple_plus_plan_id,
        row.maple_plus_expires_at,
        Number(row.shards_balance ?? 0),
        Number(row.pending_shards_balance ?? 0),
        row.synced_settings_json,
        row.created_at || nowIso,
        nowIso,
      ],
    );

    const ledgerRows = await exec.queryAll<{
      id: string;
      payment_record_id: string | null;
      entry_type: string;
      delta_shards: number;
      balance_after: number;
      reference_id: string;
      description: string;
      created_at: string;
    }>(
      `SELECT id, payment_record_id, entry_type, delta_shards, balance_after, reference_id, description, created_at
       FROM shards_ledger
       WHERE user_id = $1`,
      [row.user_id],
    );
    for (const l of ledgerRows) {
      await exec.execute(
        `INSERT INTO minecraft_shards_ledger (
           id, minecraft_uuid, initiated_by_user_id, payment_record_id,
           entry_type, delta_shards, balance_after, reference_id, description, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [
          l.id,
          mcUuid,
          row.user_id,
          l.payment_record_id,
          l.entry_type,
          Number(l.delta_shards),
          Number(l.balance_after),
          l.reference_id,
          l.description,
          l.created_at,
        ],
      );
    }

    const subRows = await exec.queryAll<{
      id: string;
      plan_id: string;
      tebex_recurring_reference: string | null;
      initial_transaction_id: string | null;
      latest_transaction_id: string | null;
      payment_record_id: string | null;
      status: string;
      started_at: string;
      current_period_end: string;
      cancelled_at: string | null;
      ended_at: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, plan_id, tebex_recurring_reference, initial_transaction_id, latest_transaction_id,
              payment_record_id, status, started_at, current_period_end, cancelled_at, ended_at, created_at, updated_at
       FROM maple_plus_subscriptions
       WHERE user_id = $1`,
      [row.user_id],
    );
    for (const s of subRows) {
      await exec.execute(
        `INSERT INTO minecraft_maple_plus_subscriptions (
           id, minecraft_uuid, initiated_by_user_id, plan_id, tebex_recurring_reference,
           initial_transaction_id, latest_transaction_id, payment_record_id,
           status, started_at, current_period_end, cancelled_at, ended_at, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         ON CONFLICT (id) DO NOTHING`,
        [
          s.id,
          mcUuid,
          row.user_id,
          s.plan_id,
          s.tebex_recurring_reference,
          s.initial_transaction_id,
          s.latest_transaction_id,
          s.payment_record_id,
          s.status,
          s.started_at,
          s.current_period_end,
          s.cancelled_at,
          s.ended_at,
          s.created_at,
          s.updated_at,
        ],
      );
    }

    const txGrantRows = await exec.queryAll<{
      transaction_id: string;
      subscription_id: string;
      plan_id: string;
      duration_days: number;
      grant_type: string;
      revoked: number | boolean;
      revoked_at: string | null;
      created_at: string;
    }>(
      `SELECT transaction_id, subscription_id, plan_id, duration_days, grant_type, revoked, revoked_at, created_at
       FROM maple_plus_tx_grants
       WHERE user_id = $1`,
      [row.user_id],
    );
    for (const tg of txGrantRows) {
      await exec.execute(
        `INSERT INTO minecraft_maple_plus_tx_grants (
           transaction_id, subscription_id, minecraft_uuid, plan_id,
           duration_days, grant_type, revoked, revoked_at, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (transaction_id) DO NOTHING`,
        [
          tg.transaction_id,
          tg.subscription_id,
          mcUuid,
          tg.plan_id,
          Number(tg.duration_days),
          tg.grant_type,
          tg.revoked === true || tg.revoked === 1 ? 1 : 0,
          tg.revoked_at,
          tg.created_at,
        ],
      );
    }

    const cosmeticRows = await exec.queryAll<{
      id: string;
      cosmetic_id: string;
      cosmetic_name: string;
      source_payment_id: string | null;
      tebex_transaction_id: string | null;
      status: string;
      granted_at: string;
      revoked_at: string | null;
    }>(
      `SELECT id, cosmetic_id, cosmetic_name, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
       FROM owned_cosmetics
       WHERE user_id = $1`,
      [row.user_id],
    );
    for (const c of cosmeticRows) {
      await exec.execute(
        `INSERT INTO minecraft_owned_cosmetics (
           id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
           texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
         )
         VALUES ($1, $2, $3, $4, 'cosmetic', 0, NULL, $5, $6, $7, $8, $9)
         ON CONFLICT (minecraft_uuid, cosmetic_id) DO NOTHING`,
        [
          c.id,
          mcUuid,
          c.cosmetic_id,
          c.cosmetic_name,
          c.source_payment_id,
          c.tebex_transaction_id,
          c.status,
          c.granted_at,
          c.revoked_at,
        ],
      );
    }

    await exec.execute(
      `UPDATE payment_records
       SET minecraft_uuid = COALESCE(minecraft_uuid, $1),
           initiated_by_user_id = COALESCE(initiated_by_user_id, user_id)
       WHERE user_id = $2`,
      [mcUuid, row.user_id],
    );
    await exec.execute(
      `UPDATE tebex_checkout_sessions
       SET minecraft_uuid = COALESCE(minecraft_uuid, $1),
           initiated_by_user_id = COALESCE(initiated_by_user_id, user_id)
       WHERE user_id = $2`,
      [mcUuid, row.user_id],
    );
    await exec.execute(
      `UPDATE tebex_webhook_events
       SET minecraft_uuid = COALESCE(minecraft_uuid, $1)
       WHERE user_id = $2`,
      [mcUuid, row.user_id],
    );
    await exec.execute(
      `UPDATE financial_audit_logs
       SET minecraft_uuid = COALESCE(minecraft_uuid, $1)
       WHERE user_id = $2`,
      [mcUuid, row.user_id],
    );
    await exec.execute(
      `UPDATE support_tickets
       SET customer_minecraft_uuid = COALESCE(customer_minecraft_uuid, $1)
       WHERE user_id = $2`,
      [mcUuid, row.user_id],
    );
  }

  // 3. Stamp initiated_by_user_id on remaining payment_records & checkout sessions cleanly.
  await exec.execute(
    `UPDATE payment_records SET initiated_by_user_id = COALESCE(initiated_by_user_id, user_id) WHERE user_id IS NOT NULL`,
  );
  await exec.execute(
    `UPDATE tebex_checkout_sessions SET initiated_by_user_id = COALESCE(initiated_by_user_id, user_id) WHERE user_id IS NOT NULL`,
  );

  // 4. Quarantine unlinked users' legacy entitlements into legacy_pending_entitlement_claims
  // so they are NEVER discarded and can be safely redeemed strictly by source_user_id when linking a verified Minecraft UUID.
  type UnlinkedEntitlementRow = {
    id: string;
    beta_access: number | boolean;
    maple_plus: number | boolean;
    maple_plus_plan_id: string | null;
    maple_plus_expires_at: string | null;
    shards_balance: number;
    pending_shards_balance: number;
  };
  const unlinkedUsers = await exec.queryAll<UnlinkedEntitlementRow>(
    `SELECT u.id, u.beta_access, u.maple_plus, u.maple_plus_plan_id, u.maple_plus_expires_at,
            u.shards_balance, u.pending_shards_balance
     FROM maple_users u
     WHERE NOT EXISTS (
       SELECT 1 FROM linked_minecraft_identities m
       WHERE m.user_id = u.id AND m.ownership_verified = 1
     )
     AND (
       u.shards_balance > 0
       OR u.pending_shards_balance > 0
       OR u.beta_access = 1
       OR u.maple_plus = 1
       OR (u.maple_plus_expires_at IS NOT NULL AND u.maple_plus_expires_at > $1)
     )`,
    [nowIso],
  );

  for (const u of unlinkedUsers) {
    if (Number(u.shards_balance ?? 0) > 0 || Number(u.pending_shards_balance ?? 0) > 0) {
      await exec.execute(
        `INSERT INTO legacy_pending_entitlement_claims (
           id, source_user_id, claim_type, shards_amount, pending_shards_amount,
           status, created_at, updated_at
         )
         VALUES ($1, $2, 'shards', $3, $4, 'pending_claim', $5, $5)
         ON CONFLICT (id) DO NOTHING`,
        [
          `lclm_shards_${u.id}`,
          u.id,
          Number(u.shards_balance ?? 0),
          Number(u.pending_shards_balance ?? 0),
          nowIso,
        ],
      );
    }

    const hasFuturePlus = Boolean(
      u.maple_plus_expires_at && Date.parse(u.maple_plus_expires_at) > Date.now(),
    );
    if (hasFuturePlus || u.maple_plus === true || u.maple_plus === 1) {
      await exec.execute(
        `INSERT INTO legacy_pending_entitlement_claims (
           id, source_user_id, claim_type, maple_plus_plan_id, maple_plus_expires_at,
           status, created_at, updated_at
         )
         VALUES ($1, $2, 'maple_plus', $3, $4, 'pending_claim', $5, $5)
         ON CONFLICT (id) DO NOTHING`,
        [
          `lclm_plus_${u.id}`,
          u.id,
          u.maple_plus_plan_id,
          u.maple_plus_expires_at,
          nowIso,
        ],
      );
    }

    if (u.beta_access === true || u.beta_access === 1) {
      await exec.execute(
        `INSERT INTO legacy_pending_entitlement_claims (
           id, source_user_id, claim_type, status, created_at, updated_at
         )
         VALUES ($1, $2, 'beta_access', 'pending_claim', $3, $3)
         ON CONFLICT (id) DO NOTHING`,
        [`lclm_beta_${u.id}`, u.id, nowIso],
      );
    }
  }

  const unlinkedCosmetics = await exec.queryAll<{
    id: string;
    user_id: string;
    cosmetic_id: string;
    cosmetic_name: string;
    source_payment_id: string | null;
  }>(
    `SELECT c.id, c.user_id, c.cosmetic_id, c.cosmetic_name, c.source_payment_id
     FROM owned_cosmetics c
     WHERE c.status = 'active'
       AND NOT EXISTS (
         SELECT 1 FROM linked_minecraft_identities m
         WHERE m.user_id = c.user_id AND m.ownership_verified = 1
       )`,
  );
  for (const c of unlinkedCosmetics) {
    await exec.execute(
      `INSERT INTO legacy_pending_entitlement_claims (
         id, source_user_id, claim_type, cosmetic_id, cosmetic_name, source_payment_id,
         status, created_at, updated_at
       )
       VALUES ($1, $2, 'cosmetic', $3, $4, $5, 'pending_claim', $6, $6)
       ON CONFLICT (id) DO NOTHING`,
      [`lclm_cos_${c.id}`, c.user_id, c.cosmetic_id, c.cosmetic_name, c.source_payment_id, nowIso],
    );
  }
}

async function ensureStoreCosmeticsAndFeatureFlagsSchema(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS store_cosmetic_catalog (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      price_shards INTEGER NOT NULL DEFAULT 0,
      price_usd_cents INTEGER,
      bbmodel_json TEXT NOT NULL,
      bbmodel_filename TEXT NOT NULL,
      cube_count INTEGER NOT NULL DEFAULT 0,
      texture_count INTEGER NOT NULL DEFAULT 0,
      compatibility TEXT NOT NULL DEFAULT '1.8.9 – 1.21.4+',
      tebex_package_id TEXT,
      is_published INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 50,
      created_by_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_store_cosmetic_catalog_pub ON store_cosmetic_catalog(is_published, sort_order)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS platform_feature_flags (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT NOT NULL,
      button_label TEXT NOT NULL,
      target_path TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'section',
      sort_order INTEGER NOT NULL DEFAULT 50,
      is_beta INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      is_system INTEGER NOT NULL DEFAULT 0,
      updated_by_user_id TEXT,
      updated_by_handle TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_platform_feature_flags_sort ON platform_feature_flags(sort_order, is_system)`,
  );

  const nowIso = new Date().toISOString();
  const seededFlags: {
    key: string;
    label: string;
    description: string;
    buttonLabel: string;
    targetPath: string;
    kind: string;
    sortOrder: number;
    isBeta: number;
    isEnabled: number;
  }[] = [
    {
      key: 'beta_cosmetics_showcase',
      label: 'Store · Cosmetics',
      description: 'Interactive 3D cosmetics catalog and Maple Shards unlock showcase inside Store.',
      buttonLabel: 'Store Cosmetics',
      targetPath: '/store',
      kind: 'section',
      sortOrder: 10,
      isBeta: 0,
      isEnabled: 1,
    },
    {
      key: 'section_downloads',
      label: 'Download Section',
      description: 'Download Maple Launcher and installer section on the homepage.',
      buttonLabel: 'Download',
      targetPath: '/#download',
      kind: 'section',
      sortOrder: 20,
      isBeta: 1,
      isEnabled: 1,
    },
    {
      key: 'section_launcher',
      label: 'Launcher Section',
      description: 'Maple Launcher showcase section and release overview.',
      buttonLabel: 'Launcher',
      targetPath: '/#launcher',
      kind: 'section',
      sortOrder: 30,
      isBeta: 0,
      isEnabled: 1,
    },
  ];

  for (const f of seededFlags) {
    await exec.execute(
      `INSERT INTO platform_feature_flags (
         key, label, description, button_label, target_path, kind, sort_order,
         is_beta, is_enabled, is_system, updated_by_user_id, updated_by_handle, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, NULL, NULL, $10, $10)
       ON CONFLICT (key) DO NOTHING`,
      [
        f.key,
        f.label,
        f.description,
        f.buttonLabel,
        f.targetPath,
        f.kind,
        f.sortOrder,
        f.isBeta,
        f.isEnabled,
        nowIso,
      ],
    );
  }
}

export const SEEDED_MAPLE_BADGES: {
  id: string;
  name: string;
  category: 'partner' | 'event' | 'special' | 'creator' | 'community' | 'purchasable' | 'earned';
  colorHex: string;
  colorToken: string;
  iconKey: string;
  description: string;
  priority: number;
  isPurchasable: number;
  priceShards: number;
  priceUsdCents: number;
}[] = [];

async function ensureUnifiedPlatformSchema(exec: SqlExecutor): Promise<void> {
  // 1. Unified Entitlement Grants Ledger (strictly separates paid Tebex vs admin grants)
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS minecraft_entitlement_grants (
      id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL,
      entitlement_type TEXT NOT NULL CHECK (
        entitlement_type IN ('maple_plus', 'cosmetic', 'cosmetic_bundle', 'badge', 'beta_access', 'creator_perk', 'partner_perk')
      ),
      item_key TEXT NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('tebex', 'admin_grant', 'shards_purchase', 'system_role', 'migration')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
      tebex_transaction_id TEXT,
      tebex_package_id TEXT,
      payment_record_id TEXT REFERENCES payment_records(id) ON DELETE SET NULL,
      granted_by_user_id TEXT,
      granted_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      revoked_by_user_id TEXT,
      revoked_reason TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mc_ent_grants_uuid_status ON minecraft_entitlement_grants(minecraft_uuid, status, entitlement_type)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mc_ent_grants_tebex_tx ON minecraft_entitlement_grants(tebex_transaction_id)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mc_ent_grants_payment_id ON minecraft_entitlement_grants(payment_record_id)`,
  );

  // 2. Badge Catalog & UUID-Bound Owned Badges
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_badge_catalog (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('staff', 'partner', 'subscription', 'purchasable', 'earned')),
      color_hex TEXT NOT NULL,
      color_token TEXT NOT NULL,
      icon_key TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      tebex_package_id TEXT,
      price_shards INTEGER NOT NULL DEFAULT 0,
      price_usd_cents INTEGER NOT NULL DEFAULT 0,
      is_purchasable INTEGER NOT NULL DEFAULT 0,
      is_public INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS minecraft_owned_badges (
      id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL,
      badge_id TEXT NOT NULL REFERENCES maple_badge_catalog(id) ON DELETE CASCADE,
      source TEXT NOT NULL CHECK (source IN ('tebex', 'admin_grant', 'shards_purchase', 'system_role', 'migration')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
      equipped INTEGER NOT NULL DEFAULT 1,
      granted_by_user_id TEXT,
      granted_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      revoked_by_user_id TEXT,
      revoked_reason TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      UNIQUE (minecraft_uuid, badge_id, source)
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mc_owned_badges_uuid ON minecraft_owned_badges(minecraft_uuid, status)`,
  );

  // 3. Cosmetic Bundles
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS cosmetic_bundles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      tebex_package_id TEXT,
      price_shards INTEGER NOT NULL DEFAULT 0,
      price_usd_cents INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS cosmetic_bundle_items (
      bundle_id TEXT NOT NULL REFERENCES cosmetic_bundles(id) ON DELETE CASCADE,
      cosmetic_id TEXT NOT NULL,
      PRIMARY KEY (bundle_id, cosmetic_id)
    )`,
  );

  // 4. Launcher Announcements & Config
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS launcher_announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'maintenance', 'release')),
      cta_label TEXT,
      cta_url TEXT,
      min_version TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      starts_at TEXT,
      ends_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  // 5. Client PKCE Authorization Handoff Codes (for browser OAuth -> Launcher exchange)
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS client_pkce_codes (
      code_hash TEXT PRIMARY KEY,
      user_id TEXT,
      minecraft_uuid TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      code_challenge_method TEXT NOT NULL DEFAULT 'S256',
      redirect_uri TEXT NOT NULL,
      device_label TEXT,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_client_pkce_codes_expires ON client_pkce_codes(expires_at)`,
  );

  // 6. Additive Scopes on launcher_sessions for least-privilege Mod tokens vs Launcher sessions
  if (await tableExists(exec, 'launcher_sessions')) {
    await ensureTableColumns(exec, 'launcher_sessions', [
      {name: 'token_scope', ddl: `token_scope TEXT NOT NULL DEFAULT 'launcher'`},
      {name: 'parent_session_id', ddl: `parent_session_id TEXT`},
    ]);
  }

  // 7. Badge catalog starts intentionally empty (0 rows) — admins create badges manually.
  const nowIso = new Date().toISOString();

  // 8. Non-destructive idempotent backfill from existing subscriptions, entitlements & cosmetics
  const subRows = (await tableExists(exec, 'minecraft_maple_plus_subscriptions'))
    ? await exec.queryAll<{
        id: string;
        minecraft_uuid: string;
        plan_id: string;
        tebex_recurring_reference: string | null;
        latest_transaction_id: string | null;
        initial_transaction_id: string | null;
        payment_record_id: string | null;
        status: string;
        started_at: string;
        current_period_end: string;
        ended_at: string | null;
      }>(
        `SELECT id, minecraft_uuid, plan_id, tebex_recurring_reference, latest_transaction_id,
                initial_transaction_id, payment_record_id, status, started_at, current_period_end, ended_at
         FROM minecraft_maple_plus_subscriptions`,
      )
    : [];

  const uuidsWithTebexPlus = new Set<string>();
  for (const s of subRows) {
    const mcUuid = s.minecraft_uuid.trim().toLowerCase().replace(/-/g, '');
    if (s.status === 'active' || s.status === 'cancel_pending') {
      uuidsWithTebexPlus.add(mcUuid);
    }
    const status =
      s.status === 'active' || s.status === 'cancel_pending'
        ? 'active'
        : s.status === 'ended'
          ? 'expired'
          : 'revoked';
    await exec.execute(
      `INSERT INTO minecraft_entitlement_grants (
         id, minecraft_uuid, entitlement_type, item_key, source, status,
         tebex_transaction_id, tebex_package_id, payment_record_id,
         granted_by_user_id, granted_at, expires_at, revoked_at, revoked_by_user_id,
         revoked_reason, metadata_json, created_at, updated_at
       ) VALUES ($1, $2, 'maple_plus', $3, 'tebex', $4, $5, NULL, $6, NULL, $7, $8, $9, NULL, $10, $11, $7, $12)
       ON CONFLICT (id) DO NOTHING`,
      [
        `ent_mpsub_${s.id}`,
        mcUuid,
        `maple-plus-${s.plan_id}`,
        status,
        s.latest_transaction_id ?? s.initial_transaction_id,
        s.payment_record_id,
        s.started_at,
        s.current_period_end,
        status === 'revoked' ? (s.ended_at ?? nowIso) : null,
        status === 'revoked' ? `tebex_${s.status}` : null,
        JSON.stringify({subscriptionId: s.id, recurringReference: s.tebex_recurring_reference}),
        nowIso,
      ],
    );
  }

  const entRows = (await tableExists(exec, 'minecraft_entitlements'))
    ? await exec.queryAll<{
        minecraft_uuid: string;
        beta_access: number | boolean;
        maple_plus: number | boolean;
        maple_plus_plan_id: string | null;
        maple_plus_expires_at: string | null;
        created_at: string;
      }>(
        `SELECT minecraft_uuid, beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at, created_at
         FROM minecraft_entitlements`,
      )
    : [];

  for (const e of entRows) {
    const mcUuid = e.minecraft_uuid.trim().toLowerCase().replace(/-/g, '');
    const isPlus = e.maple_plus === 1 || e.maple_plus === true;
    if (isPlus && !uuidsWithTebexPlus.has(mcUuid)) {
      await exec.execute(
        `INSERT INTO minecraft_entitlement_grants (
           id, minecraft_uuid, entitlement_type, item_key, source, status,
           granted_at, expires_at, metadata_json, created_at, updated_at
         ) VALUES ($1, $2, 'maple_plus', $3, 'admin_grant', 'active', $4, $5, $6, $4, $7)
         ON CONFLICT (id) DO NOTHING`,
        [
          `ent_mpadm_${mcUuid}`,
          mcUuid,
          e.maple_plus_plan_id ? `maple-plus-${e.maple_plus_plan_id}` : 'maple-plus',
          e.created_at || nowIso,
          e.maple_plus_expires_at,
          JSON.stringify({backfilledFrom: 'minecraft_entitlements'}),
          nowIso,
        ],
      );
    }
    const isBeta = e.beta_access === 1 || e.beta_access === true;
    if (isBeta) {
      await exec.execute(
        `INSERT INTO minecraft_entitlement_grants (
           id, minecraft_uuid, entitlement_type, item_key, source, status,
           granted_at, metadata_json, created_at, updated_at
         ) VALUES ($1, $2, 'beta_access', 'beta_access', 'admin_grant', 'active', $3, $4, $3, $5)
         ON CONFLICT (id) DO NOTHING`,
        [
          `ent_beta_${mcUuid}`,
          mcUuid,
          e.created_at || nowIso,
          JSON.stringify({backfilledFrom: 'minecraft_entitlements'}),
          nowIso,
        ],
      );
    }
  }

  const ownedCosRows = (await tableExists(exec, 'minecraft_owned_cosmetics'))
    ? await exec.queryAll<{
        id: string;
        minecraft_uuid: string;
        cosmetic_id: string;
        source_payment_id: string | null;
        tebex_transaction_id: string | null;
        status: string;
        granted_at: string;
        revoked_at: string | null;
      }>(
        `SELECT id, minecraft_uuid, cosmetic_id, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
         FROM minecraft_owned_cosmetics`,
      )
    : [];
  for (const c of ownedCosRows) {
    const mcUuid = c.minecraft_uuid.trim().toLowerCase().replace(/-/g, '');
    const src = c.tebex_transaction_id || c.source_payment_id ? 'tebex' : 'shards_purchase';
    await exec.execute(
      `INSERT INTO minecraft_entitlement_grants (
         id, minecraft_uuid, entitlement_type, item_key, source, status,
         tebex_transaction_id, payment_record_id, granted_at, revoked_at,
         metadata_json, created_at, updated_at
       ) VALUES ($1, $2, 'cosmetic', $3, $4, $5, $6, $7, $8, $9, $10, $8, $11)
       ON CONFLICT (id) DO NOTHING`,
      [
        `ent_cos_${c.id}`,
        mcUuid,
        c.cosmetic_id,
        src,
        c.status === 'revoked' ? 'revoked' : 'active',
        c.tebex_transaction_id,
        c.source_payment_id,
        c.granted_at || nowIso,
        c.revoked_at,
        JSON.stringify({ownedCosmeticId: c.id}),
        nowIso,
      ],
    );
  }
}

async function ensureClientPlatformPrerequisites(exec: SqlExecutor): Promise<void> {
  if (!(await tableExists(exec, 'store_cosmetic_catalog')) || !(await tableExists(exec, 'platform_feature_flags'))) {
    await ensureStoreCosmeticsAndFeatureFlagsSchema(exec);
  }
  if (
    !(await tableExists(exec, 'maple_badge_catalog')) ||
    !(await tableExists(exec, 'minecraft_owned_badges')) ||
    !(await tableExists(exec, 'minecraft_entitlement_grants'))
  ) {
    await ensureUnifiedPlatformSchema(exec);
  }
}

async function ensureExpandedTebexProductTypes(exec: SqlExecutor): Promise<void> {
  if (exec.dialect === 'postgres') {
    try {
      for (const tableName of ['tebex_product_mappings', 'tebex_checkout_sessions'] as const) {
        const constraints = await exec.queryAll<{conname: string}>(
          `SELECT c.conname
           FROM pg_constraint c
           JOIN pg_class t ON c.conrelid = t.oid
           JOIN pg_namespace n ON n.oid = t.relnamespace
           WHERE n.nspname = current_schema()
             AND t.relname = $1
             AND c.contype = 'c'
             AND pg_get_constraintdef(c.oid) LIKE '%product_type%'`,
          [tableName],
        );
        for (const row of constraints) {
          const safeName = row.conname.replace(/"/g, '""');
          await exec.execute(`ALTER TABLE ${tableName} DROP CONSTRAINT IF EXISTS "${safeName}"`);
        }
        await exec.execute(
          `ALTER TABLE ${tableName}
           ADD CONSTRAINT ${tableName}_product_type_check
           CHECK (product_type IN ('shards_bundle', 'maple_plus', 'cosmetic', 'cosmetic_bundle', 'badge'))`,
        );
      }
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('pg_constraint') && !msg.includes('information_schema')) {
        throw err;
      }
      // Falls through to SQLite rebuild when a test harness wraps SQLite with dialect='postgres'.
    }
  }

  const mappingsSchema = await exec.queryOne<{sql: string}>(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tebex_product_mappings'`,
  );
  if (mappingsSchema?.sql && !mappingsSchema.sql.includes('cosmetic_bundle')) {
    const existingCols = await getExistingColumnSet(exec, 'tebex_product_mappings');
    const copyCols = ['product_id', 'product_type', 'tebex_package_id', 'active', 'updated_by_user_id', 'updated_at'].filter(
      (c) => existingCols.has(c),
    );
    await exec.execute(`DROP TABLE IF EXISTS tebex_product_mappings_new`);
    await exec.execute(
      `CREATE TABLE tebex_product_mappings_new (
        product_id TEXT PRIMARY KEY,
        product_type TEXT NOT NULL CHECK (product_type IN ('shards_bundle', 'maple_plus', 'cosmetic', 'cosmetic_bundle', 'badge')),
        tebex_package_id TEXT,
        active INTEGER NOT NULL DEFAULT 0,
        updated_by_user_id TEXT,
        updated_at TEXT NOT NULL
      )`,
    );
    if (copyCols.length > 0) {
      const colList = copyCols.join(', ');
      await exec.execute(`INSERT INTO tebex_product_mappings_new (${colList}) SELECT ${colList} FROM tebex_product_mappings`);
    }
    await exec.execute(`DROP TABLE tebex_product_mappings`);
    await exec.execute(`ALTER TABLE tebex_product_mappings_new RENAME TO tebex_product_mappings`);
  }

  const checkoutSchema = await exec.queryOne<{sql: string}>(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tebex_checkout_sessions'`,
  );
  if (checkoutSchema?.sql && !checkoutSchema.sql.includes('cosmetic_bundle')) {
    const existingCols = await getExistingColumnSet(exec, 'tebex_checkout_sessions');
    const allCols = [
      'id',
      'user_id',
      'minecraft_uuid',
      'initiated_by_user_id',
      'product_id',
      'product_type',
      'tebex_package_id',
      'tebex_basket_ident',
      'checkout_url',
      'expected_amount_cents',
      'currency',
      'verification_token_hash',
      'status',
      'tebex_transaction_id',
      'tebex_recurring_reference',
      'created_at',
      'updated_at',
      'completed_at',
    ];
    const copyCols = allCols.filter((c) => existingCols.has(c));
    await exec.execute(`DROP TABLE IF EXISTS tebex_checkout_sessions_new`);
    await exec.execute(
      `CREATE TABLE tebex_checkout_sessions_new (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES maple_users(id) ON DELETE CASCADE,
        minecraft_uuid TEXT,
        initiated_by_user_id TEXT,
        product_id TEXT NOT NULL,
        product_type TEXT NOT NULL CHECK (product_type IN ('shards_bundle', 'maple_plus', 'cosmetic', 'cosmetic_bundle', 'badge')),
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
    );
    if (copyCols.length > 0) {
      const colList = copyCols.join(', ');
      await exec.execute(`INSERT INTO tebex_checkout_sessions_new (${colList}) SELECT ${colList} FROM tebex_checkout_sessions`);
    }
    await exec.execute(`DROP TABLE tebex_checkout_sessions`);
    await exec.execute(`ALTER TABLE tebex_checkout_sessions_new RENAME TO tebex_checkout_sessions`);
    await exec.execute(`CREATE INDEX IF NOT EXISTS idx_tebex_checkout_user_id ON tebex_checkout_sessions(user_id)`);
    await exec.execute(`CREATE INDEX IF NOT EXISTS idx_tebex_checkout_tx_id ON tebex_checkout_sessions(tebex_transaction_id)`);
  }
}

const CANONICAL_IDENTITY_ROLES: {
  id: string;
  slug: string;
  name: string;
  iconColorHex: string;
  iconColorName: string;
  iconAssetPath: string;
  displayOrder: number;
  isStaffRole: boolean;
  staffPanelRole: 'admin' | 'staff' | 'moderator' | null;
  description: string;
}[] = [
  {
    id: 'owner',
    slug: 'owner',
    name: 'Owner',
    iconColorHex: '#EF4444',
    iconColorName: 'Red',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    displayOrder: 10,
    isStaffRole: true,
    staffPanelRole: 'admin',
    description: 'Maple Client founder and root ecosystem owner.',
  },
  {
    id: 'manager',
    slug: 'manager',
    name: 'Manager',
    iconColorHex: '#EF4444',
    iconColorName: 'Red',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    displayOrder: 20,
    isStaffRole: true,
    staffPanelRole: 'admin',
    description: 'Senior Maple Client operations and team manager.',
  },
  {
    id: 'admin',
    slug: 'admin',
    name: 'Admin',
    iconColorHex: '#EF4444',
    iconColorName: 'Red',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    displayOrder: 30,
    isStaffRole: true,
    staffPanelRole: 'admin',
    description: 'Maple Client administrator.',
  },
  {
    id: 'development',
    slug: 'development',
    name: 'Development',
    iconColorHex: '#3B82F6',
    iconColorName: 'Blue',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.development,
    displayOrder: 40,
    isStaffRole: true,
    staffPanelRole: 'staff',
    description: 'Maple Client core engineering and mod development.',
  },
  {
    id: 'head',
    slug: 'head',
    name: 'Head',
    iconColorHex: '#EAB308',
    iconColorName: 'Yellow',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.head,
    displayOrder: 50,
    isStaffRole: true,
    staffPanelRole: 'staff',
    description: 'Maple Client department lead.',
  },
  {
    id: 'moderation',
    slug: 'moderation',
    name: 'Moderation',
    iconColorHex: '#06B6D4',
    iconColorName: 'Cyan',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
    displayOrder: 60,
    isStaffRole: true,
    staffPanelRole: 'moderator',
    description: 'Maple Client moderation and player safety team.',
  },
  {
    id: 'production',
    slug: 'production',
    name: 'Production',
    iconColorHex: '#22C55E',
    iconColorName: 'Green',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.production,
    displayOrder: 70,
    isStaffRole: true,
    staffPanelRole: 'staff',
    description: 'Maple cosmetics, media, and creative production team.',
  },
  {
    id: 'creator',
    slug: 'creator',
    name: 'Creator',
    iconColorHex: '#A855F7',
    iconColorName: 'Purple',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.creator,
    displayOrder: 80,
    isStaffRole: false,
    staffPanelRole: null,
    description: 'Verified Maple Client content creator.',
  },
  {
    id: 'partner',
    slug: 'partner',
    name: 'Partner',
    iconColorHex: '#D946EF',
    iconColorName: 'Magenta',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.partner,
    displayOrder: 90,
    isStaffRole: false,
    staffPanelRole: null,
    description: 'Official Maple Partner Server representative.',
  },
  {
    id: 'booster',
    slug: 'booster',
    name: 'Booster',
    iconColorHex: '#EC4899',
    iconColorName: 'Pink',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.booster,
    displayOrder: 95,
    isStaffRole: false,
    staffPanelRole: null,
    description: 'Maple Discord server booster.',
  },
  {
    id: 'player',
    slug: 'player',
    name: 'Player',
    iconColorHex: '#F4F4F5',
    iconColorName: 'Silver',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.regular_user,
    displayOrder: 999,
    isStaffRole: false,
    staffPanelRole: null,
    description: 'Verified Maple Client player identity.',
  },
];

async function syncCanonicalIdentityRoles(exec: SqlExecutor): Promise<void> {
  await ensureTableColumns(exec, 'maple_identity_roles', [
    {name: 'icon_asset_path', ddl: `icon_asset_path TEXT`},
  ]);

  const nowIso = new Date().toISOString();
  for (const r of CANONICAL_IDENTITY_ROLES) {
    await exec.execute(
      `INSERT INTO maple_identity_roles (
         id, slug, name, icon_color_hex, icon_color_name, icon_asset_path, display_order,
         is_staff_role, staff_panel_role, description, is_active, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $11)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         icon_color_hex = EXCLUDED.icon_color_hex,
         icon_color_name = EXCLUDED.icon_color_name,
         icon_asset_path = EXCLUDED.icon_asset_path,
         display_order = EXCLUDED.display_order,
         is_staff_role = EXCLUDED.is_staff_role,
         staff_panel_role = EXCLUDED.staff_panel_role,
         description = EXCLUDED.description,
         updated_at = EXCLUDED.updated_at`,
      [
        r.id,
        r.slug,
        r.name,
        r.iconColorHex,
        r.iconColorName,
        r.iconAssetPath,
        r.displayOrder,
        r.isStaffRole ? 1 : 0,
        r.staffPanelRole,
        r.description,
        nowIso,
      ],
    );
  }
}

async function ensureEcosystemTransformationSchema(exec: SqlExecutor): Promise<void> {
  await ensureClientPlatformPrerequisites(exec);

  // 1. Canonical Primary & Secondary Identity Roles
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_identity_roles (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      icon_color_hex TEXT NOT NULL,
      icon_color_name TEXT NOT NULL,
      icon_asset_path TEXT,
      display_order INTEGER NOT NULL DEFAULT 100,
      is_staff_role INTEGER NOT NULL DEFAULT 0,
      staff_panel_role TEXT CHECK (staff_panel_role IS NULL OR staff_panel_role IN ('player', 'moderator', 'staff', 'admin')),
      description TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await syncCanonicalIdentityRoles(exec);

  // Strictly at most one Primary Role per verified Minecraft UUID
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS minecraft_primary_roles (
      minecraft_uuid TEXT PRIMARY KEY,
      user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      role_id TEXT NOT NULL REFERENCES maple_identity_roles(id),
      assigned_by_user_id TEXT,
      assigned_by_handle TEXT,
      reason TEXT,
      assigned_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS minecraft_secondary_roles (
      id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL,
      user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      role_id TEXT NOT NULL REFERENCES maple_identity_roles(id),
      assigned_by_user_id TEXT,
      assigned_by_handle TEXT,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
      assigned_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      revoked_by_user_id TEXT,
      revoked_by_handle TEXT,
      revoked_reason TEXT
    )`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_mc_secondary_role_active
     ON minecraft_secondary_roles(minecraft_uuid, role_id)
     WHERE status = 'active'`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mc_secondary_role_uuid ON minecraft_secondary_roles(minecraft_uuid, status)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS role_assignment_audit_logs (
      id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL,
      target_user_id TEXT,
      target_username TEXT,
      actor_user_id TEXT NOT NULL,
      actor_handle TEXT NOT NULL,
      action_type TEXT NOT NULL CHECK (action_type IN ('assign_primary', 'change_primary', 'clear_primary', 'assign_secondary', 'revoke_secondary', 'expire_secondary')),
      role_id TEXT NOT NULL,
      previous_role_id TEXT,
      reason TEXT,
      expires_at TEXT,
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_role_audit_uuid ON role_assignment_audit_logs(minecraft_uuid, created_at DESC)`,
  );

  // Backfill existing admin/moderator linked identities into minecraft_primary_roles non-destructively
  if ((await tableExists(exec, 'linked_minecraft_identities')) && (await tableExists(exec, 'maple_users'))) {
    const staffLinkedRows = await exec.queryAll<{
      minecraft_uuid: string;
      user_id: string;
      role: string;
      ownership_verified: number | boolean;
    }>(
      `SELECT lmi.minecraft_uuid, lmi.user_id, u.role, lmi.ownership_verified
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE u.role IN ('admin', 'moderator')`,
    );
    const nowIso = new Date().toISOString();
    for (const row of staffLinkedRows) {
      if (row.ownership_verified !== 1 && row.ownership_verified !== true) continue;
      const normUuid = row.minecraft_uuid.trim().toLowerCase().replace(/-/g, '');
      const mappedRoleId = row.role === 'admin' ? 'admin' : 'moderation';
      await exec.execute(
        `INSERT INTO minecraft_primary_roles (
           minecraft_uuid, user_id, role_id, assigned_by_user_id, assigned_by_handle, reason, assigned_at, updated_at
         ) VALUES ($1, $2, $3, NULL, 'Migration0023', 'Backfilled from maple_users role', $4, $4)
         ON CONFLICT (minecraft_uuid) DO NOTHING`,
        [normUuid, row.user_id, mappedRoleId, nowIso],
      );
    }
  }

  // 2. Cosmetics catalog extensions (archive/restore, preview image, compatibility warnings)
  if (await tableExists(exec, 'store_cosmetic_catalog')) {
    await ensureTableColumns(exec, 'store_cosmetic_catalog', [
      {name: 'is_archived', ddl: `is_archived INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
      {name: 'archived_at', ddl: `archived_at TEXT`},
      {name: 'preview_image_data', ddl: `preview_image_data TEXT`},
      {name: 'compatibility_warnings_json', ddl: `compatibility_warnings_json TEXT NOT NULL DEFAULT '[]'`},
    ]);
    await exec.execute(
      `CREATE INDEX IF NOT EXISTS idx_store_cosmetic_catalog_archive
       ON store_cosmetic_catalog(is_archived, is_published, sort_order)`,
    );
  }

  // 3. Widen badge category & entitlement/badge source CHECK constraints (both PG and SQLite)
  await widenBadgeAndEntitlementConstraints(exec);

  if (await tableExists(exec, 'maple_badge_catalog')) {
    await ensureTableColumns(exec, 'maple_badge_catalog', [
      {name: 'icon_asset_url', ddl: `icon_asset_url TEXT`},
      {name: 'preview_image_url', ddl: `preview_image_url TEXT`},
      {name: 'acquisition_source', ddl: `acquisition_source TEXT NOT NULL DEFAULT 'staff_grant'`},
      {name: 'availability_condition', ddl: `availability_condition TEXT`},
      {name: 'associated_partner_id', ddl: `associated_partner_id TEXT`},
      {name: 'is_published', ddl: `is_published INTEGER NOT NULL DEFAULT 1`, isIntBool: true, defaultVal: '1'},
      {name: 'is_archived', ddl: `is_archived INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
      {name: 'archived_at', ddl: `archived_at TEXT`},
    ]);
  }

  // Deduplicate existing multi-equipped rows per player before creating partial unique index
  if (await tableExists(exec, 'minecraft_owned_badges')) {
    const equippedRows = await exec.queryAll<{
      id: string;
      minecraft_uuid: string;
      granted_at: string;
    }>(
      `SELECT id, minecraft_uuid, granted_at
       FROM minecraft_owned_badges
       WHERE equipped = 1 AND status = 'active'
       ORDER BY minecraft_uuid ASC, granted_at DESC, id ASC`,
    );
    const seenEquippedUuids = new Set<string>();
    for (const row of equippedRows) {
      if (!seenEquippedUuids.has(row.minecraft_uuid)) {
        seenEquippedUuids.add(row.minecraft_uuid);
      } else {
        await exec.execute(`UPDATE minecraft_owned_badges SET equipped = 0 WHERE id = $1`, [row.id]);
      }
    }
    await exec.execute(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_mc_one_equipped_badge
       ON minecraft_owned_badges(minecraft_uuid)
       WHERE equipped = 1 AND status = 'active'`,
    );
  }

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS badge_ownership_history (
      id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL,
      badge_id TEXT NOT NULL,
      action_type TEXT NOT NULL CHECK (action_type IN ('granted', 'revoked', 'equipped', 'unequipped', 'expired', 'partner_granted', 'partner_revoked', 'tebex_granted', 'tebex_revoked')),
      source TEXT,
      actor_user_id TEXT,
      actor_handle TEXT,
      partner_server_id TEXT,
      reason TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_badge_history_lookup ON badge_ownership_history(badge_id, created_at DESC)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_badge_history_uuid ON badge_ownership_history(minecraft_uuid, created_at DESC)`,
  );

  // 4. Partner Servers & Trusted Server-to-Server Plugin Integrations
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS partner_servers (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      logo_url TEXT,
      description TEXT NOT NULL DEFAULT '',
      minecraft_address TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'community',
      website_url TEXT,
      discord_invite TEXT,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
      is_featured INTEGER NOT NULL DEFAULT 0,
      display_priority INTEGER NOT NULL DEFAULT 100,
      partner_badge_id TEXT REFERENCES maple_badge_catalog(id) ON DELETE SET NULL,
      badge_policy TEXT NOT NULL DEFAULT 'first_join' CHECK (badge_policy IN ('none', 'first_join', 'min_visits', 'only_while_active')),
      badge_min_visits INTEGER NOT NULL DEFAULT 1,
      revoke_badge_when_inactive INTEGER NOT NULL DEFAULT 0,
      created_by_user_id TEXT,
      archived_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_partner_servers_status ON partner_servers(status, is_featured, display_priority)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS partner_server_integrations (
      id TEXT PRIMARY KEY,
      partner_server_id TEXT NOT NULL REFERENCES partner_servers(id) ON DELETE CASCADE,
      label TEXT NOT NULL DEFAULT 'Primary Plugin Key',
      key_id TEXT NOT NULL UNIQUE,
      secret_ciphertext TEXT NOT NULL,
      secret_preview TEXT NOT NULL,
      allowed_scopes_json TEXT NOT NULL DEFAULT '["join_event","badge_eligibility"]',
      is_enabled INTEGER NOT NULL DEFAULT 1,
      last_used_at TEXT,
      last_event_id TEXT,
      created_by_user_id TEXT,
      created_by_handle TEXT,
      revoked_at TEXT,
      revoked_by_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_partner_integrations_server ON partner_server_integrations(partner_server_id, is_enabled)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS partner_integration_events (
      id TEXT PRIMARY KEY,
      partner_server_id TEXT NOT NULL REFERENCES partner_servers(id) ON DELETE CASCADE,
      integration_id TEXT REFERENCES partner_server_integrations(id) ON DELETE SET NULL,
      event_id TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK (event_type IN ('player_join', 'player_quit', 'heartbeat', 'badge_sync')),
      minecraft_uuid TEXT,
      minecraft_username TEXT,
      event_timestamp TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      processing_result TEXT NOT NULL DEFAULT 'accepted',
      badge_granted_id TEXT,
      source_ip TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (partner_server_id, event_id)
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_partner_events_recent ON partner_integration_events(partner_server_id, created_at DESC)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS partner_player_visits (
      partner_server_id TEXT NOT NULL REFERENCES partner_servers(id) ON DELETE CASCADE,
      minecraft_uuid TEXT NOT NULL,
      last_username TEXT,
      visit_count INTEGER NOT NULL DEFAULT 0,
      first_joined_at TEXT NOT NULL,
      last_joined_at TEXT NOT NULL,
      badge_granted_at TEXT,
      PRIMARY KEY (partner_server_id, minecraft_uuid)
    )`,
  );
}

async function widenBadgeAndEntitlementConstraints(exec: SqlExecutor): Promise<void> {
  if (exec.dialect === 'postgres') {
    try {
      const specs: {table: string; keyword: string; name: string; checkSql: string}[] = [
        {
          table: 'maple_badge_catalog',
          keyword: 'category',
          name: 'maple_badge_catalog_category_check',
          checkSql: `CHECK (category IN ('staff', 'partner', 'subscription', 'purchasable', 'earned', 'event', 'special', 'creator', 'community'))`,
        },
        {
          table: 'minecraft_owned_badges',
          keyword: 'source',
          name: 'minecraft_owned_badges_source_check',
          checkSql: `CHECK (source IN ('tebex', 'admin_grant', 'shards_purchase', 'system_role', 'migration', 'partner_plugin'))`,
        },
        {
          table: 'minecraft_entitlement_grants',
          keyword: 'source',
          name: 'minecraft_entitlement_grants_source_check',
          checkSql: `CHECK (source IN ('tebex', 'admin_grant', 'shards_purchase', 'gift', 'migration', 'partner_plugin', 'free_campaign_claim'))`,
        },
      ];
      for (const s of specs) {
        if (!(await tableExists(exec, s.table))) continue;
        const constraints = await exec.queryAll<{conname: string}>(
          `SELECT c.conname
           FROM pg_constraint c
           JOIN pg_class t ON c.conrelid = t.oid
           JOIN pg_namespace n ON n.oid = t.relnamespace
           WHERE n.nspname = current_schema()
             AND t.relname = $1
             AND c.contype = 'c'
             AND pg_get_constraintdef(c.oid) LIKE $2`,
          [s.table, `%${s.keyword}%`],
        );
        for (const row of constraints) {
          const safeName = row.conname.replace(/"/g, '""');
          await exec.execute(`ALTER TABLE ${s.table} DROP CONSTRAINT IF EXISTS "${safeName}"`);
        }
        await exec.execute(`ALTER TABLE ${s.table} ADD CONSTRAINT ${s.name} ${s.checkSql}`);
      }
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('pg_constraint') && !msg.includes('information_schema')) {
        throw err;
      }
    }
  }

  await exec.execute(`PRAGMA foreign_keys = OFF`);
  try {
    const badgeSchema = await exec.queryOne<{sql: string}>(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'maple_badge_catalog'`,
    );
    if (badgeSchema?.sql && !badgeSchema.sql.includes("'event'")) {
      const existingCols = await getExistingColumnSet(exec, 'maple_badge_catalog');
      const allCols = [
        'id', 'name', 'category', 'color_hex', 'color_token', 'icon_key', 'description',
        'tebex_package_id', 'price_shards', 'price_usd_cents', 'is_purchasable', 'is_public',
        'priority', 'is_active', 'created_at', 'updated_at',
        'icon_asset_url', 'preview_image_url', 'acquisition_source', 'availability_condition',
        'associated_partner_id', 'is_published', 'is_archived', 'archived_at',
      ];
      const copyCols = allCols.filter((c) => existingCols.has(c));
      await exec.execute(`DROP TABLE IF EXISTS maple_badge_catalog_v0023`);
      await exec.execute(
        `CREATE TABLE maple_badge_catalog_v0023 (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          category TEXT NOT NULL CHECK (category IN ('staff', 'partner', 'subscription', 'purchasable', 'earned', 'event', 'special', 'creator', 'community')),
          color_hex TEXT NOT NULL,
          color_token TEXT NOT NULL,
          icon_key TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          tebex_package_id TEXT,
          price_shards INTEGER NOT NULL DEFAULT 0,
          price_usd_cents INTEGER NOT NULL DEFAULT 0,
          is_purchasable INTEGER NOT NULL DEFAULT 0,
          is_public INTEGER NOT NULL DEFAULT 1,
          priority INTEGER NOT NULL DEFAULT 100,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          icon_asset_url TEXT,
          preview_image_url TEXT,
          acquisition_source TEXT NOT NULL DEFAULT 'staff_grant',
          availability_condition TEXT,
          associated_partner_id TEXT,
          is_published INTEGER NOT NULL DEFAULT 1,
          is_archived INTEGER NOT NULL DEFAULT 0,
          archived_at TEXT
        )`,
      );
      if (copyCols.length > 0) {
        const colList = copyCols.join(', ');
        await exec.execute(
          `INSERT INTO maple_badge_catalog_v0023 (${colList}) SELECT ${colList} FROM maple_badge_catalog`,
        );
      }
      await exec.execute(`DROP TABLE maple_badge_catalog`);
      await exec.execute(`ALTER TABLE maple_badge_catalog_v0023 RENAME TO maple_badge_catalog`);
    }

    const ownedBadgeSchema = await exec.queryOne<{sql: string}>(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'minecraft_owned_badges'`,
    );
    if (ownedBadgeSchema?.sql && !ownedBadgeSchema.sql.includes("'partner_plugin'")) {
      const existingCols = await getExistingColumnSet(exec, 'minecraft_owned_badges');
      const allCols = [
        'id', 'minecraft_uuid', 'badge_id', 'source', 'status', 'equipped',
        'granted_by_user_id', 'granted_at', 'expires_at', 'revoked_at',
        'revoked_by_user_id', 'revoked_reason', 'metadata_json',
      ];
      const copyCols = allCols.filter((c) => existingCols.has(c));
      await exec.execute(`DROP TABLE IF EXISTS minecraft_owned_badges_v0023`);
      await exec.execute(
        `CREATE TABLE minecraft_owned_badges_v0023 (
          id TEXT PRIMARY KEY,
          minecraft_uuid TEXT NOT NULL,
          badge_id TEXT NOT NULL REFERENCES maple_badge_catalog(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('tebex', 'admin_grant', 'shards_purchase', 'system_role', 'migration', 'partner_plugin')),
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
          equipped INTEGER NOT NULL DEFAULT 0,
          granted_by_user_id TEXT,
          granted_at TEXT NOT NULL,
          expires_at TEXT,
          revoked_at TEXT,
          revoked_by_user_id TEXT,
          revoked_reason TEXT,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          UNIQUE (minecraft_uuid, badge_id, source)
        )`,
      );
      if (copyCols.length > 0) {
        const colList = copyCols.join(', ');
        await exec.execute(
          `INSERT INTO minecraft_owned_badges_v0023 (${colList}) SELECT ${colList} FROM minecraft_owned_badges`,
        );
      }
      await exec.execute(`DROP TABLE minecraft_owned_badges`);
      await exec.execute(`ALTER TABLE minecraft_owned_badges_v0023 RENAME TO minecraft_owned_badges`);
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_mc_owned_badges_uuid ON minecraft_owned_badges(minecraft_uuid, status)`,
      );
    }

    const grantsSchema = await exec.queryOne<{sql: string}>(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'minecraft_entitlement_grants'`,
    );
    if (grantsSchema?.sql && !grantsSchema.sql.includes("'partner_plugin'")) {
      const existingCols = await getExistingColumnSet(exec, 'minecraft_entitlement_grants');
      const allCols = [
        'id', 'minecraft_uuid', 'entitlement_type', 'item_key', 'source', 'status',
        'tebex_transaction_id', 'tebex_package_id', 'payment_record_id', 'granted_by_user_id',
        'granted_at', 'expires_at', 'revoked_at', 'revoked_by_user_id', 'revoked_reason',
        'metadata_json', 'created_at', 'updated_at',
      ];
      const copyCols = allCols.filter((c) => existingCols.has(c));
      await exec.execute(`DROP TABLE IF EXISTS minecraft_entitlement_grants_v0023`);
      await exec.execute(
        `CREATE TABLE minecraft_entitlement_grants_v0023 (
          id TEXT PRIMARY KEY,
          minecraft_uuid TEXT NOT NULL,
          entitlement_type TEXT NOT NULL CHECK (entitlement_type IN ('maple_plus', 'cosmetic', 'cosmetic_bundle', 'badge', 'beta_access', 'creator_perk', 'partner_perk')),
          item_key TEXT NOT NULL,
          source TEXT NOT NULL CHECK (source IN ('tebex', 'admin_grant', 'shards_purchase', 'gift', 'migration', 'partner_plugin', 'free_campaign_claim')),
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
          tebex_transaction_id TEXT,
          tebex_package_id TEXT,
          payment_record_id TEXT,
          granted_by_user_id TEXT,
          granted_at TEXT NOT NULL,
          expires_at TEXT,
          revoked_at TEXT,
          revoked_by_user_id TEXT,
          revoked_reason TEXT,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`,
      );
      if (copyCols.length > 0) {
        const colList = copyCols.join(', ');
        await exec.execute(
          `INSERT INTO minecraft_entitlement_grants_v0023 (${colList}) SELECT ${colList} FROM minecraft_entitlement_grants`,
        );
      }
      await exec.execute(`DROP TABLE minecraft_entitlement_grants`);
      await exec.execute(`ALTER TABLE minecraft_entitlement_grants_v0023 RENAME TO minecraft_entitlement_grants`);
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_mc_ent_grants_uuid ON minecraft_entitlement_grants(minecraft_uuid, entitlement_type, status)`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_mc_ent_grants_tebex_tx ON minecraft_entitlement_grants(tebex_transaction_id)`,
      );
      await exec.execute(
        `CREATE INDEX IF NOT EXISTS idx_mc_ent_grants_payment_id ON minecraft_entitlement_grants(payment_record_id)`,
      );
    }
  } finally {
    await exec.execute(`PRAGMA foreign_keys = ON`);
  }
}

async function ensurePartnerBadgeCampaignsSchema(exec: SqlExecutor): Promise<void> {
  await ensureClientPlatformPrerequisites(exec);
  if (!(await tableExists(exec, 'partner_servers'))) {
    await ensureEcosystemTransformationSchema(exec);
  }

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS partner_badge_campaigns (
      id TEXT PRIMARY KEY,
      partner_server_id TEXT NOT NULL REFERENCES partner_servers(id) ON DELETE CASCADE,
      badge_id TEXT NOT NULL REFERENCES maple_badge_catalog(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      required_playtime_minutes INTEGER NOT NULL DEFAULT 0,
      playtime_mode TEXT NOT NULL DEFAULT 'cumulative' CHECK (playtime_mode IN ('cumulative', 'continuous')),
      min_separate_visits INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'extended', 'ended')),
      retain_after_end INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT,
      updated_by_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_partner_campaigns_server
     ON partner_badge_campaigns(partner_server_id, status, ends_at)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS partner_player_sessions (
      id TEXT PRIMARY KEY,
      partner_server_id TEXT NOT NULL REFERENCES partner_servers(id) ON DELETE CASCADE,
      integration_id TEXT REFERENCES partner_server_integrations(id) ON DELETE SET NULL,
      campaign_id TEXT NOT NULL REFERENCES partner_badge_campaigns(id) ON DELETE CASCADE,
      minecraft_uuid TEXT NOT NULL,
      minecraft_username TEXT,
      server_session_id TEXT,
      started_at TEXT NOT NULL,
      last_heartbeat_at TEXT NOT NULL,
      ended_at TEXT,
      eligible_seconds INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'invalidated')),
      join_event_id TEXT,
      quit_event_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_partner_open_session
     ON partner_player_sessions(partner_server_id, campaign_id, minecraft_uuid)
     WHERE status = 'open'`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_partner_sessions_lookup
     ON partner_player_sessions(campaign_id, minecraft_uuid, status)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS partner_campaign_progress (
      partner_server_id TEXT NOT NULL REFERENCES partner_servers(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES partner_badge_campaigns(id) ON DELETE CASCADE,
      minecraft_uuid TEXT NOT NULL,
      last_username TEXT,
      eligible_seconds_total INTEGER NOT NULL DEFAULT 0,
      max_continuous_seconds INTEGER NOT NULL DEFAULT 0,
      separate_visit_count INTEGER NOT NULL DEFAULT 0,
      visit_dates_json TEXT NOT NULL DEFAULT '[]',
      eligible_unlocked INTEGER NOT NULL DEFAULT 0,
      badge_granted_at TEXT,
      entitlement_grant_id TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, minecraft_uuid)
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_partner_campaign_progress_uuid
     ON partner_campaign_progress(minecraft_uuid, partner_server_id)`,
  );
}

async function ensureSeparateMapleIconsAndEmptyBadgesSchema(exec: SqlExecutor): Promise<void> {
  await ensureClientPlatformPrerequisites(exec);
  if (!(await tableExists(exec, 'maple_identity_roles')) || !(await tableExists(exec, 'partner_servers'))) {
    await ensureEcosystemTransformationSchema(exec);
  }

  // 1. Sync official Maple Icon PNG asset paths + Booster role cleanly
  if (await tableExists(exec, 'maple_identity_roles')) {
    await syncCanonicalIdentityRoles(exec);
  }

  // 2. Extend maple_badge_catalog for manual 7-step creation workflow (image upload, partner/event association, deadline, publish lifecycle)
  if (await tableExists(exec, 'maple_badge_catalog')) {
    await ensureTableColumns(exec, 'maple_badge_catalog', [
      {name: 'association_type', ddl: `association_type TEXT NOT NULL DEFAULT 'event'`},
      {name: 'event_name', ddl: `event_name TEXT`},
      {name: 'campaign_deadline_at', ddl: `campaign_deadline_at TEXT`},
      {name: 'image_data_uri', ddl: `image_data_uri TEXT`},
      {name: 'image_mime_type', ddl: `image_mime_type TEXT`},
      {name: 'image_sha256', ddl: `image_sha256 TEXT`},
      {name: 'published_at', ddl: `published_at TEXT`},
      {name: 'is_published', ddl: `is_published INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
    ]);

    const nowIso = new Date().toISOString();

    // Remove/deactivate legacy auto-seeded role & +Maple synthetic badges safely without touching paid/Tebex history
    for (const legacyId of LEGACY_SYNTHETIC_ROLE_BADGE_IDS) {
      if (await tableExists(exec, 'minecraft_owned_badges')) {
        await exec.execute(
          `UPDATE minecraft_owned_badges
           SET status = 'revoked',
               equipped = 0,
               revoked_at = COALESCE(revoked_at, $1),
               revoked_reason = COALESCE(revoked_reason, 'Separated Official Maple Icons from Player Badges (0025)')
           WHERE badge_id = $2
             AND source IN ('system_role', 'admin_grant', 'migration')
             AND status = 'active'`,
          [nowIso, legacyId],
        );
      }

      if (await tableExists(exec, 'minecraft_entitlement_grants')) {
        await exec.execute(
          `UPDATE minecraft_entitlement_grants
           SET status = 'revoked',
               revoked_at = COALESCE(revoked_at, $1),
               revoked_reason = COALESCE(revoked_reason, 'Separated Official Maple Icons from Player Badges (0025)'),
               updated_at = $1
           WHERE entitlement_type = 'badge'
             AND item_key = $2
             AND source IN ('admin_grant', 'migration')
             AND status = 'active'`,
          [nowIso, legacyId],
        );
      }

      // Check if any real paid / Tebex / shards_purchase / campaign grant references this ID
      let hasPaidOrCampaignRef = false;
      if (await tableExists(exec, 'minecraft_owned_badges')) {
        const paidRow = await exec.queryOne<{cnt: number | string}>(
          `SELECT COUNT(*) AS cnt FROM minecraft_owned_badges
           WHERE badge_id = $1 AND source IN ('tebex', 'shards_purchase')`,
          [legacyId],
        );
        if (Number(paidRow?.cnt ?? 0) > 0) hasPaidOrCampaignRef = true;
      }
      if (!hasPaidOrCampaignRef && (await tableExists(exec, 'payment_records'))) {
        const payRow = await exec.queryOne<{cnt: number | string}>(
          `SELECT COUNT(*) AS cnt FROM payment_records WHERE bundle_id = $1`,
          [legacyId],
        );
        if (Number(payRow?.cnt ?? 0) > 0) hasPaidOrCampaignRef = true;
      }
      if (!hasPaidOrCampaignRef && (await tableExists(exec, 'partner_badge_campaigns'))) {
        const campRow = await exec.queryOne<{cnt: number | string}>(
          `SELECT COUNT(*) AS cnt FROM partner_badge_campaigns WHERE badge_id = $1`,
          [legacyId],
        );
        if (Number(campRow?.cnt ?? 0) > 0) hasPaidOrCampaignRef = true;
      }

      if (!hasPaidOrCampaignRef) {
        if (await tableExists(exec, 'partner_servers')) {
          await exec.execute(
            `UPDATE partner_servers SET partner_badge_id = NULL WHERE partner_badge_id = $1`,
            [legacyId],
          );
        }
        if (await tableExists(exec, 'minecraft_owned_badges')) {
          await exec.execute(
            `DELETE FROM minecraft_owned_badges WHERE badge_id = $1`,
            [legacyId],
          );
        }
        await exec.execute(`DELETE FROM maple_badge_catalog WHERE id = $1`, [legacyId]);
      } else {
        await exec.execute(
          `UPDATE maple_badge_catalog
           SET is_active = 0,
               is_published = 0,
               is_public = 0,
               is_purchasable = 0,
               is_archived = 1,
               archived_at = COALESCE(archived_at, $1),
               updated_at = $1
           WHERE id = $2`,
          [nowIso, legacyId],
        );
      }
    }
  }
}

async function ensureFriendsPresenceChatSchema(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_social_privacy_settings (
      minecraft_uuid TEXT PRIMARY KEY,
      friend_requests_policy TEXT NOT NULL DEFAULT 'everyone' CHECK (friend_requests_policy IN ('everyone', 'friends_of_friends', 'nobody')),
      presence_policy TEXT NOT NULL DEFAULT 'friends' CHECK (presence_policy IN ('everyone', 'friends', 'nobody')),
      dm_policy TEXT NOT NULL DEFAULT 'friends' CHECK (dm_policy IN ('everyone', 'friends', 'nobody')),
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_friend_requests (
      id TEXT PRIMARY KEY,
      sender_uuid TEXT NOT NULL,
      recipient_uuid TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      responded_at TEXT
    )`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_req_active_pair
     ON maple_friend_requests(sender_uuid, recipient_uuid)
     WHERE status = 'pending'`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_friend_req_recipient
     ON maple_friend_requests(recipient_uuid, status, created_at)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_friend_req_sender
     ON maple_friend_requests(sender_uuid, status, created_at)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_friendships (
      id TEXT PRIMARY KEY,
      user_a_uuid TEXT NOT NULL,
      user_b_uuid TEXT NOT NULL,
      initiated_by_uuid TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (user_a_uuid, user_b_uuid)
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_friendships_a
     ON maple_friendships(user_a_uuid, created_at)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_friendships_b
     ON maple_friendships(user_b_uuid, created_at)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_player_blocks (
      blocker_uuid TEXT NOT NULL,
      blocked_uuid TEXT NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (blocker_uuid, blocked_uuid)
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_blocks_blocked
     ON maple_player_blocks(blocked_uuid)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_player_presence (
      minecraft_uuid TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'away', 'offline')),
      client_surface TEXT NOT NULL DEFAULT 'launcher' CHECK (client_surface IN ('launcher', 'mod', 'web')),
      server_address TEXT,
      last_heartbeat_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_presence_expires
     ON maple_player_presence(expires_at, status)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_dm_conversations (
      id TEXT PRIMARY KEY,
      participant_a_uuid TEXT NOT NULL,
      participant_b_uuid TEXT NOT NULL,
      last_message_id TEXT,
      last_message_preview TEXT,
      last_message_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (participant_a_uuid, participant_b_uuid)
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_dm_conv_a
     ON maple_dm_conversations(participant_a_uuid, updated_at)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_dm_conv_b
     ON maple_dm_conversations(participant_b_uuid, updated_at)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_dm_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES maple_dm_conversations(id) ON DELETE CASCADE,
      sender_uuid TEXT NOT NULL,
      recipient_uuid TEXT NOT NULL,
      body TEXT NOT NULL,
      client_nonce TEXT,
      created_at TEXT NOT NULL,
      edited_at TEXT,
      deleted_at TEXT
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_dm_messages_conv_cursor
     ON maple_dm_messages(conversation_id, created_at DESC, id DESC)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_dm_messages_recipient_created
     ON maple_dm_messages(recipient_uuid, created_at DESC)`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_dm_messages_idempotency
     ON maple_dm_messages(conversation_id, sender_uuid, client_nonce)
     WHERE client_nonce IS NOT NULL`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_dm_read_states (
      conversation_id TEXT NOT NULL REFERENCES maple_dm_conversations(id) ON DELETE CASCADE,
      minecraft_uuid TEXT NOT NULL,
      last_read_message_id TEXT,
      last_read_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (conversation_id, minecraft_uuid)
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_social_reports (
      id TEXT PRIMARY KEY,
      reporter_uuid TEXT NOT NULL,
      reported_uuid TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('spam', 'harassment', 'impersonation', 'scam', 'inappropriate_content', 'other')),
      reason TEXT NOT NULL,
      conversation_id TEXT,
      message_id TEXT,
      message_excerpt TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
      reviewed_by_user_id TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_social_reports_status
     ON maple_social_reports(status, created_at DESC)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_social_reports_reported
     ON maple_social_reports(reported_uuid, created_at DESC)`,
  );
}

async function repairLegacy0006And0007Objects(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS staff_accessibility_preferences (
      user_id TEXT PRIMARY KEY REFERENCES maple_users(id) ON DELETE CASCADE,
      text_scale INTEGER NOT NULL DEFAULT 100,
      high_contrast INTEGER NOT NULL DEFAULT 0,
      reduced_motion INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`,
  );
  await ensureTableColumns(exec, 'maple_users', [
    {name: 'maple_plus_plan_id', ddl: `maple_plus_plan_id TEXT`},
    {name: 'maple_plus_expires_at', ddl: `maple_plus_expires_at TEXT`},
  ]);
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS panel_access_emails (
      email_lower TEXT PRIMARY KEY,
      role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('moderator', 'staff', 'admin')),
      granted_by_user_id TEXT,
      granted_by_handle TEXT,
      created_at TEXT NOT NULL
    )`,
  );
}

async function ensureR2CosmeticAssetMetadataSchema(exec: SqlExecutor): Promise<void> {
  if (!(await tableExists(exec, 'store_cosmetic_catalog'))) {
    await ensureStoreCosmeticsAndFeatureFlagsSchema(exec);
  }
  await ensureTableColumns(exec, 'store_cosmetic_catalog', [
    {name: 'storage_backend', ddl: `storage_backend TEXT NOT NULL DEFAULT 'database'`},
    {name: 'model_storage_key', ddl: `model_storage_key TEXT`},
    {name: 'model_url', ddl: `model_url TEXT`},
    {name: 'model_sha256', ddl: `model_sha256 TEXT`},
    {name: 'model_byte_length', ddl: `model_byte_length INTEGER`},
    {name: 'asset_version', ddl: `asset_version TEXT`},
    {name: 'primary_texture_storage_key', ddl: `primary_texture_storage_key TEXT`},
    {name: 'primary_texture_url', ddl: `primary_texture_url TEXT`},
    {name: 'primary_texture_sha256', ddl: `primary_texture_sha256 TEXT`},
    {name: 'primary_texture_content_type', ddl: `primary_texture_content_type TEXT`},
    {name: 'primary_texture_byte_length', ddl: `primary_texture_byte_length INTEGER`},
    {name: 'textures_manifest_json', ddl: `textures_manifest_json TEXT`},
    {name: 'preview_storage_key', ddl: `preview_storage_key TEXT`},
    {name: 'preview_url', ddl: `preview_url TEXT`},
    {name: 'preview_sha256', ddl: `preview_sha256 TEXT`},
    {name: 'preview_byte_length', ddl: `preview_byte_length INTEGER`},
    {name: 'thumbnail_storage_key', ddl: `thumbnail_storage_key TEXT`},
    {name: 'thumbnail_url', ddl: `thumbnail_url TEXT`},
    {name: 'thumbnail_sha256', ddl: `thumbnail_sha256 TEXT`},
    {name: 'thumbnail_byte_length', ddl: `thumbnail_byte_length INTEGER`},
    {name: 'is_animated', ddl: `is_animated INTEGER NOT NULL DEFAULT 0`, isIntBool: true, defaultVal: '0'},
    {name: 'animation_sprite_storage_key', ddl: `animation_sprite_storage_key TEXT`},
    {name: 'animation_sprite_url', ddl: `animation_sprite_url TEXT`},
    {name: 'animation_sprite_sha256', ddl: `animation_sprite_sha256 TEXT`},
    {name: 'animation_sprite_byte_length', ddl: `animation_sprite_byte_length INTEGER`},
    {name: 'animation_metadata_json', ddl: `animation_metadata_json TEXT`},
    {name: 'r2_synced_at', ddl: `r2_synced_at TEXT`},
  ], {fatal: true});
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_store_cosmetic_catalog_storage
     ON store_cosmetic_catalog(storage_backend, is_published, is_archived)`,
  );
}

async function ensureCosmeticDiscountsAndGiftingSchema(exec: SqlExecutor): Promise<void> {
  if (!(await tableExists(exec, 'store_cosmetic_catalog'))) {
    await ensureStoreCosmeticsAndFeatureFlagsSchema(exec);
  }
  await ensureTableColumns(exec, 'store_cosmetic_catalog', [
    {name: 'original_price_shards', ddl: `original_price_shards INTEGER`},
    {name: 'original_price_usd_cents', ddl: `original_price_usd_cents INTEGER`},
  ]);

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS cosmetic_gift_records (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT,
      sender_user_id TEXT NOT NULL,
      sender_minecraft_uuid TEXT NOT NULL,
      sender_username TEXT NOT NULL,
      recipient_user_id TEXT,
      recipient_minecraft_uuid TEXT NOT NULL,
      recipient_username TEXT NOT NULL,
      cosmetic_id TEXT NOT NULL,
      cosmetic_name TEXT NOT NULL,
      price_shards INTEGER NOT NULL,
      message TEXT,
      ledger_id TEXT,
      entitlement_grant_id TEXT,
      status TEXT NOT NULL DEFAULT 'delivered' CHECK (status IN ('delivered', 'failed', 'refunded')),
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_cosmetic_gifts_sender_idem
     ON cosmetic_gift_records(sender_user_id, idempotency_key)
     WHERE idempotency_key IS NOT NULL`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_cosmetic_gifts_sender
     ON cosmetic_gift_records(sender_user_id, created_at DESC)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_cosmetic_gifts_recipient_uuid
     ON cosmetic_gift_records(recipient_minecraft_uuid, created_at DESC)`,
  );
}

async function ensurePunishmentTypesIpAndNotificationsSchema(exec: SqlExecutor): Promise<void> {
  if (!(await tableExists(exec, 'maple_punishments'))) {
    await ensureExtendedIconsAndPunishmentsSchema(exec);
  }
  await ensureTableColumns(exec, 'maple_punishments', [
    {name: 'target_ip', ddl: `target_ip TEXT`},
    {name: 'notify_discord_status', ddl: `notify_discord_status TEXT`},
    {name: 'notify_email_status', ddl: `notify_email_status TEXT`},
  ]);
  await ensureTableColumns(exec, 'maple_users', [
    {name: 'punishment_notify_preference', ddl: `punishment_notify_preference TEXT NOT NULL DEFAULT 'both'`},
  ]);
  if (await tableExists(exec, 'maple_punishment_reasons')) {
    await ensureTableColumns(exec, 'maple_punishment_reasons', [
      {
        name: 'max_offense_policy_json',
        ddl: `max_offense_policy_json TEXT NOT NULL DEFAULT '{"mode":"repeat_last"}'`,
      },
    ]);
  }
  if (await tableExists(exec, 'support_tickets')) {
    await ensureTableColumns(exec, 'support_tickets', [
      {name: 'appeal_punishment_id', ddl: `appeal_punishment_id TEXT`},
      {name: 'appeal_punishment_code', ddl: `appeal_punishment_code TEXT`},
      {name: 'appeal_snapshot_json', ddl: `appeal_snapshot_json TEXT`},
    ]);
    await exec.execute(
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_appeal_punishment ON support_tickets(appeal_punishment_id)`,
    );
  }

  if (exec.dialect === 'sqlite') {
    const masterRow = await exec.queryOne<{sql: string}>(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'maple_punishments'`,
    );
    const punSql = masterRow?.sql ?? '';
    if (punSql && (!punSql.includes("'chat_block'") || !punSql.includes("'account'"))) {
      await exec.execute(`PRAGMA foreign_keys = OFF`);
      try {
        await exec.execute(`DROP TABLE IF EXISTS maple_punishments_v0031`);
        await exec.execute(
          `CREATE TABLE maple_punishments_v0031 (
            id TEXT PRIMARY KEY,
            punishment_number INTEGER,
            punishment_code TEXT UNIQUE,
            link_group_id TEXT NOT NULL,
            target_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
            target_handle TEXT,
            target_email TEXT,
            target_discord_id TEXT,
            target_discord_username TEXT,
            target_minecraft_uuid TEXT,
            target_minecraft_username TEXT,
            target_ip TEXT,
            punishment_type TEXT NOT NULL CHECK (punishment_type IN ('warning', 'mute', 'kick', 'temp_ban', 'perm_ban', 'block', 'temp_block', 'chat_block', 'blacklist')),
            platform TEXT NOT NULL CHECK (platform IN ('discord', 'account', 'support')),
            reason_id TEXT,
            offense_number INTEGER NOT NULL DEFAULT 1,
            reasons_json TEXT NOT NULL DEFAULT '[]',
            reason_text TEXT NOT NULL,
            duration_minutes INTEGER,
            expires_at TEXT,
            status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'appealed')),
            notify_discord_status TEXT,
            notify_email_status TEXT,
            issued_by_user_id TEXT,
            issued_by_handle TEXT NOT NULL,
            revoked_by_user_id TEXT,
            revoked_by_handle TEXT,
            revoked_reason TEXT,
            revoked_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )`,
        );
        await exec.execute(
          `INSERT INTO maple_punishments_v0031 (
             id, punishment_number, punishment_code, link_group_id,
             target_user_id, target_handle, target_email,
             target_discord_id, target_discord_username,
             target_minecraft_uuid, target_minecraft_username,
             target_ip, punishment_type, platform, reason_id, offense_number,
             reasons_json, reason_text, duration_minutes, expires_at, status,
             notify_discord_status, notify_email_status,
             issued_by_user_id, issued_by_handle,
             revoked_by_user_id, revoked_by_handle, revoked_reason, revoked_at,
             created_at, updated_at
           )
           SELECT
             id, punishment_number, punishment_code, link_group_id,
             target_user_id, target_handle, target_email,
             target_discord_id, target_discord_username,
             target_minecraft_uuid, target_minecraft_username,
             target_ip, punishment_type,
             CASE WHEN platform IN ('client', 'website') THEN 'account' ELSE platform END,
             reason_id, COALESCE(offense_number, 1),
             reasons_json, reason_text, duration_minutes, expires_at, status,
             notify_discord_status, notify_email_status,
             issued_by_user_id, issued_by_handle,
             revoked_by_user_id, revoked_by_handle, revoked_reason, revoked_at,
             created_at, updated_at
           FROM maple_punishments`,
        );
        await exec.execute(`DROP TABLE maple_punishments`);
        await exec.execute(`ALTER TABLE maple_punishments_v0031 RENAME TO maple_punishments`);
      } finally {
        await exec.execute(`PRAGMA foreign_keys = ON`);
      }
      await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_group ON maple_punishments(link_group_id)`);
      await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_user ON maple_punishments(target_user_id)`);
      await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_discord ON maple_punishments(target_discord_id)`);
      await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_mc ON maple_punishments(target_minecraft_uuid)`);
      await exec.execute(`CREATE INDEX IF NOT EXISTS idx_maple_punishments_platform ON maple_punishments(platform, status)`);
    }

    const reasonMasterRow = await exec.queryOne<{sql: string}>(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'maple_punishment_reasons'`,
    );
    const reasonSql = reasonMasterRow?.sql ?? '';
    if (reasonSql && !reasonSql.includes("'account'")) {
      const oldReasons = await exec.queryAll<{
        id: string;
        platform: string;
        label: string;
        description: string | null;
        escalation_steps_json: string;
        max_offense_policy_json?: string | null;
        sort_order: number;
        is_active: number;
        created_at: string;
        updated_at: string;
      }>(`SELECT * FROM maple_punishment_reasons ORDER BY sort_order ASC, id ASC`);
      await exec.execute(`PRAGMA foreign_keys = OFF`);
      try {
        await exec.execute(`DROP TABLE IF EXISTS maple_punishment_reasons_v0031`);
        await exec.execute(
          `CREATE TABLE maple_punishment_reasons_v0031 (
            id TEXT PRIMARY KEY,
            platform TEXT NOT NULL CHECK (platform IN ('discord', 'account', 'support')),
            label TEXT NOT NULL,
            description TEXT,
            escalation_steps_json TEXT NOT NULL DEFAULT '[]',
            max_offense_policy_json TEXT NOT NULL DEFAULT '{"mode":"repeat_last"}',
            sort_order INTEGER NOT NULL DEFAULT 10,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE (platform, label)
          )`,
        );
        const seenKeys = new Set<string>();
        for (const row of oldReasons) {
          const nextPlatform =
            row.platform === 'client' || row.platform === 'website' ? 'account' : row.platform;
          let nextLabel = row.label;
          let dedupeKey = `${nextPlatform}|${nextLabel.toLowerCase()}`;
          if (seenKeys.has(dedupeKey)) {
            nextLabel = `${row.label} (${row.platform === 'client' ? 'Legacy Client' : 'Legacy Web'})`;
            dedupeKey = `${nextPlatform}|${nextLabel.toLowerCase()}`;
          }
          seenKeys.add(dedupeKey);
          await exec.execute(
            `INSERT INTO maple_punishment_reasons_v0031 (
               id, platform, label, description, escalation_steps_json, max_offense_policy_json, sort_order, is_active, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              row.id,
              nextPlatform,
              nextLabel,
              row.description,
              row.escalation_steps_json,
              row.max_offense_policy_json ?? '{"mode":"repeat_last"}',
              row.sort_order,
              row.is_active,
              row.created_at,
              row.updated_at,
            ],
          );
        }
        await exec.execute(`DROP TABLE maple_punishment_reasons`);
        await exec.execute(`ALTER TABLE maple_punishment_reasons_v0031 RENAME TO maple_punishment_reasons`);
      } finally {
        await exec.execute(`PRAGMA foreign_keys = ON`);
      }
    }
  } else {
    // PostgreSQL CHECK constraint widening & platform unification (idempotent)
    try {
      const punChecks = await exec.queryAll<{conname: string; def: string}>(
        `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
         FROM pg_constraint c
         JOIN pg_class rel ON rel.oid = c.conrelid
         JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
         WHERE nsp.nspname = current_schema() AND rel.relname = 'maple_punishments' AND c.contype = 'c'`,
      );
      const typeChecks = punChecks.filter((c) => c.def.includes('punishment_type'));
      if (typeChecks.length > 0 && !typeChecks.every((c) => c.def.includes("'chat_block'"))) {
        for (const c of typeChecks) {
          await exec.execute(
            `ALTER TABLE maple_punishments DROP CONSTRAINT IF EXISTS "${c.conname.replace(/"/g, '')}"`,
          );
        }
        await exec.execute(
          `ALTER TABLE maple_punishments ADD CONSTRAINT maple_punishments_punishment_type_check
           CHECK (punishment_type IN ('warning', 'mute', 'kick', 'temp_ban', 'perm_ban', 'block', 'temp_block', 'chat_block', 'blacklist'))`,
        );
      }
      const platformChecks = punChecks.filter((c) => c.def.includes('platform'));
      if (platformChecks.length > 0 && !platformChecks.every((c) => c.def.includes("'account'"))) {
        for (const c of platformChecks) {
          await exec.execute(
            `ALTER TABLE maple_punishments DROP CONSTRAINT IF EXISTS "${c.conname.replace(/"/g, '')}"`,
          );
        }
        await exec.execute(
          `UPDATE maple_punishments SET platform = 'account' WHERE platform IN ('client', 'website')`,
        );
        await exec.execute(
          `ALTER TABLE maple_punishments ADD CONSTRAINT maple_punishments_platform_check
           CHECK (platform IN ('discord', 'account', 'support'))`,
        );
      }

      const reasonChecks = await exec.queryAll<{conname: string; def: string}>(
        `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
         FROM pg_constraint c
         JOIN pg_class rel ON rel.oid = c.conrelid
         JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
         WHERE nsp.nspname = current_schema() AND rel.relname = 'maple_punishment_reasons' AND c.contype = 'c'`,
      );
      const reasonPlatChecks = reasonChecks.filter((c) => c.def.includes('platform'));
      if (reasonPlatChecks.length > 0 && !reasonPlatChecks.every((c) => c.def.includes("'account'"))) {
        for (const c of reasonPlatChecks) {
          await exec.execute(
            `ALTER TABLE maple_punishment_reasons DROP CONSTRAINT IF EXISTS "${c.conname.replace(/"/g, '')}"`,
          );
        }
        await exec.execute(
          `UPDATE maple_punishment_reasons SET platform = 'account' WHERE platform IN ('client', 'website')`,
        );
        await exec.execute(
          `ALTER TABLE maple_punishment_reasons ADD CONSTRAINT maple_punishment_reasons_platform_check
           CHECK (platform IN ('discord', 'account', 'support'))`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('pg_constraint')) {
        throw err;
      }
    }
  }

  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_maple_punishments_target_ip ON maple_punishments(target_ip)`,
  );

  // Rewrite any legacy escalation steps that referenced disallowed 'kick' or 'chat_block' types
  const nowIso = new Date().toISOString();
  const allExistingReasons = await exec.queryAll<{
    id: string;
    platform: string;
    escalation_steps_json: string;
  }>(`SELECT id, platform, escalation_steps_json FROM maple_punishment_reasons`);
  for (const existing of allExistingReasons) {
    let steps: {offenseNumber: number; punishmentType: string; durationMinutes: number | null; label: string}[] = [];
    try {
      const parsed = JSON.parse(existing.escalation_steps_json);
      if (Array.isArray(parsed)) steps = parsed;
    } catch {
      continue;
    }
    let changed = false;
    const migratedSteps = steps.map((step) => {
      if (existing.platform === 'discord' && step.punishmentType === 'kick') {
        changed = true;
        return {
          ...step,
          punishmentType: 'temp_ban',
          durationMinutes: step.durationMinutes && step.durationMinutes > 0 ? step.durationMinutes : 60,
          label: step.label.replace(/kick/gi, 'Ban'),
        };
      }
      if (existing.platform === 'account' && step.punishmentType === 'chat_block') {
        changed = true;
        const isPerm = !step.durationMinutes || step.durationMinutes <= 0;
        return {
          ...step,
          punishmentType: isPerm ? 'block' : 'temp_block',
          durationMinutes: isPerm ? null : step.durationMinutes,
          label: step.label.replace(/chat block/gi, 'Maple Account Block'),
        };
      }
      return step;
    });
    if (changed) {
      await exec.execute(
        `UPDATE maple_punishment_reasons SET escalation_steps_json = $1, updated_at = $2 WHERE id = $3`,
        [JSON.stringify(migratedSteps), nowIso, existing.id],
      );
    }
  }

  // Ensure every default reason exists for the unified 3-platform model without duplicating labels
  await seedDefaultPunishmentReasons(exec);
}

async function ensureTeamMembersSchema(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS maple_team_members (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      minecraft_username TEXT NOT NULL,
      minecraft_uuid TEXT,
      role_key TEXT NOT NULL,
      title TEXT,
      country_code TEXT,
      social_url TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_team_members_role_sort
     ON maple_team_members(role_key, sort_order, display_name)`,
  );

  // Migrate the existing 4 hardcoded Maple team members only when the table is empty
  const existingCount = await exec.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM maple_team_members`,
  );
  const count = Number(existingCount?.cnt ?? 0);
  if (count === 0) {
    const now = new Date().toISOString();
    const initialMembers = [
      {
        id: 'seed-tekaitu',
        displayName: 'tekaitu',
        minecraftUsername: 'tekaitu',
        minecraftUuid: '2ec47f1cd09c40d9a4f042a00cc34a96',
        roleKey: 'founder',
        title: 'Founder',
        sortOrder: 0,
      },
      {
        id: 'seed-iaboud',
        displayName: 'iAboud',
        minecraftUsername: 'iAboud',
        minecraftUuid: 'cb880c34d9854a81afd0455a165eb680',
        roleKey: 'owner',
        title: null,
        sortOrder: 1,
      },
      {
        id: 'seed-0lawi',
        displayName: '0Lawi',
        minecraftUsername: '0Lawi',
        minecraftUuid: 'cad8a39ca8c44dd393097fb7b3ef3971',
        roleKey: 'manager',
        title: null,
        sortOrder: 0,
      },
      {
        id: 'seed-itzdreamy',
        displayName: 'ItzDreamy',
        minecraftUsername: 'ItzDreamy',
        minecraftUuid: 'e749ade2af174eb9b7ae7150493d7599',
        roleKey: 'manager',
        title: null,
        sortOrder: 1,
      },
    ];
    for (const member of initialMembers) {
      await exec.execute(
        `INSERT INTO maple_team_members (
           id, display_name, minecraft_username, minecraft_uuid, role_key,
           title, country_code, social_url, sort_order, created_by_user_id,
           created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, $7, NULL, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          member.id,
          member.displayName,
          member.minecraftUsername,
          member.minecraftUuid,
          member.roleKey,
          member.title,
          member.sortOrder,
          now,
          now,
        ],
      );
    }
  }
}

async function ensureFounderAndTekaituIgn(exec: SqlExecutor): Promise<void> {
  const now = new Date().toISOString();
  await exec.execute(
    `UPDATE maple_team_members
     SET role_key = 'founder',
         minecraft_username = 'tekaitu',
         minecraft_uuid = '2ec47f1cd09c40d9a4f042a00cc34a96',
         title = 'Founder',
         sort_order = 0,
         updated_at = $1
     WHERE id = 'seed-tekaitu'`,
    [now],
  );
}

async function ensureStaffCountryFlagPreferencesSchema(exec: SqlExecutor): Promise<void> {
  await ensureTableColumns(exec, 'maple_users', [
    {name: 'country_code', ddl: 'country_code TEXT'},
    {name: 'show_country_flag', ddl: 'show_country_flag INTEGER NOT NULL DEFAULT 0'},
  ]);
  await ensureTableColumns(exec, 'maple_team_members', [
    {name: 'user_id', ddl: 'user_id TEXT'},
    {name: 'show_country_flag', ddl: 'show_country_flag INTEGER NOT NULL DEFAULT 0'},
  ]);
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_team_members_user_id
     ON maple_team_members(user_id)`,
  );
}

async function ensureTeamMemberEmoteKeySchema(exec: SqlExecutor): Promise<void> {
  await ensureTableColumns(exec, 'maple_team_members', [
    {name: 'emote_key', ddl: `emote_key TEXT NOT NULL DEFAULT 'auto'`},
  ]);
}

async function ensureDiscordImportedRolesSchema(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS discord_imported_roles (
      discord_role_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      color_int INTEGER NOT NULL DEFAULT 0,
      color_hex TEXT,
      icon_hash TEXT,
      icon_url TEXT,
      unicode_emoji TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      hoist INTEGER NOT NULL DEFAULT 0,
      managed INTEGER NOT NULL DEFAULT 0,
      mentionable INTEGER NOT NULL DEFAULT 0,
      permissions_bitfield TEXT,
      member_count INTEGER,
      is_everyone INTEGER NOT NULL DEFAULT 0,
      mapped_identity_role_id TEXT,
      mapped_panel_role TEXT,
      auto_sync_enabled INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      missing_on_last_sync INTEGER NOT NULL DEFAULT 0,
      imported_at TEXT NOT NULL,
      last_synced_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_discord_imported_roles_guild_pos
     ON discord_imported_roles(guild_id, position DESC)`,
  );
}

async function ensureMapleModerationSchema(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_guild_configs (
      guild_id TEXT PRIMARY KEY,
      version INTEGER NOT NULL DEFAULT 1,
      modules_json TEXT NOT NULL,
      auto_role_json TEXT NOT NULL,
      spam_json TEXT NOT NULL,
      links_json TEXT NOT NULL,
      anti_raid_json TEXT NOT NULL,
      mentions_json TEXT NOT NULL,
      account_protection_json TEXT NOT NULL,
      workflows_json TEXT NOT NULL,
      raid_state_json TEXT NOT NULL,
      updated_by_user_id TEXT,
      updated_by_handle TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_role_permissions (
      role_key TEXT PRIMARY KEY,
      permissions_json TEXT NOT NULL,
      updated_by_user_id TEXT,
      updated_by_handle TEXT,
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_filter_rules (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      category TEXT NOT NULL,
      term TEXT NOT NULL,
      normalized_term TEXT NOT NULL,
      match_mode TEXT NOT NULL DEFAULT 'word',
      case_sensitive INTEGER NOT NULL DEFAULT 0,
      normalize_substitutions INTEGER NOT NULL DEFAULT 1,
      normalize_repeated_chars INTEGER NOT NULL DEFAULT 1,
      normalize_spacing INTEGER NOT NULL DEFAULT 1,
      exceptions_json TEXT NOT NULL DEFAULT '[]',
      excluded_channels_json TEXT NOT NULL DEFAULT '[]',
      excluded_roles_json TEXT NOT NULL DEFAULT '[]',
      actions_json TEXT NOT NULL DEFAULT '["delete_message","record_warning"]',
      severity TEXT NOT NULL DEFAULT 'medium',
      notes TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_predefined INTEGER NOT NULL DEFAULT 0,
      created_by_handle TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mod_filter_rules_guild_cat
     ON moderation_filter_rules(guild_id, category, enabled)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_escalation_policies (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      category TEXT NOT NULL,
      label TEXT NOT NULL,
      violation_window_hours INTEGER NOT NULL DEFAULT 48,
      warning_expiry_days INTEGER NOT NULL DEFAULT 30,
      reset_after_clean_days INTEGER NOT NULL DEFAULT 30,
      steps_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by_handle TEXT,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_mod_escalation_guild_cat
     ON moderation_escalation_policies(guild_id, category)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_case_seq (
      seq_key TEXT PRIMARY KEY,
      next_num INTEGER NOT NULL DEFAULT 1001
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_cases (
      id TEXT PRIMARY KEY,
      case_number INTEGER NOT NULL,
      case_code TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      member_username TEXT NOT NULL,
      member_display_name TEXT NOT NULL,
      member_avatar_url TEXT,
      channel_id TEXT,
      channel_name TEXT,
      category TEXT NOT NULL,
      rule_id TEXT,
      rule_label TEXT,
      source TEXT NOT NULL DEFAULT 'auto',
      action_taken TEXT NOT NULL,
      actions_performed_json TEXT NOT NULL DEFAULT '[]',
      timeout_duration_minutes INTEGER,
      timeout_randomized_min INTEGER,
      timeout_randomized_max INTEGER,
      original_message TEXT,
      reason TEXT NOT NULL,
      detection_details_json TEXT NOT NULL DEFAULT '{}',
      moderator_user_id TEXT,
      moderator_discord_id TEXT,
      moderator_handle TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      related_case_id TEXT,
      discord_message_id TEXT,
      discord_channel_id TEXT,
      linked_punishment_id TEXT,
      expires_at TEXT,
      resolved_at TEXT,
      resolved_by_handle TEXT,
      idempotency_key TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_mod_cases_code ON moderation_cases(case_code)`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_mod_cases_idem ON moderation_cases(idempotency_key)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mod_cases_guild_member ON moderation_cases(guild_id, member_id, created_at)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mod_cases_guild_status ON moderation_cases(guild_id, status, created_at)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_case_notes (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      author_user_id TEXT,
      author_handle TEXT NOT NULL,
      note_type TEXT NOT NULL DEFAULT 'note',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mod_case_notes_case ON moderation_case_notes(case_id, created_at)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_incident_actions (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      action_key TEXT NOT NULL,
      actor_user_id TEXT,
      actor_discord_id TEXT,
      actor_handle TEXT NOT NULL,
      status TEXT NOT NULL,
      discord_result_json TEXT NOT NULL DEFAULT '{}',
      error_message TEXT,
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_mod_incident_actions_idem
     ON moderation_incident_actions(idempotency_key)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_config_audit_logs (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      actor_user_id TEXT,
      actor_handle TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      change_summary TEXT NOT NULL,
      previous_value_json TEXT,
      new_value_json TEXT,
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mod_config_audit_guild ON moderation_config_audit_logs(guild_id, created_at)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_autorole_logs (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      member_username TEXT,
      role_id TEXT NOT NULL,
      status TEXT NOT NULL,
      http_status INTEGER,
      error_message TEXT,
      trigger_type TEXT NOT NULL DEFAULT 'join',
      delay_seconds INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mod_autorole_logs_guild ON moderation_autorole_logs(guild_id, created_at)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_event_state (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      event_kind TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      channel_id TEXT,
      content_hash TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      event_ts_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mod_event_state_lookup
     ON moderation_event_state(guild_id, event_kind, subject_id, event_ts_ms)`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_suggestions (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      author_discord_id TEXT NOT NULL,
      author_username TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      staff_response TEXT,
      reviewed_by_handle TEXT,
      upvotes INTEGER NOT NULL DEFAULT 0,
      downvotes INTEGER NOT NULL DEFAULT 0,
      discord_message_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_member_reports (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      reporter_discord_id TEXT NOT NULL,
      reporter_username TEXT NOT NULL,
      target_discord_id TEXT NOT NULL,
      target_username TEXT NOT NULL,
      channel_id TEXT,
      message_id TEXT,
      reason TEXT NOT NULL,
      evidence_text TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      linked_case_id TEXT,
      reviewed_by_handle TEXT,
      resolution_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_appeals (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      case_id TEXT,
      member_discord_id TEXT NOT NULL,
      member_username TEXT NOT NULL,
      appeal_text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by_user_id TEXT,
      reviewed_by_discord_id TEXT,
      reviewed_by_handle TEXT,
      decision_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_scheduled_announcements (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      title TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_content TEXT NOT NULL,
      use_embed INTEGER NOT NULL DEFAULT 1,
      embed_color TEXT NOT NULL DEFAULT '#E25303',
      scheduled_for TEXT,
      repeat_interval_minutes INTEGER,
      enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'scheduled',
      last_sent_at TEXT,
      last_error TEXT,
      created_by_handle TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await exec.execute(
    `CREATE TABLE IF NOT EXISTS moderation_channel_restrictions (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      channel_name TEXT,
      restriction_type TEXT NOT NULL DEFAULT 'slowmode',
      slowmode_seconds INTEGER NOT NULL DEFAULT 10,
      reason TEXT NOT NULL,
      applied_by_handle TEXT NOT NULL,
      expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
}

async function ensureMigrationsTable(db: SqlExecutor): Promise<void> {
  await db.execute(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )`,
  );
}

async function runMigrationsUnlocked(db: MapleDatabase): Promise<string[]> {
  await ensureMigrationsTable(db);
  const existingRows = await db.queryAll<{version: string}>(
    `SELECT version FROM schema_migrations ORDER BY version ASC`,
  );
  const appliedSet = new Set(existingRows.map((row) => row.version));

  // If historical 0006/0007 stamps were recorded from an older Support branch before 0008,
  // repair the missing 0006/0007 auth/panel objects idempotently without modifying migration history.
  if ((appliedSet.has('0006') || appliedSet.has('0007')) && !appliedSet.has('0008')) {
    await repairLegacy0006And0007Objects(db);
  }

  // If 0020+ migrations were previously stamped without maple_badge_catalog (or sibling platform tables),
  // repair missing tables and column extensions idempotently before running remaining migrations or starting queries.
  if (
    (appliedSet.has('0020') ||
      appliedSet.has('0021') ||
      appliedSet.has('0023') ||
      appliedSet.has('0024') ||
      appliedSet.has('0025')) &&
    !(await tableExistsOrMockedPostgresColumns(db, 'maple_badge_catalog'))
  ) {
    await ensureClientPlatformPrerequisites(db);
    if (appliedSet.has('0023')) {
      await ensureEcosystemTransformationSchema(db);
    }
    if (appliedSet.has('0024')) {
      await ensurePartnerBadgeCampaignsSchema(db);
    }
    if (appliedSet.has('0025')) {
      await ensureSeparateMapleIconsAndEmptyBadgesSchema(db);
    }
  }

  const newlyApplied: string[] = [];

  for (const migration of MIGRATION_REGISTRY) {
    const wasApplied = appliedSet.has(migration.version);
    if (wasApplied && !migration.repeatable) continue;
    if (!migration.transactional) {
      if (migration.run) {
        await migration.run(db);
      } else if (migration.statements) {
        const statements = migration.statements(db.dialect);
        for (const sql of statements) {
          await db.execute(sql);
        }
      }
      if (!wasApplied) {
        await db.execute(
          `INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3) ON CONFLICT (version) DO NOTHING`,
          [migration.version, migration.name, new Date().toISOString()],
        );
      }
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
        if (!wasApplied) {
          await tx.execute(
            `INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)`,
            [migration.version, migration.name, new Date().toISOString()],
          );
        }
      });
    }
    if (!wasApplied) {
      appliedSet.add(migration.version);
      newlyApplied.push(`${migration.version}_${migration.name}`);
    }
  }

  return newlyApplied;
}

export async function runMigrations(db: MapleDatabase): Promise<string[]> {
  if (db.withStartupLock) {
    return db.withStartupLock((lockedDb) => runMigrationsUnlocked(lockedDb));
  }
  return runMigrationsUnlocked(db);
}

export interface RunStartupMigrationsOptions {
  /**
   * Optional read-only check verifying that startup seed data is already present.
   * When provided and all migrations + repairs + seed check pass, startup skips
   * acquiring the session-level advisory lock (safe for transaction-mode poolers).
   */
  isReadyCheck?: (db: MapleDatabase) => Promise<boolean>;
}

async function isDatabaseAlreadyMigratedAndSeeded(
  db: MapleDatabase,
  isReadyCheck: (db: MapleDatabase) => Promise<boolean>,
): Promise<boolean> {
  try {
    const existingRows = await db.queryAll<{version: string}>(
      `SELECT version FROM schema_migrations`,
    );
    const appliedSet = new Set(existingRows.map((row) => row.version));
    for (const migration of MIGRATION_REGISTRY) {
      if (!appliedSet.has(migration.version)) {
        return false;
      }
    }
    if ((appliedSet.has('0006') || appliedSet.has('0007')) && !appliedSet.has('0008')) {
      return false;
    }
    if (
      (appliedSet.has('0020') ||
        appliedSet.has('0021') ||
        appliedSet.has('0023') ||
        appliedSet.has('0024') ||
        appliedSet.has('0025')) &&
      !(await tableExistsOrMockedPostgresColumns(db, 'maple_badge_catalog'))
    ) {
      return false;
    }
    if (!appliedSet.has('0039') || !(await tableExistsOrMockedPostgresColumns(db, 'maple_shard_packages'))) {
      return false;
    }
    if (!appliedSet.has('0040') || !(await tableExistsOrMockedPostgresColumns(db, 'maple_custom_statuses'))) {
      return false;
    }
    if (
      !appliedSet.has('0041') ||
      !appliedSet.has('0042') ||
      !appliedSet.has('0043') ||
      !appliedSet.has('0044') ||
      !appliedSet.has('0045') ||
      !appliedSet.has('0047') ||
      !appliedSet.has('0052') ||
      !appliedSet.has('0053') ||
      !appliedSet.has('0054') ||
      !appliedSet.has('0055') ||
      !appliedSet.has('0056') ||
      !appliedSet.has('0057') ||
      !appliedSet.has('0058') ||
      !appliedSet.has('0059') ||
      !appliedSet.has('0060') ||
      !(await tableExistsOrMockedPostgresColumns(db, 'store_cosmetic_runtime_package_drafts')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'store_cosmetic_runtime_package_events')) ||
      !(await hasIndex(db, 'idx_cosmetic_runtime_package_events_created')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'maple_daily_streaks')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'maple_dashboard_notification_reads')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'maple_partnership_invitations')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'cosmetic_claim_campaigns')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'cosmetic_claim_logs')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'cosmetic_change_history')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'user_social_links')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'site_homepage_config')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'moderation_guild_configs')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'moderation_cases')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'cosmetic_r2_objects')) ||
      !(await tableExistsOrMockedPostgresColumns(db, 'cosmetic_catalog_state')) ||
      !(await isSupportAndCosmeticMigrationSchemaReady(db))
    ) {
      return false;
    }
    return await isReadyCheck(db);
  } catch {
    return false;
  }
}

async function ensureDiscordReportPunishmentLinkSchema(exec: SqlExecutor): Promise<void> {
  await ensureTableColumns(exec, 'moderation_member_reports', [
    {name: 'source', ddl: `source TEXT NOT NULL DEFAULT 'discord_report'`},
    {name: 'channel_name', ddl: `channel_name TEXT`},
    {name: 'message_content', ddl: `message_content TEXT`},
    {name: 'message_timestamp_iso', ddl: `message_timestamp_iso TEXT`},
    {name: 'linked_user_id', ddl: `linked_user_id TEXT`},
    {name: 'linked_minecraft_uuid', ddl: `linked_minecraft_uuid TEXT`},
    {name: 'linked_minecraft_username', ddl: `linked_minecraft_username TEXT`},
    {name: 'evidence_image_name', ddl: `evidence_image_name TEXT`},
    {name: 'evidence_image_mime', ddl: `evidence_image_mime TEXT`},
    {name: 'evidence_image_base64', ddl: `evidence_image_base64 TEXT`},
    {name: 'evidence_image_url', ddl: `evidence_image_url TEXT`},
    {name: 'resolution_type', ddl: `resolution_type TEXT`},
    {name: 'reviewed_by_user_id', ddl: `reviewed_by_user_id TEXT`},
    {name: 'reviewed_at', ddl: `reviewed_at TEXT`},
    {name: 'linked_punishment_id', ddl: `linked_punishment_id TEXT`},
    {name: 'linked_punishment_code', ddl: `linked_punishment_code TEXT`},
  ]);

  await ensureTableColumns(exec, 'maple_punishments', [
    {name: 'source_type', ddl: `source_type TEXT`},
    {name: 'source_report_id', ddl: `source_report_id TEXT`},
  ]);

  await runSchemaStep(
    exec,
    'create_moderation_reports_punishment_idx',
    `CREATE INDEX IF NOT EXISTS idx_moderation_reports_punishment ON moderation_member_reports(linked_punishment_id)`,
  );
  await runSchemaStep(
    exec,
    'create_maple_punishments_source_report_idx',
    `CREATE INDEX IF NOT EXISTS idx_maple_punishments_source_report ON maple_punishments(source_report_id)`,
  );
}

async function ensureOAuthStateNonceSchema(exec: SqlExecutor): Promise<void> {
  await ensureTableColumns(exec, 'oauth_states', [
    {name: 'nonce_hash', ddl: `nonce_hash TEXT`},
  ]);
}

async function ensureSupportCategoryRequireAuthSchema(exec: SqlExecutor): Promise<void> {
  for (const tableName of ['support_categories', 'support_subcategories']) {
    if (!(await tableExists(exec, tableName))) {
      const createSql = SUPPORT_0010_STATEMENTS.find((sql) =>
        sql.includes(`CREATE TABLE IF NOT EXISTS ${tableName} (`),
      );
      if (!createSql) throw new Error(`Unable to find base schema for ${tableName}`);
      await exec.execute(createSql);
    }
  }
  await ensureTableColumns(exec, 'support_categories', [
    {name: 'require_auth', ddl: `require_auth INTEGER NOT NULL DEFAULT 0`},
  ], {fatal: true});
  await ensureTableColumns(exec, 'support_subcategories', [
    {name: 'require_auth', ddl: `require_auth INTEGER NOT NULL DEFAULT 0`},
  ], {fatal: true});
  await runSchemaStep(
    exec,
    'default_punishment_appeals_require_auth',
    `UPDATE support_categories SET require_auth = 1 WHERE slug = 'punishment-appeals' AND require_auth = 0`,
    {fatal: true},
  );
}

const COSMETIC_RUNTIME_PACKAGE_COLUMNS = [
  {name: 'cosmetic_id', ddl: 'cosmetic_id TEXT'},
  {name: 'package_version', ddl: 'package_version TEXT'},
  {name: 'schema_version', ddl: 'schema_version INTEGER'},
  {name: 'package_json', ddl: 'package_json TEXT'},
  {name: 'package_sha256', ddl: 'package_sha256 TEXT'},
  {name: 'source_sha256', ddl: 'source_sha256 TEXT'},
  {name: 'created_by_user_id', ddl: 'created_by_user_id TEXT'},
  {name: 'created_at', ddl: 'created_at TEXT'},
];

const COSMETIC_R2_OBJECT_COLUMNS = [
  {name: 'id', ddl: 'id TEXT'},
  {name: 'cosmetic_id', ddl: 'cosmetic_id TEXT'},
  {name: 'storage_key', ddl: 'storage_key TEXT'},
  {name: 'object_role', ddl: 'object_role TEXT'},
  {name: 'public_url', ddl: 'public_url TEXT'},
  {name: 'sha256', ddl: 'sha256 TEXT'},
  {name: 'byte_length', ddl: 'byte_length INTEGER'},
  {name: 'content_type', ddl: 'content_type TEXT'},
  {name: 'bucket_name', ddl: 'bucket_name TEXT'},
  {name: 'status', ddl: "status TEXT NOT NULL DEFAULT 'active'"},
  {name: 'cleanup_reason', ddl: 'cleanup_reason TEXT'},
  {name: 'attempts', ddl: 'attempts INTEGER NOT NULL DEFAULT 0'},
  {name: 'last_error', ddl: 'last_error TEXT'},
  {name: 'created_at', ddl: 'created_at TEXT'},
  {name: 'updated_at', ddl: 'updated_at TEXT'},
  {name: 'deleted_at', ddl: 'deleted_at TEXT'},
];

async function tableHasColumns(exec: SqlExecutor, tableName: string, columns: string[]): Promise<boolean> {
  if (!(await tableExistsOrMockedPostgresColumns(exec, tableName))) return false;
  const existing = await getExistingColumnSet(exec, tableName);
  // Lightweight PostgreSQL test executors model table existence but do not expose
  // information_schema columns. A real PostgreSQL table always reports at least one.
  if (exec.dialect === 'postgres' && existing.size === 0) return true;
  return columns.every((column) => existing.has(column));
}

async function hasIndex(exec: SqlExecutor, indexName: string): Promise<boolean> {
  if (exec.dialect === 'postgres') {
    try {
      const row = await exec.queryOne<{indexname: string}>(
        `SELECT indexname FROM pg_indexes
         WHERE schemaname = current_schema() AND indexname = $1`,
        [indexName],
      );
      return Boolean(row);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('pg_indexes')) throw err;
    }
  }
  const row = await exec.queryOne<{name: string}>(
    `SELECT name FROM sqlite_master WHERE type = 'index' AND name = $1`,
    [indexName],
  );
  return Boolean(row);
}

async function isSupportAndCosmeticMigrationSchemaReady(exec: SqlExecutor): Promise<boolean> {
  if (
    !(await tableHasColumns(exec, 'support_categories', ['require_auth'])) ||
    !(await tableHasColumns(exec, 'support_subcategories', ['require_auth'])) ||
    !(await tableHasColumns(exec, 'store_cosmetic_catalog', [
      'runtime_package_version', 'storage_backend', 'model_storage_key', 'model_url', 'model_sha256',
      'model_byte_length', 'asset_version', 'primary_texture_storage_key', 'primary_texture_url',
      'primary_texture_sha256', 'primary_texture_content_type', 'primary_texture_byte_length',
      'textures_manifest_json', 'preview_storage_key', 'preview_url', 'preview_sha256', 'preview_byte_length',
      'thumbnail_storage_key', 'thumbnail_url', 'thumbnail_sha256', 'thumbnail_byte_length', 'is_animated',
      'animation_sprite_storage_key', 'animation_sprite_url', 'animation_sprite_sha256',
      'animation_sprite_byte_length', 'animation_metadata_json', 'r2_synced_at',
    ])) ||
    !(await tableHasColumns(exec, 'store_cosmetic_runtime_packages', COSMETIC_RUNTIME_PACKAGE_COLUMNS.map((col) => col.name))) ||
    !(await tableHasColumns(exec, 'cosmetic_r2_objects', COSMETIC_R2_OBJECT_COLUMNS.map((col) => col.name))) ||
    !(await tableHasColumns(exec, 'cosmetic_catalog_state', ['state_key', 'version', 'updated_at'])) ||
    !(await tableHasColumns(exec, 'minecraft_owned_cosmetics', ['expires_at'])) ||
    !(await tableHasColumns(exec, 'oauth_states', ['nonce_hash'])) ||
    !(await hasIndex(exec, 'idx_cosmetic_runtime_packages_created')) ||
    !(await hasIndex(exec, 'idx_store_cosmetic_catalog_storage')) ||
    !(await hasIndex(exec, 'idx_cosmetic_r2_objects_cosmetic_status')) ||
    !(await hasIndex(exec, 'idx_cosmetic_r2_objects_cleanup')) ||
    !(await hasIndex(exec, 'idx_mc_owned_cosmetics_expiry'))
  ) {
    return false;
  }
  const appealsCategory = await exec.queryOne<{require_auth: unknown}>(
    `SELECT require_auth FROM support_categories WHERE slug = 'punishment-appeals'`,
  );
  if (appealsCategory && appealsCategory.require_auth !== 1 && appealsCategory.require_auth !== true && appealsCategory.require_auth !== '1') {
    return false;
  }
  const catalogState = await exec.queryOne<{state_key: string}>(
    `SELECT state_key FROM cosmetic_catalog_state WHERE state_key = 'cosmetics'`,
  );
  return Boolean(catalogState);
}

async function ensureVersionedCosmeticRuntimePackagesSchema(exec: SqlExecutor): Promise<void> {
  await ensureStoreCosmeticsAndFeatureFlagsSchema(exec);
  await ensureTableColumns(exec, 'store_cosmetic_catalog', [
    {name: 'runtime_package_version', ddl: 'runtime_package_version TEXT'},
  ], {fatal: true});
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS store_cosmetic_runtime_packages (
      cosmetic_id TEXT NOT NULL REFERENCES store_cosmetic_catalog(id) ON DELETE CASCADE,
      package_version TEXT NOT NULL,
      schema_version INTEGER NOT NULL,
      package_json TEXT NOT NULL,
      package_sha256 TEXT NOT NULL,
      source_sha256 TEXT NOT NULL,
      created_by_user_id TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (cosmetic_id, package_version)
    )`,
  );
  await ensureTableColumns(exec, 'store_cosmetic_runtime_packages', COSMETIC_RUNTIME_PACKAGE_COLUMNS, {fatal: true});
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_cosmetic_runtime_packages_created
     ON store_cosmetic_runtime_packages(cosmetic_id, created_at DESC)`,
  );
  if (exec.dialect !== 'postgres' && (
    !(await tableHasColumns(exec, 'store_cosmetic_catalog', ['runtime_package_version'])) ||
    !(await tableHasColumns(exec, 'store_cosmetic_runtime_packages', COSMETIC_RUNTIME_PACKAGE_COLUMNS.map((col) => col.name)))
  )) {
    throw new Error('Cosmetic runtime package schema repair did not create all required columns');
  }
}

async function ensureCosmeticR2LifecycleSchema(exec: SqlExecutor): Promise<void> {
  await ensureR2CosmeticAssetMetadataSchema(exec);
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS cosmetic_r2_objects (
      id TEXT PRIMARY KEY,
      cosmetic_id TEXT NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      object_role TEXT NOT NULL CHECK (object_role IN ('model', 'texture', 'sprite', 'preview', 'thumbnail')),
      public_url TEXT,
      sha256 TEXT,
      byte_length INTEGER,
      content_type TEXT,
      bucket_name TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'pending_cleanup', 'delete_failed', 'deleted', 'rollback_orphan')),
      cleanup_reason TEXT CHECK (cleanup_reason IS NULL OR cleanup_reason IN ('unpublish', 'archive', 'delete', 'replaced', 'tx_rollback', 'migration_conflict')),
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
  );
  await ensureTableColumns(exec, 'cosmetic_r2_objects', COSMETIC_R2_OBJECT_COLUMNS, {fatal: true});
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_cosmetic_r2_objects_cosmetic_status
     ON cosmetic_r2_objects(cosmetic_id, status, created_at)`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_cosmetic_r2_objects_cleanup
     ON cosmetic_r2_objects(status, updated_at)`,
  );
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS cosmetic_catalog_state (
      state_key TEXT PRIMARY KEY,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    )`,
  );
  await ensureTableColumns(exec, 'cosmetic_catalog_state', [
    {name: 'state_key', ddl: 'state_key TEXT'},
    {name: 'version', ddl: 'version INTEGER NOT NULL DEFAULT 1'},
    {name: 'updated_at', ddl: 'updated_at TEXT'},
  ], {fatal: true});
  const stateRow = await exec.queryOne<{state_key: string}>(
    `SELECT state_key FROM cosmetic_catalog_state WHERE state_key = 'cosmetics'`,
  );
  if (!stateRow) {
    await exec.execute(
      `INSERT INTO cosmetic_catalog_state (state_key, version, updated_at)
       VALUES ('cosmetics', 1, $1)`,
      [new Date().toISOString()],
    );
  }
  if (exec.dialect !== 'postgres' && (
    !(await tableHasColumns(exec, 'cosmetic_r2_objects', COSMETIC_R2_OBJECT_COLUMNS.map((col) => col.name))) ||
    !(await tableHasColumns(exec, 'cosmetic_catalog_state', ['state_key', 'version', 'updated_at']))
  )) {
    throw new Error('Cosmetic R2 lifecycle schema repair did not create all required columns');
  }
}

async function ensureCosmeticOwnershipExpirySchema(exec: SqlExecutor): Promise<void> {
  await ensureStoreCosmeticsAndFeatureFlagsSchema(exec);
  if (!(await tableExists(exec, 'minecraft_owned_cosmetics'))) {
    await exec.execute(
      `CREATE TABLE IF NOT EXISTS minecraft_owned_cosmetics (
        id TEXT PRIMARY KEY,
        minecraft_uuid TEXT NOT NULL REFERENCES minecraft_entitlements(minecraft_uuid),
        cosmetic_id TEXT NOT NULL,
        cosmetic_name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'cosmetic',
        equipped INTEGER NOT NULL DEFAULT 0,
        texture_url TEXT,
        source_payment_id TEXT,
        tebex_transaction_id TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        granted_at TEXT NOT NULL,
        revoked_at TEXT,
        UNIQUE (minecraft_uuid, cosmetic_id)
      )`,
    );
  }
  await ensureTableColumns(exec, 'minecraft_owned_cosmetics', [
    {name: 'expires_at', ddl: 'expires_at TEXT'},
  ], {fatal: true});
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_mc_owned_cosmetics_expiry
     ON minecraft_owned_cosmetics(minecraft_uuid, status, expires_at)`,
  );
  if (exec.dialect !== 'postgres' && !(await tableHasColumns(exec, 'minecraft_owned_cosmetics', ['expires_at']))) {
    throw new Error('Cosmetic ownership expiry schema repair did not create expires_at');
  }
}

async function reconcileSupportAndCosmeticMigrationHistory(exec: SqlExecutor): Promise<void> {
  // The 0055-0057 rows can refer to either branch's historical SQL. Read names for lineage
  // context, then use live schema inspection below to decide what actually needs repair.
  const history = await exec.queryAll<{version: string; name: string}>(
    `SELECT version, name FROM schema_migrations WHERE version >= '0055' AND version <= '0058'`,
  );
  const historicalNames = new Map(history.map((row) => [row.version, row.name]));
  const hasLegacyCollisionHistory = [
    ['0055', 'versioned_cosmetic_runtime_packages'],
    ['0056', 'cosmetic_r2_object_lifecycle_and_cache_state'],
    ['0057', 'cosmetic_ownership_expiry_and_oauth_nonce_reconcile'],
  ].some(([version, name]) => historicalNames.get(version) === name);

  const supportCategoriesReady = await tableHasColumns(exec, 'support_categories', ['require_auth']);
  const supportSubcategoriesReady = await tableHasColumns(exec, 'support_subcategories', ['require_auth']);
  const supportAppealsCategory = supportCategoriesReady
    ? await exec.queryOne<{require_auth: unknown}>(
        `SELECT require_auth FROM support_categories WHERE slug = 'punishment-appeals'`,
      )
    : null;
  const supportReady = supportCategoriesReady && supportSubcategoriesReady &&
    (!supportAppealsCategory || supportAppealsCategory.require_auth === 1 || supportAppealsCategory.require_auth === true || supportAppealsCategory.require_auth === '1');
  const runtimeReady =
    (await tableHasColumns(exec, 'store_cosmetic_catalog', ['runtime_package_version'])) &&
    (await tableHasColumns(exec, 'store_cosmetic_runtime_packages', COSMETIC_RUNTIME_PACKAGE_COLUMNS.map((col) => col.name))) &&
    (await hasIndex(exec, 'idx_cosmetic_runtime_packages_created'));
  const r2Ready =
    (await tableHasColumns(exec, 'store_cosmetic_catalog', [
      'storage_backend', 'model_storage_key', 'model_url', 'model_sha256', 'model_byte_length', 'asset_version',
      'primary_texture_storage_key', 'primary_texture_url', 'primary_texture_sha256', 'primary_texture_content_type',
      'primary_texture_byte_length', 'textures_manifest_json', 'preview_storage_key', 'preview_url', 'preview_sha256',
      'preview_byte_length', 'thumbnail_storage_key', 'thumbnail_url', 'thumbnail_sha256', 'thumbnail_byte_length',
      'is_animated', 'animation_sprite_storage_key', 'animation_sprite_url', 'animation_sprite_sha256',
      'animation_sprite_byte_length', 'animation_metadata_json', 'r2_synced_at',
    ])) &&
    (await tableHasColumns(exec, 'cosmetic_r2_objects', COSMETIC_R2_OBJECT_COLUMNS.map((col) => col.name))) &&
    (await tableHasColumns(exec, 'cosmetic_catalog_state', ['state_key', 'version', 'updated_at'])) &&
    (await hasIndex(exec, 'idx_store_cosmetic_catalog_storage')) &&
    (await hasIndex(exec, 'idx_cosmetic_r2_objects_cosmetic_status')) &&
    (await hasIndex(exec, 'idx_cosmetic_r2_objects_cleanup'));
  const catalogStateReady = await tableHasColumns(exec, 'cosmetic_catalog_state', ['state_key']);
  const catalogState = catalogStateReady
    ? await exec.queryOne<{state_key: string}>(
        `SELECT state_key FROM cosmetic_catalog_state WHERE state_key = 'cosmetics'`,
      )
    : null;
  const completeR2Ready = r2Ready && Boolean(catalogState);
  const expiryReady =
    (await tableHasColumns(exec, 'minecraft_owned_cosmetics', ['expires_at'])) &&
    (await hasIndex(exec, 'idx_mc_owned_cosmetics_expiry'));
  const supportMigrationRecorded = historicalNames.get('0055') === 'support_category_require_auth';

  if (!supportReady || !supportMigrationRecorded) await ensureSupportCategoryRequireAuthSchema(exec);
  if (!runtimeReady || hasLegacyCollisionHistory) await ensureVersionedCosmeticRuntimePackagesSchema(exec);
  if (!completeR2Ready || hasLegacyCollisionHistory) await ensureCosmeticR2LifecycleSchema(exec);
  if (!expiryReady || hasLegacyCollisionHistory) await ensureCosmeticOwnershipExpirySchema(exec);

  // Older cosmetic lineages used 0054 as an OAuth nonce reconciliation step as well.
  if (!(await tableHasColumns(exec, 'oauth_states', ['nonce_hash']))) {
    await ensureOAuthStateNonceSchema(exec);
  }
}

export async function runStartupMigrationsAndSeed(
  db: MapleDatabase,
  seedFn: (lockedDb: MapleDatabase) => Promise<void>,
  options?: RunStartupMigrationsOptions,
): Promise<string[]> {
  if (options?.isReadyCheck && (await isDatabaseAlreadyMigratedAndSeeded(db, options.isReadyCheck))) {
    return [];
  }
  const runBoth = async (targetDb: MapleDatabase): Promise<string[]> => {
    const applied = await runMigrationsUnlocked(targetDb);
    await seedFn(targetDb);
    return applied;
  };
  if (db.withStartupLock) {
    return db.withStartupLock(runBoth);
  }
  return runBoth(db);
}
