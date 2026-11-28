import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type {AddressInfo} from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import {loadServerConfig} from '../server/config/env.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  DISCORD_SLASH_COMMANDS,
  registerDiscordSlashCommands,
} from '../server/services/discordBot.ts';
import {
  buildDiscordAuthorizeUrl,
  joinMapleDiscordGuild,
} from '../server/services/discordOAuth.ts';
import {sendVerificationEmail} from '../server/services/mailer.ts';
import {
  exchangeMicrosoftCodeForToken,
  verifyMicrosoftAndMinecraftJava,
} from '../server/services/minecraftOAuth.ts';
import {sha256Hex} from '../server/utils/crypto.ts';
import {
  calculateDiscountedUsd,
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
  SHARDS_DISCOUNT_LAUNCH_AT_MS,
} from '../src/data/platformCatalog.ts';
import {resolveAccountAvatar} from '../src/lib/avatar.ts';

function buildTestConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'test-session-secret-0123456789abcdef0123456789abcdef',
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
      botSecret: 'test-discord-bot-secret-123456',
      botToken: 'test-discord-bot-token',
      guildId: '1569124808476856412',
      guildJoinConfigured: true,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: 'eacfd73b-93b5-4f1c-81ec-889620103c1f',
      clientSecret: 'test~ms.secret_value_placeholder',
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'common',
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

  clear(): void {
    this.cookies.clear();
  }
}

async function apiFetch(
  baseUrl: string,
  jar: CookieJar,
  path: string,
  init: RequestInit = {},
  options: {includeCsrfHeader?: boolean; origin?: string} = {},
) {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) headers.set('Cookie', cookieHeader);
  if (options.includeCsrfHeader !== false) {
    headers.set('X-Requested-With', 'maple-web');
  }
  if (options.origin) {
    headers.set('Origin', options.origin);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
    redirect: 'manual',
  });
  jar.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // HTML or empty body
  }
  return {status: res.status, ok: res.ok, json, text, headers: res.headers};
}

test('Maple Account Auth, Verification, Reset, Discord & Microsoft/Minecraft OAuth, and Security Suite', async (t) => {
  const capturedTokens: {verifyTokens: string[]; resetTokens: string[]} = {
    verifyTokens: [],
    resetTokens: [],
  };
  let nextMcScenario: 'owned' | 'unowned' | 'second_owned' = 'owned';
  let nextDiscordScenario: 'first' | 'second' = 'first';

  const config = buildTestConfig();
  const db = createDatabase(config);
  await runMigrations(db);

  const {app} = await createMapleApp({
    config,
    db,
    skipFrontend: true,
    mailerHooks: {
      sendVerification: async (_cfg, params) => {
        capturedTokens.verifyTokens.push(params.token);
        return {sent: true, provider: 'smtp'};
      },
      sendPasswordReset: async (_cfg, params) => {
        capturedTokens.resetTokens.push(params.token);
        return {sent: true, provider: 'smtp'};
      },
    },
    oauthOverrides: {
      exchangeDiscord: async () => {
        if (nextDiscordScenario === 'first') {
          return {
            discordUserId: '900000000000000001',
            username: 'MapleTester',
            globalName: 'Maple Tester',
            avatarUrl: 'https://cdn.discordapp.com/embed/avatars/1.png',
          };
        }
        return {
          discordUserId: '900000000000000002',
          username: 'SecondDiscord',
          globalName: 'Second Discord',
          avatarUrl: 'https://cdn.discordapp.com/embed/avatars/2.png',
        };
      },
      exchangeMicrosoft: async () => {
        if (nextMcScenario === 'unowned') {
          throw new Error(
            'This Microsoft account does not own Minecraft: Java Edition (no Mojang Java profile found).',
          );
        }
        if (nextMcScenario === 'second_owned') {
          return {
            microsoftSubject: 'ms_sub_second_002',
            minecraftUuid: '11112222333344445555666677778888',
            username: 'SecondSteve',
            skinUrl: 'https://mc-heads.net/avatar/11112222333344445555666677778888/96',
            skinVariant: 'classic',
          };
        }
        return {
          microsoftSubject: 'ms_sub_primary_001',
          minecraftUuid: '8667ba71b85a4004af54457a9734eed7',
          username: 'MapleSteve',
          skinUrl: 'https://mc-heads.net/avatar/8667ba71b85a4004af54457a9734eed7/96',
          skinVariant: 'slim',
        };
      },
    },
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const jar = new CookieJar();

  await t.test('1. Email account creation enforces special character policy, verifies email, logs in, and resets password', async () => {
    const emailJar = new CookieJar();

    // Missing special character rejected (400)
    const weakReg = await apiFetch(baseUrl, emailJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'weak@mapleclient.net',
        password: 'NoSpecialChars123',
      }),
    });
    assert.equal(weakReg.status, 400);
    assert.match(String(weakReg.json.error), /special character/i);

    // Valid registration with optional handle omitted (auto-derived) and special char
    const goodReg = await apiFetch(baseUrl, emailJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'easyplayer@mapleclient.net',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(goodReg.status, 201);
    const createdAcct = goodReg.json.account as Record<string, unknown>;
    assert.equal(createdAcct.email, 'easyplayer@mapleclient.net');
    assert.equal(createdAcct.emailVerified, false);
    assert.ok(capturedTokens.verifyTokens.length >= 1);

    // Verify email token
    const vToken = capturedTokens.verifyTokens.pop()!;
    const verifyRes = await apiFetch(baseUrl, emailJar, '/api/v1/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({token: vToken}),
    });
    assert.equal(verifyRes.status, 200);
    assert.equal((verifyRes.json.account as Record<string, unknown>).emailVerified, true);

    // Logout & sign back in with email + password
    await apiFetch(baseUrl, emailJar, '/api/v1/auth/logout', {method: 'POST'});
    const loginOk = await apiFetch(baseUrl, emailJar, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'easyplayer@mapleclient.net',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(loginOk.status, 200);

    // Forgot + reset password enforces special character rule
    const forgotRes = await apiFetch(baseUrl, emailJar, '/api/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({email: 'easyplayer@mapleclient.net'}),
    });
    assert.equal(forgotRes.status, 200);
    const rToken = capturedTokens.resetTokens.pop()!;

    const badReset = await apiFetch(baseUrl, emailJar, '/api/v1/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({token: rToken, newPassword: 'PlainPassword123'}),
    });
    assert.equal(badReset.status, 400);

    const goodReset = await apiFetch(baseUrl, emailJar, '/api/v1/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({token: rToken, newPassword: 'UpdatedPassword@99'}),
    });
    assert.equal(goodReset.status, 200);
  });

  await t.test('2. Direct Discord sign-in and unauthenticated Discord linking are rejected', async () => {
    const discordLogin = await apiFetch(baseUrl, jar, '/api/v1/oauth/discord/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'login'}),
    });
    assert.equal(discordLogin.status, 403);

    const unauthDiscordLink = await apiFetch(baseUrl, jar, '/api/v1/oauth/discord/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'link'}),
    });
    assert.equal(unauthDiscordLink.status, 401);
  });

  await t.test('3. Microsoft OAuth sign-in creates Maple Account with Minecraft head profile & logout revokes session', async () => {
    nextMcScenario = 'owned';
    const startRes = await apiFetch(baseUrl, jar, '/api/v1/oauth/microsoft/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'login'}),
    });
    assert.equal(startRes.status, 200);
    const authUrl = new URL(startRes.json.authorizationUrl as string);
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    const state = authUrl.searchParams.get('state')!;

    const cbRes = await apiFetch(
      baseUrl,
      jar,
      `/api/auth/microsoft/callback?code=ms_login_owned&state=${encodeURIComponent(state)}`,
    );
    assert.equal(cbRes.status, 200);
    assert.match(cbRes.text, /MAPLE_OAUTH_RESULT/);

    const meRes = await apiFetch(baseUrl, jar, '/api/v1/auth/me');
    assert.equal(meRes.status, 200);
    const acct = meRes.json.account as Record<string, unknown>;
    assert.equal(acct.shardsBalance, 0);
    const linkedMc = acct.linkedMinecraft as Record<string, unknown>;
    assert.equal(linkedMc.minecraftUuid, '8667ba71b85a4004af54457a9734eed7');
    assert.equal(linkedMc.currentUsername, 'MapleSteve');
    assert.equal(
      linkedMc.skinPreviewUrl,
      'https://mc-heads.net/avatar/8667ba71b85a4004af54457a9734eed7/96',
    );
    assert.equal(linkedMc.ownershipVerifiedViaMicrosoft, true);

    // Logout revokes session, and Microsoft sign-in restores same account
    const logoutRes = await apiFetch(baseUrl, jar, '/api/v1/auth/logout', {method: 'POST'});
    assert.equal(logoutRes.status, 200);
    const meAfterLogout = await apiFetch(baseUrl, jar, '/api/v1/auth/me');
    assert.equal(meAfterLogout.json.account, null);

    const startReLogin = await apiFetch(baseUrl, jar, '/api/v1/oauth/microsoft/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'login'}),
    });
    const reState = new URL(startReLogin.json.authorizationUrl as string).searchParams.get('state')!;
    const reCb = await apiFetch(
      baseUrl,
      jar,
      `/api/auth/microsoft/callback?code=ms_relogin&state=${encodeURIComponent(reState)}`,
    );
    assert.equal(reCb.status, 200);
  });

  await t.test('4. Discord OAuth PKCE links Discord identity to signed-in Microsoft account', async () => {
    nextDiscordScenario = 'first';
    const startRes = await apiFetch(baseUrl, jar, '/api/v1/oauth/discord/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'link'}),
    });
    assert.equal(startRes.status, 200);
    const authUrl = new URL(startRes.json.authorizationUrl as string);
    assert.equal(authUrl.searchParams.get('scope'), 'identify guilds.join');
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    const state = authUrl.searchParams.get('state')!;
    assert.ok(state.length >= 20);

    const cbRes = await apiFetch(
      baseUrl,
      jar,
      `/api/auth/discord/callback?code=discord_code_1&state=${encodeURIComponent(state)}`,
    );
    assert.equal(cbRes.status, 200);
    assert.match(cbRes.text, /MAPLE_OAUTH_RESULT/);

    const meRes = await apiFetch(baseUrl, jar, '/api/v1/auth/me');
    const account = meRes.json.account as Record<string, unknown>;
    const linkedDiscord = account.linkedDiscord as Record<string, unknown>;
    assert.equal(linkedDiscord.discordUserId, '900000000000000001');
    assert.equal(linkedDiscord.username, 'MapleTester');
    assert.equal(linkedDiscord.guildMemberVerified, false);
    assert.equal(linkedDiscord.guildJoinStatus, 'authorization_required');
  });

  await t.test('5. Unowned Microsoft link verification rejects cleanly without faking Minecraft', async () => {
    nextMcScenario = 'unowned';
    const startFail = await apiFetch(baseUrl, jar, '/api/v1/oauth/microsoft/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'link'}),
    });
    assert.equal(startFail.status, 200);
    const failState = new URL(startFail.json.authorizationUrl as string).searchParams.get('state')!;
    const failCb = await apiFetch(
      baseUrl,
      jar,
      `/api/auth/microsoft/callback?code=ms_unowned&state=${encodeURIComponent(failState)}`,
    );
    assert.equal(failCb.status, 400);
    assert.match(failCb.text, /does not own Minecraft: Java Edition/i);
  });

  await t.test('6. Password attachment on authenticated Microsoft account validates special char policy', async () => {
    const badPw = await apiFetch(baseUrl, jar, '/api/v1/account/password', {
      method: 'POST',
      body: JSON.stringify({email: 'ms_attached@mapleclient.net', newPassword: 'NoSpecialChar123'}),
    });
    assert.equal(badPw.status, 400);

    const goodPw = await apiFetch(baseUrl, jar, '/api/v1/account/password', {
      method: 'POST',
      body: JSON.stringify({email: 'ms_attached@mapleclient.net', newPassword: 'ValidPassword#1'}),
    });
    assert.equal(goodPw.status, 200);
    const providers = ((goodPw.json.account as Record<string, unknown>).authProviders as {provider: string}[]);
    assert.equal(providers.some((p) => p.provider === 'email'), true);
  });

  await t.test('7. Duplicate Discord links are rejected across different Microsoft Maple Accounts', async () => {
    const secondJar = new CookieJar();
    nextMcScenario = 'second_owned';
    const msStart2 = await apiFetch(baseUrl, secondJar, '/api/v1/oauth/microsoft/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'login'}),
    });
    assert.equal(msStart2.status, 200);
    const msState2 = new URL(msStart2.json.authorizationUrl as string).searchParams.get('state')!;
    const msCb2 = await apiFetch(
      baseUrl,
      secondJar,
      `/api/auth/microsoft/callback?code=ms_second&state=${encodeURIComponent(msState2)}`,
    );
    assert.equal(msCb2.status, 200);

    // Attempt linking first user's Discord account onto second user
    nextDiscordScenario = 'first';
    const dStart = await apiFetch(baseUrl, secondJar, '/api/v1/oauth/discord/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'link'}),
    });
    const dState = new URL(dStart.json.authorizationUrl as string).searchParams.get('state')!;
    const dCb = await apiFetch(
      baseUrl,
      secondJar,
      `/api/auth/discord/callback?code=dup_discord&state=${encodeURIComponent(dState)}`,
    );
    assert.equal(dCb.status, 409);
  });

  await t.test('8. Discord unlink succeeds while Microsoft + Email account can unlink Microsoft safely', async () => {
    const unlinkRes = await apiFetch(baseUrl, jar, '/api/v1/account/links/discord', {
      method: 'DELETE',
    });
    assert.equal(unlinkRes.status, 200);
    assert.equal((unlinkRes.json.account as Record<string, unknown>).linkedDiscord, null);

    // Since test 6 attached an email+password login, unlinking Microsoft is allowed; verify on Microsoft-only jar instead
    const msOnlyJar = new CookieJar();
    nextMcScenario = 'second_owned';
    const msStart = await apiFetch(baseUrl, msOnlyJar, '/api/v1/oauth/microsoft/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'login'}),
    });
    const msState = new URL(msStart.json.authorizationUrl as string).searchParams.get('state')!;
    await apiFetch(
      baseUrl,
      msOnlyJar,
      `/api/auth/microsoft/callback?code=ms_only_unlink&state=${encodeURIComponent(msState)}`,
    );
    const unlinkMsBlocked = await apiFetch(baseUrl, msOnlyJar, '/api/v1/account/links/minecraft', {
      method: 'DELETE',
    });
    assert.equal(unlinkMsBlocked.status, 400);
  });

  await t.test('9. Invalid/reused OAuth state and mismatched browser binding cookies are rejected', async () => {
    const startRes = await apiFetch(baseUrl, jar, '/api/v1/oauth/discord/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'link'}),
    });
    const validState = new URL(startRes.json.authorizationUrl as string).searchParams.get('state')!;

    // Different browser (empty CookieJar -> missing binding cookie) tries to hijack callback state
    const attackerJar = new CookieJar();
    const hijackCb = await apiFetch(
      baseUrl,
      attackerJar,
      `/api/auth/discord/callback?code=hijack&state=${encodeURIComponent(validState)}`,
    );
    assert.equal(hijackCb.status, 400);
    assert.match(hijackCb.text, /Missing OAuth state or browser security cookie|mismatch/i);

    // Invalid state rejected
    const bogusCb = await apiFetch(
      baseUrl,
      jar,
      '/api/auth/discord/callback?code=x&state=nonexistent_state_value',
    );
    assert.equal(bogusCb.status, 400);
  });

  await t.test('10. CSRF protection blocks missing X-Requested-With and untrusted Origins', async () => {
    const missingHeader = await apiFetch(
      baseUrl,
      jar,
      '/api/v1/account/handle',
      {
        method: 'PATCH',
        body: JSON.stringify({handle: 'ShouldFail'}),
      },
      {includeCsrfHeader: false},
    );
    assert.equal(missingHeader.status, 403);

    const untrustedOrigin = await apiFetch(
      baseUrl,
      jar,
      '/api/v1/account/handle',
      {
        method: 'PATCH',
        body: JSON.stringify({handle: 'ShouldFail2'}),
      },
      {origin: 'https://evil-attacker.example'},
    );
    assert.equal(untrustedOrigin.status, 403);
  });

  await t.test('11. Session expiration invalidates expired sessions immediately', async () => {
    // Expire active sessions in DB directly
    await db.execute(`UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z'`);
    const meExpired = await apiFetch(baseUrl, jar, '/api/v1/auth/me');
    assert.equal(meExpired.status, 200);
    assert.equal(meExpired.json.account, null);
  });

  await t.test('12. Full Microsoft -> Xbox Live -> XSTS -> Minecraft Services HTTP chain test', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url.includes('login.microsoftonline.com')) {
        return new Response(
          JSON.stringify({
            access_token: 'ms_tok_123',
            id_token: `hdr.${Buffer.from(JSON.stringify({sub: 'ms_chain_sub_99'})).toString('base64url')}.sig`,
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (url.includes('user.auth.xboxlive.com')) {
        return new Response(
          JSON.stringify({
            Token: 'xbl_tok_123',
            DisplayClaims: {xui: [{uhs: 'uhs_999'}]},
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (url.includes('xsts.auth.xboxlive.com')) {
        return new Response(
          JSON.stringify({
            Token: 'xsts_tok_123',
            DisplayClaims: {xui: [{uhs: 'uhs_999'}]},
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (url.includes('authentication/login_with_xbox')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {identityToken?: string};
        assert.equal(body.identityToken, 'XBL3.0 x=uhs_999;xsts_tok_123');
        return new Response(JSON.stringify({access_token: 'mc_tok_123'}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      if (url.includes('api.minecraftservices.com/minecraft/profile')) {
        return new Response(
          JSON.stringify({
            id: '069a79f444e94726a5befca90e38aaf5',
            name: 'NotchTest',
            skins: [{state: 'ACTIVE', variant: 'CLASSIC', url: 'https://textures.minecraft.net/x'}],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      throw new Error(`Unexpected fetch URL in chain test: ${url}`);
    }) as typeof fetch;

    try {
      const verified = await verifyMicrosoftAndMinecraftJava(config, {
        code: 'auth_code_chain',
        codeVerifier: 'verifier_chain',
        redirectUri: config.microsoft.redirectUri,
      });
      assert.equal(verified.microsoftSubject, 'ms_chain_sub_99');
      assert.equal(verified.minecraftUuid, '069a79f444e94726a5befca90e38aaf5');
      assert.equal(verified.username, 'NotchTest');
      assert.equal(verified.skinVariant, 'classic');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await t.test('13. Migration table tracks applied schema version cleanly', async () => {
    const mig = await db.queryOne<{version: string; name: string}>(
      `SELECT version, name FROM schema_migrations WHERE version = '0001'`,
    );
    assert.equal(mig?.version, '0001');
    assert.equal(mig?.name, 'initial_maple_auth_core');
    assert.ok(sha256Hex('sanity-check').length === 64);
  });

  await t.test('14. Production mode refuses missing or insecure SESSION_SECRET', () => {
    const prevEnv = {...process.env};
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.SESSION_SECRET;
      assert.throws(() => loadServerConfig(), /SESSION_SECRET must be set in production/i);

      process.env.SESSION_SECRET = 'short-secret';
      assert.throws(() => loadServerConfig(), /SESSION_SECRET is insecure/i);

      process.env.SESSION_SECRET = 'changeme';
      assert.throws(() => loadServerConfig(), /SESSION_SECRET is insecure/i);

      process.env.SESSION_SECRET = 'a9f3e7b1c5d80246a9f3e7b1c5d80246a9f3e7b1c5d80246';
      const validProdConfig = loadServerConfig();
      assert.equal(validProdConfig.sessionSecretEphemeral, false);
    } finally {
      process.env = prevEnv;
    }
  });

  await t.test('15. SMTP-only email config (Private Email & Gmail SMTP) ignores Resend and requires SMTP_PASS', async () => {
    const prevEnv = {...process.env};
    try {
      process.env.NODE_ENV = 'test';
      delete process.env.EMAIL_FROM;
      delete process.env.SMTP_HOST;
      process.env.RESEND_API_KEY = 're_should_be_completely_ignored';
      const noSmtpCfg = loadServerConfig();
      assert.equal(noSmtpCfg.email.provider, 'unconfigured');
      assert.equal(noSmtpCfg.email.configured, false);

      process.env.SMTP_HOST = 'mail.privateemail.com';
      process.env.SMTP_PORT = '465';
      process.env.SMTP_SECURE = 'true';
      process.env.SMTP_USER = 'support@mapleclient.net';
      delete process.env.SMTP_PASS;

      const missingPassCfg = loadServerConfig();
      assert.equal(missingPassCfg.email.provider, 'unconfigured');
      assert.equal(missingPassCfg.email.configured, false);

      const mailNoPass = await sendVerificationEmail(missingPassCfg, {
        to: 'player@mapleclient.net',
        handle: 'MapleRunner',
        token: 'tok_1234567890abcdef',
        baseUrl: 'https://mapleclient.net',
      });
      assert.equal(mailNoPass.sent, false);
      assert.equal(mailNoPass.provider, 'unconfigured');

      process.env.SMTP_PASS = 'placeholder-for-config-check';
      const readyCfg = loadServerConfig();
      assert.equal(readyCfg.email.provider, 'smtp');
      assert.equal(readyCfg.email.configured, true);
      assert.equal(readyCfg.email.smtpPort, 465);
      assert.equal(readyCfg.email.smtpSecure, true);
      assert.equal(readyCfg.email.from, 'Maple <support@mapleclient.net>');

      // Gmail SMTP also works cleanly and requires password
      process.env.SMTP_HOST = 'smtp.gmail.com';
      process.env.SMTP_PORT = '587';
      process.env.SMTP_SECURE = 'false';
      process.env.SMTP_USER = 'team@gmail.com';
      delete process.env.SMTP_PASS;
      assert.equal(loadServerConfig().email.configured, false);

      process.env.SMTP_PASS = 'gmail-app-password-check';
      const gmailReadyCfg = loadServerConfig();
      assert.equal(gmailReadyCfg.email.provider, 'smtp');
      assert.equal(gmailReadyCfg.email.configured, true);
      assert.equal(gmailReadyCfg.email.from, 'Maple <team@gmail.com>');
    } finally {
      process.env = prevEnv;
    }
  });

  await t.test('16. Sessions survive full server restarts when using persistent DB and SESSION_SECRET', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-restart-test-'));
    const dbFile = path.join(tempDir, 'maple.sqlite');
    const restartJar = new CookieJar();
    const persistentSecret = 'persistent_secret_key_0123456789abcdef0123456789abcdef';

    try {
      const msOverride = async () => ({
        microsoftSubject: 'ms_restart_sub_1',
        minecraftUuid: '8667ba71b85a4004af54457a9734eed7',
        username: 'RestartSurvivor',
        skinUrl: 'https://mc-heads.net/avatar/8667ba71b85a4004af54457a9734eed7/96',
        skinVariant: 'classic' as const,
      });

      // Boot instance #1
      const cfg1 = buildTestConfig({sqlitePath: dbFile, sessionSecret: persistentSecret});
      const app1 = await createMapleApp({
        config: cfg1,
        skipFrontend: true,
        oauthOverrides: {exchangeMicrosoft: msOverride},
      });
      const srv1 = await new Promise<ReturnType<typeof app1.app.listen>>((resolve) => {
        const s = app1.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const url1 = `http://127.0.0.1:${(srv1.address() as AddressInfo).port}`;

      const start1 = await apiFetch(url1, restartJar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'login'}),
      });
      assert.equal(start1.status, 200);
      const st1 = new URL(start1.json.authorizationUrl as string).searchParams.get('state')!;
      const cb1 = await apiFetch(
        url1,
        restartJar,
        `/api/auth/microsoft/callback?code=restart_code&state=${encodeURIComponent(st1)}`,
      );
      assert.equal(cb1.status, 200);

      await new Promise<void>((resolve) => srv1.close(() => resolve()));
      await app1.db.close();

      // Boot instance #2 pointing at same DB + secret
      const cfg2 = buildTestConfig({sqlitePath: dbFile, sessionSecret: persistentSecret});
      const app2 = await createMapleApp({
        config: cfg2,
        skipFrontend: true,
        oauthOverrides: {exchangeMicrosoft: msOverride},
      });
      const srv2 = await new Promise<ReturnType<typeof app2.app.listen>>((resolve) => {
        const s = app2.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const url2 = `http://127.0.0.1:${(srv2.address() as AddressInfo).port}`;

      const meAfterRestart = await apiFetch(url2, restartJar, '/api/v1/auth/me');
      assert.equal(meAfterRestart.status, 200);
      const acct = meAfterRestart.json.account as Record<string, unknown>;
      assert.equal(acct.handle, 'RestartSurvivor');
      const mc = acct.linkedMinecraft as Record<string, unknown>;
      assert.equal(mc.skinPreviewUrl, 'https://mc-heads.net/avatar/8667ba71b85a4004af54457a9734eed7/96');

      await new Promise<void>((resolve) => srv2.close(() => resolve()));
      await app2.db.close();
    } finally {
      fs.rmSync(tempDir, {recursive: true, force: true});
    }
  });

  await t.test('17. Microsoft sign-in without Minecraft Java ownership never marks Minecraft Verified', async () => {
    const msOnlyCfg = buildTestConfig();
    const msOnlyDb = createDatabase(msOnlyCfg);
    await runMigrations(msOnlyDb);

    const msOnlyApp = await createMapleApp({
      config: msOnlyCfg,
      db: msOnlyDb,
      skipFrontend: true,
      oauthOverrides: {
        authenticateMicrosoft: async () => ({
          microsoftSubject: 'ms_no_mc_sub_777',
          microsoftLabel: 'nojava@outlook.com',
          minecraft: {
            ok: false,
            reason: 'This Microsoft account does not own Minecraft: Java Edition (no Mojang Java profile found).',
          },
        }),
      },
    });

    const srv = await new Promise<ReturnType<typeof msOnlyApp.app.listen>>((resolve) => {
      const s = msOnlyApp.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const u = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const msJar = new CookieJar();
      const start = await apiFetch(u, msJar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'login'}),
      });
      assert.equal(start.status, 200);
      const st = new URL(start.json.authorizationUrl as string).searchParams.get('state')!;
      const cb = await apiFetch(
        u,
        msJar,
        `/api/auth/microsoft/callback?code=ms_only&state=${encodeURIComponent(st)}`,
      );
      assert.equal(cb.status, 200);
      assert.match(cb.text, /Minecraft Java ownership was not verified/i);

      const me = await apiFetch(u, msJar, '/api/v1/auth/me');
      const acct = me.json.account as Record<string, unknown>;
      assert.equal(acct.linkedMinecraft, null);
      const authProviders = acct.authProviders as {provider: string}[];
      assert.equal(authProviders.some((p) => p.provider === 'microsoft'), true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await msOnlyDb.close();
    }
  });

  await t.test('18. Microsoft OAuth callback also works on /auth-response when configured', async () => {
    const msAuthRespCfg = buildTestConfig({
      microsoft: {
        clientId: 'test-ms-client',
        clientSecret: 'test~ms.secret',
        redirectUri: 'https://mapleclient.net/auth-response',
        tenantId: 'consumers',
        configured: true,
        secretFormatLooksLikeId: false,
      },
    });
    const db = createDatabase(msAuthRespCfg);
    await runMigrations(db);

    const app = await createMapleApp({
      config: msAuthRespCfg,
      db,
      skipFrontend: true,
      oauthOverrides: {
        authenticateMicrosoft: async () => ({
          microsoftSubject: 'ms_auth_resp_sub_1',
          microsoftLabel: 'MaplePlayer',
          minecraft: {
            ok: true,
            profile: {
              minecraftUuid: '1234567890abcdef1234567890abcdef',
              username: 'MaplePlayer',
              skinUrl: 'https://textures.minecraft.net/texture/maple-test-skin',
              skinVariant: 'CLASSIC',
            },
          },
        }),
      },
    });

    const srv = await new Promise<ReturnType<typeof app.app.listen>>((resolve) => {
      const s = app.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const u = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const jar = new CookieJar();
      const start = await apiFetch(u, jar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'login'}),
      });
      assert.equal(start.status, 200);
      const st = new URL(start.json.authorizationUrl as string).searchParams.get('state')!;
      const cb = await apiFetch(u, jar, `/auth-response?code=ms_code&state=${encodeURIComponent(st)}`);
      assert.equal(cb.status, 200);
      assert.match(cb.text, /Microsoft account and Minecraft Java profile verified/i);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('19. Discord Bot link code flow & Support email ticket & Staff Dashboard RBAC/Payments/Players', async () => {
    const sentSupportEmails: string[] = [];
    const sentReplies: string[] = [];
    const cfg = buildTestConfig();
    const opsDb = createDatabase(cfg);
    await runMigrations(opsDb);

    const opsApp = await createMapleApp({
      config: cfg,
      db: opsDb,
      skipFrontend: true,
      supportMailerHooks: {
        sendSupportTicket: async (_c, p) => {
          sentSupportEmails.push(p.ticketId);
          return {inboxSent: true, confirmationSent: true, provider: 'smtp'};
        },
        sendSupportReply: async (_c, p) => {
          sentReplies.push(p.ticketId);
          return {sent: true, provider: 'smtp'};
        },
      },
    });
    const srv = await new Promise<ReturnType<typeof opsApp.app.listen>>((resolve) => {
      const s = opsApp.app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const u = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

      // Register regular player & admin
      const playerJar = new CookieJar();
      const pReg = await apiFetch(u, playerJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'TargetPlayer',
          email: 'target@mapleclient.net',
          password: 'PlayerPass!23',
        }),
      });
      assert.equal(pReg.status, 201);
      const targetUserId = (pReg.json.account as {id: string}).id;

      // Player cannot access staff routes (403)
      const forbiddenStaff = await apiFetch(u, playerJar, '/api/v1/staff/overview');
      assert.equal(forbiddenStaff.status, 403);

      // Discord link code + bot verify-link
      const codeRes = await apiFetch(u, playerJar, '/api/v1/discord/link-code', {method: 'POST'});
      assert.equal(codeRes.status, 200);
      const code = codeRes.json.code as string;
      assert.match(code, /^MPL-[A-F0-9]{6}$/);

      // Unauthorized bot call fails (401)
      const unauthBot = await fetch(`${u}/api/v1/discord/bot/verify-link`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({code, discordUserId: '555', username: 'dcuser'}),
      });
      assert.equal(unauthBot.status, 401);

      const botVerify = await fetch(`${u}/api/v1/discord/bot/verify-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.discord.botSecret}`,
        },
        body: JSON.stringify({
          code,
          discordUserId: '555123456',
          username: 'discord_player',
          guildMemberVerified: true,
        }),
      });
      assert.equal(botVerify.status, 200);

      // Player submits support request -> saved & mailed
      const tktRes = await apiFetch(u, playerJar, '/api/v1/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'TargetPlayer',
          senderEmail: 'target@mapleclient.net',
          category: 'Payments & Maple Shards',
          subject: 'Need receipt check',
          message: 'Checking my recent Maple Shards bundle status.',
        }),
      });
      assert.equal(tktRes.status, 201);
      const ticketId = (tktRes.json.ticket as {id: string}).id;
      assert.equal(sentSupportEmails.includes(ticketId), true);

      // Admin account signs in via STAFF_EMAILS
      const adminJar = new CookieJar();
      const adminReg = await apiFetch(u, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'MapleAdmin',
          email: 'admin@mapleclient.net',
          password: 'AdminPass!23',
        }),
      });
      assert.equal(adminReg.status, 201);
      assert.equal((adminReg.json.account as {role: string}).role, 'admin');

      // Staff records payment & verifies balance auto-credited, then refunds & verifies balance restored
      const payCreate = await apiFetch(u, adminJar, '/api/v1/staff/payments', {
        method: 'POST',
        body: JSON.stringify({
          playerIdentifier: 'TargetPlayer',
          bundleId: 'bundle-explorer',
          bundleName: 'Explorer Bundle',
          shardsAmount: 1200,
          amountCents: 999,
          currency: 'USD',
          provider: 'stripe',
          providerTxId: 'pi_test_123',
          payerEmail: 'payer@example.com',
          paymentMethod: 'card',
          status: 'completed',
          notes: 'Verified receipt',
        }),
      });
      assert.equal(payCreate.status, 201);
      const payId = (payCreate.json.payment as {id: string}).id;

      const meAfterPay = await apiFetch(u, playerJar, '/api/v1/auth/me');
      assert.equal((meAfterPay.json.account as {shardsBalance: number}).shardsBalance, 1200);

      const refundRes = await apiFetch(u, adminJar, `/api/v1/staff/payments/${payId}`, {
        method: 'PATCH',
        body: JSON.stringify({status: 'refunded', notes: 'Customer requested refund'}),
      });
      assert.equal(refundRes.status, 200);

      const meAfterRefund = await apiFetch(u, playerJar, '/api/v1/auth/me');
      assert.equal((meAfterRefund.json.account as {shardsBalance: number}).shardsBalance, 0);

      // Staff replies to support ticket via email
      const replyRes = await apiFetch(u, adminJar, `/api/v1/staff/support/${ticketId}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          message: 'Refund processed and confirmed.',
          status: 'resolved',
        }),
      });
      assert.equal(replyRes.status, 200);
      assert.equal(sentReplies.includes(ticketId), true);

      // Staff suspends player -> immediately invalidates session
      const suspendRes = await apiFetch(u, adminJar, `/api/v1/staff/players/${targetUserId}`, {
        method: 'PATCH',
        body: JSON.stringify({accountStatus: 'suspended', staffNote: 'Chargeback review'}),
      });
      assert.equal(suspendRes.status, 200);

      const meSuspended = await apiFetch(u, playerJar, '/api/v1/auth/me');
      assert.equal(meSuspended.json.account, null);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await opsDb.close();
    }
  });

  await t.test('20. Forgot-password surfaces 503 when unconfigured, 502 on SMTP failure, and aligns EMAIL_FROM with SMTP_USER', async () => {
    const prevEnv = {...process.env};
    let missingPassCfg: ServerConfig;
    try {
      process.env = {
        ...prevEnv,
        NODE_ENV: 'production',
        SESSION_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef',
        SMTP_HOST: 'mail.privateemail.com',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_USER: 'noreply@mapleclient.net',
        SMTP_PASS: '',
      };
      delete process.env.EMAIL_FROM;
      missingPassCfg = loadServerConfig();
    } finally {
      process.env = prevEnv;
    }
    assert.equal(missingPassCfg.email.configured, false);
    assert.equal(missingPassCfg.email.from, 'Maple <noreply@mapleclient.net>');

    const unconfiguredCfg = buildTestConfig({
      email: {
        ...buildTestConfig().email,
        configured: false,
        allowDevPreview: false,
      },
    });
    const unconfDb = createDatabase(unconfiguredCfg);
    await runMigrations(unconfDb);
    const unconfApp = await createMapleApp({
      config: unconfiguredCfg,
      db: unconfDb,
      skipFrontend: true,
    });
    const unconfSrv = await new Promise<ReturnType<typeof unconfApp.app.listen>>((resolve) => {
      const s = unconfApp.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const u = `http://127.0.0.1:${(unconfSrv.address() as AddressInfo).port}`;
      const r = await apiFetch(u, new CookieJar(), '/api/v1/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({email: 'someone@gmail.com'}),
      });
      assert.equal(r.status, 503);
      assert.match(String(r.json.error), /not configured/i);
    } finally {
      await new Promise<void>((resolve) => unconfSrv.close(() => resolve()));
      await unconfDb.close();
    }

    const failingCfg = buildTestConfig();
    const failDb = createDatabase(failingCfg);
    await runMigrations(failDb);
    const failApp = await createMapleApp({
      config: failingCfg,
      db: failDb,
      skipFrontend: true,
      mailerHooks: {
        sendPasswordReset: async () => {
          throw new Error('553 Sender address rejected');
        },
      },
    });
    const failSrv = await new Promise<ReturnType<typeof failApp.app.listen>>((resolve) => {
      const s = failApp.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const u = `http://127.0.0.1:${(failSrv.address() as AddressInfo).port}`;
      const regJar = new CookieJar();
      const reg = await apiFetch(u, regJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: 'gmailplayer@gmail.com',
          password: 'PlayerPass!23',
        }),
      });
      assert.equal(reg.status, 201);

      const resetFail = await apiFetch(u, regJar, '/api/v1/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({email: 'gmailplayer@gmail.com'}),
      });
      assert.equal(resetFail.status, 502);
      assert.match(String(resetFail.json.error), /Unable to send the password reset email/i);
    } finally {
      await new Promise<void>((resolve) => failSrv.close(() => resolve()));
      await failDb.close();
    }
  });

  await t.test('21. Discord OAuth guilds.join adds user cleanly (201), detects existing member (204), handles errors/expired tokens, and supports reauthorization without exposing tokens', async () => {
    const cfg = buildTestConfig();
    const authUrl = new URL(
      buildDiscordAuthorizeUrl(cfg, {
        state: 'state_join_123',
        codeChallenge: 'challenge_join_123',
        redirectUri: cfg.discord.redirectUri,
      }),
    );
    assert.equal(authUrl.searchParams.get('scope'), 'identify guilds.join');

    // Missing guilds.join scope should NOT call Discord PUT and requires explicit authorization
    const missingScope = await joinMapleDiscordGuild(cfg, {
      discordUserId: '777000111',
      accessToken: 'secret_user_oauth_token_xyz',
      grantedScopes: ['identify'],
    });
    assert.equal(missingScope.status, 'authorization_required');
    assert.equal(missingScope.guildsJoinAuthorized, false);
    assert.equal(missingScope.guildMemberVerified, false);

    const originalFetch = globalThis.fetch;
    try {
      // 201 Created -> Joined successfully (only access_token sent so Membership Screening is respected)
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        assert.equal(url, 'https://discord.com/api/v10/guilds/1569124808476856412/members/777000111');
        assert.equal(init?.method, 'PUT');
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bot test-discord-bot-token');
        const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        assert.deepEqual(parsedBody, {access_token: 'secret_user_oauth_token_xyz'});
        return new Response(JSON.stringify({user: {id: '777000111'}}), {status: 201});
      }) as typeof fetch;

      const joined = await joinMapleDiscordGuild(cfg, {
        discordUserId: '777000111',
        accessToken: 'secret_user_oauth_token_xyz',
        grantedScopes: ['identify', 'guilds.join'],
      });
      assert.equal(joined.status, 'joined');
      assert.equal(joined.guildsJoinAuthorized, true);
      assert.equal(joined.guildMemberVerified, true);

      // 204 No Content -> Already a member
      globalThis.fetch = (async () => new Response(null, {status: 204})) as typeof fetch;
      const already = await joinMapleDiscordGuild(cfg, {
        discordUserId: '777000111',
        accessToken: 'secret_user_oauth_token_xyz',
        grantedScopes: ['identify', 'guilds.join'],
      });
      assert.equal(already.status, 'already_member');
      assert.equal(already.guildMemberVerified, true);

      // 403 Missing CREATE_INSTANT_INVITE -> failed, never marks joined
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({code: 50013, message: 'Missing Permissions'}), {
          status: 403,
        })) as typeof fetch;
      const permFail = await joinMapleDiscordGuild(cfg, {
        discordUserId: '777000111',
        accessToken: 'secret_user_oauth_token_xyz',
        grantedScopes: ['identify', 'guilds.join'],
      });
      assert.equal(permFail.status, 'failed');
      assert.equal(permFail.guildMemberVerified, false);

      // 401 code 50025 Expired/invalid OAuth token -> authorization_required
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({code: 50025, message: 'Invalid OAuth2 access token'}), {
          status: 401,
        })) as typeof fetch;
      const expiredTok = await joinMapleDiscordGuild(cfg, {
        discordUserId: '777000111',
        accessToken: 'expired_user_token',
        grantedScopes: ['identify', 'guilds.join'],
      });
      assert.equal(expiredTok.status, 'authorization_required');
      assert.equal(expiredTok.guildsJoinAuthorized, false);
      assert.equal(expiredTok.guildMemberVerified, false);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // End-to-end callback + reauthorization of previously linked user without token leaks
    const joinDb = createDatabase(cfg);
    await runMigrations(joinDb);
    let phase: 'legacy_no_scope' | 'fail_api' | 'reauth_join' = 'legacy_no_scope';
    const joinApp = await createMapleApp({
      config: cfg,
      db: joinDb,
      skipFrontend: true,
      oauthOverrides: {
        exchangeDiscord: async () => ({
          discordUserId: '888000222',
          username: 'LegacyMember',
          globalName: 'Legacy Member',
          avatarUrl: 'https://cdn.discordapp.com/embed/avatars/3.png',
          accessToken: phase === 'legacy_no_scope' ? undefined : 'super_secret_discord_access_token_never_expose',
          grantedScopes: phase === 'legacy_no_scope' ? ['identify'] : ['identify', 'guilds.join'],
        }),
        joinDiscordGuild: async (_c, p) => {
          if (phase === 'fail_api') {
            return {
              status: 'failed',
              guildsJoinAuthorized: true,
              guildMemberVerified: false,
              notice: 'Join failed.',
              error: 'Discord rate limit reached.',
            };
          }
          if (!p.accessToken || !p.grantedScopes?.includes('guilds.join')) {
            return {
              status: 'authorization_required',
              guildsJoinAuthorized: false,
              guildMemberVerified: false,
              notice: 'Authorization required.',
              error: null,
            };
          }
          return {
            status: 'joined',
            guildsJoinAuthorized: true,
            guildMemberVerified: true,
            notice: 'Joined server.',
            error: null,
          };
        },
      },
    });
    const joinSrv = await new Promise<ReturnType<typeof joinApp.app.listen>>((resolve) => {
      const s = joinApp.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const u = `http://127.0.0.1:${(joinSrv.address() as AddressInfo).port}`;
      const pJar = new CookieJar();
      const reg = await apiFetch(u, pJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'DiscordAutoUser',
          email: 'discordauto@mapleclient.net',
          password: 'AutoJoinPass!1',
        }),
      });
      assert.equal(reg.status, 201);

      // 1. Legacy link without guilds.join -> authorization_required
      const s1 = await apiFetch(u, pJar, '/api/v1/oauth/discord/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'link'}),
      });
      const st1 = new URL(s1.json.authorizationUrl as string).searchParams.get('state')!;
      const cb1 = await apiFetch(u, pJar, `/api/auth/discord/callback?code=c1&state=${encodeURIComponent(st1)}`);
      assert.equal(cb1.status, 200);
      const me1 = await apiFetch(u, pJar, '/api/v1/auth/me');
      const d1 = (me1.json.account as {linkedDiscord: Record<string, unknown>}).linkedDiscord;
      assert.equal(d1.guildJoinStatus, 'authorization_required');
      assert.equal(d1.guildMemberVerified, false);

      // 2. Failed join -> failed (never falsely marked joined)
      phase = 'fail_api';
      const s2 = await apiFetch(u, pJar, '/api/v1/oauth/discord/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'link'}),
      });
      const st2 = new URL(s2.json.authorizationUrl as string).searchParams.get('state')!;
      await apiFetch(u, pJar, `/api/auth/discord/callback?code=c2&state=${encodeURIComponent(st2)}`);
      const me2 = await apiFetch(u, pJar, '/api/v1/auth/me');
      const d2 = (me2.json.account as {linkedDiscord: Record<string, unknown>}).linkedDiscord;
      assert.equal(d2.guildJoinStatus, 'failed');
      assert.equal(d2.guildMemberVerified, false);

      // 3. Reauthorize & succeed -> joined & verify tokens never appear in API payload
      phase = 'reauth_join';
      const s3 = await apiFetch(u, pJar, '/api/v1/oauth/discord/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'link'}),
      });
      const st3 = new URL(s3.json.authorizationUrl as string).searchParams.get('state')!;
      const cb3 = await apiFetch(u, pJar, `/api/auth/discord/callback?code=c3&state=${encodeURIComponent(st3)}`);
      assert.equal(cb3.status, 200);
      assert.equal(cb3.text.includes('super_secret_discord_access_token_never_expose'), false);
      assert.equal(cb3.text.includes('test-discord-bot-token'), false);

      const me3 = await apiFetch(u, pJar, '/api/v1/auth/me');
      const d3 = (me3.json.account as {linkedDiscord: Record<string, unknown>}).linkedDiscord;
      assert.equal(d3.guildJoinStatus, 'joined');
      assert.equal(d3.guildsJoinAuthorized, true);
      assert.equal(d3.guildMemberVerified, true);
      assert.equal(me3.text.includes('super_secret_discord_access_token_never_expose'), false);
      assert.equal(me3.text.includes('test-discord-bot-token'), false);
    } finally {
      await new Promise<void>((resolve) => joinSrv.close(() => resolve()));
      await joinDb.close();
    }
  });

  await t.test('22. Microsoft OAuth trims env quotes/whitespace, flags Secret ID GUID format, and diagnoses AADSTS7000215 without leaking secrets', async () => {
    const prevEnv = {...process.env};
    let uuidCfg: ServerConfig;
    let valueCfg: ServerConfig;
    try {
      process.env = {
        ...prevEnv,
        NODE_ENV: 'test',
        MICROSOFT_CLIENT_ID: '  "eacfd73b-93b5-4f1c-81ec-889620103c1f"  ',
        MICROSOFT_CLIENT_SECRET: '  "12345678-1234-1234-1234-1234567890ab"  ',
        MICROSOFT_TENANT_ID: 'common',
      };
      uuidCfg = loadServerConfig();
      assert.equal(uuidCfg.microsoft.clientId, 'eacfd73b-93b5-4f1c-81ec-889620103c1f');
      assert.equal(uuidCfg.microsoft.clientSecret, '12345678-1234-1234-1234-1234567890ab');
      assert.equal(uuidCfg.microsoft.secretFormatLooksLikeId, true);

      process.env.MICROSOFT_CLIENT_SECRET = '  vAlId~EnTrA.Secret_Value_9988  ';
      valueCfg = loadServerConfig();
      assert.equal(valueCfg.microsoft.clientSecret, 'vAlId~EnTrA.Secret_Value_9988');
      assert.equal(valueCfg.microsoft.secretFormatLooksLikeId, false);
    } finally {
      process.env = prevEnv;
    }

    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            error: 'invalid_client',
            error_description:
              'AADSTS7000215: Invalid client secret provided. Ensure the secret being sent in the request is the client secret value, not the client secret ID.',
          }),
          {status: 401, headers: {'Content-Type': 'application/json'}},
        )) as typeof fetch;

      await assert.rejects(
        () =>
          exchangeMicrosoftCodeForToken(uuidCfg, {
            code: 'auth_code_123',
            codeVerifier: 'verifier_123',
            redirectUri: uuidCfg.microsoft.redirectUri,
          }),
        (err: Error) => {
          assert.match(err.message, /AADSTS7000215/);
          assert.match(err.message, /eacfd73b-93b5-4f1c-81ec-889620103c1f/);
          assert.match(err.message, /Client Secret Value/i);
          assert.equal(err.message.includes('12345678-1234-1234-1234-1234567890ab'), false);
          return true;
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await t.test('23. Avatar priority (Minecraft head > Discord PFP > Email initial) & Maple Shards pricing/discount plan', () => {
    // Unlinked Gmail account -> uppercase first letter of Gmail
    const gmailOnly = resolveAccountAvatar({
      email: 'zack.maple@gmail.com',
      handle: 'MapleUser',
      linkedDiscord: null,
      linkedMinecraft: null,
    });
    assert.equal(gmailOnly.kind, 'initial');
    assert.equal(gmailOnly.initial, 'Z');

    // Linked Discord without Minecraft -> Discord PFP
    const withDiscord = resolveAccountAvatar({
      email: 'zack.maple@gmail.com',
      handle: 'MapleUser',
      linkedDiscord: {
        discordUserId: '112233',
        username: 'zackmc',
        globalName: 'Zack',
        avatarUrl: 'https://cdn.discordapp.com/avatars/112233/abc.png',
        linkedAtIso: new Date().toISOString(),
        guildMemberVerified: true,
        guildsJoinAuthorized: true,
        guildJoinStatus: 'joined',
        guildJoinError: null,
        guildJoinUpdatedAtIso: null,
      },
      linkedMinecraft: null,
    });
    assert.equal(withDiscord.kind, 'discord');
    assert.equal(withDiscord.src, 'https://cdn.discordapp.com/avatars/112233/abc.png');

    // Linked both Discord & Minecraft -> Minecraft head has top priority
    const withMinecraft = resolveAccountAvatar({
      email: 'zack.maple@gmail.com',
      handle: 'MapleUser',
      linkedDiscord: {
        discordUserId: '112233',
        username: 'zackmc',
        globalName: 'Zack',
        avatarUrl: 'https://cdn.discordapp.com/avatars/112233/abc.png',
        linkedAtIso: new Date().toISOString(),
        guildMemberVerified: true,
        guildsJoinAuthorized: true,
        guildJoinStatus: 'joined',
        guildJoinError: null,
        guildJoinUpdatedAtIso: null,
      },
      linkedMinecraft: {
        minecraftUuid: '8667ba71b85a4004af54457a9734eed7',
        currentUsername: 'MapleHero',
        skinPreviewUrl: 'https://mc-heads.net/avatar/8667ba71b85a4004af54457a9734eed7/96',
        skinVariant: 'classic',
        verifiedAtIso: new Date().toISOString(),
        ownershipVerifiedViaMicrosoft: true,
      },
    });
    assert.equal(withMinecraft.kind, 'minecraft');
    assert.equal(
      withMinecraft.src,
      'https://mc-heads.net/avatar/8667ba71b85a4004af54457a9734eed7/96',
    );
    assert.equal(
      withMinecraft.fallbackDiscordSrc,
      'https://cdn.discordapp.com/avatars/112233/abc.png',
    );

    // Exact 4 Shards Tiers & Prices
    assert.deepEqual(
      MAPLE_SHARDS_BUNDLES.map((b) => [b.totalShards, b.basePriceUsd]),
      [
        [1200, 7.0],
        [3000, 17.5],
        [6000, 34.0],
        [12000, 65.5],
      ],
    );

    // Discount schedule: 40% at launch -> 30% after 3 days -> 20% after 6 days
    const day0 = getActiveShardsDiscount(SHARDS_DISCOUNT_LAUNCH_AT_MS + 1000);
    assert.equal(day0.activePercent, 40);
    assert.equal(calculateDiscountedUsd(7.0, day0.activePercent), 4.2);
    assert.equal(calculateDiscountedUsd(17.5, day0.activePercent), 10.5);
    assert.equal(calculateDiscountedUsd(34.0, day0.activePercent), 20.4);
    assert.equal(calculateDiscountedUsd(65.5, day0.activePercent), 39.3);

    const day3 = getActiveShardsDiscount(SHARDS_DISCOUNT_LAUNCH_AT_MS + 3 * 86_400_000);
    assert.equal(day3.activePercent, 30);
    assert.equal(calculateDiscountedUsd(7.0, day3.activePercent), 4.9);
    assert.equal(calculateDiscountedUsd(17.5, day3.activePercent), 12.25);

    const day6 = getActiveShardsDiscount(SHARDS_DISCOUNT_LAUNCH_AT_MS + 6 * 86_400_000);
    assert.equal(day6.activePercent, 20);
    assert.equal(calculateDiscountedUsd(7.0, day6.activePercent), 5.6);
    assert.equal(calculateDiscountedUsd(65.5, day6.activePercent), 52.4);
  });

  await t.test('24. Discord slash commands (/link, /unlink, /profile, /rewards, /verify) with Ed25519 verification, single-use linking sessions, takeover prevention, and command registration', async () => {
    const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519');
    const spkiDer = publicKey.export({format: 'der', type: 'spki'}) as Buffer;
    const rawPublicKeyHex = spkiDer.subarray(spkiDer.length - 32).toString('hex');

    const signInteraction = (bodyObj: Record<string, unknown>, timestampOverride?: string) => {
      const rawBody = JSON.stringify(bodyObj);
      const timestamp = timestampOverride ?? String(Math.floor(Date.now() / 1000));
      const signature = crypto
        .sign(null, Buffer.from(`${timestamp}${rawBody}`, 'utf8'), privateKey)
        .toString('hex');
      return {rawBody, timestamp, signature};
    };

    const botCfg = buildTestConfig({
      discord: {
        clientId: '1499999999999999999',
        clientSecret: 'test-discord-client-secret',
        publicKey: rawPublicKeyHex,
        redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
        configured: true,
        botSecret: 'test-discord-bot-secret-123456',
        botToken: 'test-discord-bot-token',
        guildId: '1569124808476856412',
        guildJoinConfigured: true,
        botInteractionsConfigured: true,
      },
    });
    const botDb = createDatabase(botCfg);
    await runMigrations(botDb);

    let capturedVerifyToken = '';
    const botApp = await createMapleApp({
      config: botCfg,
      db: botDb,
      skipFrontend: true,
      mailerHooks: {
        sendVerification: async (_c, p) => {
          if (!capturedVerifyToken) {
            capturedVerifyToken = p.token;
          }
          return {sent: true, provider: 'smtp'};
        },
      },
      discordFetch: (async () => new Response(JSON.stringify({user: {id: '900100200300400500'}}), {status: 200})) as typeof fetch,
    });

    const srv = await new Promise<ReturnType<typeof botApp.app.listen>>((resolve) => {
      const s = botApp.app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const postInteraction = async (
      url: string,
      payload: Record<string, unknown>,
      overrideHeaders?: {signature?: string; timestamp?: string; rawBody?: string},
    ) => {
      const signed = signInteraction(payload, overrideHeaders?.timestamp);
      const res = await fetch(`${url}/api/discord/interactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature-Ed25519': overrideHeaders?.signature ?? signed.signature,
          'X-Signature-Timestamp': overrideHeaders?.timestamp ?? signed.timestamp,
        },
        body: overrideHeaders?.rawBody ?? signed.rawBody,
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return {status: res.status, json, text: JSON.stringify(json)};
    };

    try {
      const u = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

      // 1. Signature security checks: invalid signature, tampered body, and stale timestamp rejected (401)
      const invalidSig = await postInteraction(
        u,
        {type: 1},
        {signature: '00'.repeat(64)},
      );
      assert.equal(invalidSig.status, 401);

      const signedPing = signInteraction({type: 1});
      const tamperedRes = await fetch(`${u}/api/discord/interactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature-Ed25519': signedPing.signature,
          'X-Signature-Timestamp': signedPing.timestamp,
        },
        body: '{"type":2}',
      });
      assert.equal(tamperedRes.status, 401);

      const staleTs = String(Math.floor(Date.now() / 1000) - 900);
      const staleRes = await postInteraction(u, {type: 1}, {timestamp: staleTs});
      assert.equal(staleRes.status, 401);

      // 2. Valid PING returns PONG { type: 1 }
      const pongRes = await postInteraction(u, {type: 1});
      assert.equal(pongRes.status, 200);
      assert.equal(pongRes.json.type, 1);

      const discordInvoker = {
        id: '900100200300400500',
        username: 'maple_hero',
        global_name: 'Maple Hero',
        avatar: null,
      };
      const otherDiscordUser = {
        id: '900100200300400999',
        username: 'attacker_user',
        global_name: 'Attacker',
        avatar: null,
      };

      // 3. /verify and /profile before linking -> clear ephemeral not-linked responses
      const preVerify = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {name: 'verify'},
      });
      assert.equal(preVerify.status, 200);
      const preVerifyData = preVerify.json.data as {flags: number; embeds: {title: string}[]};
      assert.equal(preVerifyData.flags, 64);
      assert.match(preVerifyData.embeds[0].title, /Not Linked/i);

      // 4. /link generates ephemeral response with single-use button URL bound to discordInvoker.id
      const linkCmdRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {name: 'link'},
      });
      assert.equal(linkCmdRes.status, 200);
      const linkData = linkCmdRes.json.data as {
        flags: number;
        embeds: {title: string; description: string}[];
        components: {type: number; components: {type: number; style: number; label: string; url: string}[]}[];
      };
      assert.equal(linkData.flags, 64);
      assert.match(linkData.embeds[0].title, /Link Your Maple Client Account/i);
      const linkButton = linkData.components[0].components[0];
      assert.equal(linkButton.style, 5);
      assert.equal(linkButton.label, 'Link Maple Account');
      const buttonUrl = new URL(linkButton.url);
      assert.equal(buttonUrl.pathname, '/account/discord');
      const sessionToken = buttonUrl.searchParams.get('discord_link_session')!;
      assert.ok(sessionToken && sessionToken.length >= 32);

      // 5. Completing /link requires authenticated Maple session & CSRF header
      const unauthComplete = await fetch(`${u}/api/v1/discord/link-session/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({token: sessionToken}),
      });
      assert.equal(unauthComplete.status, 401);

      const csrfMissingComplete = await fetch(`${u}/api/v1/discord/link-session/complete`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({token: sessionToken}),
      });
      assert.equal(csrfMissingComplete.status, 403);

      // Register player + verify email
      const playerJar = new CookieJar();
      const regRes = await apiFetch(u, playerJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'SlashPlayer',
          email: 'slash@mapleclient.net',
          password: 'SlashPassword!1',
        }),
      });
      assert.equal(regRes.status, 201);
      const playerId = (regRes.json.account as {id: string}).id;

      // Inspect preview safely before confirming
      const inspectRes = await apiFetch(
        u,
        playerJar,
        `/api/v1/discord/link-session?token=${encodeURIComponent(sessionToken)}`,
      );
      assert.equal(inspectRes.status, 200);
      assert.equal(
        (inspectRes.json.session as {discordUsername: string}).discordUsername,
        'maple_hero',
      );

      // Complete link cleanly
      const completeRes = await apiFetch(u, playerJar, '/api/v1/discord/link-session/complete', {
        method: 'POST',
        body: JSON.stringify({token: sessionToken}),
      });
      assert.equal(completeRes.status, 200);
      const completedAccount = completeRes.json.account as {
        linkedDiscord: {discordUserId: string; username: string; guildMemberVerified: boolean};
      };
      assert.equal(completedAccount.linkedDiscord.discordUserId, discordInvoker.id);
      assert.equal(completedAccount.linkedDiscord.username, 'maple_hero');
      assert.equal(completedAccount.linkedDiscord.guildMemberVerified, true);

      // Single-use token replay fails (410 Gone)
      const replayRes = await apiFetch(u, playerJar, '/api/v1/discord/link-session/complete', {
        method: 'POST',
        body: JSON.stringify({token: sessionToken}),
      });
      assert.equal(replayRes.status, 410);

      // Another Maple account generating/using another user's Discord cannot steal link (409)
      const linkCmd2 = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {name: 'link'},
      });
      const url2 = new URL(
        (
          linkCmd2.json.data as {
            components: {components: {url: string}[]}[];
          }
        ).components[0].components[0].url,
      );
      const secondToken = url2.searchParams.get('discord_link_session')!;

      const secondJar = new CookieJar();
      await apiFetch(u, secondJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'OtherPlayer',
          email: 'other@mapleclient.net',
          password: 'OtherPassword!1',
        }),
      });
      const takeoverAttempt = await apiFetch(u, secondJar, '/api/v1/discord/link-session/complete', {
        method: 'POST',
        body: JSON.stringify({token: secondToken}),
      });
      assert.equal(takeoverAttempt.status, 409);

      // Verify player email & grant verified Shards credit via admin API so /profile, /rewards, /verify reflect real DB state
      assert.ok(capturedVerifyToken);
      const verEmailRes = await apiFetch(u, playerJar, '/api/v1/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({token: capturedVerifyToken}),
      });
      assert.equal(verEmailRes.status, 200);

      const adminJar = new CookieJar();
      await apiFetch(u, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'BotAdmin',
          email: 'admin@mapleclient.net',
          password: 'AdminPassword!1',
        }),
      });
      const grantRes = await apiFetch(u, adminJar, '/api/v1/staff/payments', {
        method: 'POST',
        body: JSON.stringify({
          playerIdentifier: 'SlashPlayer',
          bundleId: 'shards-3000',
          bundleName: 'Builder Pack (3,000 Shards)',
          shardsAmount: 3000,
          amountCents: 1050,
          currency: 'USD',
          provider: 'manual_grant',
          status: 'completed',
          notes: 'Beta Tester Grant',
        }),
      });
      assert.equal(grantRes.status, 201);

      // 6. /profile returns verified handle & Shards balance without leaking email/secrets
      const profileRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {name: 'profile'},
      });
      assert.equal(profileRes.status, 200);
      assert.match(profileRes.text, /@SlashPlayer/);
      assert.match(profileRes.text, /3,000 Shards/);
      assert.equal(profileRes.text.includes('slash@mapleclient.net'), false);
      assert.equal(profileRes.text.includes('test-discord-bot-token'), false);

      // 7. /rewards reads real backend Shards & payment records, ignoring tampered options
      const rewardsRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {
          name: 'rewards',
          options: [{name: 'claim', value: 999999}],
        } as unknown as Record<string, unknown>,
      });
      assert.equal(rewardsRes.status, 200);
      assert.match(rewardsRes.text, /\*\*3,000\*\* Shards/);
      assert.match(rewardsRes.text, /Builder Pack/);
      assert.equal(rewardsRes.text.includes('999999'), false);

      // 8. /verify shows actual backend verification statuses
      const verifyRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {name: 'verify'},
      });
      assert.equal(verifyRes.status, 200);
      assert.match(verifyRes.text, /Linked to \*\*@SlashPlayer\*\*/);
      assert.match(verifyRes.text, /Verified Member/);

      // 9. /unlink requires confirmation & blocks another Discord user from confirming unlink
      const unlinkPrompt = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {name: 'unlink'},
      });
      assert.equal(unlinkPrompt.status, 200);
      const unlinkPromptData = unlinkPrompt.json.data as {
        flags: number;
        components: {components: {custom_id: string}[]}[];
      };
      assert.equal(unlinkPromptData.flags, 64);
      const confirmCustomId = unlinkPromptData.components[0].components[0].custom_id;
      assert.equal(confirmCustomId, `maple_unlink_confirm:${discordInvoker.id}:${playerId}`);

      // Another Discord user attempts to trigger confirm button -> rejected & link preserved
      const hijackedConfirm = await postInteraction(u, {
        type: 3,
        guild_id: botCfg.discord.guildId,
        member: {user: otherDiscordUser},
        data: {custom_id: confirmCustomId, component_type: 2},
      });
      assert.equal(hijackedConfirm.status, 200);
      assert.match(hijackedConfirm.text, /Permission Denied|only unlink your own/i);

      const stillLinkedMe = await apiFetch(u, playerJar, '/api/v1/auth/me');
      assert.notEqual((stillLinkedMe.json.account as {linkedDiscord: unknown}).linkedDiscord, null);

      // Genuine invoking user confirms unlink -> disconnected
      const ownerConfirm = await postInteraction(u, {
        type: 3,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {custom_id: confirmCustomId, component_type: 2},
      });
      assert.equal(ownerConfirm.status, 200);
      assert.equal(ownerConfirm.json.type, 7);
      assert.match(ownerConfirm.text, /Discord Account Unlinked/i);

      const unlinkedMe = await apiFetch(u, playerJar, '/api/v1/auth/me');
      assert.equal((unlinkedMe.json.account as {linkedDiscord: unknown}).linkedDiscord, null);

      const postVerify = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {name: 'verify'},
      });
      assert.match(postVerify.text, /Not Linked/i);

      // 10. Command registration posts all 5 slash commands cleanly
      let registeredUrl = '';
      let registeredAuth = '';
      let registeredNames: string[] = [];
      const regCmdResult = await registerDiscordSlashCommands(botCfg, {
        scope: 'guild',
        fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
          registeredUrl = String(input);
          registeredAuth = (init?.headers as Record<string, string>).Authorization;
          const body = JSON.parse(String(init?.body ?? '[]')) as {name: string}[];
          registeredNames = body.map((c) => c.name);
          return new Response(JSON.stringify(body), {status: 200});
        }) as typeof fetch,
      });
      assert.equal(regCmdResult.ok, true);
      assert.equal(
        registeredUrl,
        `https://discord.com/api/v10/applications/${botCfg.discord.clientId}/guilds/${botCfg.discord.guildId}/commands`,
      );
      assert.equal(registeredAuth, `Bot ${botCfg.discord.botToken}`);
      assert.deepEqual(
        registeredNames,
        DISCORD_SLASH_COMMANDS.map((c) => c.name),
      );
      assert.deepEqual(registeredNames, ['link', 'unlink', 'profile', 'rewards', 'verify']);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await botDb.close();
    }
  });
});


