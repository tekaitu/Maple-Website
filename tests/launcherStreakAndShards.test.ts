import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {getAccountViewByUserId} from '../server/services/accountRepo.ts';
import {
  claimDailyStreakReward,
  getDashboardOverview,
  recordLauncherStreakOpen,
} from '../server/services/dashboardOverviewRepo.ts';
import {
  SHARDS_CLAIM_COOLDOWN_MS,
  computeDailyRewardShards,
  computeNextLauncherStreak,
  evaluateLauncherStreakState,
  evaluateShardsClaimState,
  formatCooldownRemaining,
} from '../shared/streakRules.ts';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    isVercel: false,
    vercelEnv: null,
    databaseRequired: false,
    appUrl: 'https://mapleclient.net',
    sessionSecret: 'maple-streak-shards-session-secret-0123456789abcdef0123456789abcdef',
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
      smtpPort: 587,
      smtpSecure: false,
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
    support: {
      cronSecret: 'test-support-cron-secret',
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
      if (!val || header.toLowerCase().includes('max-age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }
  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function apiFetch(baseUrl: string, jar: CookieJar | null, routePath: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) headers.set('Cookie', cookieHeader);
    headers.set('X-Requested-With', 'maple-web');
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${routePath}`, {...init, headers, redirect: 'manual'});
  jar?.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // non-json response
  }
  return {status: res.status, ok: res.ok, json, text};
}

function createMockMinecraftFetch(
  identities: Record<string, {uuid: string; name: string}>,
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const authHeader = new Headers(init?.headers).get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const match = identities[token];
    if (!match) {
      return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
    }
    if (url.includes('/entitlements/mcstore')) {
      return new Response(
        JSON.stringify({items: [{name: 'product_minecraft'}, {name: 'game_minecraft'}]}),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (url.includes('/minecraft/profile')) {
      return new Response(
        JSON.stringify({
          id: match.uuid,
          name: match.name,
          skins: [{state: 'ACTIVE', url: `https://textures.minecraft.net/skin/${match.uuid}`, variant: 'CLASSIC'}],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    return new Response(JSON.stringify({error: 'Not found'}), {status: 404});
  }) as typeof fetch;
}

test('Pure streak and 24-hour rolling cooldown rules', () => {
  // Never claimed -> ready immediately
  const initialClaim = evaluateShardsClaimState(null, Date.parse('2026-12-26T23:55:00.000Z'));
  assert.equal(initialClaim.canClaim, true);
  assert.equal(initialClaim.nextClaimAtIso, null);
  assert.equal(initialClaim.cooldownRemainingMs, 0);

  // Claimed at 23:50 UTC -> STILL blocked at 00:05 UTC next day (15 min later, crossed UTC midnight!)
  const claimedAt = '2026-12-26T23:50:00.000Z';
  const afterMidnight = evaluateShardsClaimState(claimedAt, Date.parse('2026-12-27T00:05:00.000Z'));
  assert.equal(afterMidnight.canClaim, false);
  assert.equal(afterMidnight.nextClaimAtIso, '2026-12-27T23:50:00.000Z');
  assert.equal(afterMidnight.cooldownRemainingMs, SHARDS_CLAIM_COOLDOWN_MS - 15 * 60 * 1000);

  // Blocked 1ms before 24h
  const justBefore24h = evaluateShardsClaimState(claimedAt, Date.parse('2026-12-27T23:49:59.999Z'));
  assert.equal(justBefore24h.canClaim, false);

  // Unlocked at exact 24h mark
  const atExact24h = evaluateShardsClaimState(claimedAt, Date.parse('2026-12-27T23:50:00.000Z'));
  assert.equal(atExact24h.canClaim, true);
  assert.equal(atExact24h.cooldownRemainingMs, 0);

  // Launcher streak progression
  const day1Date = new Date('2026-12-26T10:00:00.000Z');
  const day1 = computeNextLauncherStreak({prevStreak: 0, longestStreak: 0, lastLauncherOpenDate: null}, day1Date);
  assert.deepEqual(day1, {
    incremented: true,
    currentStreak: 1,
    longestStreak: 1,
    lastLauncherOpenDate: '2026-12-26',
  });

  // Same-day repeat is idempotent
  const sameDay = computeNextLauncherStreak(
    {prevStreak: day1.currentStreak, longestStreak: day1.longestStreak, lastLauncherOpenDate: day1.lastLauncherOpenDate},
    new Date('2026-12-26T22:00:00.000Z'),
  );
  assert.equal(sameDay.incremented, false);
  assert.equal(sameDay.currentStreak, 1);

  // Consecutive day increments
  const day2 = computeNextLauncherStreak(
    {prevStreak: sameDay.currentStreak, longestStreak: sameDay.longestStreak, lastLauncherOpenDate: sameDay.lastLauncherOpenDate},
    new Date('2026-12-27T08:00:00.000Z'),
  );
  assert.equal(day2.incremented, true);
  assert.equal(day2.currentStreak, 2);
  assert.equal(day2.longestStreak, 2);

  // Skipping a day resets current streak to 1 while preserving longestStreak
  const afterGap = computeNextLauncherStreak(
    {prevStreak: 5, longestStreak: 5, lastLauncherOpenDate: '2026-12-25'},
    new Date('2026-12-27T08:00:00.000Z'),
  );
  assert.equal(afterGap.incremented, true);
  assert.equal(afterGap.currentStreak, 1);
  assert.equal(afterGap.longestStreak, 5);

  // Website-only legacy streak with no launcher open date evaluates to 0 effective streak
  const legacyWebOnly = evaluateLauncherStreakState(
    {currentStreak: 10, longestStreak: 10, lastLauncherOpenDate: null},
    new Date('2026-12-26T12:00:00.000Z'),
  );
  assert.equal(legacyWebOnly.effectiveStreak, 0);
  assert.equal(legacyWebOnly.openedToday, false);
  assert.equal(legacyWebOnly.longestStreak, 10);

  // Reward scaling & cooldown formatting
  assert.equal(computeDailyRewardShards(0), 25);
  assert.equal(computeDailyRewardShards(1), 25);
  assert.equal(computeDailyRewardShards(2), 30);
  assert.equal(computeDailyRewardShards(20), 75);
  assert.equal(formatCooldownRemaining(0), 'now');
  assert.equal(formatCooldownRemaining(30_000), '<1m');
  assert.equal(formatCooldownRemaining(12 * 60_000), '12m');
  assert.equal(formatCooldownRemaining(2 * 3_600_000), '2h');
  assert.equal(formatCooldownRemaining(23 * 3_600_000 + 42 * 60_000), '23h 42m');
});

test('24h rolling Shards claim cooldown and launcher-only streak end-to-end', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  await runMigrations(db);

  const mcUuid = '11112222333344445555666677778888';
  const mockFetch = createMockMinecraftFetch({
    'mc-tok-streak': {uuid: mcUuid, name: 'MapleTester'},
  });

  const {app} = await createMapleApp({
    config: cfg,
    db,
    skipFrontend: true,
    minecraftFetch: mockFetch,
  });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Register user on website & link verified Minecraft identity
    const jar = new CookieJar();
    const reg = await apiFetch(baseUrl, jar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'MapleTester',
        email: 'tester@mapleclient.net',
        password: 'StrongPassword!42',
      }),
    });
    assert.equal(reg.status, 201, reg.text);
    const userId = (reg.json.account as {id: string}).id;

    const nowIso = new Date().toISOString();
    await db.execute(
      `INSERT INTO minecraft_entitlements (minecraft_uuid, current_username, created_at, updated_at)
       VALUES ($1, 'MapleTester', $2, $2)`,
      [mcUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (
         id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, ownership_verified, verified_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'MapleTester', 'https://textures.minecraft.net/skin/test', 1, $5, $5)`,
      [`lmi_${crypto.randomUUID().slice(0, 8)}`, userId, `ms_${mcUuid}`, mcUuid, nowIso],
    );

    // 2. Loading website dashboard overview does NOT start a streak
    const ov1 = await apiFetch(baseUrl, jar, '/api/v1/dashboard/overview');
    assert.equal(ov1.status, 200, ov1.text);
    const s1 = (ov1.json.overview as {streak: Record<string, unknown>}).streak;
    assert.equal(s1.currentStreak, 0);
    assert.equal(s1.canClaimToday, true);
    assert.equal(s1.launcherOpenedToday, false);
    assert.equal(s1.streakSource, 'launcher');
    assert.equal(s1.todayRewardShards, 25);

    // 3. Website cookie heartbeat pretending clientSurface='launcher' MUST NOT count as launcher streak
    const spoofedHb = await apiFetch(baseUrl, jar, '/api/v1/client/social/presence/heartbeat', {
      method: 'POST',
      body: JSON.stringify({status: 'online', clientSurface: 'launcher'}),
    });
    assert.equal(spoofedHb.status, 200, spoofedHb.text);
    const ovAfterSpoof = await apiFetch(baseUrl, jar, '/api/v1/dashboard/overview');
    const sSpoof = (ovAfterSpoof.json.overview as {streak: Record<string, unknown>}).streak;
    assert.equal(sSpoof.currentStreak, 0, 'Web session must not spoof launcher streak');
    assert.equal(sSpoof.launcherOpenedToday, false);

    // 4. Claiming Shards on the website awards 25 Shards, starts 24h cooldown, and does NOT increment streak
    const claim1 = await apiFetch(baseUrl, jar, '/api/v1/dashboard/streak/claim', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(claim1.status, 200, claim1.text);
    assert.equal(claim1.json.awardedShards, 25);
    assert.equal(claim1.json.newStreak, 0);
    assert.equal(typeof claim1.json.nextClaimAtIso, 'string');
    const ovAfterClaim1 = claim1.json.overview as {streak: Record<string, unknown>};
    assert.equal(ovAfterClaim1.streak.currentStreak, 0);
    assert.equal(ovAfterClaim1.streak.canClaimToday, false);
    assert.equal(ovAfterClaim1.streak.launcherOpenedToday, false);

    // 5. Immediate duplicate claim returns 409 with nextClaimAtIso
    const claimDup = await apiFetch(baseUrl, jar, '/api/v1/dashboard/streak/claim', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(claimDup.status, 409, claimDup.text);
    assert.equal(typeof claimDup.json.nextClaimAtIso, 'string');
    assert.ok(Number(claimDup.json.cooldownRemainingMs) > 0);

    // 6. Test rolling 24h cooldown across UTC midnight using repo directly
    const accountView = await getAccountViewByUserId(db, userId);
    assert.ok(accountView);
    const lateNight = new Date('2026-12-20T23:50:00.000Z');
    await db.execute(
      `UPDATE maple_daily_streaks SET last_claim_date = '2026-12-20', last_claim_at = $1 WHERE user_id = $2`,
      [lateNight.toISOString(), userId],
    );
    const crossMidnightBlocked = await claimDailyStreakReward(
      db,
      accountView,
      new Date('2026-12-21T00:10:00.000Z'),
    );
    assert.equal(crossMidnightBlocked.ok, false);
    if (!crossMidnightBlocked.ok) {
      assert.equal(crossMidnightBlocked.status, 409);
      assert.equal(crossMidnightBlocked.nextClaimAtIso, '2026-12-21T23:50:00.000Z');
    }

    const after24hClaim = await claimDailyStreakReward(
      db,
      accountView,
      new Date('2026-12-21T23:50:00.000Z'),
    );
    assert.equal(after24hClaim.ok, true);
    if (after24hClaim.ok) {
      assert.equal(after24hClaim.newStreak, 0, 'Shards claim after 24h must still leave streak at 0');
      assert.equal(after24hClaim.awardedShards, 25);
    }

    // 7. Actual Launcher auth exchange DOES count the streak (Day 1)
    const exchange = await apiFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'mc-tok-streak', deviceLabel: 'Maple Desktop'}),
    });
    assert.equal(exchange.status, 200, exchange.text);
    const launcherToken = exchange.json.accessToken as string;
    assert.ok(launcherToken.startsWith('mpl_la_'));

    const ovAfterLauncher = await apiFetch(baseUrl, jar, '/api/v1/dashboard/overview');
    const sLauncher = (ovAfterLauncher.json.overview as {streak: Record<string, unknown>}).streak;
    assert.equal(sLauncher.currentStreak, 1);
    assert.equal(sLauncher.launcherOpenedToday, true);

    // 8. Additional launcher /me and heartbeat calls on the SAME UTC day stay idempotent (still 1)
    const meRes = await apiFetch(baseUrl, null, '/api/v1/launcher/me', {
      headers: {Authorization: `Bearer ${launcherToken}`},
    });
    assert.equal(meRes.status, 200, meRes.text);
    const hbRes = await apiFetch(baseUrl, null, '/api/v1/client/social/presence/heartbeat', {
      method: 'POST',
      headers: {Authorization: `Bearer ${launcherToken}`},
      body: JSON.stringify({status: 'online', clientSurface: 'launcher'}),
    });
    assert.equal(hbRes.status, 200, hbRes.text);

    const ovSameDay = await apiFetch(baseUrl, jar, '/api/v1/dashboard/overview');
    const sSameDay = (ovSameDay.json.overview as {streak: Record<string, unknown>}).streak;
    assert.equal(sSameDay.currentStreak, 1, 'Repeated launcher calls same day must not double-count');

    // 9. Mint a read-only mod token; mod requests on the next day MUST NOT count as launcher open
    const modMint = await apiFetch(baseUrl, null, '/api/v1/launcher/auth/mod-token', {
      method: 'POST',
      headers: {Authorization: `Bearer ${launcherToken}`},
      body: JSON.stringify({deviceLabel: 'Maple Fabric Mod'}),
    });
    assert.equal(modMint.status, 200, modMint.text);
    const modToken = modMint.json.accessToken as string;
    assert.ok(modToken.startsWith('mpl_md_'));

    // Backdate last_launcher_open_date to yesterday to simulate next day
    const yesterdayDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await db.execute(
      `UPDATE maple_daily_streaks SET last_launcher_open_date = $1, current_streak = 1 WHERE user_id = $2`,
      [yesterdayDate, userId],
    );

    const modMe = await apiFetch(baseUrl, null, '/api/v1/launcher/me', {
      headers: {Authorization: `Bearer ${modToken}`},
    });
    assert.equal(modMe.status, 200, modMe.text);
    const modHb = await apiFetch(baseUrl, null, '/api/v1/client/social/presence/heartbeat', {
      method: 'POST',
      headers: {Authorization: `Bearer ${modToken}`},
      body: JSON.stringify({status: 'online', clientSurface: 'launcher'}),
    });
    assert.equal(modHb.status, 200, modHb.text);

    const ovAfterMod = await apiFetch(baseUrl, jar, '/api/v1/dashboard/overview');
    const sAfterMod = (ovAfterMod.json.overview as {streak: Record<string, unknown>}).streak;
    assert.equal(sAfterMod.currentStreak, 1, 'Mod tokens must not increment launcher streak');
    assert.equal(sAfterMod.launcherOpenedToday, false);

    // 10. Real launcher open on next day increments streak from 1 -> 2, and claiming after 24h scales reward to 30
    const nextDayResult = await recordLauncherStreakOpen(db, {
      minecraftUuid: mcUuid,
      userId,
      now: new Date(),
    });
    assert.equal(nextDayResult?.incremented, true);
    assert.equal(nextDayResult?.currentStreak, 2);

    const ovDay2 = await getDashboardOverview(db, accountView);
    assert.equal(ovDay2.streak.currentStreak, 2);
    assert.equal(ovDay2.streak.todayRewardShards, 30);

    // 11. Pre-link launcher open merges smoothly when linked account checks overview
    const unlinkedUuid = 'aaaabbbbccccddddeeeeffff00001111';
    const preLinkOpen = await recordLauncherStreakOpen(db, {
      minecraftUuid: unlinkedUuid,
      userId: null,
      now: new Date(),
    });
    assert.equal(preLinkOpen?.currentStreak, 1);

    const reg2 = await apiFetch(baseUrl, new CookieJar(), '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'PreLinkUser',
        email: 'prelink@mapleclient.net',
        password: 'StrongPassword!42',
      }),
    });
    assert.equal(reg2.status, 201, reg2.text);
    const user2Id = (reg2.json.account as {id: string}).id;
    await db.execute(
      `INSERT INTO minecraft_entitlements (minecraft_uuid, current_username, created_at, updated_at)
       VALUES ($1, 'PreLinkUser', $2, $2)`,
      [unlinkedUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (
         id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, ownership_verified, verified_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'PreLinkUser', 'https://textures.minecraft.net/skin/test2', 1, $5, $5)`,
      [`lmi_${crypto.randomUUID().slice(0, 8)}`, user2Id, `ms_${unlinkedUuid}`, unlinkedUuid, nowIso],
    );
    const user2Account = await getAccountViewByUserId(db, user2Id);
    assert.ok(user2Account);
    const ovMerged = await getDashboardOverview(db, user2Account);
    assert.equal(ovMerged.streak.currentStreak, 1);
    assert.equal(ovMerged.streak.launcherOpenedToday, true);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
