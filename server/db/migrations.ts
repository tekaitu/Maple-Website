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
