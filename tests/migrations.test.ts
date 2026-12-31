import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createDatabase,
  createPostgresDatabaseFromPool,
  MAPLE_MIGRATION_LOCK_KEY_1,
  MAPLE_MIGRATION_LOCK_KEY_2,
} from '../server/db/client.ts';
import type {MapleDatabase, PgPoolClientLike, PgPoolLike, SqlParam} from '../server/db/client.ts';
import {
  MIGRATION_REGISTRY,
  runMigrations,
  runStartupMigrationsAndSeed,
} from '../server/db/migrations.ts';
import {ensureSupportSeeded} from '../server/services/supportSeed.ts';
import {getAccountViewByUserId} from '../server/services/accountRepo.ts';

const registeredMigrationNamesFrom = (version: string): string[] =>
  MIGRATION_REGISTRY.filter((migration) => migration.version >= version).map(
    (migration) => `${migration.version}_${migration.name}`,
  );
import {
  createFullSupportTicket,
  getAllSupportSettings,
  getPublicSupportConfig,
  postAgentMessage,
} from '../server/services/supportRepo.ts';
import {getAdminBootstrapData} from '../server/services/supportAdminRepo.ts';
import {processScheduledSupportWorkflows} from '../server/services/supportEngine.ts';
import {
  recordSupportAuditLog,
  resolveSupportStaffContext,
} from '../server/services/supportRbac.ts';
import type {ServerConfig} from '../server/config/env.ts';

function buildMigrationTestConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    isVercel: false,
    vercelEnv: null,
    databaseRequired: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'test-session-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: null,
      clientSecret: null,
      publicKey: null,
      redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
      configured: false,
      botSecret: null,
      botToken: null,
      guildId: '1569124808476856412',
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: false,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: null,
      clientSecret: null,
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple Test <no-reply@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 465,
      smtpSecure: true,
      smtpUser: null,
      smtpPass: null,
      configured: false,
      provider: 'unconfigured',
      allowDevPreview: true,
    },
    staff: {
      emails: [],
      adminPasscode: null,
    },
    tebex: {
      publicToken: null,
      privateKey: null,
      webhookSecret: null,
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {},
      configured: false,
      webhookConfigured: false,
    },
    support: {
      cronSecret: 'test-support-cron-secret',
    },
    ...overrides,
  };
}

async function createLatestMigrationTestDb(): Promise<MapleDatabase> {
  const db = createDatabase(buildMigrationTestConfig());
  await runMigrations(db);
  return db;
}

test('Maple Database Migration Safety Suite', async (t) => {
  await t.test('A. Migration registry is unique, ordered, and executes at most once per run', async () => {
    const versions = MIGRATION_REGISTRY.map((m) => m.version);
    assert.equal(new Set(versions).size, versions.length, 'Migration versions must be unique');
    for (let i = 1; i < versions.length; i++) {
      assert.ok(
        versions[i] > versions[i - 1],
        `Migration version ${versions[i]} must be strictly after ${versions[i - 1]}`,
      );
    }
    assert.equal(
      MIGRATION_REGISTRY.filter((m) => m.version === '0006').length,
      1,
      '0006 must appear once',
    );
    assert.equal(
      MIGRATION_REGISTRY.filter((m) => m.version === '0007').length,
      1,
      '0007 must appear once',
    );
    assert.equal(
      MIGRATION_REGISTRY.find((m) => m.version === '0006')?.name,
      'staff_accessibility_preferences',
    );
    assert.equal(
      MIGRATION_REGISTRY.find((m) => m.version === '0007')?.name,
      'maple_plus_and_panel_email_access',
    );
    assert.equal(
      MIGRATION_REGISTRY.find((m) => m.version === '0012')?.transactional,
      true,
      'Migration 0012 must be transactional',
    );
    assert.equal(
      MIGRATION_REGISTRY.find((m) => m.version === '0013')?.name,
      'reconcile_support_platform_schema',
    );
    assert.deepEqual(
      ['0055', '0056', '0057', '0058', '0059', '0060'].map((version) => {
        const migration = MIGRATION_REGISTRY.find((m) => m.version === version);
        return [migration?.version, migration?.name];
      }),
      [
        ['0055', 'support_category_require_auth'],
        ['0056', 'versioned_cosmetic_runtime_packages'],
        ['0057', 'cosmetic_r2_object_lifecycle_and_cache_state'],
        ['0058', 'cosmetic_ownership_expiry'],
        ['0059', 'reconcile_support_and_cosmetic_migration_history'],
        ['0060', 'cosmetic_runtime_package_drafts_and_history'],
      ],
    );

    const db = createDatabase(buildMigrationTestConfig());
    try {
      const firstApplied = await runMigrations(db);
      assert.equal(firstApplied.length, MIGRATION_REGISTRY.length);
      assert.equal(new Set(firstApplied).size, MIGRATION_REGISTRY.length);

      const secondApplied = await runMigrations(db);
      assert.deepEqual(secondApplied, []);
    } finally {
      await db.close();
    }
  });

  await t.test('B. Fresh database creates current schema without obsolete Support tables or swallowed errors', async () => {
    const db = createDatabase(buildMigrationTestConfig());
    const originalConsoleError = console.error;
    const loggedErrors: string[] = [];
    console.error = (...args: unknown[]) => {
      loggedErrors.push(args.map(String).join(' '));
    };

    try {
      const applied = await runStartupMigrationsAndSeed(db, (lockedDb) =>
        ensureSupportSeeded(lockedDb),
      );
      assert.equal(applied.length, MIGRATION_REGISTRY.length);
      assert.equal(
        loggedErrors.some((msg) => msg.includes('Support schema step')),
        false,
        `Unexpected Support schema errors: ${loggedErrors.join('; ')}`,
      );

      // Verify obsolete Support tables are NOT created on fresh databases
      const tables = await db.queryAll<{name: string}>(
        `SELECT name FROM sqlite_master WHERE type = 'table'`,
      );
      const tableSet = new Set(tables.map((r) => r.name));
      assert.equal(tableSet.has('support_articles'), false);
      assert.equal(tableSet.has('support_csat_responses'), false);
      assert.equal(tableSet.has('support_agent_permissions'), false);

      // Verify expected current tables exist
      for (const requiredTable of [
        'maple_users',
        'staff_accessibility_preferences',
        'panel_access_emails',
        'support_tickets',
        'support_settings',
        'support_automation_rules',
        'support_ticket_messages',
        'support_cron_locks',
        'support_cron_runs',
        'support_audit_logs',
        'support_kb_categories',
        'support_kb_articles',
        'support_csat_feedback',
        'support_staff_members',
        'support_ticket_seq',
        'client_uninstall_feedback',
        'store_cosmetic_runtime_package_drafts',
        'store_cosmetic_runtime_package_events',
      ]) {
        assert.ok(tableSet.has(requiredTable), `Missing expected table ${requiredTable}`);
      }

      const supportCategoryCols = new Set(
        (await db.queryAll<{name: string}>(`PRAGMA table_info(support_categories)`)).map((row) => row.name),
      );
      const cosmeticCatalogCols = new Set(
        (await db.queryAll<{name: string}>(`PRAGMA table_info(store_cosmetic_catalog)`)).map((row) => row.name),
      );
      const ownedCosmeticCols = new Set(
        (await db.queryAll<{name: string}>(`PRAGMA table_info(minecraft_owned_cosmetics)`)).map((row) => row.name),
      );
      assert.ok(supportCategoryCols.has('require_auth'));
      assert.ok(cosmeticCatalogCols.has('runtime_package_version'));
      assert.ok(cosmeticCatalogCols.has('storage_backend'));
      assert.ok(ownedCosmeticCols.has('expires_at'));
      assert.ok(
        await db.queryOne<{version: string}>(
          `SELECT version FROM schema_migrations WHERE version = '0059'`,
        ),
      );

      // Verify maple_users has 0007 and 0008 columns
      const userCols = await db.queryAll<{name: string}>(`PRAGMA table_info(maple_users)`);
      const userColSet = new Set(userCols.map((c) => c.name));
      assert.ok(userColSet.has('maple_plus_plan_id'));
      assert.ok(userColSet.has('maple_plus_expires_at'));
      assert.ok(userColSet.has('maple_plus'));

      // Verify support_settings only uses current schema (no legacy id column on fresh DB)
      const settingsCols = await db.queryAll<{name: string}>(`PRAGMA table_info(support_settings)`);
      const settingsColSet = new Set(settingsCols.map((c) => c.name));
      assert.ok(settingsColSet.has('setting_key'));
      assert.ok(settingsColSet.has('value_json'));
      assert.equal(settingsColSet.has('id'), false);
      assert.equal(settingsColSet.has('auto_assign_enabled'), false);

      // Verify __support_seed_version is stamped and repeated seeding preserves user edits without redundant inserts
      const seedMarker = await db.queryOne<{value_json: string}>(
        `SELECT value_json FROM support_settings WHERE setting_key = '__support_seed_version'`,
      );
      assert.equal(seedMarker?.value_json, '{"version":1}');

      await db.execute(`DELETE FROM support_kb_articles WHERE id = 'kba_launcher_install'`);
      let executeCount = 0;
      const countingDb: MapleDatabase = {
        ...db,
        async queryAll<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]) {
          return db.queryAll<T>(sql, params);
        },
        async queryOne<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]) {
          return db.queryOne<T>(sql, params);
        },
        async execute(sql: string, params?: SqlParam[]) {
          executeCount += 1;
          return db.execute(sql, params);
        },
        async transaction<T>(fn: (tx: Parameters<MapleDatabase['transaction']>[0] extends (tx: infer U) => unknown ? U : never) => Promise<T>) {
          return db.transaction(fn);
        },
        async close() {
          return db.close();
        },
      };
      await ensureSupportSeeded(countingDb);
      assert.equal(executeCount, 0, 'Repeated startup seeding should skip redundant inserts');
      const deletedArticle = await db.queryOne<{id: string}>(
        `SELECT id FROM support_kb_articles WHERE id = 'kba_launcher_install'`,
      );
      assert.equal(deletedArticle, null, 'Admin deletions must remain preserved after re-seeding check');
    } finally {
      console.error = originalConsoleError;
      await db.close();
    }
  });

  await t.test('B1. Main support 0055 history receives missing cosmetic migrations', async () => {
    const db = await createLatestMigrationTestDb();
    try {
      const supportMigration = await db.queryOne<{name: string}>(
        `SELECT name FROM schema_migrations WHERE version = '0055'`,
      );
      assert.equal(supportMigration?.name, 'support_category_require_auth');

      // Model a main-only database: keep support 0055, remove cosmetic objects/columns and later stamps.
      await db.execute(`DROP INDEX IF EXISTS idx_store_cosmetic_catalog_storage`);
      await db.execute(`ALTER TABLE store_cosmetic_catalog DROP COLUMN storage_backend`);
      await db.execute(`ALTER TABLE store_cosmetic_catalog DROP COLUMN runtime_package_version`);
      await db.execute(`DROP TABLE store_cosmetic_runtime_packages`);
      await db.execute(`DROP TABLE cosmetic_r2_objects`);
      await db.execute(`DROP TABLE cosmetic_catalog_state`);
      await db.execute(`DROP INDEX IF EXISTS idx_mc_owned_cosmetics_expiry`);
      await db.execute(`ALTER TABLE minecraft_owned_cosmetics DROP COLUMN expires_at`);
      await db.execute(`DELETE FROM schema_migrations WHERE version IN ('0056', '0057', '0058', '0059')`);

      const newlyApplied = await runMigrations(db);
      assert.deepEqual(newlyApplied, [
        '0056_versioned_cosmetic_runtime_packages',
        '0057_cosmetic_r2_object_lifecycle_and_cache_state',
        '0058_cosmetic_ownership_expiry',
        '0059_reconcile_support_and_cosmetic_migration_history',
      ]);
      assert.ok(await db.queryOne(`SELECT version FROM cosmetic_catalog_state WHERE state_key = 'cosmetics'`));
      assert.ok(await db.queryOne(`SELECT version FROM schema_migrations WHERE version = '0055'`));
      assert.ok(await db.queryOne(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'store_cosmetic_runtime_packages'`));
    } finally {
      await db.close();
    }
  });

  await t.test('B2. Legacy PR migration stamps repair partial schemas and preserve cosmetic/R2 data on repeat runs', async () => {
    const db = await createLatestMigrationTestDb();
    try {
      await db.execute(
        `INSERT INTO support_categories (id, slug, name, description, created_at, updated_at)
         VALUES ('cat_appeals_repair', 'punishment-appeals', 'Appeals', 'Appeal category', 'before', 'before')`,
      );
      await db.execute(
        `INSERT INTO store_cosmetic_catalog (
           id, slug, name, category, description, bbmodel_json, bbmodel_filename, created_at, updated_at
         ) VALUES ('cosmetic_repair', 'repair-cosmetic', 'Preserved Cosmetic', 'hat', 'Existing row', '{}', 'repair.bbmodel', 'before', 'before')`,
      );
      await db.execute(
        `INSERT INTO store_cosmetic_runtime_packages (
           cosmetic_id, package_version, schema_version, package_json, package_sha256, source_sha256, created_at
         ) VALUES ('cosmetic_repair', 'v1', 1, '{"kept":true}', 'package-hash', 'source-hash', 'before')`,
      );
      await db.execute(
        `INSERT INTO cosmetic_r2_objects (id, cosmetic_id, storage_key, object_role, sha256, created_at, updated_at)
         VALUES ('r2_repair', 'cosmetic_repair', 'cosmetics/repair/model.bbmodel', 'model', 'r2-hash', 'before', 'before')`,
      );
      await db.execute(
        `UPDATE cosmetic_catalog_state SET version = 17, updated_at = 'existing-state' WHERE state_key = 'cosmetics'`,
      );
      await db.execute(
        `UPDATE schema_migrations SET name = 'versioned_cosmetic_runtime_packages' WHERE version = '0055'`,
      );
      await db.execute(
        `UPDATE schema_migrations SET name = 'cosmetic_r2_object_lifecycle_and_cache_state' WHERE version = '0056'`,
      );
      await db.execute(
        `UPDATE schema_migrations SET name = 'cosmetic_ownership_expiry_and_oauth_nonce_reconcile' WHERE version = '0057'`,
      );
      await db.execute(`DELETE FROM schema_migrations WHERE version IN ('0058', '0059')`);

      // Simulate objects missing from a database whose migration ledger says the old PR ran.
      await db.execute(`ALTER TABLE support_categories DROP COLUMN require_auth`);
      await db.execute(`ALTER TABLE support_subcategories DROP COLUMN require_auth`);
      await db.execute(`ALTER TABLE store_cosmetic_catalog DROP COLUMN runtime_package_version`);
      await db.execute(`DROP INDEX IF EXISTS idx_cosmetic_runtime_packages_created`);
      await db.execute(`ALTER TABLE cosmetic_r2_objects DROP COLUMN deleted_at`);
      await db.execute(`DROP INDEX IF EXISTS idx_cosmetic_r2_objects_cleanup`);
      await db.execute(`DROP INDEX IF EXISTS idx_mc_owned_cosmetics_expiry`);
      await db.execute(`ALTER TABLE minecraft_owned_cosmetics DROP COLUMN expires_at`);

      const applied = await runMigrations(db);
      assert.deepEqual(applied, [
        '0058_cosmetic_ownership_expiry',
        '0059_reconcile_support_and_cosmetic_migration_history',
      ]);

      const category = await db.queryOne<{require_auth: number}>(
        `SELECT require_auth FROM support_categories WHERE id = 'cat_appeals_repair'`,
      );
      assert.equal(category?.require_auth, 1);
      const packageRow = await db.queryOne<{package_json: string; package_sha256: string}>(
        `SELECT package_json, package_sha256 FROM store_cosmetic_runtime_packages
         WHERE cosmetic_id = 'cosmetic_repair' AND package_version = 'v1'`,
      );
      assert.equal(packageRow?.package_json, '{"kept":true}');
      assert.equal(packageRow?.package_sha256, 'package-hash');
      const r2Row = await db.queryOne<{storage_key: string; sha256: string}>(
        `SELECT storage_key, sha256 FROM cosmetic_r2_objects WHERE id = 'r2_repair'`,
      );
      assert.equal(r2Row?.storage_key, 'cosmetics/repair/model.bbmodel');
      assert.equal(r2Row?.sha256, 'r2-hash');
      const catalogRow = await db.queryOne<{name: string; bbmodel_filename: string}>(
        `SELECT name, bbmodel_filename FROM store_cosmetic_catalog WHERE id = 'cosmetic_repair'`,
      );
      assert.equal(catalogRow?.name, 'Preserved Cosmetic');
      assert.equal(catalogRow?.bbmodel_filename, 'repair.bbmodel');
      const stateRow = await db.queryOne<{version: number; updated_at: string}>(
        `SELECT version, updated_at FROM cosmetic_catalog_state WHERE state_key = 'cosmetics'`,
      );
      assert.equal(stateRow?.version, 17);
      assert.equal(stateRow?.updated_at, 'existing-state');

      assert.deepEqual(await runMigrations(db), [], 'Repeated repair must not add migration history rows');
      assert.equal(
        (await db.queryOne<{count: number}>(`SELECT COUNT(*) AS count FROM cosmetic_catalog_state WHERE state_key = 'cosmetics'`))?.count,
        1,
      );
      assert.equal(
        (await db.queryOne<{count: number}>(`SELECT COUNT(*) AS count FROM cosmetic_r2_objects WHERE id = 'r2_repair'`))?.count,
        1,
      );
      assert.equal(
        (await db.queryOne<{count: number}>(
          `SELECT COUNT(*) AS count FROM store_cosmetic_runtime_packages
           WHERE cosmetic_id = 'cosmetic_repair' AND package_version = 'v1'`,
        ))?.count,
        1,
      );
    } finally {
      await db.close();
    }
  });

  await t.test('B3. Mixed main and legacy PR migration history restores missing objects from live schema state', async () => {
    const db = await createLatestMigrationTestDb();
    try {
      await db.execute(
        `UPDATE schema_migrations SET name = 'cosmetic_r2_object_lifecycle_and_cache_state' WHERE version = '0056'`,
      );
      await db.execute(
        `UPDATE schema_migrations SET name = 'cosmetic_ownership_expiry_and_oauth_nonce_reconcile' WHERE version = '0057'`,
      );
      await db.execute(`DELETE FROM schema_migrations WHERE version IN ('0058', '0059')`);
      await db.execute(`DROP TABLE store_cosmetic_runtime_packages`);
      await db.execute(`DROP TABLE cosmetic_catalog_state`);

      const applied = await runMigrations(db);
      assert.deepEqual(applied, [
        '0058_cosmetic_ownership_expiry',
        '0059_reconcile_support_and_cosmetic_migration_history',
      ]);
      assert.equal(
        (await db.queryOne<{name: string}>(`SELECT name FROM schema_migrations WHERE version = '0055'`))?.name,
        'support_category_require_auth',
      );
      assert.ok(await db.queryOne(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'store_cosmetic_runtime_packages'`));
      assert.ok(await db.queryOne(`SELECT state_key FROM cosmetic_catalog_state WHERE state_key = 'cosmetics'`));
    } finally {
      await db.close();
    }
  });

  await t.test('C. Legacy database upgrades: repairs old 0006/0007 stamps before 0008 and preserves legacy/obsolete Support data', async () => {
    const db = createDatabase(buildMigrationTestConfig());
    try {
      // Simulate historical DB stopped at 0005 + old 0006/0007 Support schema stamps WITHOUT 0006/0007 real DDL
      await db.execute(
        `CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`,
      );
      // Bootstrap 0001-0005 schema using a separate helper DB dump? Simpler: create 0001-0005 tables cleanly via raw SQL matching historical state
      await db.execute(
        `CREATE TABLE maple_users (
          id TEXT PRIMARY KEY,
          handle TEXT NOT NULL,
          handle_lower TEXT NOT NULL UNIQUE,
          primary_email TEXT,
          primary_email_lower TEXT UNIQUE,
          email_verified INTEGER NOT NULL DEFAULT 0,
          shards_balance INTEGER NOT NULL DEFAULT 0,
          pending_shards_balance INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'player',
          account_status TEXT NOT NULL DEFAULT 'active',
          staff_note TEXT,
          beta_access INTEGER NOT NULL DEFAULT 0
        )`,
      );
      await db.execute(
        `CREATE TABLE linked_discord_identities (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL UNIQUE REFERENCES maple_users(id) ON DELETE CASCADE,
          discord_user_id TEXT NOT NULL UNIQUE,
          username TEXT NOT NULL,
          global_name TEXT NOT NULL,
          avatar_url TEXT,
          linked_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          guild_member_verified INTEGER NOT NULL DEFAULT 0,
          guilds_join_authorized INTEGER NOT NULL DEFAULT 0,
          guild_join_status TEXT NOT NULL DEFAULT 'authorization_required',
          guild_join_error TEXT,
          guild_join_updated_at TEXT
        )`,
      );
      await db.execute(
        `CREATE TABLE payment_records (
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
          status TEXT NOT NULL DEFAULT 'pending',
          shards_credited INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          reviewed_by_user_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`,
      );
      await db.execute(
        `CREATE TABLE support_tickets (
          id TEXT PRIMARY KEY,
          user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
          sender_name TEXT NOT NULL,
          sender_email TEXT NOT NULL,
          category TEXT NOT NULL,
          subject TEXT NOT NULL,
          message TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          email_delivered INTEGER NOT NULL DEFAULT 0,
          assigned_staff_id TEXT,
          staff_reply_note TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          ticket_code TEXT,
          ticket_number INTEGER,
          priority TEXT NOT NULL DEFAULT 'normal',
          resolved_at TEXT,
          closed_at TEXT,
          sla_due_at TEXT,
          first_response_at TEXT,
          last_customer_reply_at TEXT,
          last_staff_reply_at TEXT
        )`,
      );
      // Pre-0010 conflicting legacy tables + obsolete tables with user rows
      await db.execute(
        `CREATE TABLE support_settings (
          id TEXT PRIMARY KEY,
          auto_assign_enabled INTEGER NOT NULL DEFAULT 1,
          default_sla_hours INTEGER NOT NULL DEFAULT 24,
          auto_close_resolved_days INTEGER NOT NULL DEFAULT 7,
          csat_enabled INTEGER NOT NULL DEFAULT 1,
          email_notifications_enabled INTEGER NOT NULL DEFAULT 1,
          updated_by_user_id TEXT,
          updated_at TEXT NOT NULL
        )`,
      );
      await db.execute(
        `CREATE TABLE support_ticket_messages (
          id TEXT PRIMARY KEY,
          ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
          author_user_id TEXT REFERENCES maple_users(id) ON DELETE SET NULL,
          author_handle TEXT NOT NULL,
          author_type TEXT NOT NULL,
          is_internal_note INTEGER NOT NULL DEFAULT 0,
          body TEXT NOT NULL,
          email_sent INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        )`,
      );
      await db.execute(
        `CREATE TABLE support_articles (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL
        )`,
      );
      await db.execute(
        `CREATE TABLE support_csat_responses (
          id TEXT PRIMARY KEY,
          ticket_id TEXT NOT NULL UNIQUE,
          rating INTEGER NOT NULL
        )`,
      );
      await db.execute(
        `CREATE TABLE support_agent_permissions (
          user_id TEXT PRIMARY KEY,
          can_reply INTEGER NOT NULL DEFAULT 1
        )`,
      );

      // Insert legacy user, tickets, message, settings, and obsolete table data
      await db.execute(
        `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, created_at, updated_at)
         VALUES ('u_legacy', 'LegacyUser', 'legacyuser', 'legacy@mapleclient.net', 'legacy@mapleclient.net', 1, '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')`,
      );
      await db.execute(
        `INSERT INTO support_tickets (id, user_id, sender_name, sender_email, category, subject, message, status, ticket_code, priority, created_at, updated_at)
         VALUES ('tkt_legacy_1', 'u_legacy', 'LegacyUser', 'legacy@mapleclient.net', 'Technical Support', 'Old crash', 'Help!', 'in_progress', 'MAP-OLD-1', 'high', '2026-09-05T00:00:00.000Z', '2026-09-05T00:00:00.000Z')`,
      );
      await db.execute(
        `INSERT INTO support_ticket_messages (id, ticket_id, author_user_id, author_handle, author_type, is_internal_note, body, created_at)
         VALUES ('msg_legacy_1', 'tkt_legacy_1', 'u_legacy', 'LegacyUser', 'customer', 1, 'Legacy internal body', '2026-09-05T00:01:00.000Z')`,
      );
      await db.execute(
        `INSERT INTO support_settings (id, auto_assign_enabled, updated_at) VALUES ('default', 1, '2026-09-01T00:00:00.000Z')`,
      );
      await db.execute(
        `INSERT INTO support_articles (id, slug, title) VALUES ('legacy_art_1', 'legacy-slug', 'Legacy KB Row')`,
      );
      await db.execute(
        `INSERT INTO support_csat_responses (id, ticket_id, rating) VALUES ('legacy_csat_1', 'tkt_legacy_1', 5)`,
      );
      await db.execute(
        `INSERT INTO support_agent_permissions (user_id, can_reply) VALUES ('u_legacy', 1)`,
      );

      // Stamp 0001..0005 + duplicate legacy 0006/0007 names
      for (const [ver, name] of [
        ['0001', 'initial_maple_auth_core'],
        ['0002', 'staff_payments_support_discord_bot'],
        ['0003', 'discord_guild_join_tracking'],
        ['0004', 'discord_bot_link_sessions'],
        ['0005', 'admin_audit_logs'],
        ['0006', 'maple_support_platform'],
        ['0007', 'maple_support_platform_ensure'],
      ]) {
        await db.execute(
          `INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, '2026-09-01T00:00:00.000Z')`,
          [ver, name],
        );
      }

      // Upgrade must succeed cleanly without failing in 0008 or 0010, and without deleting history!
      const newlyApplied = await runStartupMigrationsAndSeed(db, (lockedDb) =>
        ensureSupportSeeded(lockedDb),
      );
      assert.deepEqual(newlyApplied, registeredMigrationNamesFrom('0008'));

      // Historical 0006/0007 migration records were NOT rewritten
      const stamped0006 = await db.queryOne<{name: string}>(
        `SELECT name FROM schema_migrations WHERE version = '0006'`,
      );
      const stamped0007 = await db.queryOne<{name: string}>(
        `SELECT name FROM schema_migrations WHERE version = '0007'`,
      );
      assert.equal(stamped0006?.name, 'maple_support_platform');
      assert.equal(stamped0007?.name, 'maple_support_platform_ensure');

      // Missing 0006/0007 objects were repaired
      const tables = new Set(
        (await db.queryAll<{name: string}>(`SELECT name FROM sqlite_master WHERE type = 'table'`)).map(
          (r) => r.name,
        ),
      );
      assert.ok(tables.has('staff_accessibility_preferences'));
      assert.ok(tables.has('panel_access_emails'));

      // Existing data in maple_users, support_tickets, support_ticket_messages, support_settings, and obsolete tables is preserved!
      const msgRow = await db.queryOne<{author_name: string; visibility: string; body: string}>(
        `SELECT author_name, visibility, body FROM support_ticket_messages WHERE id = 'msg_legacy_1'`,
      );
      assert.equal(msgRow?.author_name, 'LegacyUser');
      assert.equal(msgRow?.visibility, 'internal');
      assert.equal(msgRow?.body, 'Legacy internal body');

      const legacyTicket = await db.queryOne<{ticket_code: string; ticket_number: number; workflow_status: string}>(
        `SELECT ticket_code, ticket_number, workflow_status FROM support_tickets WHERE id = 'tkt_legacy_1'`,
      );
      assert.equal(legacyTicket?.ticket_code, '#1');
      assert.equal(Number(legacyTicket?.ticket_number), 1);
      assert.equal(legacyTicket?.workflow_status, 'pending');

      const obsArticle = await db.queryOne<{title: string}>(
        `SELECT title FROM support_articles WHERE id = 'legacy_art_1'`,
      );
      const obsCsat = await db.queryOne<{rating: number}>(
        `SELECT rating FROM support_csat_responses WHERE id = 'legacy_csat_1'`,
      );
      const obsPerm = await db.queryOne<{can_reply: number}>(
        `SELECT can_reply FROM support_agent_permissions WHERE user_id = 'u_legacy'`,
      );
      assert.equal(obsArticle?.title, 'Legacy KB Row');
      assert.equal(Number(obsCsat?.rating), 5);
      assert.equal(Number(obsPerm?.can_reply), 1);

      // Runtime support queries work on the reconciled schema
      const settings = await getAllSupportSettings(db);
      assert.equal(settings.tickets.brandName, 'Maple Support');
    } finally {
      await db.close();
    }
  });

  await t.test('C2/F. PostgreSQL 0013 reconciliation DDL & pinned PoolClient advisory lock behavior', async () => {
    // 1. Test real createPostgresDatabaseFromPool locking contract with fake Pool & PoolClient
    const queryLog: {clientId: number; sql: string; params: SqlParam[] | undefined}[] = [];
    let clientCounter = 0;
    let lockHeldByClient: number | null = null;
    const waitQueue: (() => void)[] = [];
    const releasedClients: {clientId: number; destroy: Error | boolean | undefined}[] = [];
    let appliedVersionsStore = new Set<string>();
    let failConnect = false;
    let failUnlockOnce = false;
    let failOnSelectApplied = false;

    const fakePool: PgPoolLike = {
      async connect(): Promise<PgPoolClientLike> {
        if (failConnect) {
          throw new Error('ECONNREFUSED simulated connect failure');
        }
        const myId = ++clientCounter;
        return {
          async query<T extends Record<string, unknown>>(
            sql: string,
            params?: SqlParam[],
          ): Promise<{rows: T[]; rowCount?: number | null}> {
            queryLog.push({clientId: myId, sql, params});
            if (sql.includes('pg_advisory_lock')) {
              assert.deepEqual(params, [MAPLE_MIGRATION_LOCK_KEY_1, MAPLE_MIGRATION_LOCK_KEY_2]);
              while (lockHeldByClient !== null) {
                await new Promise<void>((resolve) => waitQueue.push(resolve));
              }
              lockHeldByClient = myId;
              return {rows: [{pg_advisory_lock: ''}] as unknown as T[], rowCount: 1};
            }
            if (sql.includes('pg_advisory_unlock')) {
              assert.deepEqual(params, [MAPLE_MIGRATION_LOCK_KEY_1, MAPLE_MIGRATION_LOCK_KEY_2]);
              if (failUnlockOnce) {
                failUnlockOnce = false;
                lockHeldByClient = null;
                waitQueue.shift()?.();
                throw new Error('simulated unlock failure');
              }
              if (lockHeldByClient === myId) {
                lockHeldByClient = null;
                waitQueue.shift()?.();
              }
              return {rows: [{pg_advisory_unlock: true}] as unknown as T[], rowCount: 1};
            }
            if (sql.includes('SELECT version FROM schema_migrations')) {
              if (failOnSelectApplied) {
                throw new Error('simulated migration query error');
              }
              return {
                rows: Array.from(appliedVersionsStore)
                  .sort()
                  .map((v) => ({version: v})) as unknown as T[],
                rowCount: appliedVersionsStore.size,
              };
            }
            if (sql.includes('INSERT INTO schema_migrations')) {
              const ver = String(params?.[0] ?? '');
              appliedVersionsStore.add(ver);
              return {rows: [], rowCount: 1};
            }
            if (sql.includes('information_schema.columns')) {
              const tbl = String(params?.[0] ?? '');
              if (tbl === 'support_settings') {
                return {
                  rows: [
                    {column_name: 'id', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'updated_at', is_nullable: 'NO', column_default: null, data_type: 'text'},
                  ] as unknown as T[],
                };
              }
              if (tbl === 'support_automation_rules') {
                return {
                  rows: [
                    {column_name: 'id', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'trigger_type', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'condition_json', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'action_json', is_nullable: 'NO', column_default: null, data_type: 'text'},
                  ] as unknown as T[],
                };
              }
              if (tbl === 'support_cron_locks') {
                return {
                  rows: [
                    {column_name: 'lock_name', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'run_id', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'last_started_at', is_nullable: 'NO', column_default: null, data_type: 'text'},
                  ] as unknown as T[],
                };
              }
              if (tbl === 'support_cron_runs') {
                return {
                  rows: [
                    {column_name: 'id', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'status', is_nullable: 'NO', column_default: null, data_type: 'text'},
                  ] as unknown as T[],
                };
              }
              if (tbl === 'support_audit_logs') {
                return {
                  rows: [
                    {column_name: 'id', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'summary', is_nullable: 'NO', column_default: null, data_type: 'text'},
                    {column_name: 'metadata_json', is_nullable: 'NO', column_default: null, data_type: 'text'},
                  ] as unknown as T[],
                };
              }
              return {rows: []};
            }
            if (sql.includes('pg_constraint')) {
              return {
                rows: [
                  {
                    conname: 'support_cron_runs_status_check',
                    def: "CHECK ((status = ANY (ARRAY['running'::text, 'completed'::text, 'skipped_duplicate'::text, 'failed'::text])))",
                  },
                ] as unknown as T[],
              };
            }
            return {rows: [], rowCount: 0};
          },
          release(err?: Error | boolean) {
            releasedClients.push({clientId: myId, destroy: err});
          },
        };
      },
      async query() {
        throw new Error('Startup lock must use pinned PoolClient, not arbitrary pool.query');
      },
      async end() {},
    };

    const pgDb = createPostgresDatabaseFromPool(fakePool);

    // Case F1: connection failure prevents migrations from running unlocked
    failConnect = true;
    await assert.rejects(() => runMigrations(pgDb), /simulated connect failure/);
    assert.equal(queryLog.length, 0, 'No migration SQL may execute when connect fails');
    failConnect = false;

    // Case F2: concurrent startups acquire lock in order, pin one PoolClient per startup, lock BEFORE history check, and unlock in finally
    const [res1, res2] = await Promise.all([
      runStartupMigrationsAndSeed(pgDb, async (lockedDb) => {
        // Nested runMigrations call inside startup lock must not re-acquire lock
        await runMigrations(lockedDb);
      }),
      runStartupMigrationsAndSeed(pgDb, async () => {}),
    ]);
    assert.equal(res1.length, MIGRATION_REGISTRY.length);
    assert.deepEqual(res2, []);
    assert.equal(lockHeldByClient, null, 'Advisory lock must be released after concurrent runs');
    assert.deepEqual(releasedClients, [
      {clientId: 1, destroy: undefined},
      {clientId: 2, destroy: undefined},
    ]);

    const c1Queries = queryLog.filter((q) => q.clientId === 1).map((q) => q.sql);
    assert.ok(c1Queries[0].includes('pg_advisory_lock'));
    assert.ok(c1Queries[c1Queries.length - 1].includes('pg_advisory_unlock'));
    const lockIdx = c1Queries.findIndex((s) => s.includes('pg_advisory_lock'));
    const historyIdx = c1Queries.findIndex((s) => s.includes('SELECT version FROM schema_migrations'));
    assert.ok(lockIdx >= 0 && historyIdx > lockIdx, 'Lock must occur before inspecting schema_migrations');
    assert.equal(
      c1Queries.filter((s) => s.includes('pg_advisory_lock')).length,
      1,
      'Nested lock acquisition must not occur on pinned client',
    );

    // Verify 0013 emitted non-destructive Postgres reconciliation DDL for conflicting tables
    const allSql = c1Queries.join('\n');
    assert.ok(allSql.includes('ALTER TABLE support_settings ALTER COLUMN id SET DEFAULT'));
    assert.ok(allSql.includes('idx_support_settings_setting_key'));
    assert.ok(allSql.includes('ALTER TABLE support_automation_rules ALTER COLUMN trigger_type SET DEFAULT'));
    assert.ok(allSql.includes('ALTER TABLE support_cron_locks ALTER COLUMN run_id SET DEFAULT'));
    assert.ok(allSql.includes('DROP CONSTRAINT IF EXISTS "support_cron_runs_status_check"'));
    assert.ok(allSql.includes('ADD CONSTRAINT chk_support_cron_runs_status'));
    assert.ok(allSql.includes('ALTER TABLE support_audit_logs ALTER COLUMN summary SET DEFAULT'));

    // Case F3: failure inside protected work releases lock in finally AND unlock failure does NOT mask primary error
    failOnSelectApplied = true;
    failUnlockOnce = true;
    await assert.rejects(() => runMigrations(pgDb), /simulated migration query error/);
    failOnSelectApplied = false;
    assert.equal(lockHeldByClient, null);
    assert.equal(releasedClients[releasedClients.length - 1]?.destroy, true);
  });

  await t.test('D. Partial migration failure rolls back cleanly without false stamp and recovers on retry', async () => {
    const db = createDatabase(buildMigrationTestConfig());
    try {
      let injectFault = true;
      const faultyDb: MapleDatabase = {
        dialect: db.dialect,
        queryAll: (sql, params) => db.queryAll(sql, params),
        queryOne: (sql, params) => db.queryOne(sql, params),
        execute: (sql, params) => db.execute(sql, params),
        withStartupLock: (fn) =>
          db.withStartupLock!(async () => fn(faultyDb)),
        transaction: (fn) =>
          db.transaction(async (tx) =>
            fn({
              dialect: tx.dialect,
              queryAll: (sql, params) => tx.queryAll(sql, params),
              queryOne: (sql, params) => tx.queryOne(sql, params),
              execute: async (sql, params) => {
                if (injectFault && sql.includes('CREATE TABLE IF NOT EXISTS tebex_webhook_events')) {
                  throw new Error('simulated mid-0009 failure');
                }
                return tx.execute(sql, params);
              },
            }),
          ),
        close: () => db.close(),
      };

      await assert.rejects(() => runMigrations(faultyDb), /simulated mid-0009 failure/);

      // Verify 0009 was NOT stamped and partial 0009 DDL rolled back
      const stamped = await db.queryAll<{version: string}>(
        `SELECT version FROM schema_migrations ORDER BY version ASC`,
      );
      const stampedSet = new Set(stamped.map((r) => r.version));
      assert.ok(stampedSet.has('0008'));
      assert.equal(stampedSet.has('0009'), false);

      const tebexTbl = await db.queryOne<{name: string}>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tebex_product_mappings'`,
      );
      assert.equal(tebexTbl, null, 'Rolled back 0009 must not leave partial tables');

      // Retry without fault -> succeeds from 0009 onward
      injectFault = false;
      const retryApplied = await runMigrations(faultyDb);
      assert.deepEqual(retryApplied, registeredMigrationNamesFrom('0009'));
    } finally {
      await db.close();
    }
  });

  await t.test('E. Concurrent SQLite startups on shared file serialize safely and recover after failure', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-mig-concurrent-'));
    const sqliteFile = path.join(tmpDir, 'shared.sqlite');
    const db1 = createDatabase(buildMigrationTestConfig({sqlitePath: sqliteFile}));
    const db2 = createDatabase(buildMigrationTestConfig({sqlitePath: sqliteFile}));
    const db3 = createDatabase(buildMigrationTestConfig({sqlitePath: sqliteFile}));

    try {
      const results = await Promise.all([
        runStartupMigrationsAndSeed(db1, (lockedDb) => ensureSupportSeeded(lockedDb)),
        runStartupMigrationsAndSeed(db2, (lockedDb) => ensureSupportSeeded(lockedDb)),
        runStartupMigrationsAndSeed(db3, (lockedDb) => ensureSupportSeeded(lockedDb)),
      ]);
      const nonEmptyRuns = results.filter((r) => r.length > 0);
      assert.equal(nonEmptyRuns.length, 1, 'Exactly one concurrent caller should apply pending migrations');
      assert.equal(nonEmptyRuns[0].length, MIGRATION_REGISTRY.length);

      // Failure in locked work releases in-process queue cleanly for next caller
      await assert.rejects(
        () =>
          db1.withStartupLock!(async () => {
            throw new Error('simulated startup error');
          }),
        /simulated startup error/,
      );
      const afterErr = await db2.withStartupLock!(async (lockedDb) => runMigrations(lockedDb));
      assert.deepEqual(afterErr, []);
    } finally {
      await db1.close();
      await db2.close();
      await db3.close();
      fs.rmSync(tmpDir, {recursive: true, force: true});
    }
  });

  await t.test('G. Runtime Support workflows work end-to-end against reconciled schema', async () => {
    const cfg = buildMigrationTestConfig();
    const db = createDatabase(cfg);
    try {
      await runStartupMigrationsAndSeed(db, (lockedDb) => ensureSupportSeeded(lockedDb));
      await db.execute(
        `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, role, created_at, updated_at)
         VALUES
           ('cust_1', 'CustomerOne', 'customerone', 'cust@mapleclient.net', 'cust@mapleclient.net', 1, 'player', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'),
           ('staff_1', 'StaffOne', 'staffone', 'staff@mapleclient.net', 'staff@mapleclient.net', 1, 'admin', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')`,
      );
      const staffAccount = await getAccountViewByUserId(db, 'staff_1');
      assert.ok(staffAccount);
      const staffCtx = await resolveSupportStaffContext(db, staffAccount);
      assert.equal(staffCtx.isSupportStaff, true);

      const pubCfg = await getPublicSupportConfig(db);
      assert.ok(pubCfg.categories.length > 0);

      const created = await createFullSupportTicket(db, cfg, {
        userId: 'cust_1',
        senderName: 'CustomerOne',
        senderEmail: 'cust@mapleclient.net',
        categoryIdOrSlug: 'account-support',
        subject: 'Need help',
        description: 'Testing ticket creation on reconciled schema.',
      });
      assert.equal(created.ok, true);
      if (!created.ok || !created.ticket) return;
      assert.equal(created.ticket.ticketCode, '#1');

      const reply = await postAgentMessage(db, cfg, {
        idOrCode: created.ticket.id,
        staff: staffCtx,
        visibility: 'public',
        body: 'Agent reply verified.',
      });
      assert.equal(reply.ok, true);

      await recordSupportAuditLog(db, {
        actorUserId: staffCtx.userId,
        actorHandle: staffCtx.handle,
        action: 'ticket_replied_test',
        targetType: 'support_ticket',
        targetId: created.ticket.id,
        details: {via: 'migrations_test'},
      });

      const cronRun = await processScheduledSupportWorkflows(db, cfg, {
        triggerSource: 'cron_http',
      });
      assert.equal(cronRun.skippedConcurrent, false);

      const adminData = await getAdminBootstrapData(db);
      assert.ok(adminData.automationRules.length >= 2);
      assert.ok(adminData.cronRuns.length >= 1);
      assert.ok(adminData.auditLogs.length >= 1);
    } finally {
      await db.close();
    }
  });

  await t.test('H. Migration 0012 rolls back on partial failure, preserves valid numbers, and assigns unique numbers on retry', async () => {
    const db = createDatabase(buildMigrationTestConfig());
    try {
      await runMigrations(db);
      await ensureSupportSeeded(db);

      // Insert two pre-existing valid numbered tickets (#10, #25) and two legacy unnumbered tickets
      await db.execute(
        `INSERT INTO support_tickets (
          id, ticket_code, ticket_number, sender_name, sender_email, category, category_slug,
          subject, message, status, workflow_status, priority, created_at, updated_at
        ) VALUES
          ('t_valid_10', '#10', 10, 'Valid10', 'v10@example.com', 'General', 'suggestions-feedback', 'Valid 10', 'Body', 'open', 'open', 'normal', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z'),
          ('t_valid_25', '#25', 25, 'Valid25', 'v25@example.com', 'General', 'suggestions-feedback', 'Valid 25', 'Body', 'open', 'open', 'normal', '2026-10-02T00:00:00.000Z', '2026-10-02T00:00:00.000Z'),
          ('t_leg_1', 'MAP-10001', NULL, 'Leg1', 'l1@example.com', 'General', 'suggestions-feedback', 'Legacy 1', 'Body', 'open', 'open', 'normal', '2026-10-03T00:00:00.000Z', '2026-10-03T00:00:00.000Z'),
          ('t_leg_2', NULL, NULL, 'Leg2', 'l2@example.com', 'General', 'suggestions-feedback', 'Legacy 2', 'Body', 'open', 'open', 'normal', '2026-10-04T00:00:00.000Z', '2026-10-04T00:00:00.000Z')`,
      );
      await db.execute(`DELETE FROM schema_migrations WHERE version = '0012'`);

      // Fault injection during 0012 after updating t_leg_1, before seq sync
      let inject0012Fault = true;
      const faultyDb: MapleDatabase = {
        dialect: db.dialect,
        queryAll: (sql, params) => db.queryAll(sql, params),
        queryOne: (sql, params) => db.queryOne(sql, params),
        execute: (sql, params) => db.execute(sql, params),
        withStartupLock: (fn) => db.withStartupLock!(async () => fn(faultyDb)),
        transaction: (fn) =>
          db.transaction(async (tx) =>
            fn({
              dialect: tx.dialect,
              queryAll: (sql, params) => tx.queryAll(sql, params),
              queryOne: (sql, params) => tx.queryOne(sql, params),
              execute: async (sql, params) => {
                if (
                  inject0012Fault &&
                  sql.includes('INSERT INTO support_ticket_seq')
                ) {
                  throw new Error('simulated 0012 seq failure');
                }
                return tx.execute(sql, params);
              },
            }),
          ),
        close: () => db.close(),
      };

      await assert.rejects(() => runMigrations(faultyDb), /simulated 0012 seq failure/);

      // Because 0012 is transactional, t_leg_1 was rolled back and 0012 is NOT stamped
      const rolledBackLeg1 = await db.queryOne<{ticket_code: string | null; ticket_number: number | null}>(
        `SELECT ticket_code, ticket_number FROM support_tickets WHERE id = 't_leg_1'`,
      );
      assert.equal(rolledBackLeg1?.ticket_code, 'MAP-10001');
      assert.equal(rolledBackLeg1?.ticket_number, null);
      const stamp0012 = await db.queryOne<{version: string}>(
        `SELECT version FROM schema_migrations WHERE version = '0012'`,
      );
      assert.equal(stamp0012, null);

      // Retry without fault -> succeeds, preserves #10 & #25, assigns #26 & #27, sets next_num = 28
      inject0012Fault = false;
      const applied = await runMigrations(faultyDb);
      assert.deepEqual(applied, ['0012_sequential_ticket_numbers']);

      const allTickets = await db.queryAll<{id: string; ticket_code: string; ticket_number: number}>(
        `SELECT id, ticket_code, ticket_number FROM support_tickets ORDER BY created_at ASC`,
      );
      assert.deepEqual(
        allTickets.map((r) => ({id: r.id, code: r.ticket_code, num: Number(r.ticket_number)})),
        [
          {id: 't_valid_10', code: '#10', num: 10},
          {id: 't_valid_25', code: '#25', num: 25},
          {id: 't_leg_1', code: '#26', num: 26},
          {id: 't_leg_2', code: '#27', num: 27},
        ],
      );
      const seq = await db.queryOne<{next_num: number}>(
        `SELECT next_num FROM support_ticket_seq WHERE seq_key = 'default'`,
      );
      assert.equal(Number(seq?.next_num), 28);
    } finally {
      await db.close();
    }
  });

  await t.test('I. Migration 0013 reconciles legacy Postgres author_type CHECK, metadata_json, and NOT NULL columns idempotently', async () => {
    interface SimCol {
      name: string;
      isNullable: boolean;
      columnDefault: string | null;
      dataType: string;
    }
    interface SimCheckConstraint {
      conname: string;
      def: string;
      allowedAuthorTypes?: Set<string>;
      allowedCronStatuses?: Set<string>;
    }

    const catalog = new Map<string, SimCol[]>();
    const constraints = new Map<string, SimCheckConstraint[]>();
    const appliedVersions = new Set<string>(
      MIGRATION_REGISTRY.filter((m) => m.version !== '0013').map((m) => m.version),
    );
    const legacyMessages: Array<{id: string; author_type: string; body: string; author_handle: string}> = [
      {id: 'msg_staff_legacy', author_type: 'staff', body: 'Legacy staff note', author_handle: 'LegacyStaff'},
    ];
    const legacyAuditLogs: Array<{id: string; action: string; metadata_json: string; details_json?: string}> = [
      {id: 'aud_legacy_1', action: 'legacy_action', metadata_json: '{"legacy":"audit"}'},
    ];
    const executedSql: string[] = [];

    const setCols = (table: string, cols: SimCol[]) => {
      catalog.set(table, cols);
    };

    // Legacy schemas for all 7 reconciled Support tables with NOT NULL columns lacking DEFAULTs + legacy CHECK constraints
    setCols('support_settings', [
      {name: 'id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'auto_assign_enabled', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'default_sla_hours', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'auto_close_resolved_days', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'csat_enabled', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'email_notifications_enabled', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'updated_at', isNullable: false, columnDefault: null, dataType: 'text'},
    ]);
    setCols('support_automation_rules', [
      {name: 'id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'name', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'trigger_type', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'condition_json', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'action_json', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'enabled', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'execution_count', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'created_at', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'updated_at', isNullable: false, columnDefault: null, dataType: 'text'},
    ]);
    setCols('support_ticket_messages', [
      {name: 'id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'ticket_id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'author_user_id', isNullable: true, columnDefault: null, dataType: 'text'},
      {name: 'author_handle', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'author_type', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'is_internal_note', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'body', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'email_sent', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'created_at', isNullable: false, columnDefault: null, dataType: 'text'},
    ]);
    constraints.set('support_ticket_messages', [
      {
        conname: 'support_ticket_messages_author_type_check',
        def: "CHECK ((author_type = ANY (ARRAY['customer'::text, 'staff'::text, 'system'::text])))",
        allowedAuthorTypes: new Set(['customer', 'staff', 'system']),
      },
      {
        conname: 'chk_message_body_nonempty',
        def: 'CHECK ((length(body) > 0))',
      },
    ]);
    setCols('support_cron_locks', [
      {name: 'lock_name', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'run_id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'last_started_at', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'last_completed_at', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'locked_until', isNullable: false, columnDefault: null, dataType: 'text'},
    ]);
    setCols('support_cron_runs', [
      {name: 'id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'trigger_source', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'status', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'started_at', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'rules_evaluated', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'reminders_sent', isNullable: false, columnDefault: null, dataType: 'integer'},
      {name: 'tickets_closed', isNullable: false, columnDefault: null, dataType: 'integer'},
    ]);
    constraints.set('support_cron_runs', [
      {
        conname: 'support_cron_runs_status_check',
        def: "CHECK ((status = ANY (ARRAY['running'::text, 'completed'::text, 'skipped_duplicate'::text, 'failed'::text])))",
        allowedCronStatuses: new Set(['running', 'completed', 'skipped_duplicate', 'failed']),
      },
    ]);
    setCols('support_audit_logs', [
      {name: 'id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'actor_user_id', isNullable: true, columnDefault: null, dataType: 'text'},
      {name: 'actor_handle', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'action', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'target_type', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'target_id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'summary', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'metadata_json', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'created_at', isNullable: false, columnDefault: null, dataType: 'text'},
    ]);
    setCols('support_tickets', [
      {name: 'id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'status', isNullable: false, columnDefault: "'open'::text", dataType: 'text'},
      {name: 'priority', isNullable: false, columnDefault: "'normal'::text", dataType: 'text'},
      {name: 'ticket_code', isNullable: true, columnDefault: null, dataType: 'text'},
      {name: 'workflow_status', isNullable: true, columnDefault: null, dataType: 'text'},
    ]);
    setCols('support_custom_fields', [
      {name: 'id', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'field_key', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'label', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'field_type', isNullable: false, columnDefault: null, dataType: 'text'},
      {name: 'required', isNullable: false, columnDefault: '0', dataType: 'integer'},
    ]);

    const applyAlterColumn = (table: string, clause: string) => {
      const cols = catalog.get(table);
      if (!cols) return;
      const colMatch = clause.match(/ALTER COLUMN\s+(\w+)\s+(.*)/i);
      if (!colMatch) return;
      const colName = colMatch[1];
      const action = colMatch[2];
      const target = cols.find((c) => c.name === colName);
      if (!target) return;
      const defMatch = action.match(/SET DEFAULT\s+(.+?)(?:,|$)/i);
      if (defMatch) {
        target.columnDefault = defMatch[1].trim();
      }
      if (/DROP NOT NULL/i.test(action)) {
        target.isNullable = true;
      }
    };

    const assertNoMissingNotNullWithoutDefault = (table: string, providedCols: string[]) => {
      const cols = catalog.get(table) ?? [];
      const provided = new Set(providedCols);
      for (const col of cols) {
        if (!provided.has(col.name) && !col.isNullable && col.columnDefault === null) {
          throw Object.assign(
            new Error(`null value in column "${col.name}" of relation "${table}" violates not-null constraint`),
            {code: '23502'},
          );
        }
      }
    };

    const simQuery = async <T extends Record<string, unknown>>(
      sql: string,
      params?: SqlParam[],
    ): Promise<{rows: T[]; rowCount: number}> => {
      executedSql.push(sql);

      if (sql.includes('pg_advisory_lock')) {
        return {rows: [{pg_advisory_lock: ''}] as unknown as T[], rowCount: 1};
      }
      if (sql.includes('pg_advisory_unlock')) {
        return {rows: [{pg_advisory_unlock: true}] as unknown as T[], rowCount: 1};
      }
      if (sql.includes('SELECT version FROM schema_migrations')) {
        return {
          rows: Array.from(appliedVersions).sort().map((v) => ({version: v})) as unknown as T[],
          rowCount: appliedVersions.size,
        };
      }
      if (sql.includes('INSERT INTO schema_migrations')) {
        appliedVersions.add(String(params?.[0] ?? ''));
        return {rows: [], rowCount: 1};
      }
      if (sql.includes('information_schema.columns')) {
        const tbl = String(params?.[0] ?? '');
        const cols = catalog.get(tbl) ?? [];
        return {
          rows: cols.map((c) => ({
            column_name: c.name,
            is_nullable: c.isNullable ? 'YES' : 'NO',
            column_default: c.columnDefault,
            data_type: c.dataType,
          })) as unknown as T[],
          rowCount: cols.length,
        };
      }
      if (sql.includes('pg_constraint')) {
        const match = sql.match(/rel\.relname\s*=\s*'([^']+)'/);
        const tbl = match?.[1] ?? '';
        const list = constraints.get(tbl) ?? [];
        return {
          rows: list.map((c) => ({conname: c.conname, def: c.def})) as unknown as T[],
          rowCount: list.length,
        };
      }

      const addColMatch = sql.match(/^ALTER TABLE (\w+) ADD COLUMN IF NOT EXISTS (\w+)\s+(.*)$/is);
      if (addColMatch) {
        const [, tbl, colName, rest] = addColMatch;
        const cols = catalog.get(tbl) ?? [];
        if (!cols.some((c) => c.name === colName)) {
          const defMatch = rest.match(/DEFAULT\s+('[^']*'|\d+)/i);
          cols.push({
            name: colName,
            isNullable: !/\bNOT\s+NULL\b/i.test(rest),
            columnDefault: defMatch ? defMatch[1] : null,
            dataType: /\bINTEGER\b/i.test(rest) ? 'integer' : 'text',
          });
          catalog.set(tbl, cols);
        }
        return {rows: [], rowCount: 0};
      }

      const alterColMatch = sql.match(/^ALTER TABLE (\w+)\s+(ALTER COLUMN .*)$/is);
      if (alterColMatch) {
        const [, tbl, clauses] = alterColMatch;
        for (const clause of clauses.split(/,\s*(?=ALTER COLUMN)/i)) {
          applyAlterColumn(tbl, clause);
        }
        return {rows: [], rowCount: 0};
      }

      const dropConstraintMatch = sql.match(
        /^ALTER TABLE (\w+) DROP CONSTRAINT IF EXISTS "([^"]+)"$/i,
      );
      if (dropConstraintMatch) {
        const [, tbl, conName] = dropConstraintMatch;
        const existing = constraints.get(tbl) ?? [];
        constraints.set(
          tbl,
          existing.filter((c) => c.conname !== conName),
        );
        return {rows: [], rowCount: 0};
      }

      const addConstraintMatch = sql.match(
        /^ALTER TABLE (\w+)\s+ADD CONSTRAINT (\w+)\s+(CHECK .*)$/is,
      );
      if (addConstraintMatch) {
        const [, tbl, conName, checkDef] = addConstraintMatch;
        const existing = constraints.get(tbl) ?? [];
        const literals = Array.from(checkDef.matchAll(/'([^']+)'/g)).map((m) => m[1]);
        existing.push({
          conname: conName,
          def: checkDef,
          allowedAuthorTypes: checkDef.includes('author_type') ? new Set(literals) : undefined,
          allowedCronStatuses: checkDef.includes('status') ? new Set(literals) : undefined,
        });
        constraints.set(tbl, existing);
        return {rows: [], rowCount: 0};
      }

      if (sql.includes('UPDATE support_audit_logs') && sql.includes('details_json')) {
        for (const row of legacyAuditLogs) {
          row.details_json = row.metadata_json || '{}';
        }
        return {rows: [], rowCount: legacyAuditLogs.length};
      }

      // Simulated runtime INSERT checks validating constraints + legacy NOT NULL defaults
      if (sql.startsWith('INSERT INTO support_ticket_messages')) {
        const colMatch = sql.match(/INSERT INTO support_ticket_messages\s*\(([^)]+)\)/i);
        const providedCols = (colMatch?.[1] ?? '').split(',').map((s) => s.trim());
        assertNoMissingNotNullWithoutDefault('support_ticket_messages', providedCols);
        const authorTypeIdx = providedCols.indexOf('author_type');
        let authorTypeVal = authorTypeIdx >= 0 ? String(params?.[authorTypeIdx] ?? '') : 'agent';
        if (sql.includes("'agent'")) authorTypeVal = 'agent';
        for (const c of constraints.get('support_ticket_messages') ?? []) {
          if (c.allowedAuthorTypes && !c.allowedAuthorTypes.has(authorTypeVal)) {
            throw Object.assign(
              new Error(`new row for relation "support_ticket_messages" violates check constraint "${c.conname}"`),
              {code: '23514'},
            );
          }
        }
        legacyMessages.push({
          id: String(params?.[0] ?? 'msg_new'),
          author_type: authorTypeVal,
          body: String(params?.[5] ?? 'Agent reply body'),
          author_handle: String(params?.[4] ?? 'StaffUser'),
        });
        return {rows: [], rowCount: 1};
      }

      if (sql.startsWith('INSERT INTO support_audit_logs')) {
        const colMatch = sql.match(/INSERT INTO support_audit_logs\s*\(([^)]+)\)/i);
        const providedCols = (colMatch?.[1] ?? '').split(',').map((s) => s.trim());
        assertNoMissingNotNullWithoutDefault('support_audit_logs', providedCols);
        legacyAuditLogs.push({
          id: String(params?.[0] ?? 'aud_new'),
          action: String(params?.[3] ?? 'ticket_replied'),
          metadata_json: '{}',
          details_json: String(params?.[6] ?? '{}'),
        });
        return {rows: [], rowCount: 1};
      }

      for (const tbl of [
        'support_settings',
        'support_automation_rules',
        'support_cron_locks',
        'support_cron_runs',
      ]) {
        if (sql.startsWith(`INSERT INTO ${tbl}`)) {
          const colMatch = sql.match(new RegExp(`INSERT INTO ${tbl}\\s*\\(([^)]+)\\)`, 'i'));
          const providedCols = (colMatch?.[1] ?? '').split(',').map((s) => s.trim());
          assertNoMissingNotNullWithoutDefault(tbl, providedCols);
          return {rows: [], rowCount: 1};
        }
      }

      return {rows: [], rowCount: 0};
    };

    const simPool: PgPoolLike = {
      async connect(): Promise<PgPoolClientLike> {
        return {
          query: simQuery,
          release() {},
        };
      },
      query: simQuery,
      async end() {},
    };
    const pgDb = createPostgresDatabaseFromPool(simPool);

    // Pre-0013: 'agent' fails on legacy author_type CHECK constraint even when legacy columns are supplied,
    // and current-format inserts fail on legacy NOT NULL columns lacking DEFAULTs.
    await assert.rejects(
      () =>
        pgDb.execute(
          `INSERT INTO support_ticket_messages (
            id, ticket_id, author_user_id, author_name, author_handle, author_type,
            is_internal_note, visibility, body, formatting, attachments_json, email_sent, is_automated, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, 'agent', 0, 'public', $6, 'plain', '[]', 0, 0, $7, $8)`,
          ['m_pre', 't_1', 'u_1', '@Staff', 'Staff', 'Hello', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'],
        ),
      /violates check constraint "support_ticket_messages_author_type_check"/,
    );
    await assert.rejects(
      () =>
        pgDb.execute(
          `INSERT INTO support_ticket_messages (
            id, ticket_id, author_user_id, author_name, author_type,
            visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, 'agent', 'public', $5, 'plain', '[]', 0, $6, $7)`,
          ['m_pre_omit', 't_1', 'u_1', '@Staff', 'Hello', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'],
        ),
      /null value in column "(?:author_handle|is_internal_note|email_sent)" of relation "support_ticket_messages" violates not-null constraint/,
    );
    await assert.rejects(
      () =>
        pgDb.execute(
          `INSERT INTO support_audit_logs (
            id, actor_user_id, actor_handle, action, target_type, target_id, summary, details_json, ip_address, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          ['a_pre', 'u_1', 'Staff', 'reply', 'ticket', 't_1', 'Reply summary', '{"ok":true}', null, '2026-12-01T00:00:00Z'],
        ),
      /null value in column "metadata_json" of relation "support_audit_logs" violates not-null constraint/,
    );
    await assert.rejects(
      () =>
        pgDb.execute(
          `INSERT INTO support_audit_logs (
            id, actor_user_id, actor_handle, action, target_type, target_id, details_json, ip_address, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          ['a_pre_cur', 'u_1', 'Staff', 'reply', 'ticket', 't_1', '{"ok":true}', null, '2026-12-01T00:00:00Z'],
        ),
      /null value in column "(?:summary|metadata_json)" of relation "support_audit_logs" violates not-null constraint/,
    );

    // Apply migration 0013
    const applied = await runMigrations(pgDb);
    assert.deepEqual(applied, ['0013_reconcile_support_platform_schema']);

    // Verify legacy support_ticket_messages CHECK was replaced with one allowing 'agent' + legacy 'staff',
    // while unrelated CHECK constraint (chk_message_body_nonempty) remained untouched
    const msgChecks = constraints.get('support_ticket_messages') ?? [];
    assert.equal(msgChecks.some((c) => c.conname === 'chk_message_body_nonempty'), true);
    assert.equal(msgChecks.some((c) => c.conname === 'support_ticket_messages_author_type_check'), false);
    const newAuthorCheck = msgChecks.find((c) => c.conname === 'chk_support_ticket_messages_author_type');
    assert.ok(newAuthorCheck?.allowedAuthorTypes?.has('agent'));
    assert.ok(newAuthorCheck?.allowedAuthorTypes?.has('staff'));
    assert.ok(newAuthorCheck?.allowedAuthorTypes?.has('customer'));
    assert.ok(newAuthorCheck?.allowedAuthorTypes?.has('system'));

    // Verify legacy rows were preserved and metadata_json backfilled details_json
    assert.equal(legacyMessages[0].author_type, 'staff');
    assert.equal(legacyAuditLogs[0].metadata_json, '{"legacy":"audit"}');
    assert.equal(legacyAuditLogs[0].details_json, '{"legacy":"audit"}');

    // Verify current-format inserts now succeed across all reconciled tables!
    await pgDb.execute(
      `INSERT INTO support_ticket_messages (
        id, ticket_id, author_user_id, author_name, author_handle, author_type,
        visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, 'agent', 'public', $6, 'plain', '[]', 0, $7, $8)`,
      ['m_post', 't_1', 'u_1', '@Staff', 'Staff', 'Hello from agent', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'],
    );
    await pgDb.execute(
      `INSERT INTO support_ticket_messages (
        id, ticket_id, author_user_id, author_name, author_type,
        visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, 'public', $6, 'plain', '[]', 0, $7, $8)`,
      ['m_post_no_handle', 't_1', 'u_1', '@Staff', 'agent', 'Omitted handle ok', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'],
    );
    await pgDb.execute(
      `INSERT INTO support_audit_logs (
        id, actor_user_id, actor_handle, action, target_type, target_id, details_json, ip_address, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      ['a_post', 'u_1', 'Staff', 'reply', 'ticket', 't_1', '{"ok":true}', null, '2026-12-01T00:00:00Z'],
    );
    await pgDb.execute(
      `INSERT INTO support_settings (setting_key, value_json, updated_at) VALUES ($1, $2, $3)`,
      ['tickets', '{}', '2026-12-01T00:00:00Z'],
    );
    await pgDb.execute(
      `INSERT INTO support_automation_rules (id, name, description, trigger_event, conditions_json, actions_json, priority_order, run_once_per_ticket, is_enabled, run_count, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 1, 1, 0, $7, $8)`,
      ['r_1', 'Rule', 'Desc', 'ticket_created', '[]', '[]', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'],
    );
    await pgDb.execute(
      `INSERT INTO support_cron_locks (lock_name, owner_token, locked_until, acquired_at)
       VALUES ($1, $2, $3, $4)`,
      ['support_workflows', 'tok_1', '2026-12-01T00:05:00Z', '2026-12-01T00:00:00Z'],
    );
    await pgDb.execute(
      `INSERT INTO support_cron_runs (id, trigger_source, status, started_at, finished_at, duration_ms, summary_json, errors_json)
       VALUES ($1, $2, 'completed', $3, $3, 1, '{}', '[]')`,
      ['cron_1', 'cron_http', '2026-12-01T00:00:00Z'],
    );

    // Idempotency: re-running 0013 leaves compatible author_type & unrelated constraints intact without dropping them
    appliedVersions.delete('0013');
    executedSql.length = 0;
    const reapplied = await runMigrations(pgDb);
    assert.deepEqual(reapplied, ['0013_reconcile_support_platform_schema']);
    assert.equal(
      executedSql.some((s) => s.includes('support_ticket_messages DROP CONSTRAINT')),
      false,
      'Compatible author_type constraint should not be dropped on re-run',
    );
    assert.equal(
      executedSql.some((s) => s.includes('ALTER TABLE support_audit_logs ALTER COLUMN metadata_json')),
      false,
      'Already relaxed metadata_json should not be altered again on re-run',
    );
    assert.equal(
      (constraints.get('support_ticket_messages') ?? []).some((c) => c.conname === 'chk_message_body_nonempty'),
      true,
    );
  });

  await t.test('J. Migration 0021 converts Postgres boolean flags to integer and reconciles missing client platform columns idempotently', async () => {
    const executedSql: string[] = [];
    const appliedVersions = new Set<string>(
      MIGRATION_REGISTRY.filter((m) => m.version !== '0021').map((m) => m.version),
    );
    const catalog = new Map<string, Array<{column_name: string; data_type: string}>>([
      ['store_cosmetic_catalog', [{column_name: 'is_published', data_type: 'boolean'}]],
      [
        'platform_feature_flags',
        [
          {column_name: 'is_beta', data_type: 'boolean'},
          {column_name: 'is_enabled', data_type: 'boolean'},
          {column_name: 'is_system', data_type: 'boolean'},
        ],
      ],
      [
        'maple_badge_catalog',
        [
          {column_name: 'is_purchasable', data_type: 'boolean'},
          {column_name: 'is_public', data_type: 'boolean'},
          {column_name: 'is_active', data_type: 'boolean'},
        ],
      ],
      ['minecraft_owned_badges', [{column_name: 'equipped', data_type: 'boolean'}]],
      ['cosmetic_bundles', [{column_name: 'is_active', data_type: 'boolean'}]],
      ['launcher_announcements', [{column_name: 'is_active', data_type: 'boolean'}]],
      ['linked_minecraft_identities', [{column_name: 'ownership_verified', data_type: 'boolean'}]],
      ['minecraft_owned_cosmetics', [{column_name: 'equipped', data_type: 'boolean'}]],
    ]);

    const simQuery = async <T extends Record<string, unknown>>(
      sql: string,
      params?: SqlParam[],
    ): Promise<{rows: T[]; rowCount: number}> => {
      executedSql.push(sql);
      if (sql.includes('pg_advisory_lock')) {
        return {rows: [{pg_advisory_lock: ''}] as unknown as T[], rowCount: 1};
      }
      if (sql.includes('pg_advisory_unlock')) {
        return {rows: [{pg_advisory_unlock: true}] as unknown as T[], rowCount: 1};
      }
      if (sql.includes('SELECT version FROM schema_migrations')) {
        return {
          rows: Array.from(appliedVersions).sort().map((v) => ({version: v})) as unknown as T[],
          rowCount: appliedVersions.size,
        };
      }
      if (sql.includes('INSERT INTO schema_migrations')) {
        appliedVersions.add(String(params?.[0] ?? ''));
        return {rows: [], rowCount: 1};
      }
      if (sql.includes('information_schema.columns')) {
        const tbl = String(params?.[0] ?? '');
        return {rows: (catalog.get(tbl) ?? []) as unknown as T[], rowCount: (catalog.get(tbl) ?? []).length};
      }
      const convertMatch = sql.match(/^ALTER TABLE (\w+)\s+ALTER COLUMN (\w+)\s+DROP DEFAULT,\s+ALTER COLUMN \2 TYPE INTEGER/is);
      if (convertMatch) {
        const [, tbl, col] = convertMatch;
        const cols = catalog.get(tbl) ?? [];
        const found = cols.find((c) => c.column_name === col);
        if (found) found.data_type = 'integer';
      }
      return {rows: [], rowCount: 0};
    };

    const simPool: PgPoolLike = {
      async connect(): Promise<PgPoolClientLike> {
        return {query: simQuery, release() {}};
      },
      query: simQuery,
      async end() {},
    };
    const pgDb = createPostgresDatabaseFromPool(simPool);

    const applied = await runMigrations(pgDb);
    assert.deepEqual(applied, ['0021_reconcile_client_platform_schema']);

    for (const [tbl, col] of [
      ['store_cosmetic_catalog', 'is_published'],
      ['platform_feature_flags', 'is_enabled'],
      ['maple_badge_catalog', 'is_active'],
      ['minecraft_owned_badges', 'equipped'],
      ['cosmetic_bundles', 'is_active'],
      ['launcher_announcements', 'is_active'],
      ['linked_minecraft_identities', 'ownership_verified'],
      ['minecraft_owned_cosmetics', 'equipped'],
    ]) {
      assert.ok(
        executedSql.some((s) => s.includes(`ALTER TABLE ${tbl}`) && s.includes(`ALTER COLUMN ${col} TYPE INTEGER USING`)),
        `Expected boolean->integer conversion for ${tbl}.${col}`,
      );
    }

    // Re-running 0021 after conversion must NOT emit another TYPE INTEGER conversion
    appliedVersions.delete('0021');
    executedSql.length = 0;
    const reapplied = await runMigrations(pgDb);
    assert.deepEqual(reapplied, ['0021_reconcile_client_platform_schema']);
    assert.equal(
      executedSql.some((s) => s.includes('TYPE INTEGER USING')),
      false,
      'Idempotent 0021 re-run must skip already-integer columns',
    );
  });

  await t.test('K. Missing maple_badge_catalog in Postgres is repaired before 0023/0024 foreign keys or post-0025 queries run', async () => {
    const runPgFkScenario = async (initiallyApplied: string[]) => {
      const appliedVersions = new Set<string>(initiallyApplied);
      const existingTables = new Set<string>([
        'maple_users',
        'payment_records',
        'linked_minecraft_identities',
        'minecraft_entitlements',
        'minecraft_maple_plus_subscriptions',
        'minecraft_owned_cosmetics',
        'launcher_sessions',
        'schema_migrations',
      ]);
      const tableColumns = new Map<string, string[]>();

      const assertFkTargetExists = (targetTable: string) => {
        if (!existingTables.has(targetTable)) {
          throw Object.assign(new Error(`relation "${targetTable}" does not exist`), {
            code: '42P01',
            severity: 'ERROR',
          });
        }
      };

      const simQuery = async <T extends Record<string, unknown>>(
        sql: string,
        params?: SqlParam[],
      ): Promise<{rows: T[]; rowCount: number}> => {
        if (sql.includes('pg_advisory_lock')) {
          return {rows: [{pg_advisory_lock: ''}] as unknown as T[], rowCount: 1};
        }
        if (sql.includes('pg_advisory_unlock')) {
          return {rows: [{pg_advisory_unlock: true}] as unknown as T[], rowCount: 1};
        }
        if (sql.includes('SELECT version FROM schema_migrations')) {
          return {
            rows: Array.from(appliedVersions).sort().map((v) => ({version: v})) as unknown as T[],
            rowCount: appliedVersions.size,
          };
        }
        if (sql.includes('INSERT INTO schema_migrations')) {
          appliedVersions.add(String(params?.[0] ?? ''));
          return {rows: [], rowCount: 1};
        }
        if (sql.includes('information_schema.tables')) {
          const tbl = String(params?.[0] ?? '');
          return existingTables.has(tbl)
            ? {rows: [{ok: 1}] as unknown as T[], rowCount: 1}
            : {rows: [], rowCount: 0};
        }
        if (sql.includes('information_schema.columns')) {
          const tbl = String(params?.[0] ?? '');
          const cols = tableColumns.get(tbl) ?? [];
          return {
            rows: cols.map((column_name) => ({column_name, data_type: 'text'})) as unknown as T[],
            rowCount: cols.length,
          };
        }
        if (sql.includes('pg_constraint')) {
          return {rows: [], rowCount: 0};
        }
        const createMatch = sql.match(/CREATE TABLE IF NOT EXISTS\s+(\w+)/i);
        if (createMatch) {
          const tbl = createMatch[1];
          for (const refMatch of sql.matchAll(/REFERENCES\s+(\w+)\s*\(/gi)) {
            assertFkTargetExists(refMatch[1]);
          }
          existingTables.add(tbl);
          if (!tableColumns.has(tbl)) {
            tableColumns.set(tbl, ['id']);
          }
          return {rows: [], rowCount: 0};
        }
        const alterMatch = sql.match(/ALTER TABLE\s+(\w+)/i);
        if (alterMatch) {
          assertFkTargetExists(alterMatch[1]);
          return {rows: [], rowCount: 0};
        }
        return {rows: [], rowCount: 0};
      };

      const simPool: PgPoolLike = {
        async connect(): Promise<PgPoolClientLike> {
          return {query: simQuery, release() {}};
        },
        query: simQuery,
        async end() {},
      };
      const pgDb = createPostgresDatabaseFromPool(simPool);
      const applied = await runMigrations(pgDb);
      return {applied, existingTables};
    };

    // Case 1: 0001..0022 stamped in schema_migrations while maple_badge_catalog is missing
    const pre0023Versions = MIGRATION_REGISTRY.filter((m) => m.version <= '0022').map((m) => m.version);
    const res1 = await runPgFkScenario(pre0023Versions);
    assert.ok(res1.existingTables.has('maple_badge_catalog'));
    assert.ok(res1.existingTables.has('partner_servers'));
    assert.ok(res1.existingTables.has('partner_badge_campaigns'));
    assert.deepEqual(res1.applied, registeredMigrationNamesFrom('0023'));

    // Case 2: All 0001..0027 stamped while maple_badge_catalog is missing
    const allVersions = MIGRATION_REGISTRY.map((m) => m.version);
    const res2 = await runPgFkScenario(allVersions);
    assert.ok(res2.existingTables.has('maple_badge_catalog'));
    assert.ok(res2.existingTables.has('partner_servers'));
    assert.ok(res2.existingTables.has('partner_badge_campaigns'));
  });
});
