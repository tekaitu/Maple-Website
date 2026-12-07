import type {MapleDatabase, SqlExecutor} from './client.ts';

interface MigrationDefinition {
  version: string;
  name: string;
  noTransaction?: boolean;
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
    name: 'kb_real_counters_reset',
    noTransaction: true,
    run: async (tx) => {
      await runSchemaStep(
        tx,
        'reset_seeded_kb_fake_counts',
        `UPDATE support_kb_articles
         SET views_count = 0, helpful_yes = 0, helpful_no = 0, is_popular = 0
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
    },
  },
  {
    version: '0014',
    name: 'clean_reply_email_template',
    noTransaction: true,
    run: async (tx) => {
      const cleanReplyTpl =
        'Hello {{customer_name}},\n\nYour support request ({{ticket_id}}) has received a new reply from {{agent_name}} on Maple Support.\n\n{{reply_message}}\n\nNeed to add more details? Click the button below to view your ticket and respond.\n\n{{button}}';
      await tx.execute(
        `UPDATE support_email_templates
         SET body_template = $1
         WHERE template_key = 'agent_public_reply'
           AND (
             body_template LIKE '%You can view the full conversation%'
             OR body_template LIKE '%@{{agent_name}}%'
             OR body_template LIKE '%@{{customer_name}}%'
           )`,
        [cleanReplyTpl],
      );
    },
  },
  {
    version: '0015',
    name: 'reply_template_button_placeholder',
    noTransaction: true,
    run: async (tx) => {
      const row = await tx
        .queryOne<{body_template: string}>(
          `SELECT body_template FROM support_email_templates WHERE template_key = 'agent_public_reply'`,
        )
        .catch(() => null);
      if (row && !/\{\{\s*(button|action_button)\s*\}\}/.test(row.body_template)) {
        const updated = `${row.body_template.trim()}\n\n{{button}}`;
        await tx.execute(
          `UPDATE support_email_templates SET body_template = $1 WHERE template_key = 'agent_public_reply'`,
          [updated],
        );
      }
    },
  },
  {
    version: '0016',
    name: 'agent_icons_and_cross_platform_punishments',
    noTransaction: true,
    run: async (tx) => {
      await ensureExtendedIconsAndPunishmentsSchema(tx);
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

const SUPPORT_STAFF_EXTRA_COLUMNS = [
  {name: 'avatar_icon_id', ddl: `avatar_icon_id TEXT`},
  {name: 'avatar_icon_url', ddl: `avatar_icon_url TEXT`},
];

const SUPPORT_CUSTOM_FIELDS_EXTRA_COLUMNS = [
  {name: 'validation_json', ddl: `validation_json TEXT NOT NULL DEFAULT '{}'`},
];

const SUPPORT_TABLE_REQUIRED_COLUMNS: Record<string, {name: string; ddl: string; isIntBool?: boolean; defaultVal?: string}[]> = {
  support_tickets: SUPPORT_TICKETS_EXTRA_COLUMNS.map((c) => ({...c})),
  support_staff_members: SUPPORT_STAFF_EXTRA_COLUMNS.map((c) => ({...c})),
  support_custom_fields: SUPPORT_CUSTOM_FIELDS_EXTRA_COLUMNS.map((c) => ({...c})),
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

  const modernStatements = MIGRATIONS.filter(
    (m) => m.version === '0010' || m.version === '0011',
  ).flatMap((m) => (m.statements ? m.statements(exec.dialect) : []));

  const tableStatements = modernStatements.filter((sql) =>
    sql.trimStart().startsWith('CREATE TABLE'),
  );
  for (let i = 0; i < tableStatements.length; i++) {
    await runSchemaStep(exec, `create_support_table_${i}`, tableStatements[i], {fatal: true});
  }

  for (const [tableName, columns] of Object.entries(SUPPORT_TABLE_REQUIRED_COLUMNS)) {
    await ensureTableColumns(exec, tableName, columns);
  }

  const indexStatements = modernStatements.filter(
    (sql) =>
      sql.trimStart().startsWith('CREATE INDEX') ||
      sql.trimStart().startsWith('CREATE UNIQUE INDEX'),
  );
  for (let i = 0; i < indexStatements.length; i++) {
    await runSchemaStep(exec, `create_support_index_${i}`, indexStatements[i]);
  }

  await ensureSequentialTicketNumbers(exec, {convertLegacy: true, forceResyncSeq: false});
  await ensureExtendedIconsAndPunishmentsSchema(exec);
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
  platform: 'discord' | 'client' | 'website' | 'support';
  label: string;
  description: string;
  sortOrder: number;
  escalationSteps: {
    offenseNumber: number;
    punishmentType: 'warning' | 'mute' | 'kick' | 'temp_ban' | 'perm_ban';
    durationMinutes: number | null;
    label: string;
  }[];
}[] = [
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
    id: 'pr_client_cheating',
    platform: 'client',
    label: 'Unfair Advantage / Cheating',
    description: 'Modified combat packets, unauthorized macros, or third-party injection tools.',
    sortOrder: 10,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Recorded Caution'},
      {offenseNumber: 2, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Client Suspension'},
      {offenseNumber: 3, punishmentType: 'temp_ban', durationMinutes: 43200, label: '30-Day Client Suspension'},
      {offenseNumber: 4, punishmentType: 'temp_ban', durationMinutes: 129600, label: '90-Day Client Suspension'},
      {offenseNumber: 5, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Client Ban'},
    ],
  },
  {
    id: 'pr_client_exploit',
    platform: 'client',
    label: 'Cosmetic / Store Exploit',
    description: 'Abusing entitlement bugs, skin spoofing, or duplicating shard/cosmetic state.',
    sortOrder: 20,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'kick', durationMinutes: null, label: 'Session Kick & Reset'},
      {offenseNumber: 2, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Client Ban'},
      {offenseNumber: 3, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Client Ban'},
    ],
  },
  {
    id: 'pr_client_chat',
    platform: 'client',
    label: 'In-Client Toxicity',
    description: 'Abusive language in shared Maple Client lobbies or social channels.',
    sortOrder: 30,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warning'},
      {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 120, label: '2-Hour Mute'},
      {offenseNumber: 3, punishmentType: 'mute', durationMinutes: 1440, label: '24-Hour Mute'},
      {offenseNumber: 4, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Suspension'},
      {offenseNumber: 5, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Ban'},
    ],
  },
  {
    id: 'pr_website_impersonation',
    platform: 'website',
    label: 'Impersonation / Fake Profile',
    description: 'Impersonating Maple Staff, creators, or misleading Maple handles.',
    sortOrder: 10,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Handle Reset Warning'},
      {offenseNumber: 2, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Website Suspension'},
      {offenseNumber: 3, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Website Ban'},
    ],
  },
  {
    id: 'pr_website_chargeback',
    platform: 'website',
    label: 'Chargeback / Payment Fraud',
    description: 'Unauthorized payment reversals or fraudulent Tebex disputes.',
    sortOrder: 20,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'temp_ban', durationMinutes: 43200, label: '30-Day Account Hold'},
      {offenseNumber: 2, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Account Ban'},
    ],
  },
  {
    id: 'pr_website_abuse',
    platform: 'website',
    label: 'Platform / API Abuse',
    description: 'Automated scraping, credential stuffing, or abusing website endpoints.',
    sortOrder: 30,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Security Warning'},
      {offenseNumber: 2, punishmentType: 'temp_ban', durationMinutes: 1440, label: '24-Hour Suspension'},
      {offenseNumber: 3, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Suspension'},
      {offenseNumber: 4, punishmentType: 'temp_ban', durationMinutes: 43200, label: '30-Day Suspension'},
      {offenseNumber: 5, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Ban'},
    ],
  },
  {
    id: 'pr_support_ticket_spam',
    platform: 'support',
    label: 'Ticket Spam / Flooding',
    description: 'Submitting duplicate or junk support tickets repeatedly after staff notice.',
    sortOrder: 10,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Support Queue Warning'},
      {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 1440, label: '24-Hour Ticket Cooldown'},
      {offenseNumber: 3, punishmentType: 'mute', durationMinutes: 10080, label: '7-Day Ticket Restriction'},
      {offenseNumber: 4, punishmentType: 'temp_ban', durationMinutes: 43200, label: '30-Day Support Suspension'},
      {offenseNumber: 5, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Support Blacklist'},
    ],
  },
  {
    id: 'pr_support_staff_abuse',
    platform: 'support',
    label: 'Staff Harassment in Tickets',
    description: 'Threats, slurs, or abusive behavior directed at Maple Support agents.',
    sortOrder: 20,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Conduct Warning'},
      {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 4320, label: '3-Day Support Mute'},
      {offenseNumber: 3, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Suspension'},
      {offenseNumber: 4, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Ban'},
    ],
  },
  {
    id: 'pr_support_fraud_evidence',
    platform: 'support',
    label: 'Forged Evidence / False Claims',
    description: 'Submitting doctored receipts, fake screenshots, or fabricated appeal claims.',
    sortOrder: 30,
    escalationSteps: [
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'False Claim Warning'},
      {offenseNumber: 2, punishmentType: 'temp_ban', durationMinutes: 10080, label: '7-Day Support Ban'},
      {offenseNumber: 3, punishmentType: 'temp_ban', durationMinutes: 43200, label: '30-Day Ban'},
      {offenseNumber: 4, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Ban'},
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
      platform TEXT NOT NULL CHECK (platform IN ('discord', 'client', 'website', 'support')),
      label TEXT NOT NULL,
      description TEXT,
      escalation_steps_json TEXT NOT NULL DEFAULT '[]',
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
    // PostgreSQL CHECK constraints widening (idempotent)
    await runSchemaStep(
      exec,
      'pg_widen_maple_punishments_platform_check',
      `ALTER TABLE maple_punishments DROP CONSTRAINT IF EXISTS maple_punishments_platform_check`,
    );
    await runSchemaStep(
      exec,
      'pg_add_maple_punishments_platform_check',
      `ALTER TABLE maple_punishments ADD CONSTRAINT maple_punishments_platform_check CHECK (platform IN ('discord', 'client', 'website', 'support'))`,
    );
    await runSchemaStep(
      exec,
      'pg_widen_maple_punishment_evidences_check',
      `ALTER TABLE maple_punishment_evidences DROP CONSTRAINT IF EXISTS maple_punishment_evidences_evidence_type_check`,
    );
    await runSchemaStep(
      exec,
      'pg_add_maple_punishment_evidences_check',
      `ALTER TABLE maple_punishment_evidences ADD CONSTRAINT maple_punishment_evidences_evidence_type_check CHECK (evidence_type IN ('file', 'image', 'text', 'video', 'link', 'log', 'url', 'note'))`,
    );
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
      'Hello {{customer_name}},\n\nYou have a new reply on your ticket ({{ticket_id}}):\n\n{{reply_message}}\n\nReply directly to this email if you need anything else.',
      'Sent to the customer when an agent posts a public reply. Uses the compact no-button email layout with a gray reply box and the agent icon, name, and team at the end.',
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

  // 1. Mark pre-existing email-registered, staff/admin, or ticket-owning users as completed Maple Accounts.
  await exec.execute(
    `UPDATE maple_users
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
       )`,
    [nowIso],
  );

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
  {
    version: '0017',
    name: 'uuid_centric_ecosystem_architecture',
    noTransaction: true,
    run: async (tx) => {
      await ensureUuidEcosystemSchema(tx);
      await backfillUuidEcosystemData(tx);
    },
  },
  {
    version: '0018',
    name: 'punishment_escalation_and_agent_pfps',
    noTransaction: true,
    run: async (tx) => {
      await ensurePunishmentEscalationAndAgentPfpsSchema(tx);
    },
  },
  {
    version: '0019',
    name: 'store_cosmetic_catalog',
    noTransaction: true,
    run: async (tx) => {
      await ensureCosmeticCatalogSchema(tx);
    },
  },
  {
    version: '0020',
    name: 'remove_sample_cosmetics_and_add_feature_flags',
    noTransaction: true,
    run: async (tx) => {
      await removeSeededSampleCosmetics(tx);
      await ensurePlatformFeatureFlagsSchema(tx);
    },
  },
  {
    version: '0021',
    name: 'website_sections_and_feature_beta_selector',
    noTransaction: true,
    run: async (tx) => {
      await ensurePlatformFeatureFlagsSchema(tx);
      await upgradeCosmeticsFlagAndSeedSections(tx);
    },
  },
  {
    version: '0022',
    name: 'clean_cosmetics_section_metadata',
    noTransaction: true,
    run: async (tx) => {
      await cleanCosmeticsSectionMetadata(tx);
    },
  },
];

async function removeSeededSampleCosmetics(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `DELETE FROM store_cosmetic_catalog
     WHERE created_by_user_id IS NULL
       AND id IN ('cos_maple_autumn_cloak', 'cos_emberlight_wings', 'cos_maple_crown_crest')`,
  );
}

async function ensureCosmeticCatalogSchema(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS store_cosmetic_catalog (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('cloaks', 'wings', 'hats', 'nametags', 'pets', 'other')),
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
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_by_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE INDEX IF NOT EXISTS idx_store_cosmetic_catalog_pub ON store_cosmetic_catalog(is_published, sort_order, created_at)`,
  );
}

const DEFAULT_WEBSITE_SECTIONS_AND_FEATURES: Array<{
  key: string;
  label: string;
  description: string;
  buttonLabel: string;
  targetPath: string;
  kind: 'section' | 'feature';
  sortOrder: number;
  isBeta: boolean;
  isEnabled: boolean;
}> = [
  {
    key: 'beta_cosmetics_showcase',
    label: 'Store · Cosmetics',
    description: 'Show admin-published cosmetics inside the Maple Store (/store).',
    buttonLabel: 'Cosmetics',
    targetPath: '/store',
    kind: 'section',
    sortOrder: 10,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'section_store_bundles',
    label: "Store · Maple Leaf's",
    description: "Display Maple Leaf's bundles and staged launch discount schedule on the Store page.",
    buttonLabel: "Maple Leaf's",
    targetPath: '/store',
    kind: 'section',
    sortOrder: 20,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'section_mods',
    label: 'Mod Integration',
    description: 'Home page mod marquee displaying integrated performance and PvP mods.',
    buttonLabel: 'Mods',
    targetPath: '/#mods',
    kind: 'section',
    sortOrder: 30,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'section_performance',
    label: 'FPS Performance Benchmarks',
    description: 'Home page FPS showdown and hardware benchmark comparisons.',
    buttonLabel: 'Performance',
    targetPath: '/#performance',
    kind: 'section',
    sortOrder: 40,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'section_launcher',
    label: 'Maple Launcher Preview',
    description: 'Interactive Maple Launcher preview section showcasing profiles and themes.',
    buttonLabel: 'Launcher',
    targetPath: '/#launcher',
    kind: 'section',
    sortOrder: 50,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'section_features',
    label: 'Core Client Features',
    description: 'Home page Core Features grid covering speed, HUD, mod menu, and updates.',
    buttonLabel: 'Features',
    targetPath: '/#features',
    kind: 'section',
    sortOrder: 60,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'section_showcase',
    label: 'HUD & Client Interface',
    description: 'Home page full-screen client interface preview section.',
    buttonLabel: 'Interface',
    targetPath: '/#showcase',
    kind: 'section',
    sortOrder: 70,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'section_downloads',
    label: 'Downloads Section',
    description: 'Windows & Linux installer download cards on the home page.',
    buttonLabel: 'Downloads',
    targetPath: '/#download',
    kind: 'section',
    sortOrder: 80,
    isBeta: true,
    isEnabled: true,
  },
  {
    key: 'section_discord',
    label: 'Discord Community',
    description: 'Community Discord server widget and live roster section.',
    buttonLabel: 'Discord',
    targetPath: '/#discord',
    kind: 'section',
    sortOrder: 90,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'section_faq',
    label: 'FAQ Section',
    description: 'Frequently asked questions accordion section on the home page.',
    buttonLabel: 'FAQ',
    targetPath: '/#faq',
    kind: 'section',
    sortOrder: 100,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'feature_maple_plus',
    label: 'Maple+ Membership',
    description: 'Maple+ supporter membership badge, perks modal, and Tebex subscription flow.',
    buttonLabel: 'Maple+',
    targetPath: '/store',
    kind: 'feature',
    sortOrder: 110,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'feature_support_center',
    label: 'Support Help Center',
    description: 'Knowledge base, support ticket wizard, and help portal under /support.',
    buttonLabel: 'Support',
    targetPath: '/support',
    kind: 'feature',
    sortOrder: 120,
    isBeta: false,
    isEnabled: true,
  },
  {
    key: 'feature_launcher_sync',
    label: 'Launcher & Account Sync',
    description: 'Account linking and entitlement sync between Microsoft, Discord, and Maple Launcher.',
    buttonLabel: 'Account Sync',
    targetPath: '/account',
    kind: 'feature',
    sortOrder: 130,
    isBeta: false,
    isEnabled: true,
  },
];

async function ensurePlatformFeatureFlagsSchema(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS platform_feature_flags (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT NOT NULL,
      button_label TEXT NOT NULL DEFAULT '',
      target_path TEXT NOT NULL DEFAULT '/store',
      kind TEXT NOT NULL DEFAULT 'section',
      sort_order INTEGER NOT NULL DEFAULT 50,
      is_beta INTEGER NOT NULL DEFAULT 1,
      is_enabled INTEGER NOT NULL DEFAULT 0,
      is_system INTEGER NOT NULL DEFAULT 1,
      updated_by_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
      updated_by_handle TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  await ensureTableColumns(exec, 'platform_feature_flags', [
    {name: 'kind', ddl: `kind TEXT NOT NULL DEFAULT 'section'`},
    {name: 'sort_order', ddl: `sort_order INTEGER NOT NULL DEFAULT 50`},
  ]);

  const nowIso = new Date().toISOString();
  for (const item of DEFAULT_WEBSITE_SECTIONS_AND_FEATURES) {
    await exec.execute(
      `INSERT INTO platform_feature_flags (
         key, label, description, button_label, target_path, kind, sort_order,
         is_beta, is_enabled, is_system, updated_by_user_id, updated_by_handle,
         created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, NULL, NULL, $10, $10)
       ON CONFLICT (key) DO NOTHING`,
      [
        item.key,
        item.label,
        item.description,
        item.buttonLabel,
        item.targetPath,
        item.kind,
        item.sortOrder,
        item.isBeta ? 1 : 0,
        item.isEnabled ? 1 : 0,
        nowIso,
      ],
    );
  }
}

async function upgradeCosmeticsFlagAndSeedSections(exec: SqlExecutor): Promise<void> {
  const nowIso = new Date().toISOString();
  await exec.execute(
    `UPDATE platform_feature_flags
     SET label = $1,
         description = $2,
         button_label = $3,
         kind = 'section',
         sort_order = 10,
         is_beta = CASE WHEN updated_by_user_id IS NULL THEN 0 ELSE is_beta END,
         is_enabled = CASE WHEN updated_by_user_id IS NULL THEN 1 ELSE is_enabled END,
         updated_at = $4
     WHERE key = 'beta_cosmetics_showcase'
       AND (label = '3D Cosmetics Showcase' OR updated_by_user_id IS NULL)`,
    [
      'Store · Cosmetics',
      'Show admin-published cosmetics inside the Maple Store (/store).',
      'Cosmetics',
      nowIso,
    ],
  );
}

async function cleanCosmeticsSectionMetadata(exec: SqlExecutor): Promise<void> {
  const nowIso = new Date().toISOString();
  await exec.execute(
    `UPDATE platform_feature_flags
     SET label = $1,
         description = $2,
         button_label = $3,
         is_beta = CASE WHEN label = '3D Cosmetics Showcase' THEN 0 ELSE is_beta END,
         updated_at = $4
     WHERE key = 'beta_cosmetics_showcase'`,
    [
      'Store · Cosmetics',
      'Show admin-published cosmetics inside the Maple Store (/store).',
      'Cosmetics',
      nowIso,
    ],
  );
}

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

  // Defensive check: ensure Support Platform, UUID Ecosystem, Cosmetics & Feature Flags schemas exist
  await ensureSupportPlatformSchema(db);
  await ensureUuidEcosystemSchema(db);
  await ensurePunishmentEscalationAndAgentPfpsSchema(db);
  await ensureCosmeticCatalogSchema(db);
  await ensurePlatformFeatureFlagsSchema(db);

  return newlyApplied;
}
