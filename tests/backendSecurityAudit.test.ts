/**
 * Backend security audit, 2026-12-30.
 *
 * Each test failed on a17916c and describes one confirmed problem, except F and F2, which
 * passed there too and guard behaviour that only held because PostgreSQL broke a deadlock.
 * The logic tests run on in-memory SQLite. The race tests need a real PostgreSQL
 * server, because SQLite runs one transaction at a time and hides them:
 *
 *   MAPLE_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres \
 *     npx tsx --test tests/backendSecurityAudit.test.ts
 *
 * They create and drop a database of their own and are skipped without the variable.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test, {type TestContext} from 'node:test';
import pg from 'pg';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {
  createDatabase,
  createPostgresDatabaseFromPool,
  type MapleDatabase,
  type PgPoolLike,
} from '../server/db/client.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  getAccountViewByUserId,
  loginWithEmail,
  registerWithEmail,
  resetPasswordWithToken,
  createPasswordResetRequest,
} from '../server/services/accountRepo.ts';
import {
  claimDailyStreakReward,
  claimStreakMilestoneReward,
} from '../server/services/dashboardOverviewRepo.ts';
import {
  revokeLauncherSession,
} from '../server/services/launcherRepo.ts';
import {
  acceptTradeOffer,
  buyMarketListing,
  createMarketListing,
  createTradeOffer,
} from '../server/services/marketRepo.ts';
import {createPunishment} from '../server/services/punishmentsRepo.ts';
import {
  clearPlayerShardsByStaff,
  createPaymentRecordByStaff,
  grantPanelAccessByEmail,
  revokePanelAccessByEmail,
  revokePlayerSessionsByStaff,
  updatePaymentStatusByStaff,
  updatePlayerByStaff,
} from '../server/services/staffRepo.ts';
import {saveRolePermissions, upsertStaffAssignment} from '../server/services/supportAdminRepo.ts';
import {resolveSupportStaffContext} from '../server/services/supportRbac.ts';
import {computeTebexWebhookSignature, processTebexWebhook} from '../server/services/tebexService.ts';

const PASSWORD = 'StrongPassword!123';
const PG_URL = process.env.MAPLE_TEST_DATABASE_URL?.trim() || '';

function buildConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'https://mapleclient.net',
    sessionSecret: 'backend-audit-session-secret-0123456789abcdef0123456789',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: null,
      clientSecret: null,
      publicKey: null,
      redirectUri: 'https://mapleclient.net/api/auth/discord/callback',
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
      redirectUri: 'https://mapleclient.net/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple Test <no-reply@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: true,
      provider: 'smtp',
      allowDevPreview: false,
    },
    staff: {emails: ['owner@mapleclient.net'], adminPasscode: null},
    tebex: {
      publicToken: 'pub_audit',
      privateKey: 'priv_audit',
      webhookSecret: 'whsec_audit_0123456789abcdef',
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {'bundle-1200': '700001'},
      configured: true,
      webhookConfigured: true,
    },
    ...overrides,
  } as ServerConfig;
}

async function openSqlite(): Promise<MapleDatabase> {
  const db = createDatabase(buildConfig());
  await runMigrations(db);
  return db;
}

interface TestPlayer {
  userId: string;
  uuid: string;
  handle: string;
  email: string;
}

let playerCounter = 0;

async function addPlayer(
  db: MapleDatabase,
  options: {role?: string; shards?: number; emailVerified?: boolean; linked?: boolean} = {},
): Promise<TestPlayer> {
  playerCounter += 1;
  const n = playerCounter;
  const now = new Date().toISOString();
  const player = {
    userId: `usr_audit_${n}`,
    uuid: crypto.createHash('md5').update(`audit-${n}`).digest('hex'),
    handle: `AuditPlayer${n}`,
    email: `player${n}@example.com`,
  };
  await db.execute(
    `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, shards_balance, pending_shards_balance, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $4, $5, 1, $6, 'active', $7, 0, $8, $8)`,
    [
      player.userId,
      player.handle,
      player.handle.toLowerCase(),
      player.email,
      options.emailVerified === false ? 0 : 1,
      options.role ?? 'player',
      options.shards ?? 0,
      now,
    ],
  );
  await db.execute(
    `INSERT INTO minecraft_entitlements (minecraft_uuid, current_username, skin_variant, shards_balance, pending_shards_balance, created_at, updated_at)
     VALUES ($1, $2, 'classic', $3, 0, $4, $4)`,
    [player.uuid, player.handle, options.shards ?? 0, now],
  );
  if (options.linked !== false) await linkMinecraft(db, player.userId, player.uuid, player.handle);
  return player;
}

async function linkMinecraft(db: MapleDatabase, userId: string, uuid: string, name: string) {
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'https://mc-heads.net/avatar/Steve/64', 'classic', 1, $6, $6)`,
    [`lmc_${crypto.randomUUID()}`, userId, `ms_${uuid}`, uuid, name, now],
  );
}

async function giveCosmetic(db: MapleDatabase, uuid: string, cosmeticId: string) {
  await db.execute(
    `INSERT INTO minecraft_owned_cosmetics (id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped, status, granted_at)
     VALUES ($1, $2, $3, $3, 'cloaks', 0, 'active', $4)`,
    [`own_${crypto.randomUUID()}`, uuid, cosmeticId, new Date().toISOString()],
  );
}

async function balanceOf(db: MapleDatabase, uuid: string): Promise<number> {
  const row = await db.queryOne<{shards_balance: number}>(
    `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
    [uuid],
  );
  return Number(row?.shards_balance ?? 0);
}

async function roleOf(db: MapleDatabase, userId: string): Promise<string | undefined> {
  const row = await db.queryOne<{role: string}>(`SELECT role FROM maple_users WHERE id = $1`, [userId]);
  return row?.role;
}

async function countRows(db: MapleDatabase, sql: string, params: string[] = []): Promise<number> {
  const row = await db.queryOne<{cnt: number | string}>(sql, params);
  return Number(row?.cnt ?? 0);
}

async function withServer(
  config: ServerConfig,
  options: Omit<NonNullable<Parameters<typeof createMapleApiApp>[0]>, 'config'>,
  run: (url: string, db: MapleDatabase) => Promise<void>,
) {
  const {app, db} = await createMapleApiApp({config, ...options});
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, db);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
}

function webPost(url: string, body: unknown, cookie?: string) {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'maple-web',
      ...(cookie ? {Cookie: cookie} : {}),
    },
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// Staff access
// ---------------------------------------------------------------------------

test('A. In production a staff email never grants a role and legacy password routes return 410', async () => {
  await withServer(
    buildConfig({isProduction: true}),
    {},
    async (url, db) => {
      for (const [ep, payload] of [
        ['/api/v1/auth/register', {handle: 'NotTheOwner', email: 'owner@mapleclient.net', password: PASSWORD}],
        ['/api/v1/auth/login', {email: 'owner@mapleclient.net', password: PASSWORD}],
        ['/api/v1/auth/verify-email', {token: 'unused-legacy-token'}],
      ] as const) {
        const res = await webPost(`${url}${ep}`, payload);
        assert.equal(res.status, 410, `${ep} must return 410 MICROSOFT_AUTH_ONLY`);
        assert.equal(((await res.json()) as {code?: string}).code, 'MICROSOFT_AUTH_ONLY');
      }

      // Even with a verified email matching STAFF_EMAILS, player MUST NOT receive admin role.
      const user = await createVerifiedMicrosoftUser(db, {
        handle: 'NotTheOwner',
        email: 'owner@mapleclient.net',
        emailVerified: true,
        role: 'player',
      });
      const meRes = await fetch(`${url}/api/v1/auth/me`, {headers: {Cookie: user.cookieHeader!}});
      assert.equal(meRes.status, 200);
      assert.equal(((await meRes.json()) as {account: {role: string}}).account.role, 'player');

      const players = await fetch(`${url}/api/v1/staff/players`, {headers: {Cookie: user.cookieHeader!}});
      assert.equal(players.status, 403);
      assert.equal(await countRows(db, `SELECT COUNT(*) AS cnt FROM maple_users WHERE role = 'admin'`), 0);
    },
  );
});

test('A2. Email-based panel access grants are permanently disabled (410) and existing staff keep their role', async () => {
  const db = await openSqlite();
  try {
    const config = buildConfig({isProduction: true});
    const owner = await addPlayer(db, {role: 'admin'});
    const unverified = await addPlayer(db, {emailVerified: false});
    const verified = await addPlayer(db);
    for (const target of [unverified, verified]) {
      const res = await grantPanelAccessByEmail(db, config, {
        actorUserId: owner.userId,
        actorHandle: owner.handle,
        actorRole: 'admin',
        email: target.email,
        role: 'staff',
      });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.status, 410);
    }
    assert.equal(await roleOf(db, unverified.userId), 'player');
    assert.equal(await roleOf(db, verified.userId), 'player');

    // Existing admin keeps their role in DB without email lookup.
    const existingAdmin = await addPlayer(db, {role: 'admin'});
    assert.equal(await roleOf(db, existingAdmin.userId), 'admin');
  } finally {
    await db.close();
  }
});

test('B. Email-based panel access mutations fail closed for all roles (410 Gone)', async () => {
  const db = await openSqlite();
  try {
    const config = buildConfig();
    const admin = await addPlayer(db, {role: 'admin'});
    const staff = await addPlayer(db, {role: 'staff'});
    const moderator = await addPlayer(db, {role: 'moderator'});
    const player = await addPlayer(db);
    const grant = (
      actor: TestPlayer,
      actorRole: 'moderator' | 'staff' | 'admin',
      email: string,
      role: 'moderator' | 'staff' | 'admin',
    ) =>
      grantPanelAccessByEmail(db, config, {
        actorUserId: actor.userId,
        actorHandle: actor.handle,
        actorRole,
        email,
        role,
      });

    assert.equal((await grant(moderator, 'moderator', moderator.email, 'staff')).ok, false);
    assert.equal(await roleOf(db, moderator.userId), 'moderator');
    assert.equal((await grant(moderator, 'moderator', player.email, 'staff')).ok, false);
    assert.equal(await roleOf(db, player.userId), 'player');
    assert.equal((await grant(moderator, 'moderator', admin.email, 'moderator')).ok, false);
    assert.equal((await grant(staff, 'staff', admin.email, 'moderator')).ok, false);
    assert.equal(await roleOf(db, admin.userId), 'admin');
    const revoked = await revokePanelAccessByEmail(db, config, {
      actorUserId: moderator.userId,
      actorRole: 'moderator',
      email: staff.email,
    });
    assert.equal(revoked.ok, false);
    assert.equal(await roleOf(db, staff.userId), 'staff');

    // Even staff/admin cannot grant roles by email anymore; must use verified Minecraft UUIDs.
    const staffGrant = await grant(staff, 'staff', player.email, 'moderator');
    assert.equal(staffGrant.ok, false);
    if (!staffGrant.ok) assert.equal(staffGrant.status, 410);
    assert.equal(await roleOf(db, player.userId), 'player');
  } finally {
    await db.close();
  }
});

test('C. A moderator cannot act on admins, or give themselves Shards, Maple+ or beta', async () => {
  const db = await openSqlite();
  try {
    const admin = await addPlayer(db, {role: 'admin', shards: 500});
    const moderator = await addPlayer(db, {role: 'moderator'});
    const player = await addPlayer(db);
    const update = (targetUserId: string, change: Record<string, unknown>) =>
      updatePlayerByStaff(db, {
        actorUserId: moderator.userId,
        actorRole: 'moderator',
        targetUserId,
        ...change,
      });

    assert.equal((await update(admin.userId, {accountStatus: 'banned'})).ok, false);
    assert.equal((await update(moderator.userId, {shardsDelta: 1_000_000})).ok, false);
    assert.equal((await update(moderator.userId, {maplePlusAction: 'grant_12m'})).ok, false);
    // Going through someone else's profile with one's own Minecraft UUID is the same thing.
    assert.equal(
      (await update(player.userId, {shardsDelta: 500, targetMinecraftUuid: moderator.uuid})).ok,
      false,
    );
    assert.equal(await balanceOf(db, moderator.uuid), 0);

    const cleared = await clearPlayerShardsByStaff(db, {
      actorUserId: moderator.userId,
      actorHandle: moderator.handle,
      actorRole: 'moderator',
      targetUserId: admin.userId,
    });
    assert.equal(cleared.ok, false);
    assert.equal(await balanceOf(db, admin.uuid), 500);

    const signedOut = await revokePlayerSessionsByStaff(db, admin.userId, {
      userId: moderator.userId,
      handle: moderator.handle,
      role: 'moderator',
    });
    assert.equal(signedOut.ok, false);

    const punished = await createPunishment(
      db,
      {userId: moderator.userId, handle: moderator.handle, role: 'moderator'},
      {
        targetUserId: admin.userId,
        platform: 'website',
        punishmentType: 'block',
        reasonText: 'Audit test',
      },
    );
    assert.equal(punished.ok, false);
    const status = await db.queryOne<{account_status: string}>(
      `SELECT account_status FROM maple_users WHERE id = $1`,
      [admin.userId],
    );
    assert.equal(status?.account_status, 'active');

    // Normal moderation still works and leaves a record.
    assert.equal((await update(player.userId, {accountStatus: 'suspended'})).ok, true);
    assert.equal(
      await countRows(
        db,
        `SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action_type = 'account_status_changed' AND target_user_id = $1`,
        [player.userId],
      ),
      1,
    );
  } finally {
    await db.close();
  }
});

test('D. Manual payments: restricted to admins and capped', async () => {
  const db = await openSqlite();
  try {
    const admin = await addPlayer(db, {role: 'admin'});
    const staff = await addPlayer(db, {role: 'staff'});
    const moderator = await addPlayer(db, {role: 'moderator'});
    const player = await addPlayer(db);
    const create = (
      actor: TestPlayer,
      actorRole: 'moderator' | 'staff' | 'admin',
      playerIdentifier: string,
      shardsAmount: number,
    ) =>
      createPaymentRecordByStaff(db, {
        actorUserId: actor.userId,
        actorRole,
        playerIdentifier,
        bundleId: 'custom',
        bundleName: 'Custom',
        shardsAmount,
        amountCents: 0,
        currency: 'USD',
        provider: 'manual_grant',
        status: 'completed',
      });
    assert.equal((await create(moderator, 'moderator', moderator.handle, 5000)).ok, false);
    assert.equal((await create(moderator, 'moderator', moderator.uuid, 5000)).ok, false);
    assert.equal((await create(moderator, 'moderator', player.handle, 1200)).ok, false);
    assert.equal((await create(staff, 'staff', player.handle, 1200)).ok, false);
    assert.equal(await balanceOf(db, moderator.uuid), 0);
    assert.equal(await balanceOf(db, player.uuid), 0);

    assert.equal((await create(admin, 'admin', player.handle, 900_000_000)).ok, false);
    assert.equal((await create(admin, 'admin', player.handle, 1200)).ok, true);
    assert.equal(await balanceOf(db, player.uuid), 1200);
  } finally {
    await db.close();
  }
});

test('O. A support administrator cannot make themselves or others owner', async () => {
  const db = await openSqlite();
  try {
    const {ensureSupportSeeded} = await import('../server/services/supportSeed.ts');
    await ensureSupportSeeded(db);
    const staff = await addPlayer(db, {role: 'staff'});
    const admin = await addPlayer(db, {role: 'admin'});
    const agent = await addPlayer(db);
    const actor = await resolveSupportStaffContext(db, await getAccountViewByUserId(db, staff.userId));
    assert.equal(actor.roleSlug, 'administrator');

    const self = await upsertStaffAssignment(db, actor, {
      userIdentifier: staff.userId,
      roleSlug: 'owner',
      teamId: null,
    });
    assert.equal(self.ok, false);
    const overAdmin = await upsertStaffAssignment(db, actor, {
      userIdentifier: admin.userId,
      roleSlug: 'support_agent',
      teamId: null,
    });
    assert.equal(overAdmin.ok, false);
    const ownerRole = await saveRolePermissions(db, actor, {
      slug: 'owner',
      name: 'Owner',
      description: '',
      permissions: [],
    });
    assert.equal(typeof ownerRole === 'object' && ownerRole.ok === false, true);

    const normal = await upsertStaffAssignment(db, actor, {
      userIdentifier: agent.userId,
      roleSlug: 'support_agent',
      teamId: null,
    });
    assert.equal(normal.ok, true);
  } finally {
    await db.close();
  }
});

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

function signedWebhook(config: ServerConfig, payload: Record<string, unknown>) {
  const rawBody = JSON.stringify(payload);
  return {
    rawBody,
    signatureHeader: computeTebexWebhookSignature(rawBody, config.tebex.webhookSecret!),
  };
}

async function insertTebexPayment(
  db: MapleDatabase,
  player: TestPlayer,
  params: {id: string; txId: string; shards: number},
) {
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO payment_records (
       id, user_id, minecraft_uuid, initiated_by_user_id, player_handle, bundle_id, bundle_name, shards_amount,
       amount_cents, currency, provider, provider_tx_id, payment_method, status, shards_credited,
       verification_source, delivery_status, delivered_at, created_at, updated_at
     ) VALUES ($1, $2, $3, $2, $4, 'bundle-1200', 'Bundle', $5, 999, 'USD', 'tebex', $6, 'tebex', 'completed', 1,
       'tebex_webhook', 'delivered', $7, $7, $7)`,
    [params.id, player.userId, player.uuid, player.handle, params.shards, params.txId, now],
  );
}

test('G. A webhook left in "processing" by a crash is taken over after five minutes', async () => {
  const db = await openSqlite();
  try {
    const config = buildConfig();
    const send = (id: string) =>
      processTebexWebhook(
        db,
        config,
        signedWebhook(config, {id, type: 'payment.refunded', subject: {transaction_id: 'tbx-none'}}),
      );
    const insertStuck = (id: string, ageMinutes: number) =>
      db.execute(
        `INSERT INTO tebex_webhook_events (webhook_id, event_type, signature_valid, processing_status, raw_payload_json, received_at)
         VALUES ($1, 'payment.refunded', 1, 'processing', '{}', $2)`,
        [id, new Date(Date.now() - ageMinutes * 60_000).toISOString()],
      );
    await insertStuck('wh_stuck', 10);
    await insertStuck('wh_running', 1);
    assert.equal((await send('wh_stuck')).status, 200);
    assert.equal((await send('wh_running')).status, 409);
  } finally {
    await db.close();
  }
});

test('H. Winning a dispute gives back what was taken, not more', async () => {
  const db = await openSqlite();
  try {
    const config = buildConfig();
    const player = await addPlayer(db, {shards: 200}); // bought 1200, already spent 1000
    await insertTebexPayment(db, player, {id: 'pay_h', txId: 'tbx-h', shards: 1200});
    const send = (id: string, type: string) =>
      processTebexWebhook(db, config, signedWebhook(config, {id, type, subject: {transaction_id: 'tbx-h'}}));
    assert.equal((await send('wh_h1', 'payment.dispute.opened')).status, 200);
    assert.equal(await balanceOf(db, player.uuid), 0);
    assert.equal((await send('wh_h2', 'payment.dispute.won')).status, 200);
    assert.equal(await balanceOf(db, player.uuid), 200);
  } finally {
    await db.close();
  }
});

test('Q. Unsigned webhook calls cannot fill the audit log', async () => {
  const db = await openSqlite();
  try {
    const config = buildConfig();
    for (let i = 0; i < 40; i++) {
      const res = await processTebexWebhook(db, config, {
        rawBody: '{}',
        signatureHeader: 'bad',
        sourceIp: '203.0.113.9',
      });
      assert.equal(res.status, 403);
    }
    const rows = await countRows(
      db,
      `SELECT COUNT(*) AS cnt FROM financial_audit_logs WHERE event_type = 'webhook_rejected_invalid_signature'`,
    );
    assert.ok(rows >= 1 && rows <= 10, `expected a few audit rows, got ${rows}`);
  } finally {
    await db.close();
  }
});

// ---------------------------------------------------------------------------
// Rewards, tokens, attachments, headers
// ---------------------------------------------------------------------------

async function giveStreak(db: MapleDatabase, player: TestPlayer, days: number) {
  const now = new Date();
  await db.execute(
    `INSERT INTO maple_daily_streaks (
       user_id, minecraft_uuid, current_streak, longest_streak, last_claim_date, last_claim_at, total_claims,
       claimed_milestones_json, last_launcher_open_date, last_launcher_open_at, total_launcher_opens, updated_at
     ) VALUES ($1, $2, $3, $3, NULL, NULL, 0, '[]', $4, $5, $3, $5)`,
    [`mc:${player.uuid}`, player.uuid, days, now.toISOString().slice(0, 10), now.toISOString()],
  );
}

test('K. Moving a Minecraft account to a second Maple account does not pay the rewards again', async () => {
  const db = await openSqlite();
  try {
    const first = await addPlayer(db);
    const second = await addPlayer(db, {linked: false});
    await giveStreak(db, first, 7);
    const account = async (id: string) => (await getAccountViewByUserId(db, id))!;

    assert.equal((await claimDailyStreakReward(db, await account(first.userId))).ok, true);
    assert.equal((await claimStreakMilestoneReward(db, await account(first.userId), 7)).ok, true);
    const balance = await balanceOf(db, first.uuid);

    await db.execute(`DELETE FROM linked_minecraft_identities WHERE user_id = $1`, [first.userId]);
    await linkMinecraft(db, second.userId, first.uuid, first.handle);

    const daily = await claimDailyStreakReward(db, await account(second.userId));
    assert.equal(daily.ok, false);
    const milestone = await claimStreakMilestoneReward(db, await account(second.userId), 7);
    assert.equal(milestone.ok, false);
    assert.equal(await balanceOf(db, first.uuid), balance);

    // A day later the reward is due again.
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    assert.equal((await claimDailyStreakReward(db, await account(second.userId), tomorrow)).ok, true);
  } finally {
    await db.close();
  }
});

async function insertLauncherSession(
  db: MapleDatabase,
  uuid: string,
  token: string,
  scope: 'launcher' | 'mod',
): Promise<string> {
  const id = `ls_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 900_000).toISOString();
  await db.execute(
    `INSERT INTO launcher_sessions (
       id, family_id, minecraft_uuid, minecraft_username, access_token_hash, refresh_token_hash, token_scope,
       access_expires_at, refresh_expires_at, created_at, last_seen_at
     ) VALUES ($1, $1, $2, 'Audit', $3, $4, $5, $6, $6, $7, $7)`,
    [
      id,
      uuid,
      crypto.createHash('sha256').update(token).digest('hex'),
      crypto.createHash('sha256').update(`refresh-${token}`).digest('hex'),
      scope,
      later,
      now,
    ],
  );
  return id;
}

test('M. The read-only game token cannot sign out every launcher', async () => {
  const db = await openSqlite();
  try {
    const player = await addPlayer(db);
    await insertLauncherSession(db, player.uuid, 'mpl_la_audit_launcher_token', 'launcher');
    await insertLauncherSession(db, player.uuid, 'mpl_la_audit_second_launcher', 'launcher');
    await insertLauncherSession(db, player.uuid, 'mpl_md_audit_mod_token', 'mod');
    const active = () =>
      countRows(
        db,
        `SELECT COUNT(*) AS cnt FROM launcher_sessions WHERE minecraft_uuid = $1 AND revoked_at IS NULL`,
        [player.uuid],
      );
    await revokeLauncherSession(db, {accessToken: 'mpl_md_audit_mod_token', revokeAllForUuid: true});
    assert.equal(await active(), 2);
    await revokeLauncherSession(db, {accessToken: 'mpl_la_audit_launcher_token', revokeAllForUuid: true});
    assert.equal(await active(), 0);
  } finally {
    await db.close();
  }
});

test('N and U. Players cannot attach files to help articles, and answers carry basic security headers', async () => {
  await withServer(buildConfig(), {}, async (url, db) => {
    const uploader = await createVerifiedMicrosoftUser(db, {
      handle: 'Uploader',
      email: 'uploader@example.com',
      role: 'player',
    });
    const cookie = uploader.cookieHeader!;
    const article = await db.queryOne<{id: string}>(`SELECT id FROM support_kb_articles LIMIT 1`);
    assert.ok(article);
    const upload = await webPost(
      `${url}/api/v1/support/attachments`,
      {
        originalName: 'note.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('hello').toString('base64'),
        articleId: article.id,
      },
      cookie,
    );
    assert.equal(upload.status, 403);
    assert.equal(
      await countRows(db, `SELECT COUNT(*) AS cnt FROM support_attachments WHERE article_id = $1`, [article.id]),
      0,
    );
    const plain = await webPost(
      `${url}/api/v1/support/attachments`,
      {
        originalName: 'note.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('hello').toString('base64'),
      },
      cookie,
    );
    assert.equal(plain.status, 201);

    const health = await fetch(`${url}/api/health`);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  });
});

test('J. A transaction that PostgreSQL rolled back is reported as an error', async () => {
  const pool = {
    connect: async () => ({
      query: async (sql: string) => ({rows: [], rowCount: 0, command: sql === 'COMMIT' ? 'ROLLBACK' : sql}),
      release: () => {},
    }),
    query: async () => ({rows: [], rowCount: 0}),
    end: async () => {},
  } as unknown as PgPoolLike;
  const db = createPostgresDatabaseFromPool(pool);
  await assert.rejects(() => db.transaction(async () => 'delivered'));
});

// ---------------------------------------------------------------------------
// Races, on a real PostgreSQL server
// ---------------------------------------------------------------------------

const pgOptions = PG_URL ? {} : {skip: 'set MAPLE_TEST_DATABASE_URL to run the PostgreSQL race tests'};

test('PostgreSQL race conditions', pgOptions, async (t: TestContext) => {
  const name = `maple_audit_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({connectionString: PG_URL});
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const target = new URL(PG_URL);
  target.pathname = `/${name}`;
  const db = createDatabase(buildConfig({databaseUrl: target.toString()}));
  const ROUNDS = 25;
  const DEADLOCK_ROUNDS = 3; // each round waits a second for PostgreSQL to notice the deadlock

  try {
    await runMigrations(db);

    await t.test('G. Migration 0059 repairs mixed support/cosmetic history on real PostgreSQL and preserves rows', async () => {
      const now = new Date().toISOString();
      await db.execute(
        `INSERT INTO support_categories (id, slug, name, description, created_at, updated_at)
         VALUES ('cat_pg_repair', 'punishment-appeals', 'Appeals', 'Preservation fixture', $1, $1)`,
        [now],
      );
      await db.execute(
        `INSERT INTO store_cosmetic_catalog (
           id, slug, name, category, description, bbmodel_json, bbmodel_filename, created_at, updated_at
         ) VALUES ('cosmetic_pg_repair', 'pg-repair-cosmetic', 'Preserved PostgreSQL Cosmetic', 'hat', 'Fixture', '{}', 'pg-repair.bbmodel', $1, $1)`,
        [now],
      );
      await db.execute(
        `INSERT INTO store_cosmetic_runtime_packages (
           cosmetic_id, package_version, schema_version, package_json, package_sha256, source_sha256, created_at
         ) VALUES ('cosmetic_pg_repair', 'v1', 1, '{"kept":true}', 'pg-package-hash', 'pg-source-hash', $1)`,
        [now],
      );
      await db.execute(
        `INSERT INTO cosmetic_r2_objects (id, cosmetic_id, storage_key, object_role, sha256, created_at, updated_at)
         VALUES ('r2_pg_repair', 'cosmetic_pg_repair', 'cosmetics/pg-repair/model.bbmodel', 'model', 'pg-r2-hash', $1, $1)`,
        [now],
      );
      await db.execute(
        `UPDATE cosmetic_catalog_state SET version = 17, updated_at = 'pg-existing-state' WHERE state_key = 'cosmetics'`,
      );

      // Keep main's 0055 ledger row while presenting the old PR's 0056/0057 names.
      await db.execute(
        `UPDATE schema_migrations SET name = 'cosmetic_r2_object_lifecycle_and_cache_state' WHERE version = '0056'`,
      );
      await db.execute(
        `UPDATE schema_migrations SET name = 'cosmetic_ownership_expiry_and_oauth_nonce_reconcile' WHERE version = '0057'`,
      );
      await db.execute(`DELETE FROM schema_migrations WHERE version IN ('0058', '0059')`);

      await db.execute(`DROP INDEX IF EXISTS idx_store_cosmetic_catalog_storage`);
      await db.execute(`ALTER TABLE store_cosmetic_catalog DROP COLUMN IF EXISTS runtime_package_version`);
      await db.execute(`ALTER TABLE store_cosmetic_catalog DROP COLUMN IF EXISTS storage_backend`);
      await db.execute(`DROP INDEX IF EXISTS idx_cosmetic_runtime_packages_created`);
      await db.execute(`ALTER TABLE cosmetic_r2_objects DROP COLUMN IF EXISTS deleted_at`);
      await db.execute(`DROP INDEX IF EXISTS idx_mc_owned_cosmetics_expiry`);
      await db.execute(`ALTER TABLE minecraft_owned_cosmetics DROP COLUMN IF EXISTS expires_at`);
      await db.execute(`ALTER TABLE support_categories DROP COLUMN IF EXISTS require_auth`);
      await db.execute(`ALTER TABLE support_subcategories DROP COLUMN IF EXISTS require_auth`);

      assert.deepEqual(await runMigrations(db), [
        '0058_cosmetic_ownership_expiry',
        '0059_reconcile_support_and_cosmetic_migration_history',
      ]);
      const category = await db.queryOne<{require_auth: number}>(
        `SELECT require_auth FROM support_categories WHERE id = 'cat_pg_repair'`,
      );
      assert.equal(Number(category?.require_auth), 1);
      const packageRow = await db.queryOne<{package_json: string; package_sha256: string}>(
        `SELECT package_json, package_sha256 FROM store_cosmetic_runtime_packages
         WHERE cosmetic_id = 'cosmetic_pg_repair' AND package_version = 'v1'`,
      );
      assert.equal(packageRow?.package_json, '{"kept":true}');
      assert.equal(packageRow?.package_sha256, 'pg-package-hash');
      const r2Row = await db.queryOne<{storage_key: string; sha256: string}>(
        `SELECT storage_key, sha256 FROM cosmetic_r2_objects WHERE id = 'r2_pg_repair'`,
      );
      assert.equal(r2Row?.storage_key, 'cosmetics/pg-repair/model.bbmodel');
      assert.equal(r2Row?.sha256, 'pg-r2-hash');
      const stateRow = await db.queryOne<{version: number; updated_at: string}>(
        `SELECT version, updated_at FROM cosmetic_catalog_state WHERE state_key = 'cosmetics'`,
      );
      assert.equal(Number(stateRow?.version), 17);
      assert.equal(stateRow?.updated_at, 'pg-existing-state');
      assert.deepEqual(await runMigrations(db), []);
    });

    await t.test('F. One item cannot go to two people at the same time', async () => {
      let copies = 0;
      for (let i = 0; i < DEADLOCK_ROUNDS; i++) {
        const owner = await addPlayer(db);
        const traders = [await addPlayer(db, {shards: 10}), await addPlayer(db, {shards: 10})];
        const item = `cape_race_${i}`;
        await giveCosmetic(db, owner.uuid, item);
        const trades: {tradeId: string; trader: TestPlayer}[] = [];
        for (const trader of traders) {
          const trade = await createTradeOffer(db, owner.uuid, {
            recipientUuid: trader.uuid,
            offeredCosmeticIds: [item],
            requestedCosmeticIds: [],
            offeredShards: 0,
            requestedShards: 1,
          });
          assert.ok(trade.ok, JSON.stringify(trade));
          trades.push({tradeId: trade.trade.id, trader});
        }
        await Promise.allSettled(
          trades.map(({tradeId, trader}) =>
            acceptTradeOffer(db, trader.uuid, trader.userId, tradeId),
          ),
        );
        copies += await countRows(
          db,
          `SELECT COUNT(*) AS cnt FROM minecraft_owned_cosmetics WHERE cosmetic_id = $1 AND status = 'active'`,
          [item],
        );
      }
      assert.equal(copies, DEADLOCK_ROUNDS);
    });

    await t.test('F2. One item cannot be sold and traded away at the same time', async () => {
      let copies = 0;
      for (let i = 0; i < DEADLOCK_ROUNDS; i++) {
        const seller = await addPlayer(db);
        const buyer = await addPlayer(db, {shards: 1000});
        const trader = await addPlayer(db, {shards: 10});
        const item = `cape_sale_race_${i}`;
        await giveCosmetic(db, seller.uuid, item);
        const trade = await createTradeOffer(db, seller.uuid, {
          recipientUuid: trader.uuid,
          offeredCosmeticIds: [item],
          requestedCosmeticIds: [],
          offeredShards: 0,
          requestedShards: 1,
        });
        assert.ok(trade.ok, JSON.stringify(trade));
        const listing = await createMarketListing(db, seller.uuid, {cosmeticId: item, priceShards: 100});
        assert.ok(listing.ok, JSON.stringify(listing));
        await Promise.allSettled([
          buyMarketListing(db, buyer.uuid, buyer.userId, listing.listing.id),
          acceptTradeOffer(db, trader.uuid, trader.userId, trade.trade.id),
        ]);
        copies += await countRows(
          db,
          `SELECT COUNT(*) AS cnt FROM minecraft_owned_cosmetics WHERE cosmetic_id = $1 AND status = 'active'`,
          [item],
        );
      }
      assert.equal(copies, DEADLOCK_ROUNDS);
    });

    await t.test('F3. An item taken back during a trade does not reach the other player', async () => {
      const owner = await addPlayer(db);
      const trader = await addPlayer(db, {shards: 10});
      await giveCosmetic(db, owner.uuid, 'cape_refunded');
      const trade = await createTradeOffer(db, owner.uuid, {
        recipientUuid: trader.uuid,
        offeredCosmeticIds: ['cape_refunded'],
        requestedCosmeticIds: [],
        offeredShards: 0,
        requestedShards: 1,
      });
      assert.ok(trade.ok, JSON.stringify(trade));
      let accepting: ReturnType<typeof acceptTradeOffer> | null = null;
      await db.transaction(async (tx) => {
        await tx.execute(
          `UPDATE minecraft_owned_cosmetics SET status = 'revoked' WHERE minecraft_uuid = $1`,
          [owner.uuid],
        );
        accepting = acceptTradeOffer(db, trader.uuid, trader.userId, trade.trade.id);
        await new Promise((resolve) => setTimeout(resolve, 500));
      });
      const result = await accepting!;
      assert.equal(result.ok, false);
      assert.equal(await balanceOf(db, trader.uuid), 10);
      assert.equal(
        await countRows(
          db,
          `SELECT COUNT(*) AS cnt FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND status = 'active'`,
          [trader.uuid],
        ),
        0,
      );
    });

    await t.test('I. Two refund events for one payment take the Shards back once', async () => {
      const config = buildConfig();
      let wrong = 0;
      for (let i = 0; i < ROUNDS; i++) {
        const player = await addPlayer(db, {shards: 5000});
        await insertTebexPayment(db, player, {id: `pay_i_${i}`, txId: `tbx-i-${i}`, shards: 1200});
        await Promise.allSettled(
          ['a', 'b'].map((s) =>
            processTebexWebhook(
              db,
              config,
              signedWebhook(config, {
                id: `wh_i_${i}_${s}`,
                type: 'payment.refunded',
                subject: {transaction_id: `tbx-i-${i}`},
              }),
            ),
          ),
        );
        if ((await balanceOf(db, player.uuid)) !== 3800) wrong += 1;
      }
      assert.equal(wrong, 0);
    });

    await t.test('D2. Completing a manual payment twice at once credits it once', async () => {
      let wrong = 0;
      for (let i = 0; i < ROUNDS; i++) {
        const staff = await addPlayer(db, {role: 'admin'});
        const player = await addPlayer(db);
        const pay = await createPaymentRecordByStaff(db, {
          actorUserId: staff.userId,
          actorRole: 'admin',
          playerIdentifier: player.handle,
          bundleId: 'custom',
          bundleName: 'Custom',
          shardsAmount: 1000,
          amountCents: 0,
          currency: 'USD',
          provider: 'manual_grant',
          status: 'pending',
        });
        assert.ok(pay.ok, JSON.stringify(pay));
        await Promise.allSettled(
          [1, 2].map(() =>
            updatePaymentStatusByStaff(db, {
              actorUserId: staff.userId,
              actorRole: 'admin',
              paymentId: pay.payment.id,
              status: 'completed',
            }),
          ),
        );
        if ((await balanceOf(db, player.uuid)) !== 1000) wrong += 1;
      }
      assert.equal(wrong, 0);
    });

    await t.test('K2. The first daily and milestone rewards are paid once', async () => {
      let wrong = 0;
      for (let i = 0; i < ROUNDS; i++) {
        const player = await addPlayer(db);
        await giveStreak(db, player, 7);
        const account = (await getAccountViewByUserId(db, player.userId))!;
        const daily = await Promise.allSettled([1, 2, 3].map(() => claimDailyStreakReward(db, account)));
        const paid = daily.filter((r) => r.status === 'fulfilled' && r.value.ok).length;
        const other = await addPlayer(db);
        await giveStreak(db, other, 7);
        const otherAccount = (await getAccountViewByUserId(db, other.userId))!;
        const milestones = await Promise.allSettled(
          [1, 2, 3].map(() => claimStreakMilestoneReward(db, otherAccount, 7)),
        );
        const paidMilestones = milestones.filter((r) => r.status === 'fulfilled' && r.value.ok).length;
        if (paid !== 1 || paidMilestones !== 1) wrong += 1;
      }
      assert.equal(wrong, 0);
    });

    await t.test('L. A password reset link works once', async () => {
      let wrong = 0;
      for (let i = 0; i < 8; i++) {
        const email = `reset${i}@example.com`;
        assert.ok((await registerWithEmail(db, {email, password: PASSWORD})).ok);
        const issued = await createPasswordResetRequest(db, email);
        assert.ok(issued.found);
        const results = await Promise.all(
          ['FirstNewPassword!1', 'SecondNewPassword!2'].map((newPassword) =>
            resetPasswordWithToken(db, {token: issued.token, newPassword}),
          ),
        );
        if (results.filter((r) => r.ok).length !== 1) wrong += 1;
      }
      assert.equal(wrong, 0);
    });

    await t.test('J2. A swallowed SQL error does not end in a false success', async () => {
      await assert.rejects(() =>
        db.transaction(async (tx) => {
          await tx.execute(`SELECT 1 FROM table_that_does_not_exist`).catch(() => null);
          return 'delivered';
        }),
      );
    });
  } finally {
    await db.close();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  }
});
