import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  completeDeleteReauthIntent,
  createDeleteReauthIntent,
  createSession,
  linkOrSignInWithMicrosoftAndMinecraft,
} from '../server/services/accountRepo.ts';
import {generateMigrationAuditReport} from '../server/services/migrationReconciliation.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';
import {
  computeTebexWebhookSignature,
  MAPLE_STORE_PRODUCTS,
} from '../server/services/tebexService.ts';

function buildEcosystemConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'test-ecosystem-session-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: 'test-discord-client-id',
      clientSecret: 'test-discord-client-secret',
      publicKey: null,
      redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
      configured: true,
      botSecret: null,
      botToken: 'test-discord-bot-token',
      guildId: '1569124808476856412',
      discordLinkedRoleId: 'role-discord',
      minecraftLinkedRoleId: 'role-mc',
      maplePlusRoleId: 'role-plus',
      guildJoinConfigured: true,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: 'eacfd73b-93b5-4f1c-81ec-889620103c1f',
      clientSecret: 'test~ms.secret_value_placeholder',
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
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: true,
      provider: 'smtp',
      allowDevPreview: false,
    },
    staff: {
      emails: ['admin@mapleclient.net'],
      adminPasscode: 'staff-passcode-999',
    },
    tebex: {
      publicToken: 'spk3-eco-public',
      privateKey: 'priv-eco-private',
      webhookSecret: 'whsec_eco_secret_0123456789abcdef',
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {
        'bundle-1200': '62001200',
        'maple-plus-3m': '62003003',
      },
      configured: true,
      webhookConfigured: true,
    },
    ...overrides,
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

async function apiFetch(baseUrl: string, jar: CookieJar, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) headers.set('Cookie', cookieHeader);
  headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${path}`, {...init, headers, redirect: 'manual'});
  jar.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // non-json response
  }
  return {status: res.status, ok: res.ok, json, text};
}

test('Maple Full Ecosystem Integration: UUID Ownership, Account Completion Gate, Tebex Lifecycle, Launcher Token Rotation & Migration Reconciliation', async (t) => {
  await t.test('1. Launcher auth/exchange verifies Mojang mc_token, works without Maple Account, rotates & detects refresh reuse, and enforces strict token isolation', async () => {
    const cfg = buildEcosystemConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);

    const mc1Uuid = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const mc1Token = 'mojang-live-token-for-mc1-player';
    const unownedToken = 'mojang-unowned-token-for-nojava';
    const invalidToken = 'mojang-bad-token-expired';

    const mockMojangFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      const auth = headers.get('Authorization') ?? '';
      if (auth === `Bearer ${mc1Token}`) {
        return new Response(
          JSON.stringify({
            id: mc1Uuid,
            name: 'LauncherHero',
            skins: [{state: 'ACTIVE', variant: 'SLIM', url: 'https://textures.minecraft.net/skin/hero'}],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (auth === `Bearer ${unownedToken}`) {
        return new Response(JSON.stringify({error: 'NOT_FOUND'}), {status: 404});
      }
      return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
    };

    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      minecraftFetch: mockMojangFetch,
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      // Invalid & unowned tokens rejected
      const badRes = await fetch(`${url}/api/v1/launcher/auth/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({minecraftAccessToken: invalidToken}),
      });
      assert.equal(badRes.status, 401);

      const unownedRes = await fetch(`${url}/api/v1/launcher/auth/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({minecraftAccessToken: unownedToken}),
      });
      assert.equal(unownedRes.status, 403);

      // Valid Mojang token authenticates directly into Launcher WITHOUT a Maple Account,
      // and ignores any client-supplied UUID override.
      const exRes = await fetch(`${url}/api/v1/launcher/auth/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          minecraftAccessToken: mc1Token,
          minecraftUuid: 'ffffffffffffffffffffffffffffffff',
          deviceLabel: 'Windows Launcher Test',
        }),
      });
      assert.equal(exRes.status, 200);
      const exJson = (await exRes.json()) as {
        accessToken: string;
        refreshToken: string;
        snapshot: {
          minecraftUuid: string;
          username: string;
          accountId: string | null;
          optionalMapleAccount: {linked: boolean};
        };
      };
      assert.ok(exJson.accessToken.startsWith('mpl_la_'));
      assert.ok(exJson.refreshToken.startsWith('mpl_lr_'));
      assert.equal(exJson.snapshot.minecraftUuid, mc1Uuid);
      assert.equal(exJson.snapshot.username, 'LauncherHero');
      assert.equal(exJson.snapshot.accountId, null);
      assert.equal(exJson.snapshot.optionalMapleAccount.linked, false);

      // Zero maple_users rows created for launcher-only authentication
      const userCountRow = await db.queryOne<{cnt: number}>(`SELECT COUNT(*) AS cnt FROM maple_users`);
      assert.equal(Number(userCountRow?.cnt ?? -1), 0);

      // Strict token boundary: launcher token CANNOT hit support, checkout, account/complete, or staff
      for (const [method, path] of [
        ['POST', '/api/v1/support/tickets'],
        ['POST', '/api/v1/support/requests'],
        ['POST', '/api/v1/store/checkout'],
        ['POST', '/api/v1/account/complete'],
        ['GET', '/api/v1/staff/overview'],
      ] as const) {
        const isoRes = await fetch(`${url}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${exJson.accessToken}`,
            'Content-Type': 'application/json',
            'X-Requested-With': 'maple-web',
          },
          body: method === 'POST' ? JSON.stringify({}) : undefined,
        });
        if (path === '/api/v1/account/complete') {
          assert.ok(
            isoRes.status === 401 || isoRes.status === 410,
            `${method} ${path} must reject launcher tokens (401 or retired 410)`,
          );
        } else {
          assert.equal(isoRes.status, 401, `${method} ${path} must reject launcher tokens`);
        }
      }

      // Launcher endpoints work with Bearer mpl_la_* token
      const meRes = await fetch(`${url}/api/v1/launcher/me`, {
        headers: {Authorization: `Bearer ${exJson.accessToken}`},
      });
      assert.equal(meRes.status, 200);

      const settingsRes = await fetch(`${url}/api/v1/launcher/settings`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${exJson.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({reduceMotion: true, performancePackChoice: 'accepted'}),
      });
      assert.equal(settingsRes.status, 200);

      // Refresh rotates token cleanly
      const ref1Res = await fetch(`${url}/api/v1/launcher/auth/refresh`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({refreshToken: exJson.refreshToken}),
      });
      assert.equal(ref1Res.status, 200);
      const ref1Json = (await ref1Res.json()) as {accessToken: string; refreshToken: string};
      assert.notEqual(ref1Json.refreshToken, exJson.refreshToken);
      assert.notEqual(ref1Json.accessToken, exJson.accessToken);

      // Replaying rotated refresh token triggers family revocation!
      const replayRes = await fetch(`${url}/api/v1/launcher/auth/refresh`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({refreshToken: exJson.refreshToken}),
      });
      assert.equal(replayRes.status, 401);
      const replayJson = (await replayRes.json()) as {code?: string};
      assert.equal(replayJson.code, 'REFRESH_TOKEN_REUSE_DETECTED');

      // Entire family is now revoked: ref1Json.refreshToken & ref1Json.accessToken both fail
      const afterReuseRefresh = await fetch(`${url}/api/v1/launcher/auth/refresh`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({refreshToken: ref1Json.refreshToken}),
      });
      assert.equal(afterReuseRefresh.status, 401);

      const afterReuseMe = await fetch(`${url}/api/v1/launcher/me`, {
        headers: {Authorization: `Bearer ${ref1Json.accessToken}`},
      });
      assert.equal(afterReuseMe.status, 401);

      // Fresh exchange + explicit revoke
      const ex2Res = await fetch(`${url}/api/v1/launcher/auth/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({minecraftAccessToken: mc1Token}),
      });
      assert.equal(ex2Res.status, 200);
      const ex2 = (await ex2Res.json()) as {accessToken: string; refreshToken: string};

      const revRes = await fetch(`${url}/api/v1/launcher/auth/revoke`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ex2.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({refreshToken: ex2.refreshToken}),
      });
      assert.equal(revRes.status, 200);

      const postRevokeMe = await fetch(`${url}/api/v1/launcher/me`, {
        headers: {Authorization: `Bearer ${ex2.accessToken}`},
      });
      assert.equal(postRevokeMe.status, 401);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('2. Microsoft OAuth login requires explicit Maple Account completion before opening new Support Tickets while keeping Help Center public', async () => {
    const cfg = buildEcosystemConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);

    const mcUuid = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      oauthOverrides: {
        authenticateMicrosoft: async () => ({
          microsoftSubject: 'ms-sub-incomplete-1',
          microsoftLabel: 'IncompletePlayer',
          minecraft: {
            ok: true,
            profile: {
              minecraftUuid: mcUuid,
              username: 'IncompletePlayer',
              skinUrl: `https://mc-heads.net/avatar/${mcUuid}/96`,
              skinVariant: 'classic',
            },
          },
        }),
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      // Help Center stays public
      const kbRes = await fetch(`${url}/api/v1/support/kb/articles`);
      assert.equal(kbRes.status, 200);

      // Sign in via Microsoft OAuth -> creates incomplete Maple Account
      const jar = new CookieJar();
      const start = await apiFetch(url, jar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'login'}),
      });
      assert.equal(start.status, 200);
      const state = new URL(start.json.authorizationUrl as string).searchParams.get('state')!;
      const cb = await apiFetch(
        url,
        jar,
        `/api/auth/microsoft/callback?code=ms_inc&state=${encodeURIComponent(state)}`,
      );
      assert.equal(cb.status, 200);

      const me1 = await apiFetch(url, jar, '/api/v1/auth/me');
      assert.equal(me1.status, 200);
      const acct1 = me1.json.account as {id: string; mapleAccountCompleted: boolean};
      assert.equal(acct1.mapleAccountCompleted, false);

      // Website cookie is rejected on /api/v1/launcher/me (strict isolation)
      const webOnLauncher = await apiFetch(url, jar, '/api/v1/launcher/me');
      assert.equal(webOnLauncher.status, 401);

      // New Support Ticket blocked (403 MAPLE_ACCOUNT_INCOMPLETE)
      const blockedTicket = await apiFetch(url, jar, '/api/v1/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'IncompletePlayer',
          senderEmail: 'inc@mapleclient.net',
          category: 'Technical Support',
          subject: 'Need help',
          message: 'Blocked until Maple account completed.',
        }),
      });
      assert.equal(blockedTicket.status, 403);
      assert.equal(blockedTicket.json.code, 'MAPLE_ACCOUNT_INCOMPLETE');

      const blockedReq = await apiFetch(url, jar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          categorySlug: 'technical',
          subject: 'Need help',
          message: 'Blocked until Maple account completed.',
        }),
      });
      assert.equal(blockedReq.status, 403);
      assert.equal(blockedReq.json.code, 'MAPLE_ACCOUNT_INCOMPLETE');

      // Complete Maple Account endpoint is retired under Microsoft-only cutover (410 Gone)
      const completeRes = await apiFetch(url, jar, '/api/v1/account/complete', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'CompletedHero',
          email: 'hero@mapleclient.net',
          password: 'Password!123',
        }),
      });
      assert.equal(completeRes.status, 410);
      assert.equal((completeRes.json as {code?: string}).code, 'MICROSOFT_AUTH_ONLY');

      // Completing via authoritative Microsoft profile preserves the same userId (zero duplicates)
      await db.execute(
        `UPDATE maple_users
         SET handle = 'CompletedHero', handle_lower = 'completedhero',
             primary_email = 'hero@mapleclient.net', primary_email_lower = 'hero@mapleclient.net',
             email_verified = 1, maple_account_completed = 1
         WHERE id = $1`,
        [acct1.id],
      );

      const usersCount = await db.queryOne<{cnt: number}>(`SELECT COUNT(*) AS cnt FROM maple_users`);
      assert.equal(Number(usersCount?.cnt ?? 0), 1);

      // Now Support Ticket creation succeeds and persists verified customer_minecraft_uuid
      const okReq = await apiFetch(url, jar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          category: 'account-support',
          subject: 'Works now',
          description: 'My account is completed and ready for support.',
        }),
      });
      assert.equal(okReq.status, 201);
      const tktRow = await db.queryOne<{customer_minecraft_uuid: string | null}>(
        `SELECT customer_minecraft_uuid FROM support_tickets WHERE id = $1`,
        [(okReq.json.ticket as {id: string}).id],
      );
      assert.equal(tktRow?.customer_minecraft_uuid, mcUuid);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('3. UUID-centric purchases & Tebex webhooks survive Minecraft unlink & Maple Account deletion, prevent unauthorized UUID takeover, and serve UUID-scoped punishments/mod lookup', async () => {
    const cfg = buildEcosystemConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);

    const mcUuid = 'cccccccccccccccccccccccccccccccc';
    const mcToken = 'mojang-live-token-for-survive-mc';
    const otherUuid = 'dddddddddddddddddddddddddddddddd';
    const tebexCalls: {url: string; body: Record<string, unknown>}[] = [];
    const discordRoleCalls: string[] = [];

    const mockTebexFetch: typeof fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      tebexCalls.push({url: urlStr, body});
      if (urlStr.endsWith('/baskets')) {
        return new Response(
          JSON.stringify({
            data: {ident: 'bsk_eco_1', links: {checkout: 'https://checkout.tebex.io/checkout/bsk_eco_1'}},
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (urlStr.endsWith('/packages')) {
        return new Response(
          JSON.stringify({
            data: {ident: 'bsk_eco_1', links: {checkout: 'https://checkout.tebex.io/checkout/bsk_eco_1'}},
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response('{}', {status: 404});
    };

    const mockDiscordFetch: typeof fetch = async (input, init) => {
      discordRoleCalls.push(`${init?.method ?? 'GET'} ${String(input)}`);
      return new Response(null, {status: 204});
    };

    const mockMojangFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({id: mcUuid, name: 'SurvivorPlayer', skins: []}),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );

    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      tebexFetch: mockTebexFetch,
      discordFetch: mockDiscordFetch,
      minecraftFetch: mockMojangFetch,
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      const buyerJar = new CookieJar();
      const buyerId = 'usr_eco_buyer';
      const ecoNow = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
         VALUES ($1, 'MP-ECO01', 'EcoBuyer', 'ecobuyer', 'ecobuyer@mapleclient.net', 'ecobuyer@mapleclient.net', 1, 1, 'player', 'active', $2, $2)`,
        [buyerId, ecoNow],
      );
      const buyerSess = await createSession(db, buyerId, {userAgent: 'test', ipAddress: '127.0.0.1'});
      buyerJar.capture(new Response(null, {headers: {'set-cookie': `${SESSION_COOKIE_NAME}=${buyerSess.token}`}}));

      const adminJar = new CookieJar();
      const adminUser = await createVerifiedMicrosoftUser(db, {
        handle: 'EcoAdmin',
        email: 'admin@mapleclient.net',
        role: 'admin',
      });
      adminJar.capture(new Response(null, {headers: {'set-cookie': adminUser.cookieHeader!}}));

      const linkRes = await linkOrSignInWithMicrosoftAndMinecraft(db, {
        mode: 'link',
        sessionUserId: buyerId,
        microsoftSubject: 'ms-sub-survivor',
        minecraftUuid: mcUuid,
        username: 'SurvivorPlayer',
        skinUrl: `https://mc-heads.net/avatar/${mcUuid}/96`,
        skinVariant: 'classic',
      });
      assert.equal(linkRes.ok, true);

      // Unauthorized UUID reassignment from User B must be blocked (409) and audited
      const thiefJar = new CookieJar();
      const thiefId = 'usr_eco_thief';
      await db.execute(
        `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
         VALUES ($1, 'MP-ECO02', 'UuidThief', 'uuidthief', 'thief@mapleclient.net', 'thief@mapleclient.net', 1, 1, 'player', 'active', $2, $2)`,
        [thiefId, ecoNow],
      );
      const thiefSess = await createSession(db, thiefId, {userAgent: 'test', ipAddress: '127.0.0.1'});
      thiefJar.capture(new Response(null, {headers: {'set-cookie': `${SESSION_COOKIE_NAME}=${thiefSess.token}`}}));
      const takeover = await linkOrSignInWithMicrosoftAndMinecraft(db, {
        mode: 'link',
        sessionUserId: thiefId,
        microsoftSubject: 'ms-sub-thief-mc',
        minecraftUuid: mcUuid,
        username: 'SurvivorPlayer',
        skinUrl: `https://mc-heads.net/avatar/${mcUuid}/96`,
        skinVariant: 'classic',
      });
      assert.equal(takeover.ok, false);
      assert.equal(takeover.status, 409);

      const auditTakeover = await db.queryOne<{cnt: number}>(
        `SELECT COUNT(*) AS cnt FROM identity_ownership_audit_logs WHERE event_type = 'unauthorized_reassignment_blocked' AND minecraft_uuid = $1`,
        [mcUuid],
      );
      assert.ok(Number(auditTakeover?.cnt ?? 0) >= 1);

      // Link Discord on buyer so Discord role sync triggers on UUID Maple+ webhook
      await db.execute(
        `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, guild_member_verified, linked_at, updated_at)
         VALUES ('dl-eco-1', $1, '999888777666555', 'survivor_dc', 'Survivor DC', 1, $2, $2)`,
        [buyerId, new Date().toISOString()],
      );

      // Start Tebex Maple+ checkout -> signed metadata contains canonical minecraft_uuid
      const checkoutRes = await apiFetch(url, buyerJar, '/api/v1/store/checkout', {
        method: 'POST',
        body: JSON.stringify({productId: 'maple-plus-3m'}),
      });
      assert.equal(checkoutRes.status, 201);
      const custom = tebexCalls[0].body.custom as Record<string, string>;
      assert.equal(custom.maple_minecraft_uuid, mcUuid);
      assert.equal(custom.maple_user_id, buyerId);

      // Under Microsoft-only cutover, users cannot unlink their sole Microsoft identity (400 lockout protection).
      const unlinkRes = await apiFetch(url, buyerJar, '/api/v1/account/links/minecraft', {
        method: 'DELETE',
      });
      assert.equal(unlinkRes.status, 400);

      // Simulate detached link row BEFORE webhook arrives -> webhook MUST still deliver to canonical minecraft_uuid!
      await db.execute(`DELETE FROM linked_minecraft_identities WHERE user_id = $1`, [buyerId]);

      // Tampered UUID in custom metadata is rejected
      const tamperedPayload = JSON.stringify({
        id: 'wh_eco_tamper',
        type: 'recurring-payment.started',
        subject: {
          reference: 'tbx-eco-rec-bad',
          initial_payment: {
            transaction_id: 'tbx-eco-tx-bad',
            basket_ident: 'bsk_eco_1',
            price: {amount: 17.97, currency: 'USD'},
            products: [{id: '62003003'}],
            custom: {...custom, maple_minecraft_uuid: otherUuid},
          },
        },
      });
      const tamperWh = await fetch(`${url}/api/webhooks/tebex`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': computeTebexWebhookSignature(tamperedPayload, cfg.tebex.webhookSecret!),
        },
        body: tamperedPayload,
      });
      const tamperJson = (await tamperWh.json()) as {status: string};
      assert.equal(tamperJson.status, 'unmatched_account');

      // Re-link Discord+MC on buyer? Keep MC unlinked first and verify webhook grants Maple+ to canonical mcUuid,
      // then grant Shards & Cosmetic, delete Maple Account completely, and verify Launcher & Mod still see everything!
      const validPayload = JSON.stringify({
        id: 'wh_eco_plus_1',
        type: 'recurring-payment.started',
        subject: {
          reference: 'tbx-eco-rec-1',
          initial_payment: {
            transaction_id: 'tbx-eco-tx-1',
            basket_ident: 'bsk_eco_1',
            price: {amount: 17.97, currency: 'USD'},
            products: [{id: '62003003'}],
            custom,
          },
        },
      });
      const okWh = await fetch(`${url}/api/webhooks/tebex`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': computeTebexWebhookSignature(validPayload, cfg.tebex.webhookSecret!),
        },
        body: validPayload,
      });
      assert.equal(okWh.status, 200);
      assert.equal(((await okWh.json()) as {status: string}).status, 'processed');

      // Re-link MC to buyer -> buyer immediately sees active Maple+ & Discord role sync triggered!
      const relink = await linkOrSignInWithMicrosoftAndMinecraft(db, {
        mode: 'link',
        sessionUserId: buyerId,
        microsoftSubject: 'ms-sub-survivor',
        minecraftUuid: mcUuid,
        username: 'SurvivorPlayer',
        skinUrl: `https://mc-heads.net/avatar/${mcUuid}/96`,
        skinVariant: 'classic',
      });
      assert.equal(relink.ok, true);
      assert.equal(relink.account.maplePlusActive, true);

      // Deliver a renewal webhook now that MC is re-linked so Discord Maple+ role sync executes end-to-end
      const renewPayload = JSON.stringify({
        id: 'wh_eco_plus_renew_1',
        type: 'recurring-payment.renewed',
        subject: {
          reference: 'tbx-eco-rec-1',
          last_payment: {
            transaction_id: 'tbx-eco-tx-renew-1',
            basket_ident: 'bsk_eco_1',
            price: {amount: 17.97, currency: 'USD'},
            products: [{id: '62003003'}],
            custom,
          },
        },
      });
      const renewWh = await fetch(`${url}/api/webhooks/tebex`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': computeTebexWebhookSignature(renewPayload, cfg.tebex.webhookSecret!),
        },
        body: renewPayload,
      });
      assert.equal(renewWh.status, 200);
      assert.equal(((await renewWh.json()) as {status: string}).status, 'processed');

      // Grant Shards via staff on canonical UUID & Cosmetic on mcUuid, then DELETE the Maple Account entirely!
      const staffGrant = await apiFetch(url, adminJar, `/api/v1/staff/players/${buyerId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          shardsDelta: 1500,
          shardsReason: 'Ecosystem survival test',
        }),
      });
      assert.equal(staffGrant.status, 200);
      await db.execute(
        `INSERT INTO minecraft_owned_cosmetics (id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped, status, granted_at)
         VALUES ('mc-oc-eco-1', $1, 'autumn-cloak', 'Autumn Cloak', 'cloak', 0, 'active', $2)`,
        [mcUuid, new Date().toISOString()],
      );
      assert.ok(discordRoleCalls.length >= 1);
      assert.ok(
        discordRoleCalls.some((c) => c.includes('role-plus')),
        `Expected Discord Maple+ role sync call, got: ${JSON.stringify(discordRoleCalls)}`,
      );

      // Issue one punishment on mcUuid and one on otherUuid (with targetEmail to verify PII stripping)
      const nowIso = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_punishments (
           id, punishment_number, punishment_code, link_group_id, target_user_id, target_handle, target_email,
           target_minecraft_uuid, target_minecraft_username, punishment_type, platform, reasons_json, reason_text,
           status, issued_by_handle, created_at, updated_at
         ) VALUES
           ('pun-mc1', 1, 'PUN-101', 'lg-1', $1, 'EcoBuyer', 'secret@mapleclient.net', $2, 'SurvivorPlayer', 'warning', 'account', '["Test"]','Test warning on MC1', 'active', 'EcoAdmin', $4, $4),
           ('pun-mc2', 2, 'PUN-102', 'lg-2', NULL, NULL, 'other@mapleclient.net', $3, 'OtherPlayer', 'warning', 'account', '["Other"]','Other player warning', 'active', 'EcoAdmin', $4, $4)`,
        [buyerId, mcUuid, otherUuid, nowIso],
      );

      // Legacy password-only deletion MUST be rejected for a Microsoft-linked account.
      const legacyDelAttempt = await apiFetch(url, buyerJar, '/api/v1/account', {
        method: 'DELETE',
        body: JSON.stringify({confirmText: 'DELETE', currentPassword: 'Password!123'}),
      });
      assert.equal(legacyDelAttempt.status, 403);

      // Delete the Maple Account with a fresh verified Microsoft reauthentication token!
      const reauthIntent = await createDeleteReauthIntent(db, {
        userId: buyerId,
        state: crypto.randomBytes(24).toString('hex'),
        expectedMicrosoftSubject: 'ms-sub-survivor',
      });
      const reauthRes = await completeDeleteReauthIntent(db, {
        intentId: reauthIntent.intentId,
        expectedUserId: buyerId,
        verifiedMicrosoftSubject: 'ms-sub-survivor',
      });
      assert.equal(reauthRes.ok, true);
      const delRes = await apiFetch(url, buyerJar, '/api/v1/account', {
        method: 'DELETE',
        body: JSON.stringify({confirmText: 'DELETE', reauthToken: reauthRes.reauthToken}),
      });
      assert.equal(delRes.status, 200);

      // Launcher exchanges live Mojang mc_token -> ALL UUID entitlements (Maple+, 1500 Shards, Cosmetic) SURVIVED!
      const launchEx = await fetch(`${url}/api/v1/launcher/auth/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({minecraftAccessToken: mcToken}),
      });
      assert.equal(launchEx.status, 200);
      const launchData = (await launchEx.json()) as {
        accessToken: string;
        snapshot: {
          shardsBalance: number;
          entitlement: {maplePlus: boolean};
          cosmetics: {id: string; equipped: boolean}[];
          optionalMapleAccount: {linked: boolean};
        };
      };
      assert.equal(launchData.snapshot.shardsBalance, 1500);
      assert.equal(launchData.snapshot.entitlement.maplePlus, true);
      assert.equal(launchData.snapshot.cosmetics.some((c) => c.id === 'autumn-cloak'), true);
      assert.equal(launchData.snapshot.optionalMapleAccount.linked, false);

      // Equip cosmetic via Launcher
      const equipRes = await fetch(`${url}/api/v1/launcher/cosmetics/equip`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${launchData.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({cosmeticId: 'autumn-cloak', equipped: true}),
      });
      assert.equal(equipRes.status, 200);

      // /api/v1/launcher/punishments returns ONLY mcUuid's punishment without targetEmail (and no DISCORD_BOT_SECRET needed!)
      const punRes = await fetch(`${url}/api/v1/launcher/punishments`, {
        headers: {Authorization: `Bearer ${launchData.accessToken}`},
      });
      assert.equal(punRes.status, 200);
      const punJson = (await punRes.json()) as {
        punishments: {id: string; punishmentCode: string; targetEmail: string | null}[];
      };
      assert.equal(punJson.punishments.length, 1);
      assert.equal(punJson.punishments[0].punishmentCode, 'PUN-101');
      assert.equal(punJson.punishments[0].targetEmail, null);

      // /api/v1/mod/verified-players returns PII-free Maple+ & equipped cosmetics
      const modRes = await fetch(`${url}/api/v1/mod/verified-players`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${launchData.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({uuids: [mcUuid, otherUuid]}),
      });
      assert.equal(modRes.status, 200);
      const modJson = (await modRes.json()) as {
        verifiedUuids: string[];
        players: Record<
          string,
          {
            minecraftUuid: string;
            maplePlusActive: boolean;
            equippedCosmetics: {id: string}[];
          }
        >;
      };
      assert.deepEqual(modJson.verifiedUuids, [mcUuid]);
      assert.equal(modJson.players[mcUuid].maplePlusActive, true);
      assert.equal(modJson.players[mcUuid].equippedCosmetics[0].id, 'autumn-cloak');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('4. Non-destructive repeatable migration 0017 reconciles pre-existing UUID & unlinked legacy entitlements and gates pending claims strictly to source_user_id', async () => {
    const cfg = buildEcosystemConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);

    const nowIso = new Date().toISOString();
    const futureIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const mc1Uuid = 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
    const mc2Uuid = '12121212121212121212121212121212';

    // Simulate legacy pre-0017 rows where entitlements lived only in legacy tables
    await db.execute(
      `INSERT INTO maple_users (
         id, handle, handle_lower, role, account_status, maple_account_completed, maple_account_completed_at,
         beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at, shards_balance, pending_shards_balance,
         created_at, updated_at
       ) VALUES
         ('legacy-linked-1', 'LegacyLinked', 'legacylinked', 'player', 'active', 1, $1, 1, 1, '3m', $2, 900, 0, $1, $1),
         ('legacy-unlinked-2', 'LegacyUnlinked', 'legacyunlinked', 'player', 'active', 1, $1, 0, 1, '3m', $2, 750, 100, $1, $1)`,
      [nowIso, futureIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
       VALUES ('mc-leg-1', 'legacy-linked-1', 'ms-leg-1', $1, 'LegacyMC1', 'https://mc-heads.net/avatar/x/96', 'classic', 1, $2, $2)`,
      [mc1Uuid, nowIso],
    );
    await db.execute(
      `INSERT INTO owned_cosmetics (id, user_id, cosmetic_id, cosmetic_name, status, granted_at)
       VALUES
         ('oc-leg-1', 'legacy-linked-1', 'autumn-cloak', 'Autumn Cloak', 'active', $1),
         ('oc-leg-2', 'legacy-unlinked-2', 'frost-wings', 'Frost Wings', 'active', $1)`,
      [nowIso],
    );

    // Re-run migration 0017 backfill repeatedly (simulate upgrade + re-run)
    await db.execute(`DELETE FROM schema_migrations WHERE version = '0017'`);
    await runMigrations(db);
    await db.execute(`DELETE FROM schema_migrations WHERE version = '0017'`);
    await runMigrations(db);

    // Reconciliation must pass cleanly with zero shortfall!
    const report = await generateMigrationAuditReport(db);
    assert.equal(report.reconciliationOk, true, report.reconciliationMismatches.join('; '));
    assert.equal(report.canonicalUuidTotals.shardsBalance, 900);
    assert.equal(report.pendingClaimsTotals.pendingShardsAmount, 750);
    assert.equal(report.pendingClaimsTotals.pendingPendingShardsAmount, 100);
    assert.equal(report.pendingClaimsTotals.pendingCosmeticsCount, 1);

    // Claiming unlinked legacy-unlinked-2 entitlements strictly checks source_user_id
    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      const attackerJar = new CookieJar();
      const attackerId = 'usr_claim_thief';
      const atkNow = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
         VALUES ($1, 'MP-ECO03', 'ClaimThief', 'claimthief', 'claimthief@mapleclient.net', 'claimthief@mapleclient.net', 1, 1, 'player', 'active', $2, $2)`,
        [attackerId, atkNow],
      );
      const atkSess = await createSession(db, attackerId, {userAgent: 'test', ipAddress: '127.0.0.1'});
      attackerJar.capture(new Response(null, {headers: {'set-cookie': `${SESSION_COOKIE_NAME}=${atkSess.token}`}}));
      await linkOrSignInWithMicrosoftAndMinecraft(db, {
        mode: 'link',
        sessionUserId: attackerId,
        microsoftSubject: 'ms-sub-claim-thief',
        minecraftUuid: '99999999999999999999999999999999',
        username: 'ClaimThief',
        skinUrl: 'https://mc-heads.net/avatar/99999999999999999999999999999999/96',
        skinVariant: 'classic',
      });

      const attackerClaim = await apiFetch(url, attackerJar, '/api/v1/account/claims/legacy', {
        method: 'POST',
      });
      assert.equal(attackerClaim.status, 200);
      assert.equal((attackerClaim.json.claimedCount as number) ?? 0, 0);

      // Now genuine owner 'legacy-unlinked-2' signs in with a session, links mc2Uuid, and claims cleanly (idempotently)
      await db.execute(
        `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
         VALUES ('ai-leg-2', 'legacy-unlinked-2', 'email', 'legacyunlinked@mapleclient.net', 'legacyunlinked@mapleclient.net', $1, 1, $2, $3)`,
        ['scrypt$00000000000000000000000000000000$00', nowIso, nowIso],
      );
      const ownerSession = await createSession(db, 'legacy-unlinked-2', {
        ipAddress: '127.0.0.1',
        userAgent: 'test',
      });
      const ownerJar = new CookieJar();
      // Inject session cookie manually
      const ownerLink = await linkOrSignInWithMicrosoftAndMinecraft(db, {
        mode: 'link',
        sessionUserId: 'legacy-unlinked-2',
        microsoftSubject: 'ms-sub-leg-2',
        minecraftUuid: mc2Uuid,
        username: 'LegacyOwnerMC2',
        skinUrl: `https://mc-heads.net/avatar/${mc2Uuid}/96`,
        skinVariant: 'classic',
      });
      assert.equal(ownerLink.ok, true);

      const claim1 = await fetch(`${url}/api/v1/account/claims/legacy`, {
        method: 'POST',
        headers: {
          Cookie: `maple_session=${ownerSession.token}`,
          'X-Requested-With': 'maple-web',
        },
      });
      assert.equal(claim1.status, 200);
      const claim1Json = (await claim1.json()) as {
        claimedCount: number;
        account: {shardsBalance: number; maplePlusActive: boolean; ownedCosmetics: {cosmeticId: string}[]};
      };
      assert.ok(claim1Json.claimedCount >= 1);
      assert.equal(claim1Json.account.shardsBalance, 750);
      assert.equal(claim1Json.account.maplePlusActive, true);
      assert.equal(
        claim1Json.account.ownedCosmetics.some((c) => c.cosmeticId === 'frost-wings'),
        true,
      );

      // Re-calling claim is strictly idempotent (claimedCount === 0, balance stays 750)
      const claim2 = await fetch(`${url}/api/v1/account/claims/legacy`, {
        method: 'POST',
        headers: {
          Cookie: `maple_session=${ownerSession.token}`,
          'X-Requested-With': 'maple-web',
        },
      });
      assert.equal(claim2.status, 200);
      const claim2Json = (await claim2.json()) as {
        claimedCount: number;
        account: {shardsBalance: number};
      };
      assert.equal(claim2Json.claimedCount, 0);
      assert.equal(claim2Json.account.shardsBalance, 750);
      void ownerJar;
      void MAPLE_STORE_PRODUCTS;
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });
});
