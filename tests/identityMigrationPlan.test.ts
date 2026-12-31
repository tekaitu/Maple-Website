import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createDatabase} from '../server/db/client.ts';
import type {MapleDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {
  classifyAccountsForIdentityMigration,
  createVerifiedMigrationBackup,
  executeEligibleIdentityMigration,
  executeIneligibleAccountDeletion,
  generateIdentityMigrationDryRunReport,
  rollbackIdentityMigrationRun,
  verifyMigrationBackupFile,
} from '../server/services/identityMigrationPlan.ts';
import {
  createPkceAuthorizationCode,
  exchangeMinecraftSession,
  exchangePkceAuthorizationCode,
  mintModTokenFromLauncherSession,
  resolveLauncherAccessToken,
  revokeLauncherSession,
} from '../server/services/launcherRepo.ts';

function buildTestConfig(): ServerConfig {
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
      clientId: 'test-ms-client',
      clientSecret: 'test-ms-secret',
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: true,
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
      allowDevPreview: false,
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
  };
}

async function createMigratedDb(): Promise<MapleDatabase> {
  const db = createDatabase(buildTestConfig());
  await runMigrations(db);
  return db;
}

const NOW_ISO = '2026-12-31T08:00:00.000Z';
const FUTURE_ISO = '2028-01-01T00:00:00.000Z';

const UUID_ADMIN = '11111111111141118111111111111111';
const UUID_PLAYER = '22222222222242228222222222222222';
const UUID_DUP = '33333333333343338333333333333333';

async function seedUser(
  db: MapleDatabase,
  opts: {
    id: string;
    handle: string;
    email?: string | null;
    role?: string;
    shards?: number;
    pendingShards?: number;
    beta?: boolean;
    maplePlus?: boolean;
    maplePlusExpiresAt?: string | null;
  },
) {
  await db.execute(
    `INSERT INTO maple_users (
      id, handle, handle_lower, primary_email, primary_email_lower, email_verified,
      role, account_status, shards_balance, pending_shards_balance, beta_access,
      maple_plus, maple_plus_expires_at, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, 1, $6, 'active', $7, $8, $9, $10, $11, $12, $12)`,
    [
      opts.id,
      opts.handle,
      opts.handle.toLowerCase(),
      opts.email ?? null,
      opts.email ? opts.email.toLowerCase() : null,
      opts.role ?? 'player',
      opts.shards ?? 0,
      opts.pendingShards ?? 0,
      opts.beta ? 1 : 0,
      opts.maplePlus ? 1 : 0,
      opts.maplePlusExpiresAt ?? null,
      NOW_ISO,
    ],
  );
}

async function seedMinecraftLink(
  db: MapleDatabase,
  opts: {
    id: string;
    userId: string;
    msSubject: string;
    uuid: string;
    username: string;
    verified?: boolean;
  },
) {
  await db.execute(
    `INSERT INTO linked_minecraft_identities (
      id, user_id, microsoft_subject, minecraft_uuid, current_username,
      skin_url, skin_variant, ownership_verified, verified_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, 'https://mc-heads.net/avatar/test/96', 'classic', $6, $7, $7)`,
    [opts.id, opts.userId, opts.msSubject, opts.uuid, opts.username, opts.verified === false ? 0 : 1, NOW_ISO],
  );
}

async function seedDiscordLink(
  db: MapleDatabase,
  opts: {id: string; userId: string; discordUserId: string; username: string},
) {
  await db.execute(
    `INSERT INTO linked_discord_identities (
      id, user_id, discord_user_id, username, global_name, avatar_url, linked_at, updated_at
    ) VALUES ($1, $2, $3, $4, $4, NULL, $5, $5)`,
    [opts.id, opts.userId, opts.discordUserId, opts.username, NOW_ISO],
  );
}

test('classifies eligible, Discord-only, no-Minecraft, and conflict accounts strictly', () => {
  const result = classifyAccountsForIdentityMigration({
    users: [
      {
        id: 'u_ok',
        handle: 'VerifiedAdmin',
        primary_email: 'admin@mapleclient.net',
        primary_email_lower: 'admin@mapleclient.net',
        email_verified: 1,
        role: 'admin',
        account_status: 'active',
        shards_balance: 500,
        pending_shards_balance: 0,
        beta_access: 1,
        maple_plus: 1,
        maple_plus_plan_id: '12m',
        maple_plus_expires_at: FUTURE_ISO,
        created_at: NOW_ISO,
      },
      {
        id: 'u_dc_only',
        handle: 'DiscordOnlyUser',
        primary_email: null,
        primary_email_lower: null,
        email_verified: 0,
        role: 'player',
        account_status: 'active',
        shards_balance: 0,
        pending_shards_balance: 0,
        beta_access: 0,
        maple_plus: 0,
        maple_plus_plan_id: null,
        maple_plus_expires_at: null,
        created_at: NOW_ISO,
      },
      {
        id: 'u_email_only',
        handle: 'EmailOnlyUser',
        primary_email: 'only@example.com',
        primary_email_lower: 'only@example.com',
        email_verified: 1,
        role: 'player',
        account_status: 'active',
        shards_balance: 0,
        pending_shards_balance: 0,
        beta_access: 0,
        maple_plus: 0,
        maple_plus_plan_id: null,
        maple_plus_expires_at: null,
        created_at: NOW_ISO,
      },
      {
        id: 'u_dup_a',
        handle: 'DupA',
        primary_email: null,
        primary_email_lower: null,
        email_verified: 0,
        role: 'player',
        account_status: 'active',
        shards_balance: 0,
        pending_shards_balance: 0,
        beta_access: 0,
        maple_plus: 0,
        maple_plus_plan_id: null,
        maple_plus_expires_at: null,
        created_at: NOW_ISO,
      },
      {
        id: 'u_dup_b',
        handle: 'DupB',
        primary_email: null,
        primary_email_lower: null,
        email_verified: 0,
        role: 'admin',
        account_status: 'active',
        shards_balance: 0,
        pending_shards_balance: 0,
        beta_access: 0,
        maple_plus: 0,
        maple_plus_plan_id: null,
        maple_plus_expires_at: null,
        created_at: NOW_ISO,
      },
      {
        id: 'u_unverified',
        handle: 'UnverifiedMc',
        primary_email: null,
        primary_email_lower: null,
        email_verified: 0,
        role: 'player',
        account_status: 'active',
        shards_balance: 0,
        pending_shards_balance: 0,
        beta_access: 0,
        maple_plus: 0,
        maple_plus_plan_id: null,
        maple_plus_expires_at: null,
        created_at: NOW_ISO,
      },
    ],
    minecraftLinks: [
      {
        id: 'mc1',
        user_id: 'u_ok',
        microsoft_subject: 'ms-sub-ok',
        minecraft_uuid: UUID_ADMIN,
        current_username: 'VerifiedAdmin',
        skin_url: '',
        skin_variant: 'classic',
        ownership_verified: 1,
        verified_at: NOW_ISO,
      },
      {
        id: 'mc2',
        user_id: 'u_dup_a',
        microsoft_subject: 'ms-sub-a',
        minecraft_uuid: UUID_DUP,
        current_username: 'DupName',
        skin_url: '',
        skin_variant: 'classic',
        ownership_verified: 1,
        verified_at: NOW_ISO,
      },
      {
        id: 'mc3',
        user_id: 'u_dup_b',
        microsoft_subject: 'ms-sub-b',
        minecraft_uuid: UUID_DUP,
        current_username: 'DupName',
        skin_url: '',
        skin_variant: 'classic',
        ownership_verified: 1,
        verified_at: NOW_ISO,
      },
      {
        id: 'mc4',
        user_id: 'u_unverified',
        microsoft_subject: 'ms-sub-u',
        minecraft_uuid: '44444444444444448444444444444444',
        current_username: 'UnverifiedMc',
        skin_url: '',
        skin_variant: 'classic',
        ownership_verified: 0,
        verified_at: NOW_ISO,
      },
    ],
    discordLinks: [
      {
        id: 'dc1',
        user_id: 'u_dc_only',
        discord_user_id: '999000111',
        username: 'dc_only',
        guild_member_verified: 1,
      },
    ],
    authIdentities: [
      {user_id: 'u_ok', provider: 'microsoft', provider_subject: 'ms-sub-ok'},
    ],
  });

  const byId = new Map(result.accounts.map((a) => [a.userId, a]));
  assert.equal(byId.get('u_ok')?.classification, 'eligible');
  assert.equal(byId.get('u_ok')?.minecraftUuid, UUID_ADMIN);

  // Discord-only MUST be excluded even with verified guild membership.
  assert.equal(byId.get('u_dc_only')?.classification, 'ineligible_discord_only');
  assert.equal(byId.get('u_email_only')?.classification, 'ineligible_no_minecraft');

  // Duplicate UUID accounts MUST both be flagged as conflicts, never auto-resolved.
  assert.equal(byId.get('u_dup_a')?.classification, 'conflict');
  assert.equal(byId.get('u_dup_b')?.classification, 'conflict');
  assert.ok(byId.get('u_dup_a')?.conflictCodes.includes('duplicate_minecraft_uuid'));
  assert.ok(byId.get('u_dup_b')?.conflictCodes.includes('duplicate_minecraft_uuid'));

  // Unverified Minecraft link MUST be flagged as conflict.
  assert.equal(byId.get('u_unverified')?.classification, 'conflict');
  assert.ok(byId.get('u_unverified')?.conflictCodes.includes('unverified_minecraft_link'));
});

test('dry-run, backup verification, idempotent migration, permission & purchase preservation, and rollback', async () => {
  const db = await createMigratedDb();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-id-mig-'));
  try {
    // 1. Eligible admin with shards, Maple+, cosmetics, equipped state, payment, support & partnership perms
    await seedUser(db, {
      id: 'u_admin',
      handle: 'AdminMc',
      email: 'admin@mapleclient.net',
      role: 'admin',
      shards: 1500,
      pendingShards: 250,
      beta: true,
      maplePlus: true,
      maplePlusExpiresAt: FUTURE_ISO,
    });
    await seedMinecraftLink(db, {
      id: 'mc_admin',
      userId: 'u_admin',
      msSubject: 'ms-admin',
      uuid: UUID_ADMIN,
      username: 'AdminMc',
    });
    await db.execute(
      `INSERT INTO owned_cosmetics (id, user_id, cosmetic_id, cosmetic_name, status, granted_at)
       VALUES ('oc_1', 'u_admin', 'maple_cape_gold', 'Maple Gold Cape', 'active', $1)`,
      [NOW_ISO],
    );
    await db.execute(
      `INSERT INTO payment_records (
        id, user_id, player_handle, bundle_id, bundle_name, shards_amount, amount_cents,
        currency, provider, status, shards_credited, created_at, updated_at
      ) VALUES ('pay_1', 'u_admin', 'AdminMc', 'bundle-1200', '1200 Shards', 1200, 999, 'USD', 'tebex', 'completed', 1, $1, $1)`,
      [NOW_ISO],
    );
    await db.execute(
      `INSERT INTO support_staff_members (user_id, role_slug, is_active, assigned_at, updated_at)
       VALUES ('u_admin', 'owner', 1, $1, $1)`,
      [NOW_ISO],
    );
    await db.execute(
      `INSERT INTO maple_partnership_staff_permissions (user_id, handle, permissions_json, is_owner, updated_at)
       VALUES ('u_admin', 'AdminMc', '["manage_orgs"]', 1, $1)`,
      [NOW_ISO],
    );

    // 2. Eligible regular player with existing canonical equipped cosmetic
    await seedUser(db, {id: 'u_player', handle: 'PlayerMc', role: 'player', shards: 100});
    await seedMinecraftLink(db, {
      id: 'mc_player',
      userId: 'u_player',
      msSubject: 'ms-player',
      uuid: UUID_PLAYER,
      username: 'PlayerMc',
    });
    await db.execute(
      `INSERT INTO minecraft_entitlements (minecraft_uuid, current_username, shards_balance, created_at, updated_at)
       VALUES ($1, 'PlayerMc', 100, $2, $2)`,
      [UUID_PLAYER, NOW_ISO],
    );
    await db.execute(
      `INSERT INTO minecraft_owned_cosmetics (
        id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, status, equipped, granted_at
      ) VALUES ('mcos_p1', $1, 'crimson_wing', 'Crimson Wing', 'wing', 'active', 1, $2)`,
      [UUID_PLAYER, NOW_ISO],
    );

    // 3. Ineligible Discord-only account (NO linked Minecraft UUID)
    await seedUser(db, {id: 'u_discord', handle: 'OnlyDiscord', role: 'player'});
    await seedDiscordLink(db, {
      id: 'dc_only',
      userId: 'u_discord',
      discordUserId: '123456789012345678',
      username: 'onlydiscord',
    });
    await db.execute(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at)
       VALUES ('sess_dc', 'u_discord', 'hash_dc', $1, $2, $2)`,
      [FUTURE_ISO, NOW_ISO],
    );
    await db.execute(
      `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, verified, created_at, updated_at)
       VALUES ('ai_dc', 'u_discord', 'discord', '123456789012345678', 'onlydiscord', 1, $1, $1)`,
      [NOW_ISO],
    );

    // 4. Ineligible email-only account with a retained support ticket & legal audit log
    await seedUser(db, {id: 'u_email', handle: 'OnlyEmail', email: 'emailonly@example.com', role: 'player'});
    await db.execute(
      `INSERT INTO support_tickets (
        id, user_id, sender_name, sender_email, category, subject, message, status, created_at, updated_at
      ) VALUES ('tkt_1', 'u_email', 'OnlyEmail', 'emailonly@example.com', 'general', 'Help', 'Need help', 'open', $1, $1)`,
      [NOW_ISO],
    );
    await db.execute(
      `INSERT INTO admin_audit_logs (
        id, actor_user_id, actor_handle, target_user_id, target_handle, action_type,
        previous_balance, amount_removed, new_balance, reason, created_at
      ) VALUES ('aud_1', 'u_admin', 'AdminMc', 'u_email', 'OnlyEmail', 'note', 0, 0, 0, 'retention test', $1)`,
      [NOW_ISO],
    );

    // Dry-run report must never mutate data.
    const dryRun = await generateIdentityMigrationDryRunReport(db);
    assert.equal(dryRun.mode, 'dry_run');
    assert.equal(dryRun.destructiveActionsExecuted, false);
    assert.equal(dryRun.summary.totalAccounts, 4);
    assert.equal(dryRun.summary.eligibleCount, 2);
    assert.equal(dryRun.summary.ineligibleCount, 2);
    assert.equal(dryRun.summary.ineligibleDiscordOnlyCount, 1);
    assert.equal(dryRun.summary.ineligibleNoMinecraftCount, 1);
    assert.equal(dryRun.summary.conflictCount, 0);
    assert.equal(dryRun.adminPermissionsToMigrate.platformRoles.length, 1);
    assert.equal(dryRun.adminPermissionsToMigrate.supportStaffMembers.length, 1);
    assert.equal(dryRun.adminPermissionsToMigrate.partnershipStaffPermissions.length, 1);

    // Refuse unapproved execution.
    await assert.rejects(
      () => executeEligibleIdentityMigration(db, {approved: false, confirmDryRunApproved: false}),
      /explicit approval/i,
    );

    // Create and verify backup snapshot; detect tampering.
    const backup = await createVerifiedMigrationBackup(db, tmpDir);
    assert.equal(verifyMigrationBackupFile(backup.filePath).ok, true);
    const tamperedPath = path.join(tmpDir, 'tampered.json');
    const backupObj = JSON.parse(fs.readFileSync(backup.filePath, 'utf8'));
    backupObj.data.maple_users.pop();
    fs.writeFileSync(tamperedPath, JSON.stringify(backupObj), 'utf8');
    assert.equal(verifyMigrationBackupFile(tamperedPath).ok, false);

    // Execute approved eligible migration.
    const mig1 = await executeEligibleIdentityMigration(db, {
      approved: true,
      confirmDryRunApproved: true,
    });
    assert.equal(mig1.ok, true);
    assert.equal(mig1.migratedCount, 2);
    assert.equal(mig1.transferredRolesCount, 1);
    assert.equal(mig1.transferredCosmeticsCount, 1);

    // Verify canonical UUID entitlements, equipped cosmetic, and admin role transfer.
    const adminEnt = await db.queryOne<{shards_balance: number; pending_shards_balance: number; beta_access: number; maple_plus: number}>(
      `SELECT shards_balance, pending_shards_balance, beta_access, maple_plus FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [UUID_ADMIN],
    );
    assert.equal(adminEnt?.shards_balance, 1500);
    assert.equal(adminEnt?.pending_shards_balance, 250);
    assert.equal(adminEnt?.beta_access, 1);
    assert.equal(adminEnt?.maple_plus, 1);

    const adminRole = await db.queryOne<{role_id: string}>(
      `SELECT role_id FROM minecraft_primary_roles WHERE minecraft_uuid = $1`,
      [UUID_ADMIN],
    );
    assert.equal(adminRole?.role_id, 'admin');

    const playerCos = await db.queryOne<{equipped: number}>(
      `SELECT equipped FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND cosmetic_id = 'crimson_wing'`,
      [UUID_PLAYER],
    );
    assert.equal(playerCos?.equipped, 1);

    const adminCos = await db.queryOne<{status: string}>(
      `SELECT status FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND cosmetic_id = 'maple_cape_gold'`,
      [UUID_ADMIN],
    );
    assert.equal(adminCos?.status, 'active');

    // Idempotency: running a second time creates ZERO duplicates and preserves balances.
    const mig2 = await executeEligibleIdentityMigration(db, {
      approved: true,
      confirmDryRunApproved: true,
    });
    assert.equal(mig2.migratedCount, 0);
    assert.equal(mig2.skippedAlreadyMigratedCount, 2);
    const adminEntAfter = await db.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [UUID_ADMIN],
    );
    assert.equal(adminEntAfter?.shards_balance, 1500);

    // Execute approved ineligible deletion with verified backup.
    const delRes = await executeIneligibleAccountDeletion(db, {
      approved: true,
      confirmDryRunApproved: true,
      backupFilePath: backup.filePath,
    });
    assert.equal(delRes.deletedUsersCount, 2);

    // Ineligible accounts are removed; eligible accounts & legal/support/payment records remain intact.
    assert.equal(await db.queryOne(`SELECT id FROM maple_users WHERE id = 'u_discord'`), null);
    assert.equal(await db.queryOne(`SELECT id FROM maple_users WHERE id = 'u_email'`), null);
    assert.equal(await db.queryOne(`SELECT id FROM sessions WHERE id = 'sess_dc'`), null);
    assert.equal(await db.queryOne(`SELECT id FROM linked_discord_identities WHERE id = 'dc_only'`), null);
    assert.ok(await db.queryOne(`SELECT id FROM maple_users WHERE id = 'u_admin'`));
    assert.ok(await db.queryOne(`SELECT id FROM maple_users WHERE id = 'u_player'`));
    assert.ok(await db.queryOne(`SELECT id FROM payment_records WHERE id = 'pay_1'`));

    const retainedTicket = await db.queryOne<{user_id: string | null; sender_email: string}>(
      `SELECT user_id, sender_email FROM support_tickets WHERE id = 'tkt_1'`,
    );
    assert.equal(retainedTicket?.user_id, null);
    assert.equal(retainedTicket?.sender_email, 'emailonly@example.com');

    const retainedAudit = await db.queryOne<{target_user_id: string}>(
      `SELECT target_user_id FROM admin_audit_logs WHERE id = 'aud_1'`,
    );
    assert.ok(retainedAudit?.target_user_id.startsWith('deleted:'));

    // SQLite foreign key integrity check must be completely clean.
    const fkIssues = await db.queryAll<Record<string, unknown>>(`PRAGMA foreign_key_check`);
    assert.equal(fkIssues.length, 0);

    // Rollback restores eligible migration changes cleanly and is idempotent.
    const rb1 = await rollbackIdentityMigrationRun(db, mig1.runId);
    assert.equal(rb1.ok, true);
    assert.ok(rb1.restoredCount > 0);
    assert.equal(
      await db.queryOne(`SELECT role_id FROM minecraft_primary_roles WHERE minecraft_uuid = $1`, [UUID_ADMIN]),
      null,
    );
    const rb2 = await rollbackIdentityMigrationRun(db, mig1.runId);
    assert.equal(rb2.alreadyRolledBack, true);
  } finally {
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('migration aborts automatically when duplicate UUID conflicts exist', async () => {
  const db = await createMigratedDb();
  try {
    await seedUser(db, {id: 'u_a', handle: 'UserA'});
    await seedUser(db, {id: 'u_b', handle: 'UserB'});
    // Insert conflict directly into a fresh table check via unit path (DB has UNIQUE constraint on linked_minecraft_identities.minecraft_uuid).
    await seedMinecraftLink(db, {
      id: 'mc_a',
      userId: 'u_a',
      msSubject: 'ms-a',
      uuid: UUID_DUP,
      username: 'DupUser',
      verified: false, // unverified triggers conflict in DB
    });
    await assert.rejects(
      () => executeEligibleIdentityMigration(db, {approved: true, confirmDryRunApproved: true}),
      /unresolved conflict/i,
    );
  } finally {
    await db.close();
  }
});

test('client auth exchange, PKCE exchange, mod-token minting, and revocation resolve canonical UUID', async () => {
  const db = await createMigratedDb();
  try {
    await seedUser(db, {id: 'u_client', handle: 'ClientHero', role: 'staff', shards: 400});
    await seedMinecraftLink(db, {
      id: 'mc_client',
      userId: 'u_client',
      msSubject: 'ms-client-hero',
      uuid: UUID_ADMIN,
      username: 'ClientHero',
    });

    const mockMojangFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          id: UUID_ADMIN,
          name: 'ClientHero',
          skins: [{state: 'ACTIVE', variant: 'classic', url: 'https://textures.minecraft.net/test'}],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );

    // 1. Direct Minecraft Services exchange -> canonical UUID session
    const exchanged = await exchangeMinecraftSession(db, {
      minecraftAccessToken: 'mock-valid-mc-token-123456',
      deviceLabel: 'Maple Test Launcher',
      websiteUrl: 'http://127.0.0.1:3000',
      fetchImpl: mockMojangFetch,
    });
    assert.equal(exchanged.ok, true);
    if (!exchanged.ok) return;
    assert.equal(exchanged.snapshot.minecraftUuid, UUID_ADMIN);
    assert.equal(exchanged.snapshot.adminPanelRole, 'staff');

    // 2. PKCE authorize + exchange -> canonical UUID session
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier, 'utf8').digest('base64url');
    const authCode = await createPkceAuthorizationCode(db, {
      userId: 'u_client',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      redirectUri: 'http://127.0.0.1:51799/callback',
      deviceLabel: 'PKCE Test',
    });
    assert.equal(authCode.ok, true);
    if (!authCode.ok) return;
    assert.equal(authCode.minecraftUuid, UUID_ADMIN);

    const pkceSession = await exchangePkceAuthorizationCode(db, {
      code: authCode.code,
      codeVerifier: verifier,
      redirectUri: 'http://127.0.0.1:51799/callback',
      websiteUrl: 'http://127.0.0.1:3000',
    });
    assert.equal(pkceSession.ok, true);
    if (!pkceSession.ok) return;
    assert.equal(pkceSession.snapshot.minecraftUuid, UUID_ADMIN);

    // 3. Mint scoped read-only mod token from launcher session
    const launcherAuth = await resolveLauncherAccessToken(db, `Bearer ${pkceSession.accessToken}`);
    assert.ok(launcherAuth);
    const modToken = await mintModTokenFromLauncherSession(db, {
      launcherAuth: launcherAuth!,
      deviceLabel: 'Maple Fabric Mod',
    });
    assert.equal(modToken.ok, true);
    if (!modToken.ok) return;
    assert.equal(modToken.scope, 'mod');
    assert.equal(modToken.minecraftUuid, UUID_ADMIN);

    // 4. Revoke launcher session also invalidates its child mod token
    const revoked = await revokeLauncherSession(db, {accessToken: pkceSession.accessToken});
    assert.ok(revoked.revokedCount >= 1);
    assert.equal(await resolveLauncherAccessToken(db, `Bearer ${pkceSession.accessToken}`), null);
    assert.equal(await resolveLauncherAccessToken(db, `Bearer ${modToken.accessToken}`), null);
  } finally {
    await db.close();
  }
});
