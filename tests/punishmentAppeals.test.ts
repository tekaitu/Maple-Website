import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {createPunishment} from '../server/services/punishmentsRepo.ts';
import {ensureSupportSeeded} from '../server/services/supportSeed.ts';
import {
  buildPunishmentAppealSuggestedSubject,
  buildPunishmentAppealUrlPath,
  evaluatePunishmentAppealEligibility,
  isSupportBlacklistPunishment,
} from '../shared/punishmentAppeals.ts';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'appeal-test-session-secret-0123456789abcdef0123456789abcdef',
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
      from: 'Maple Support <support@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: false,
      provider: 'unconfigured',
      allowDevPreview: false,
    },
    staff: {
      emails: ['appealadmin@mapleclient.net'],
      adminPasscode: 'appeal-staff-secret-01',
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
      cronSecret: 'test-support-cron-secret-99999999',
    },
  };
}

class CookieJar {
  private cookies = new Map<string, string>();

  capture(res: Response): void {
    const rawHeaders =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];
    for (const header of rawHeaders) {
      const [pair] = header.split(';');
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      if (!val) this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  csrf(): string {
    return this.cookies.get('maple_csrf') ?? '';
  }
}

async function apiJson(
  baseUrl: string,
  jar: CookieJar,
  route: string,
  init: RequestInit = {},
): Promise<{status: number; data: Record<string, any>}> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const cookie = jar.header();
  if (cookie) headers.set('Cookie', cookie);
  const res = await fetch(`${baseUrl}${route}`, {...init, headers});
  jar.capture(res);
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return {status: res.status, data};
}

test('pure punishment appeal eligibility & URL helpers', () => {
  assert.equal(
    isSupportBlacklistPunishment({platform: 'support', punishmentType: 'blacklist'}),
    true,
  );
  assert.equal(
    isSupportBlacklistPunishment({platform: 'discord', punishmentType: 'temp_ban'}),
    false,
  );
  assert.equal(
    isSupportBlacklistPunishment({platform: 'account', punishmentType: 'block'}),
    false,
  );

  // Active Discord / Maple Account punishments are eligible
  assert.deepEqual(
    evaluatePunishmentAppealEligibility({
      platform: 'discord',
      punishmentType: 'temp_ban',
      status: 'active',
    }),
    {eligible: true, code: null, reason: null, existingTicketId: null, existingTicketCode: null},
  );
  assert.deepEqual(
    evaluatePunishmentAppealEligibility({
      platform: 'account',
      punishmentType: 'block',
      status: 'active',
    }),
    {eligible: true, code: null, reason: null, existingTicketId: null, existingTicketCode: null},
  );

  // Support Blacklist is never appealable (even if expired)
  const blActive = evaluatePunishmentAppealEligibility({
    platform: 'support',
    punishmentType: 'blacklist',
    status: 'active',
  });
  assert.equal(blActive.eligible, false);
  assert.equal(blActive.code, 'SUPPORT_BLACKLIST');

  const blExpired = evaluatePunishmentAppealEligibility({
    platform: 'support',
    punishmentType: 'blacklist',
    status: 'expired',
  });
  assert.equal(blExpired.eligible, false);
  assert.equal(blExpired.code, 'SUPPORT_BLACKLIST');

  // Non-active statuses are not eligible
  for (const status of ['expired', 'revoked', 'appealed']) {
    const res = evaluatePunishmentAppealEligibility({
      platform: 'discord',
      punishmentType: 'mute',
      status,
    });
    assert.equal(res.eligible, false);
    assert.equal(res.code, 'NOT_ACTIVE');
  }

  // Open duplicate appeal blocks another appeal and surfaces existing ticket code
  const dup = evaluatePunishmentAppealEligibility(
    {platform: 'discord', punishmentType: 'mute', status: 'active'},
    {id: 'TKT-123', ticketCode: '#12'},
  );
  assert.equal(dup.eligible, false);
  assert.equal(dup.code, 'DUPLICATE_APPEAL');
  assert.equal(dup.existingTicketId, 'TKT-123');
  assert.equal(dup.existingTicketCode, '#12');

  assert.equal(
    buildPunishmentAppealSuggestedSubject({
      platform: 'account',
      punishmentType: 'temp_block',
      punishmentCode: 'MPL-ABC123',
    }),
    'Appeal for Maple Account Temporary Block (MPL-ABC123)',
  );

  assert.equal(
    buildPunishmentAppealUrlPath('MPL-ABC123'),
    '/requests/new?category=punishment-appeals&punishment=MPL-ABC123',
  );
});

test('punishment history & appeal integration enforces ownership, blacklist, eligibility, and duplicates', async () => {
  const config = buildTestConfig();
  const db = createDatabase(config);
  await runMigrations(db);
  await ensureSupportSeeded(db);

  const {app} = await createMapleApp({config, db, skipFrontend: true});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Register user A, user B, and blacklisted user
    const jarA = new CookieJar();
    const jarB = new CookieJar();
    const jarBl = new CookieJar();

    const regA = await apiJson(baseUrl, jarA, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'appealusera',
        email: 'appealusera@example.com',
        password: 'Password!123',
      }),
    });
    assert.equal(regA.status, 201);
    const userAId = regA.data.account.id as string;

    const regB = await apiJson(baseUrl, jarB, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'appealuserb',
        email: 'appealuserb@example.com',
        password: 'Password!123',
      }),
    });
    assert.equal(regB.status, 201);

    const regBl = await apiJson(baseUrl, jarBl, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'blacklisteduser',
        email: 'blacklisteduser@example.com',
        password: 'Password!123',
      }),
    });
    assert.equal(regBl.status, 201);
    const userBlId = regBl.data.account.id as string;

    // 2. Seed punishments via repo
    const activeRes = await createPunishment(
      db,
      {userId: null, handle: 'ModMaple'},
      {
        targetUserId: userAId,
        targetEmail: 'appealusera@example.com',
        targetMinecraftUsername: 'SteveMaple',
        platform: 'discord',
        punishmentType: 'temp_ban',
        reasons: ['Harassment'],
        reasonText: 'Repeated toxic comments in #general',
        durationMinutes: 60 * 24 * 3,
      },
    );
    assert.equal(activeRes.ok, true);
    if (!activeRes.ok) throw new Error('Failed to create active punishment');
    const activePun = activeRes.punishment;

    const revokedRes = await createPunishment(
      db,
      {userId: null, handle: 'ModMaple'},
      {
        targetUserId: userAId,
        targetEmail: 'appealusera@example.com',
        platform: 'account',
        punishmentType: 'warning',
        reasons: ['Spam'],
        reasonText: 'Old resolved warning',
      },
    );
    assert.equal(revokedRes.ok, true);
    if (!revokedRes.ok) throw new Error('Failed to create warning punishment');
    const revokedPun = revokedRes.punishment;
    await db.execute(
      `UPDATE maple_punishments SET status = 'revoked', revoked_reason = 'Resolved early' WHERE id = $1`,
      [revokedPun.id],
    );

    const blExpiredRes = await createPunishment(
      db,
      {userId: null, handle: 'AdminMaple'},
      {
        targetUserId: userAId,
        targetEmail: 'appealusera@example.com',
        platform: 'support',
        punishmentType: 'blacklist',
        reasons: ['Support Abuse'],
        reasonText: 'Old expired support blacklist',
        durationMinutes: 60,
      },
    );
    assert.equal(blExpiredRes.ok, true);
    if (!blExpiredRes.ok) throw new Error('Failed to create expired support blacklist');
    const blExpiredPun = blExpiredRes.punishment;
    await db.execute(
      `UPDATE maple_punishments SET expires_at = $1, status = 'expired' WHERE id = $2`,
      ['2020-01-01T00:00:00.000Z', blExpiredPun.id],
    );

    const blActiveRes = await createPunishment(
      db,
      {userId: null, handle: 'AdminMaple'},
      {
        targetUserId: userBlId,
        targetEmail: 'blacklisteduser@example.com',
        platform: 'support',
        punishmentType: 'blacklist',
        reasons: ['Support Abuse'],
        reasonText: 'Active support blacklist',
        durationMinutes: 60 * 24,
      },
    );
    assert.equal(blActiveRes.ok, true);
    if (!blActiveRes.ok) throw new Error('Failed to create active support blacklist');
    const blActivePun = blActiveRes.punishment;
    // Isolate blacklisted user's IP so other localhost test users aren't matched by shared 127.0.0.1 IP
    await db.execute(
      `UPDATE maple_punishments SET target_ip = '203.0.113.99' WHERE id = $1`,
      [blActivePun.id],
    );

    // 3. Support config includes seeded punishment-appeals category with Discord & Maple Account subcategories only
    const cfgRes = await apiJson(baseUrl, jarA, '/api/v1/support/config');
    assert.equal(cfgRes.status, 200);
    const appealsCat = (cfgRes.data.categories as any[]).find(
      (c) => c.slug === 'punishment-appeals',
    );
    assert.ok(appealsCat, 'punishment-appeals category must be seeded');
    const appealSubs = (cfgRes.data.subcategories as any[]).filter(
      (s) => s.categoryId === appealsCat.id,
    );
    assert.ok(appealSubs.some((s) => s.id === 'sub_appeal_discord'));
    assert.ok(appealSubs.some((s) => s.id === 'sub_appeal_account'));
    assert.ok(!appealSubs.some((s) => /blacklist/i.test(s.name)));

    // 4. GET /api/v1/account/punishments returns appealEligibility flags
    const listA = await apiJson(baseUrl, jarA, '/api/v1/account/punishments');
    assert.equal(listA.status, 200);
    const byId = new Map<string, any>(
      (listA.data.punishments as any[]).map((p) => [p.id, p]),
    );
    assert.equal(byId.get(activePun.id)?.appealEligibility?.eligible, true);
    assert.equal(byId.get(revokedPun.id)?.appealEligibility?.eligible, false);
    assert.equal(byId.get(revokedPun.id)?.appealEligibility?.code, 'NOT_ACTIVE');
    assert.equal(byId.get(blExpiredPun.id)?.appealEligibility?.eligible, false);
    assert.equal(byId.get(blExpiredPun.id)?.appealEligibility?.code, 'SUPPORT_BLACKLIST');

    // 5. Appeal context endpoint checks
    const ctxOk = await apiJson(
      baseUrl,
      jarA,
      `/api/v1/account/punishments/${encodeURIComponent(activePun.punishmentCode)}/appeal-context`,
    );
    assert.equal(ctxOk.status, 200);
    assert.equal(ctxOk.data.recommendedCategorySlug, 'punishment-appeals');
    assert.equal(ctxOk.data.recommendedSubcategoryId, 'sub_appeal_discord');
    assert.equal(ctxOk.data.punishment.punishmentCode, activePun.punishmentCode);
    assert.equal(ctxOk.data.punishment.issuedByHandle, 'ModMaple');
    assert.equal(ctxOk.data.punishment.targetMinecraftUsername, 'SteveMaple');
    assert.ok(!('targetIp' in ctxOk.data.punishment));
    assert.ok(!('targetEmail' in ctxOk.data.punishment));

    // User B cannot inspect or appeal User A's punishment (404)
    const ctxForeign = await apiJson(
      baseUrl,
      jarB,
      `/api/v1/account/punishments/${encodeURIComponent(activePun.punishmentCode)}/appeal-context`,
    );
    assert.equal(ctxForeign.status, 404);

    // Revoked punishment rejected (400)
    const ctxRevoked = await apiJson(
      baseUrl,
      jarA,
      `/api/v1/account/punishments/${encodeURIComponent(revokedPun.punishmentCode)}/appeal-context`,
    );
    assert.equal(ctxRevoked.status, 400);
    assert.equal(ctxRevoked.data.code, 'PUNISHMENT_NOT_ELIGIBLE');

    // Support Blacklist rejected (403 SUPPORT_BLACKLIST_NOT_APPEALABLE)
    const ctxBlExpired = await apiJson(
      baseUrl,
      jarA,
      `/api/v1/account/punishments/${encodeURIComponent(blExpiredPun.punishmentCode)}/appeal-context`,
    );
    assert.equal(ctxBlExpired.status, 403);
    assert.equal(ctxBlExpired.data.code, 'SUPPORT_BLACKLIST_NOT_APPEALABLE');

    const ctxBlActive = await apiJson(
      baseUrl,
      jarBl,
      `/api/v1/account/punishments/${encodeURIComponent(blActivePun.punishmentCode)}/appeal-context`,
    );
    assert.equal(ctxBlActive.status, 403);
    assert.equal(ctxBlActive.data.code, 'SUPPORT_BLACKLIST_NOT_APPEALABLE');

    // 6. Direct API bypass attempts on POST /api/v1/support/requests
    // 6a. User B tries to appeal User A's punishment -> 404
    const createForeign = await apiJson(baseUrl, jarB, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        category: 'punishment-appeals',
        subcategoryId: 'sub_appeal_discord',
        subject: 'Trying to appeal someone else',
        description: 'This should be blocked because I do not own the punishment.',
        appealPunishmentId: activePun.id,
      }),
    });
    assert.equal(createForeign.status, 404);

    // 6b. User A tries to appeal expired Support Blacklist directly -> 403 SUPPORT_BLACKLIST_NOT_APPEALABLE
    const createBlExpired = await apiJson(baseUrl, jarA, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        category: 'punishment-appeals',
        subcategoryId: 'sub_appeal_discord',
        subject: 'Trying to appeal blacklist',
        description: 'Direct API attempt to appeal a support blacklist record.',
        appealPunishmentId: blExpiredPun.id,
      }),
    });
    assert.equal(createBlExpired.status, 403);
    assert.equal(createBlExpired.data.code, 'SUPPORT_BLACKLIST_NOT_APPEALABLE');

    // 6c. Actively blacklisted user blocked at Support gate -> 403 SUPPORT_BLACKLISTED
    const createBlActive = await apiJson(baseUrl, jarBl, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        category: 'punishment-appeals',
        subcategoryId: 'sub_appeal_discord',
        subject: 'Blacklisted user request',
        description: 'Trying to submit a request while actively blacklisted.',
        appealPunishmentId: blActivePun.id,
      }),
    });
    assert.equal(createBlActive.status, 403);
    assert.equal(createBlActive.data.code, 'SUPPORT_BLACKLISTED');

    // 6d. User A creates a valid appeal (spoofed fields ignored by server)
    const createAppeal = await apiJson(baseUrl, jarA, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        category: 'punishment-appeals',
        subcategoryId: 'sub_appeal_discord',
        subject: ctxOk.data.suggestedSubject,
        description: 'I apologize for the misunderstanding and ask for a review.',
        appealPunishmentId: activePun.id,
        appealPunishment: {reasonText: 'SPOOFED REASON', status: 'revoked'},
      }),
    });
    assert.equal(createAppeal.status, 201);
    const createdTicket = createAppeal.data.ticket;
    assert.equal(createdTicket.appealPunishmentId, activePun.id);
    assert.equal(createdTicket.appealPunishmentCode, activePun.punishmentCode);
    assert.equal(createdTicket.appealPunishment.reasonText, 'Repeated toxic comments in #general');
    assert.equal(createdTicket.appealPunishment.status, 'active');
    assert.equal(createdTicket.customerMinecraftUsername, 'SteveMaple');

    // 6e. Duplicate open appeal is rejected with 409 and returns existing ticket code
    const createDup = await apiJson(baseUrl, jarA, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        category: 'punishment-appeals',
        subcategoryId: 'sub_appeal_discord',
        subject: 'Duplicate appeal attempt',
        description: 'Attempting to open a second concurrent appeal for the same punishment.',
        appealPunishmentId: activePun.id,
      }),
    });
    assert.equal(createDup.status, 409);
    assert.equal(createDup.data.code, 'DUPLICATE_APPEAL');
    assert.equal(createDup.data.existingTicketCode, createdTicket.ticketCode);

    // 6f. Profile punishment list now flags DUPLICATE_APPEAL with existing ticket code
    const listAAfter = await apiJson(baseUrl, jarA, '/api/v1/account/punishments');
    const activeAfter = (listAAfter.data.punishments as any[]).find(
      (p) => p.id === activePun.id,
    );
    assert.equal(activeAfter.appealEligibility.eligible, false);
    assert.equal(activeAfter.appealEligibility.code, 'DUPLICATE_APPEAL');
    assert.equal(activeAfter.appealEligibility.existingTicketCode, createdTicket.ticketCode);

    // 6g. Normal non-appeal ticket creation remains unaffected
    const generalCat = (cfgRes.data.categories as any[]).find(
      (c) => c.slug !== 'punishment-appeals',
    );
    assert.ok(generalCat);
    const normalRes = await apiJson(baseUrl, jarB, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        category: generalCat.slug,
        subject: 'Regular support question',
        description: 'This is a normal non-appeal request and should work as usual.',
      }),
    });
    assert.equal(normalRes.status, 201);
    assert.equal(normalRes.data.ticket.appealPunishmentId, null);
    assert.equal(normalRes.data.ticket.appealPunishment, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
