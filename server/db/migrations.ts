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
