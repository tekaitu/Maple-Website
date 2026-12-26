import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type {AddressInfo} from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import {loadServerConfig, normalizeMicrosoftScope} from '../server/config/env.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {linkOrSignInWithMicrosoftAndMinecraft} from '../server/services/accountRepo.ts';
import {
  DISCORD_SLASH_COMMANDS,
  handleDiscordInteraction,
  registerDiscordSlashCommands,
} from '../server/services/discordBot.ts';
import {normalizeDiscordLinkCodeInput} from '../server/services/staffRepo.ts';
import {
  buildDiscordAuthorizeUrl,
  clearDiscordRoleCache,
  joinMapleDiscordGuild,
} from '../server/services/discordOAuth.ts';
import {sendVerificationEmail} from '../server/services/mailer.ts';
import {
  authenticateMicrosoftAndCheckMinecraft,
  buildMicrosoftAuthorizeUrl,
  exchangeMicrosoftCodeForToken,
  verifyMicrosoftAndMinecraftJava,
} from '../server/services/minecraftOAuth.ts';
import {
  computeTebexWebhookSignature,
  MAPLE_STORE_PRODUCTS,
} from '../server/services/tebexService.ts';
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
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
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
      publicToken: null,
      privateKey: null,
      webhookSecret: null,
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {},
      configured: false,
      webhookConfigured: false,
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
    assert.equal(authUrl.pathname, '/consumers/oauth2/v2.0/authorize');
    assert.equal(authUrl.searchParams.get('scope'), 'XboxLive.signin');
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
    let includeIdToken = true;
    let mcProfileOwned = true;
    let capturedTokenParams: URLSearchParams | null = null;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url.includes('login.microsoftonline.com')) {
        capturedTokenParams = new URLSearchParams(String(init?.body ?? ''));
        return new Response(
          JSON.stringify({
            access_token: 'ms_tok_123',
            ...(includeIdToken
              ? {
                  id_token: `hdr.${Buffer.from(JSON.stringify({sub: 'ms_chain_sub_99'})).toString('base64url')}.sig`,
                }
              : {}),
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
        if (!mcProfileOwned) {
          return new Response(JSON.stringify({error: 'NOT_FOUND'}), {
            status: 404,
            headers: {'Content-Type': 'application/json'},
          });
        }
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
      assert.equal(capturedTokenParams?.get('scope'), 'XboxLive.signin');
      assert.equal(verified.microsoftSubject, 'ms_chain_sub_99');
      assert.equal(verified.minecraftUuid, '069a79f444e94726a5befca90e38aaf5');
      assert.equal(verified.username, 'NotchTest');
      assert.equal(verified.skinVariant, 'classic');

      // XboxLive.signin without openid omits id_token; subject falls back to xbl:<uhs>
      includeIdToken = false;
      const verifiedNoIdToken = await verifyMicrosoftAndMinecraftJava(config, {
        code: 'auth_code_no_id_token',
        codeVerifier: 'verifier_chain',
        redirectUri: config.microsoft.redirectUri,
      });
      assert.equal(verifiedNoIdToken.microsoftSubject, 'xbl:uhs_999');
      assert.equal(verifiedNoIdToken.minecraftUuid, '069a79f444e94726a5befca90e38aaf5');

      // Unowned account without id_token still resolves Xbox Live subject and returns minecraft.ok=false
      mcProfileOwned = false;
      const unownedOutcome = await authenticateMicrosoftAndCheckMinecraft(config, {
        code: 'auth_code_unowned',
        codeVerifier: 'verifier_chain',
        redirectUri: config.microsoft.redirectUri,
      });
      assert.equal(unownedOutcome.microsoftSubject, 'xbl:uhs_999');
      assert.equal(unownedOutcome.minecraft.ok, false);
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
      assert.equal(cb.status, 400);
      assert.match(cb.text, /Minecraft Java|does not own Minecraft/i);

      const me = await apiFetch(u, msJar, '/api/v1/auth/me');
      assert.equal(me.status, 200);
      assert.equal(me.json.account, null);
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
        scope: 'XboxLive.signin',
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
      const createdTkt = tktRes.json.ticket as {id: string; ticketCode?: string};
      const ticketId = createdTkt.id;
      const ticketDisplayCode = createdTkt.ticketCode ?? ticketId;
      assert.equal(ticketDisplayCode, '#1');
      assert.equal(sentSupportEmails.includes(ticketDisplayCode), true);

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

      // Link verified Minecraft identity to TargetPlayer (canonical UUID entitlement owner)
      const mcLinkTarget = await linkOrSignInWithMicrosoftAndMinecraft(opsDb, {
        mode: 'link',
        sessionUserId: targetUserId,
        microsoftSubject: 'ms-sub-target-19',
        minecraftUuid: '11111111111111111111111111111119',
        username: 'TargetPlayer',
        skinUrl: 'https://mc-heads.net/avatar/11111111111111111111111111111119/96',
        skinVariant: 'classic',
      });
      assert.equal(mcLinkTarget.ok, true);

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
      assert.equal(sentReplies.includes(ticketDisplayCode), true);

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

  await t.test('22. Microsoft OAuth trims env quotes/whitespace, enforces XboxLive.signin scope (rejecting bare offline_access & empty values), preserves consumers default & production redirect URI, and diagnoses AADSTS7000215/AADSTS70011 without leaking secrets', async () => {
    const prevEnv = {...process.env};
    let uuidCfg: ServerConfig;
    let valueCfg: ServerConfig;
    try {
      process.env = {
        ...prevEnv,
        NODE_ENV: 'test',
        MICROSOFT_CLIENT_ID: '  "eacfd73b-93b5-4f1c-81ec-889620103c1f"  ',
        MICROSOFT_CLIENT_SECRET: '  "12345678-1234-1234-1234-1234567890ab"  ',
        MICROSOFT_SCOPE: '   ',
        MICROSOFT_REDIRECT_URI: 'https://mapleclient.net/api/auth/microsoft/callback',
      };
      delete process.env.MICROSOFT_TENANT_ID;
      delete process.env.MICROSOFT_OAUTH_SCOPE;

      uuidCfg = loadServerConfig();
      assert.equal(uuidCfg.microsoft.clientId, 'eacfd73b-93b5-4f1c-81ec-889620103c1f');
      assert.equal(uuidCfg.microsoft.clientSecret, '12345678-1234-1234-1234-1234567890ab');
      assert.equal(uuidCfg.microsoft.tenantId, 'consumers');
      assert.equal(uuidCfg.microsoft.scope, 'XboxLive.signin');
      assert.equal(uuidCfg.microsoft.redirectUri, 'https://mapleclient.net/api/auth/microsoft/callback');
      assert.equal(uuidCfg.microsoft.secretFormatLooksLikeId, true);

      // Incorrect bare `offline_access` (or `XboxLive.signin offline_access`) must never be emitted
      process.env.MICROSOFT_CLIENT_SECRET = '  vAlId~EnTrA.Secret_Value_9988  ';
      process.env.MICROSOFT_SCOPE = '  "XboxLive.signin   offline_access"  ';
      valueCfg = loadServerConfig();
      assert.equal(valueCfg.microsoft.clientSecret, 'vAlId~EnTrA.Secret_Value_9988');
      assert.equal(valueCfg.microsoft.scope, 'XboxLive.signin');
      assert.equal(valueCfg.microsoft.secretFormatLooksLikeId, false);

      assert.equal(normalizeMicrosoftScope(''), 'XboxLive.signin');
      assert.equal(normalizeMicrosoftScope('   '), 'XboxLive.signin');
      assert.equal(normalizeMicrosoftScope('offline_access'), 'XboxLive.signin');
      assert.equal(normalizeMicrosoftScope('XboxLive.signin offline_access'), 'XboxLive.signin');
      assert.equal(normalizeMicrosoftScope('XboxLive.signin XboxLive.offline_access'), 'XboxLive.signin XboxLive.offline_access');
      assert.equal(normalizeMicrosoftScope('xboxlive.offline_access'), 'XboxLive.signin XboxLive.offline_access');

      const authUrl = new URL(
        buildMicrosoftAuthorizeUrl(
          {
            ...valueCfg,
            microsoft: {...valueCfg.microsoft, scope: ''},
          },
          {
            state: 'ms_state_123',
            codeChallenge: 'ms_challenge_123',
            redirectUri: valueCfg.microsoft.redirectUri,
          },
        ),
      );
      assert.equal(authUrl.origin, 'https://login.microsoftonline.com');
      assert.equal(authUrl.pathname, '/consumers/oauth2/v2.0/authorize');
      assert.equal(authUrl.searchParams.get('scope'), 'XboxLive.signin');
      assert.equal(
        authUrl.searchParams.get('redirect_uri'),
        'https://mapleclient.net/api/auth/microsoft/callback',
      );

      // Even if someone passes bare offline_access on config object, authorize URL strips it
      const strippedAuthUrl = new URL(
        buildMicrosoftAuthorizeUrl(
          {
            ...valueCfg,
            microsoft: {...valueCfg.microsoft, scope: 'XboxLive.signin offline_access'},
          },
          {
            state: 'ms_state_456',
            codeChallenge: 'ms_challenge_456',
            redirectUri: valueCfg.microsoft.redirectUri,
          },
        ),
      );
      assert.equal(strippedAuthUrl.searchParams.get('scope'), 'XboxLive.signin');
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

      globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
        const sentParams = new URLSearchParams(String(init?.body ?? ''));
        assert.equal(sentParams.get('scope'), 'XboxLive.signin');
        assert.equal(
          sentParams.get('redirect_uri'),
          'https://mapleclient.net/api/auth/microsoft/callback',
        );
        return new Response(
          JSON.stringify({
            error: 'invalid_scope',
            error_description:
              "AADSTS70011: The provided value for the input parameter 'scope' is not valid.",
          }),
          {status: 400, headers: {'Content-Type': 'application/json'}},
        );
      }) as typeof fetch;

      await assert.rejects(
        () =>
          exchangeMicrosoftCodeForToken(valueCfg, {
            code: 'auth_code_bad_scope',
            codeVerifier: 'verifier_123',
            redirectUri: valueCfg.microsoft.redirectUri,
          }),
        (err: Error) => {
          assert.match(err.message, /AADSTS70011/);
          assert.match(err.message, /XboxLive\.signin/);
          assert.match(err.message, /consumers/);
          assert.equal(err.message.includes('vAlId~EnTrA.Secret_Value_9988'), false);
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
      const slashUserId = (verEmailRes.json.account as {id: string}).id;
      const mcLinkSlash = await linkOrSignInWithMicrosoftAndMinecraft(botDb, {
        mode: 'link',
        sessionUserId: slashUserId,
        microsoftSubject: 'ms-sub-slash-24',
        minecraftUuid: '24242424242424242424242424242424',
        username: 'SlashPlayer',
        skinUrl: 'https://mc-heads.net/avatar/24242424242424242424242424242424/96',
        skinVariant: 'classic',
      });
      assert.equal(mcLinkSlash.ok, true);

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

      // 6. /profile returns verified handle & Maple Leaf's balance without leaking email/secrets
      const profileRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {name: 'profile'},
      });
      assert.equal(profileRes.status, 200);
      assert.match(profileRes.text, /@SlashPlayer/);
      assert.match(profileRes.text, /3,000 Maple Shards/);
      assert.equal(profileRes.text.includes('slash@mapleclient.net'), false);
      assert.equal(profileRes.text.includes('test-discord-bot-token'), false);

      // 7. /rewards reads real backend Maple Leaf's & payment records, ignoring tampered options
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
      assert.match(rewardsRes.text, /\*\*3,000\*\* Maple Shards/);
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

      // Verify /link exposes the optional code parameter with bounds accepting raw 6-hex and pasted "/link code:MPL-XXXXXX"
      const linkCmdDef = DISCORD_SLASH_COMMANDS.find((c) => c.name === 'link');
      const codeOptDef = linkCmdDef?.options?.find((o) => o.name === 'code' && o.type === 3 && o.required === false);
      assert.ok(codeOptDef);
      assert.ok((codeOptDef.min_length ?? 0) <= 6);
      assert.ok((codeOptDef.max_length ?? 0) >= '/link code:MPL-1A2B3C'.length);

      // Verify normalization covers copy-paste quirks without loosening strict format matching
      assert.equal(normalizeDiscordLinkCodeInput('MPL-1a2b3c'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('mpl 1a2b3c'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('MPL1A2B3C'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('MPL–1a2b3c'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('MPL_1a2b3c'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('1a2b3c'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('`\u200BMPL-1A2B3C\u00A0`'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('code:MPL-1A2B3C'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('/link code:MPL-1A2B3C'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('/link 1a2b3c'), 'MPL-1A2B3C');
      assert.equal(normalizeDiscordLinkCodeInput('not-a-code'), null);
      assert.equal(normalizeDiscordLinkCodeInput('MPL-1A2B3C extra'), null);
      assert.equal(normalizeDiscordLinkCodeInput('MPL-12345'), null);
      assert.equal(normalizeDiscordLinkCodeInput('MPL-GGGGGG'), null);

      // 11. Website-generated MPL-XXXXXX code can be redeemed directly via /link code:<CODE>
      const webCodeRes = await apiFetch(u, secondJar, '/api/v1/discord/link-code', {method: 'POST'});
      assert.equal(webCodeRes.status, 200);
      const webCode = webCodeRes.json.code as string;
      assert.match(webCode, /^MPL-[A-F0-9]{6}$/);

      // Malformed code returns clear ephemeral error
      const invalidCodeLink = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: otherDiscordUser},
        data: {
          name: 'link',
          options: [{name: 'code', type: 3, value: 'not-a-code'}],
        },
      });
      assert.equal(invalidCodeLink.status, 200);
      assert.match(invalidCodeLink.text, /Invalid link code format/i);

      // Nonexistent valid-format code returns clear "not found" message
      const missingCodeLink = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: otherDiscordUser},
        data: {
          name: 'link',
          options: [{name: 'code', type: 3, value: 'MPL-000000'}],
        },
      });
      assert.equal(missingCodeLink.status, 200);
      assert.match(missingCodeLink.text, /not found/i);

      // Pasted "/link code:<lowercase>" with invisible whitespace links immediately
      const codeLinkRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: otherDiscordUser},
        data: {
          name: 'link',
          options: [{name: 'code', type: 3, value: ` /link code:\u200B${webCode.toLowerCase()} `}],
        },
      });
      assert.equal(codeLinkRes.status, 200);
      assert.match(codeLinkRes.text, /Discord Account Linked/i);
      assert.match(codeLinkRes.text, /@OtherPlayer/);

      // Replay of the same code is rejected with clear "already been used" message
      const replayCodeLink = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: otherDiscordUser},
        data: {
          name: 'link',
          options: [{name: 'code', type: 3, value: webCode}],
        },
      });
      assert.equal(replayCodeLink.status, 200);
      assert.match(replayCodeLink.text, /already been used/i);

      // Raw 6-char hex re-verification for the same linked user works cleanly
      const rawHexRes = await apiFetch(u, secondJar, '/api/v1/discord/link-code', {method: 'POST'});
      assert.equal(rawHexRes.status, 200);
      const rawHex = (rawHexRes.json.code as string).replace(/^MPL-/, '');
      const rawHexLinkRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: otherDiscordUser},
        data: {
          name: 'link',
          options: [{name: 'code', type: 3, value: rawHex}],
        },
      });
      assert.equal(rawHexLinkRes.status, 200);
      assert.match(rawHexLinkRes.text, /Discord Account Linked/i);

      // Expired code returns clear expiration error
      const expiredCodeRes = await apiFetch(u, secondJar, '/api/v1/discord/link-code', {method: 'POST'});
      assert.equal(expiredCodeRes.status, 200);
      const expiredCode = expiredCodeRes.json.code as string;
      await botDb.execute(`UPDATE discord_link_codes SET expires_at = $1 WHERE code = $2`, [
        new Date(Date.now() - 60_000).toISOString(),
        expiredCode,
      ]);
      const expiredLinkRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: otherDiscordUser},
        data: {
          name: 'link',
          options: [{name: 'code', type: 3, value: expiredCode}],
        },
      });
      assert.equal(expiredLinkRes.status, 200);
      assert.match(expiredLinkRes.text, /expired/i);

      // Different Discord user cannot hijack an already-linked Maple account using a fresh code
      const conflictCodeRes = await apiFetch(u, secondJar, '/api/v1/discord/link-code', {method: 'POST'});
      assert.equal(conflictCodeRes.status, 200);
      const conflictCode = conflictCodeRes.json.code as string;
      const conflictLinkRes = await postInteraction(u, {
        type: 2,
        guild_id: botCfg.discord.guildId,
        member: {user: discordInvoker},
        data: {
          name: 'link',
          options: [{name: 'code', type: 3, value: conflictCode}],
        },
      });
      assert.equal(conflictLinkRes.status, 200);
      assert.match(conflictLinkRes.text, /different Discord account linked/i);

      // Slow Discord role sync aborts cleanly via timeoutMs without exceeding Discord's 3s deadline
      const timeoutCodeRes = await apiFetch(u, secondJar, '/api/v1/discord/link-code', {method: 'POST'});
      assert.equal(timeoutCodeRes.status, 200);
      const timeoutCode = timeoutCodeRes.json.code as string;
      const slowStart = Date.now();
      const slowRes = await handleDiscordInteraction({
        config: {
          ...botCfg,
          discord: {
            ...botCfg.discord,
            discordLinkedRoleId: 'role_slow_test',
          },
        },
        db: botDb,
        payload: {
          type: 2,
          guild_id: botCfg.discord.guildId,
          member: {user: otherDiscordUser},
          data: {
            name: 'link',
            options: [{name: 'code', type: 3, value: timeoutCode}],
          },
        },
        fetchImpl: ((_input: string | URL | Request, init?: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            const onAbort = () => {
              const abortErr = new Error('The operation was aborted.');
              abortErr.name = 'AbortError';
              reject(abortErr);
            };
            if (init?.signal?.aborted) {
              onAbort();
              return;
            }
            init?.signal?.addEventListener('abort', onAbort, {once: true});
            const tmr = setTimeout(() => resolve(new Response(null, {status: 204})), 5000);
            init?.signal?.addEventListener('abort', () => clearTimeout(tmr), {once: true});
          })) as typeof fetch,
      });
      const slowElapsedMs = Date.now() - slowStart;
      assert.equal(slowRes.status, 200);
      assert.ok(slowElapsedMs < 2500, `Expected interaction to respond within 2.5s, got ${slowElapsedMs}ms`);
      assert.match(JSON.stringify(slowRes.body), /Discord Account Linked/i);
      assert.match(JSON.stringify(slowRes.body), /Role Sync Warning/i);

      // Awaited parallel role sync reports assigned role immediately on /link code
      const roleSyncCodeRes = await apiFetch(u, secondJar, '/api/v1/discord/link-code', {method: 'POST'});
      assert.equal(roleSyncCodeRes.status, 200);
      const roleSyncCode = roleSyncCodeRes.json.code as string;
      const roleCalls: string[] = [];
      const roleSyncRes = await handleDiscordInteraction({
        config: {
          ...botCfg,
          discord: {
            ...botCfg.discord,
            discordLinkedRoleId: 'role_dc_linked',
            minecraftLinkedRoleId: 'role_mc_linked',
          },
        },
        db: botDb,
        payload: {
          type: 2,
          guild_id: botCfg.discord.guildId,
          member: {user: otherDiscordUser},
          data: {
            name: 'link',
            options: [{name: 'code', type: 3, value: roleSyncCode}],
          },
        },
        fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
          roleCalls.push(`${init?.method ?? 'GET'} ${String(input)}`);
          return new Response(null, {status: 204});
        }) as typeof fetch,
      });
      assert.equal(roleSyncRes.status, 200);
      assert.match(JSON.stringify(roleSyncRes.body), /Roles Synced.*Discord Linked/i);
      assert.ok(roleCalls.some((c) => c.startsWith('PUT ') && c.endsWith('/roles/role_dc_linked')));

      // Missing matching roles surfaces clear guidance instead of silent no-op
      const noRolesCodeRes = await apiFetch(u, secondJar, '/api/v1/discord/link-code', {method: 'POST'});
      assert.equal(noRolesCodeRes.status, 200);
      const noRolesCode = noRolesCodeRes.json.code as string;
      const noRolesRes = await handleDiscordInteraction({
        config: {
          ...botCfg,
          discord: {
            ...botCfg.discord,
            discordLinkedRoleId: null,
            minecraftLinkedRoleId: null,
            maplePlusRoleId: null,
          },
        },
        db: botDb,
        payload: {
          type: 2,
          guild_id: botCfg.discord.guildId,
          member: {user: otherDiscordUser},
          data: {
            name: 'link',
            options: [{name: 'code', type: 3, value: noRolesCode}],
          },
        },
        fetchImpl: (async () => new Response(JSON.stringify([]), {status: 200})) as typeof fetch,
      });
      assert.equal(noRolesRes.status, 200);
      assert.match(JSON.stringify(noRolesRes.body), /No matching Discord roles found/i);

      // Confirm DB reflects the linked Discord identity for OtherPlayer
      const linkedOther = await botDb.queryOne<{discord_user_id: string}>(
        `SELECT d.discord_user_id
         FROM linked_discord_identities d
         INNER JOIN maple_users u ON u.id = d.user_id
         WHERE u.handle = 'OtherPlayer'`,
      );
      assert.equal(linkedOther?.discord_user_id, otherDiscordUser.id);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await botDb.close();
    }
  });

  await t.test('25. Discord Linked role, auto-join consent flow, Minecraft Linked verification & revocation', async () => {
    clearDiscordRoleCache();

    const DISCORD_ROLE_ID = 'role_discord_linked_001';
    const MINECRAFT_ROLE_ID = 'role_minecraft_linked_002';
    const GUILD_ID = '1569124808476856412';

    let isGuildMember = true;
    const assignedRoles = new Set<string>();
    const discordApiCalls: {method: string; url: string}[] = [];

    let mcScenario: 'owned' | 'unowned' = 'owned';
    let discordGrantsJoin = true;

    const testCfg = buildTestConfig();
    const roleDb = createDatabase(testCfg);
    await runMigrations(roleDb);

    const {app: roleApp} = await createMapleApp({
      config: testCfg,
      db: roleDb,
      skipFrontend: true,
      mailerHooks: {
        sendVerification: async () => ({sent: true, provider: 'smtp'}),
        sendPasswordReset: async () => ({sent: true, provider: 'smtp'}),
      },
      oauthOverrides: {
        exchangeDiscord: async () => ({
          discordUserId: '777000111222333444',
          username: 'role_tester',
          globalName: 'Role Tester',
          avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
          accessToken: 'discord-user-oauth-token',
          grantedScopes: discordGrantsJoin ? ['identify', 'guilds.join'] : ['identify'],
        }),
        authenticateMicrosoft: async () => {
          if (mcScenario === 'unowned') {
            return {
              microsoftSubject: 'ms_sub_role_test_001',
              microsoftLabel: 'UnownedUser',
              minecraft: {
                ok: false,
                reason:
                  'This Microsoft account does not own Minecraft: Java Edition (no Mojang Java profile found).',
              },
            };
          }
          return {
            microsoftSubject: 'ms_sub_role_test_001',
            microsoftLabel: 'VerifiedMapleUser',
            minecraft: {
              ok: true,
              profile: {
                minecraftUuid: '8667ba71b85a4004af54457a9734eed7',
                username: 'VerifiedMapleUser',
                skinUrl: 'https://mc-heads.net/avatar/8667ba71b85a4004af54457a9734eed7/96',
                skinVariant: 'classic',
              },
            },
          };
        },
      },
    });

    const roleSrv = await new Promise<ReturnType<typeof roleApp.listen>>((resolve) => {
      const s = roleApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = roleSrv.address() as AddressInfo;
    const u = `http://127.0.0.1:${addr.port}`;

    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(input);
      if (urlStr.startsWith(`https://discord.com/api/v10/guilds/${GUILD_ID}`)) {
        const method = (init?.method ?? 'GET').toUpperCase();
        discordApiCalls.push({method, url: urlStr});

        if (urlStr.endsWith('/roles') && method === 'GET') {
          return new Response(
            JSON.stringify([
              {id: DISCORD_ROLE_ID, name: 'Discord Linked'},
              {id: MINECRAFT_ROLE_ID, name: 'Minecraft Linked'},
            ]),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }

        if (/\/members\/[^/]+$/.test(urlStr) && method === 'GET') {
          if (isGuildMember) {
            return new Response(JSON.stringify({user: {id: '777000111222333444'}}), {status: 200});
          }
          return new Response(JSON.stringify({message: 'Unknown Member'}), {status: 404});
        }

        if (/\/members\/[^/]+$/.test(urlStr) && method === 'PUT') {
          isGuildMember = true;
          return new Response(JSON.stringify({joined: true}), {status: 201});
        }

        const roleMatch = urlStr.match(/\/members\/[^/]+\/roles\/([^/]+)$/);
        if (roleMatch) {
          const roleId = roleMatch[1];
          if (method === 'PUT') {
            assignedRoles.add(roleId);
            return new Response(null, {status: 204});
          }
          if (method === 'DELETE') {
            assignedRoles.delete(roleId);
            return new Response(null, {status: 204});
          }
        }
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const completeDiscordOAuth = async (jar: CookieJar) => {
      const startRes = await apiFetch(u, jar, '/api/v1/oauth/discord/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'link'}),
      });
      assert.equal(startRes.status, 200);
      const authUrl = new URL(startRes.json.authorizationUrl as string);
      assert.equal(authUrl.searchParams.get('scope'), 'identify guilds.join');
      assert.equal(authUrl.searchParams.get('prompt'), 'consent');
      const state = authUrl.searchParams.get('state')!;
      return apiFetch(
        u,
        jar,
        `/api/auth/discord/callback?code=ok_code&state=${encodeURIComponent(state)}`,
      );
    };

    const completeMicrosoftOAuth = async (jar: CookieJar, mode: 'link' | 'login' = 'link') => {
      const startRes = await apiFetch(u, jar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode}),
      });
      assert.equal(startRes.status, 200);
      const state = new URL(startRes.json.authorizationUrl as string).searchParams.get('state')!;
      return apiFetch(
        u,
        jar,
        `/api/auth/microsoft/callback?code=ms_code&state=${encodeURIComponent(state)}`,
      );
    };

    try {
      const jar = new CookieJar();
      const regRes = await apiFetch(u, jar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'RoleTester',
          email: 'roletester@mapleclient.net',
          password: 'RolePassword!1',
        }),
      });
      assert.equal(regRes.status, 201);

      // A. Already a server member -> skips PUT /members/:id and assigns Discord Linked only
      isGuildMember = true;
      discordApiCalls.length = 0;
      const linkExistingMember = await completeDiscordOAuth(jar);
      assert.equal(linkExistingMember.status, 200);
      assert.equal(
        discordApiCalls.some((c) => c.method === 'PUT' && /\/members\/[^/]+$/.test(c.url)),
        false,
      );
      assert.equal(assignedRoles.has(DISCORD_ROLE_ID), true);
      assert.equal(assignedRoles.has(MINECRAFT_ROLE_ID), false);

      // B. Unlink Discord -> removes Discord Linked role
      const unlink1 = await apiFetch(u, jar, '/api/v1/account/links/discord', {method: 'DELETE'});
      assert.equal(unlink1.status, 200);
      assert.equal(assignedRoles.has(DISCORD_ROLE_ID), false);

      // C. Declining consent (?error=access_denied) -> never joins server or assigns roles
      discordApiCalls.length = 0;
      const declinedStart = await apiFetch(u, jar, '/api/v1/oauth/discord/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'link'}),
      });
      assert.equal(declinedStart.status, 200);
      const declinedState = new URL(declinedStart.json.authorizationUrl as string).searchParams.get(
        'state',
      )!;
      const declinedCb = await apiFetch(
        u,
        jar,
        `/api/auth/discord/callback?error=access_denied&state=${encodeURIComponent(declinedState)}`,
      );
      assert.equal(declinedCb.status, 400);
      assert.match(declinedCb.text, /cancelled or denied/i);
      assert.equal(discordApiCalls.length, 0);
      assert.equal(assignedRoles.has(DISCORD_ROLE_ID), false);

      // D. Not a guild member + granted identify + guilds.join -> joins guild then assigns Discord Linked
      isGuildMember = false;
      discordGrantsJoin = true;
      discordApiCalls.length = 0;
      const autoJoinCb = await completeDiscordOAuth(jar);
      assert.equal(autoJoinCb.status, 200);
      assert.equal(
        discordApiCalls.some((c) => c.method === 'PUT' && /\/members\/[^/]+$/.test(c.url)),
        true,
      );
      assert.equal(isGuildMember, true);
      assert.equal(assignedRoles.has(DISCORD_ROLE_ID), true);
      assert.equal(assignedRoles.has(MINECRAFT_ROLE_ID), false);

      // E. Unverified / non-owning Microsoft account fails linking -> Minecraft Linked NEVER granted
      mcScenario = 'unowned';
      const unownedLink = await completeMicrosoftOAuth(jar, 'link');
      assert.equal(unownedLink.status, 400);
      assert.match(unownedLink.text, /does not own Minecraft: Java Edition/i);
      assert.equal(assignedRoles.has(MINECRAFT_ROLE_ID), false);
      assert.equal(assignedRoles.has(DISCORD_ROLE_ID), true);

      // F. Verified Minecraft Java ownership via Microsoft -> grants Minecraft Linked
      mcScenario = 'owned';
      const verifiedLink = await completeMicrosoftOAuth(jar, 'link');
      assert.equal(verifiedLink.status, 200);
      assert.equal(assignedRoles.has(MINECRAFT_ROLE_ID), true);
      assert.equal(assignedRoles.has(DISCORD_ROLE_ID), true);

      // G. Ownership revocation (Mojang reports MS account no longer owns Java) -> removes Minecraft Linked
      mcScenario = 'unowned';
      const revokedAttempt = await completeMicrosoftOAuth(jar, 'link');
      assert.equal(revokedAttempt.status, 400);
      assert.match(revokedAttempt.text, /does not own Minecraft: Java Edition/i);
      assert.equal(assignedRoles.has(MINECRAFT_ROLE_ID), false);
      assert.equal(assignedRoles.has(DISCORD_ROLE_ID), true);

      // H. Re-verify ownership and then unlink Minecraft -> removes Minecraft Linked role cleanly
      mcScenario = 'owned';
      const reverified = await completeMicrosoftOAuth(jar, 'link');
      assert.equal(reverified.status, 200);
      assert.equal(assignedRoles.has(MINECRAFT_ROLE_ID), true);

      const unlinkMc = await apiFetch(u, jar, '/api/v1/account/links/minecraft', {
        method: 'DELETE',
      });
      assert.equal(unlinkMc.status, 200);
      assert.equal(assignedRoles.has(MINECRAFT_ROLE_ID), false);
      assert.equal(assignedRoles.has(DISCORD_ROLE_ID), true);
    } finally {
      globalThis.fetch = realFetch;
      clearDiscordRoleCache();
      await new Promise<void>((resolve) => roleSrv.close(() => resolve()));
      await roleDb.close();
    }
  });

  await t.test('26. Admin Clear All Maple Shards, Audit Logs, RBAC, and zero staff login rewards', async () => {
    const adminJar = new CookieJar();
    const adminEmail = 'admin@mapleclient.net';
    const adminPass = 'AdminPass!123';

    // Register & login as configured root staff email -> auto-granted admin with 0 Maple Leaf's
    const adminReg = await apiFetch(baseUrl, adminJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'ClearAdmin',
        email: adminEmail,
        password: adminPass,
      }),
    });
    assert.equal(adminReg.status, 201);
    assert.equal((adminReg.json.account as {role: string}).role, 'admin');
    assert.equal((adminReg.json.account as {shardsBalance: number}).shardsBalance, 0);

    // Public staff passcode claim endpoint is disabled and returns 404
    const adminClaim = await apiFetch(baseUrl, adminJar, '/api/v1/staff/claim', {
      method: 'POST',
      body: JSON.stringify({passcode: 'staff-passcode-999'}),
    });
    assert.equal(adminClaim.status, 404);

    // Staff status returns 200 for authorized admin
    const adminStatus = await apiFetch(baseUrl, adminJar, '/api/v1/staff/status');
    assert.equal(adminStatus.status, 200);
    assert.equal((adminStatus.json as {isStaff: boolean}).isStaff, true);

    await apiFetch(baseUrl, adminJar, '/api/v1/auth/logout', {method: 'POST'});
    const adminRelogin = await apiFetch(baseUrl, adminJar, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({email: adminEmail, password: adminPass}),
    });
    assert.equal(adminRelogin.status, 200);
    assert.equal((adminRelogin.json.account as {shardsBalance: number}).shardsBalance, 0);

    // Create ordinary player with 3,500 Maple Shards
    const playerJar = new CookieJar();
    const playerReg = await apiFetch(baseUrl, playerJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'TargetWalletUser',
        email: 'targetwallet@mapleclient.net',
        password: 'TargetPassword!1',
      }),
    });
    assert.equal(playerReg.status, 201);
    const targetUserId = (playerReg.json.account as {id: string}).id;
    const mcLinkWallet = await linkOrSignInWithMicrosoftAndMinecraft(db, {
      mode: 'link',
      sessionUserId: targetUserId,
      microsoftSubject: 'ms-sub-wallet-26',
      minecraftUuid: '26262626262626262626262626262626',
      username: 'TargetWalletUser',
      skinUrl: 'https://mc-heads.net/avatar/26262626262626262626262626262626/96',
      skinVariant: 'classic',
    });
    assert.equal(mcLinkWallet.ok, true);

    const grantRes = await apiFetch(baseUrl, adminJar, '/api/v1/staff/payments', {
      method: 'POST',
      body: JSON.stringify({
        playerIdentifier: 'TargetWalletUser',
        bundleId: 'shards-3000',
        bundleName: 'Builder Pack',
        shardsAmount: 3500,
        amountCents: 1050,
        currency: 'USD',
        provider: 'manual_grant',
        status: 'completed',
        notes: 'Initial balance for clear-all test',
      }),
    });
    assert.equal(grantRes.status, 201);

    // Unauthenticated & ordinary user attempts must fail cleanly (401 / 403)
    const unauthClear = await fetch(`${baseUrl}/api/v1/staff/players/${targetUserId}/clear-shards`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({reason: 'Unauthorized'}),
    });
    assert.equal(unauthClear.status, 401);

    const playerClearAttempt = await apiFetch(
      baseUrl,
      playerJar,
      `/api/v1/staff/players/${targetUserId}/clear-shards`,
      {
        method: 'POST',
        body: JSON.stringify({reason: 'Privilege escalation attempt'}),
      },
    );
    assert.equal(playerClearAttempt.status, 403);

    const playerAuditAttempt = await apiFetch(baseUrl, playerJar, '/api/v1/staff/audit-logs');
    assert.equal(playerAuditAttempt.status, 403);

    // Verify balance untouched
    const meBefore = await apiFetch(baseUrl, playerJar, '/api/v1/auth/me');
    assert.equal((meBefore.json.account as {shardsBalance: number}).shardsBalance, 3500);

    // Authorized staff executes Clear All Maple Shards
    const clearRes = await apiFetch(
      baseUrl,
      adminJar,
      `/api/v1/staff/players/${targetUserId}/clear-shards`,
      {
        method: 'POST',
        body: JSON.stringify({reason: 'Chargeback settlement'}),
      },
    );
    assert.equal(clearRes.status, 200);
    const clearedDetail = clearRes.json.player as {
      shardsBalance: number;
      auditLogs: {
        actionType: string;
        actorHandle: string;
        targetUserId: string;
        targetHandle: string;
        previousBalance: number;
        amountRemoved: number;
        newBalance: number;
        reason: string | null;
        createdAtIso: string;
      }[];
    };
    assert.equal(clearedDetail.shardsBalance, 0);
    assert.ok(clearedDetail.auditLogs.length >= 1);
    const entry = clearedDetail.auditLogs[0];
    assert.equal(entry.actionType, 'clear_shards_balance');
    assert.equal(entry.actorHandle, 'ClearAdmin');
    assert.equal(entry.targetUserId, targetUserId);
    assert.equal(entry.targetHandle, 'TargetWalletUser');
    assert.equal(entry.previousBalance, 3500);
    assert.equal(entry.amountRemoved, 3500);
    assert.equal(entry.newBalance, 0);
    assert.equal(entry.reason, 'Chargeback settlement');
    assert.ok(Date.parse(entry.createdAtIso) > 0);

    // Player /me immediately reflects 0 Shards
    const meAfter = await apiFetch(baseUrl, playerJar, '/api/v1/auth/me');
    assert.equal((meAfter.json.account as {shardsBalance: number}).shardsBalance, 0);

    // Global staff audit-logs endpoint contains the entry
    const auditListRes = await apiFetch(baseUrl, adminJar, '/api/v1/staff/audit-logs');
    assert.equal(auditListRes.status, 200);
    const logs = auditListRes.json.auditLogs as typeof clearedDetail.auditLogs;
    assert.ok(
      logs.some(
        (l) =>
          l.targetUserId === targetUserId &&
          l.amountRemoved === 3500 &&
          l.previousBalance === 3500 &&
          l.newBalance === 0 &&
          l.reason === 'Chargeback settlement',
      ),
    );

    // Clearing again when balance is already 0 remains safe & atomic (0 removed, balance 0)
    const clearEmptyRes = await apiFetch(
      baseUrl,
      adminJar,
      `/api/v1/staff/players/${targetUserId}/clear-shards`,
      {
        method: 'POST',
        body: JSON.stringify({reason: 'Duplicate attempt'}),
      },
    );
    assert.equal(clearEmptyRes.status, 200);
    const secondAudit = clearEmptyRes.json.auditLog as {
      previousBalance: number;
      amountRemoved: number;
      newBalance: number;
    };
    assert.equal(secondAudit.previousBalance, 0);
    assert.equal(secondAudit.amountRemoved, 0);
    assert.equal(secondAudit.newBalance, 0);
  });

  await t.test('28. Support tickets require authentication (401 for guests) and Accessibility preferences endpoint enforces staff roles', async () => {
    const sentTicketIds: string[] = [];
    const cfg = buildTestConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);
    const created = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      supportMailerHooks: {
        sendSupportTicket: async (_config, ticket) => {
          sentTicketIds.push(`${ticket.ticketId}:${ticket.accountHandle ?? ''}`);
          return {inboxSent: true, confirmationSent: true};
        },
      },
    });
    const server = await new Promise<ReturnType<typeof created.app.listen>>((resolve) => {
      const s = created.app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      // 1. Unauthenticated guest cannot submit a support ticket
      const guestTicketRes = await fetch(`${baseUrl}/api/v1/support/tickets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({
          senderName: 'GuestUser',
          senderEmail: 'guest@example.com',
          category: 'Account & Login',
          subject: 'Guest ticket attempt',
          message: 'Trying to open a ticket without signing in.',
        }),
      });
      assert.equal(guestTicketRes.status, 401);
      assert.equal(sentTicketIds.length, 0);

      // 2. Unauthenticated guest cannot read/write staff accessibility settings
      const guestA11yGet = await fetch(`${baseUrl}/api/v1/staff/accessibility`);
      assert.equal(guestA11yGet.status, 401);

      const guestA11yPut = await fetch(`${baseUrl}/api/v1/staff/accessibility`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({textScale: 130, highContrast: true, reducedMotion: false}),
      });
      assert.equal(guestA11yPut.status, 401);

      // 3. Register ordinary player account
      const playerJar = new CookieJar();
      const playerReg = await apiFetch(baseUrl, playerJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'RegularPlayer',
          email: 'regular@example.com',
          password: 'PlayerPass!1',
        }),
      });
      assert.equal(playerReg.status, 201);
      const playerAccount = playerReg.json.account as {id: string; handle: string; role: string};
      assert.equal(playerAccount.role, 'player');

      // Player CAN create a support ticket when logged in
      const playerTicketRes = await apiFetch(baseUrl, playerJar, '/api/v1/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'RegularPlayer',
          senderEmail: 'regular@example.com',
          category: 'Account & Login',
          subject: 'Authenticated ticket succeeds',
          message: 'Opening a ticket after registering and signing in.',
        }),
      });
      assert.equal(playerTicketRes.status, 201);
      const createdTicket = playerTicketRes.json.ticket as {
        id: string;
        ticketCode?: string;
        userId: string;
        senderName: string;
      };
      assert.equal(createdTicket.userId, playerAccount.id);
      assert.equal(createdTicket.senderName, 'RegularPlayer');
      assert.equal(createdTicket.ticketCode, '#1');
      assert.equal(sentTicketIds.length, 1);
      assert.equal(sentTicketIds[0], `${createdTicket.ticketCode ?? createdTicket.id}:${playerAccount.handle}`);

      const mineRes = await apiFetch(baseUrl, playerJar, '/api/v1/support/tickets/mine');
      assert.equal(mineRes.status, 200);
      assert.equal((mineRes.json.tickets as unknown[]).length, 1);

      // Ordinary player CANNOT access staff accessibility endpoints (403)
      const playerA11yGet = await apiFetch(baseUrl, playerJar, '/api/v1/staff/accessibility');
      assert.equal(playerA11yGet.status, 403);

      const playerA11yPut = await apiFetch(baseUrl, playerJar, '/api/v1/staff/accessibility', {
        method: 'PUT',
        body: JSON.stringify({textScale: 120, highContrast: true, reducedMotion: true}),
      });
      assert.equal(playerA11yPut.status, 403);

      // 4. Register admin account & test simplified accessibility endpoints
      const staffJar = new CookieJar();
      const staffReg = await apiFetch(baseUrl, staffJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'StaffTester',
          email: 'admin@mapleclient.net',
          password: 'StaffPass!1',
        }),
      });
      assert.equal(staffReg.status, 201);
      assert.equal((staffReg.json.account as {role: string}).role, 'admin');

      const initialGet = await apiFetch(baseUrl, staffJar, '/api/v1/staff/accessibility');
      assert.equal(initialGet.status, 200);
      assert.deepEqual(initialGet.json.preferences, {
        textScale: 100,
        highContrast: false,
        reducedMotion: false,
        updatedAtIso: null,
      });

      const updateRes = await apiFetch(baseUrl, staffJar, '/api/v1/staff/accessibility', {
        method: 'PUT',
        body: JSON.stringify({
          textScale: 133,
          highContrast: true,
          reducedMotion: true,
        }),
      });
      assert.equal(updateRes.status, 200);
      const updatedPrefs = updateRes.json.preferences as {
        textScale: number;
        highContrast: boolean;
        reducedMotion: boolean;
        updatedAtIso: string | null;
      };
      assert.equal(updatedPrefs.textScale, 130);
      assert.equal(updatedPrefs.highContrast, true);
      assert.equal(updatedPrefs.reducedMotion, true);
      assert.ok(updatedPrefs.updatedAtIso);

      const persistedGet = await apiFetch(baseUrl, staffJar, '/api/v1/staff/accessibility');
      assert.equal(persistedGet.status, 200);
      assert.deepEqual(persistedGet.json.preferences, updatedPrefs);

      const resetRes = await apiFetch(baseUrl, staffJar, '/api/v1/staff/accessibility', {
        method: 'PUT',
        body: JSON.stringify({
          textScale: 100,
          highContrast: false,
          reducedMotion: false,
        }),
      });
      assert.equal(resetRes.status, 200);
      const resetPrefs = resetRes.json.preferences as {
        textScale: number;
        highContrast: boolean;
        reducedMotion: boolean;
        updatedAtIso: string | null;
      };
      assert.equal(resetPrefs.textScale, 100);
      assert.equal(resetPrefs.highContrast, false);
      assert.equal(resetPrefs.reducedMotion, false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('29. Maple+ subscriptions (pricing/extension/admin) & hidden Panel email-only access control', async () => {
    const cfg = buildTestConfig({
      staff: {
        emails: ['rootowner@mapleclient.net'],
        adminPasscode: 'staff-passcode-999',
      },
    });
    const db = createDatabase(cfg);
    await runMigrations(db);
    const created = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
    });
    const srv = await new Promise<ReturnType<typeof created.app.listen>>((resolve) => {
      const s = created.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      // 1. Register root owner & ordinary player
      const rootJar = new CookieJar();
      const rootReg = await apiFetch(url, rootJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'RootOwner',
          email: 'rootowner@mapleclient.net',
          password: 'RootPassword!1',
        }),
      });
      assert.equal(rootReg.status, 201);
      assert.equal((rootReg.json.account as {role: string}).role, 'admin');

      const playerJar = new CookieJar();
      const playerReg = await apiFetch(url, playerJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'NormalPlayer',
          email: 'normalplayer@mapleclient.net',
          password: 'PlayerPassword!1',
        }),
      });
      assert.equal(playerReg.status, 201);
      assert.equal((playerReg.json.account as {role: string}).role, 'player');
      const playerUserId = (playerReg.json.account as {id: string}).id;

      // 2. Guest & normal player see 404 on /staff/status and /staff/claim, and 401/403 on /panel-access
      const guestStatus = await fetch(`${url}/api/v1/staff/status`);
      assert.equal(guestStatus.status, 404);
      const guestClaim = await fetch(`${url}/api/v1/staff/claim`, {method: 'POST'});
      assert.equal(guestClaim.status, 404);
      const guestPanelAccess = await fetch(`${url}/api/v1/staff/panel-access`);
      assert.equal(guestPanelAccess.status, 401);

      const playerStatus = await apiFetch(url, playerJar, '/api/v1/staff/status');
      assert.equal(playerStatus.status, 404);
      const playerClaim = await apiFetch(url, playerJar, '/api/v1/staff/claim', {
        method: 'POST',
        body: JSON.stringify({passcode: 'anything'}),
      });
      assert.equal(playerClaim.status, 404);
      const playerPanelAccess = await apiFetch(url, playerJar, '/api/v1/staff/panel-access');
      assert.equal(playerPanelAccess.status, 403);

      // 3. Grant Panel access by email to an already-registered player (promotes immediately)
      const grantExisting = await apiFetch(url, rootJar, '/api/v1/staff/panel-access', {
        method: 'POST',
        body: JSON.stringify({email: 'NormalPlayer@mapleclient.net', role: 'staff'}),
      });
      assert.equal(grantExisting.status, 201);

      const promotedMe = await apiFetch(url, playerJar, '/api/v1/auth/me');
      assert.equal(promotedMe.status, 200);
      assert.equal((promotedMe.json.account as {role: string}).role, 'staff');

      // Promoted staff can list panel access, but cannot grant/revoke admin role
      const staffList = await apiFetch(url, playerJar, '/api/v1/staff/panel-access');
      assert.equal(staffList.status, 200);
      const staffGrantAdmin = await apiFetch(url, playerJar, '/api/v1/staff/panel-access', {
        method: 'POST',
        body: JSON.stringify({email: 'someoneelse@mapleclient.net', role: 'admin'}),
      });
      assert.equal(staffGrantAdmin.status, 403);

      // 4. Grant Panel access by email before user registers -> auto-promoted on signup
      const grantFuture = await apiFetch(url, rootJar, '/api/v1/staff/panel-access', {
        method: 'POST',
        body: JSON.stringify({email: 'futuremod@mapleclient.net', role: 'moderator'}),
      });
      assert.equal(grantFuture.status, 201);

      const futureModJar = new CookieJar();
      const futureReg = await apiFetch(url, futureModJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'FutureMod',
          email: 'futuremod@mapleclient.net',
          password: 'FuturePassword!1',
        }),
      });
      assert.equal(futureReg.status, 201);
      assert.equal((futureReg.json.account as {role: string}).role, 'moderator');

      // 5. Revoke Panel access -> demotes existing user back to player
      const revokeRes = await apiFetch(url, rootJar, '/api/v1/staff/panel-access', {
        method: 'DELETE',
        body: JSON.stringify({email: 'normalplayer@mapleclient.net'}),
      });
      assert.equal(revokeRes.status, 200);

      const demotedMe = await apiFetch(url, playerJar, '/api/v1/auth/me');
      assert.equal((demotedMe.json.account as {role: string}).role, 'player');
      const demotedAccess = await apiFetch(url, playerJar, '/api/v1/staff/panel-access');
      assert.equal(demotedAccess.status, 403);

      // 6. Legacy local Maple+ activation endpoint is disabled (410) in favor of verified Tebex checkout
      const guestSub = await fetch(`${url}/api/v1/maple-plus/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({planId: '3m'}),
      });
      assert.equal(guestSub.status, 401);

      const legacyLocalSub = await apiFetch(url, playerJar, '/api/v1/maple-plus/subscribe', {
        method: 'POST',
        body: JSON.stringify({planId: '3m'}),
      });
      assert.equal(legacyLocalSub.status, 410);

      // 7. Admin can grant/revoke Maple+ and Leaf's manually without recording USD received,
      // while staff manual payment creation rejects spoofing provider='tebex'.
      const overviewBeforeGrants = await apiFetch(url, rootJar, '/api/v1/staff/overview');
      assert.equal(overviewBeforeGrants.status, 200);
      const statsBefore = overviewBeforeGrants.json.stats as {
        completedRevenueCents: number;
        completedPaymentsCount: number;
      };

      const mcLink29 = await linkOrSignInWithMicrosoftAndMinecraft(db, {
        mode: 'link',
        sessionUserId: playerUserId,
        microsoftSubject: 'ms-sub-normal-29',
        minecraftUuid: '29292929292929292929292929292929',
        username: 'NormalPlayer',
        skinUrl: 'https://mc-heads.net/avatar/29292929292929292929292929292929/96',
        skinVariant: 'classic',
      });
      assert.equal(mcLink29.ok, true);

      const staffGrantPlus = await apiFetch(
        url,
        rootJar,
        `/api/v1/staff/players/${playerUserId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({maplePlusAction: 'grant_3m', shardsDelta: 500, shardsReason: 'Staff gift'}),
        },
      );
      assert.equal(staffGrantPlus.status, 200);
      assert.equal((staffGrantPlus.json.player as {maplePlus: boolean}).maplePlus, true);
      assert.equal(
        (staffGrantPlus.json.player as {maplePlusActive: boolean}).maplePlusActive,
        true,
      );

      const staffRevokePlus = await apiFetch(
        url,
        rootJar,
        `/api/v1/staff/players/${playerUserId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({maplePlusAction: 'revoke'}),
        },
      );
      assert.equal(staffRevokePlus.status, 200);
      assert.equal((staffRevokePlus.json.player as {maplePlus: boolean}).maplePlus, false);
      assert.equal(
        (staffRevokePlus.json.player as {maplePlusActive: boolean}).maplePlusActive,
        false,
      );

      const manualPayRes = await apiFetch(url, rootJar, '/api/v1/staff/payments', {
        method: 'POST',
        body: JSON.stringify({
          playerIdentifier: 'NormalPlayer',
          bundleId: 'bundle-starter',
          bundleName: 'Starter Bundle',
          shardsAmount: 250,
          amountCents: 999,
          currency: 'USD',
          provider: 'manual_grant',
          status: 'completed',
          notes: 'Manual grant should zero USD',
        }),
      });
      assert.equal(manualPayRes.status, 201);
      const manualPayment = manualPayRes.json.payment as {
        amountCents: number;
        currency: string;
        verificationSource: string;
      };
      assert.equal(manualPayment.amountCents, 0);
      assert.equal(manualPayment.currency, 'NONE');
      assert.equal(manualPayment.verificationSource, 'staff_manual');

      const overviewAfterGrants = await apiFetch(url, rootJar, '/api/v1/staff/overview');
      assert.equal(overviewAfterGrants.status, 200);
      const statsAfterGrants = overviewAfterGrants.json.stats as {
        completedRevenueCents: number;
        completedPaymentsCount: number;
      };
      assert.equal(statsAfterGrants.completedRevenueCents, statsBefore.completedRevenueCents);
      assert.equal(statsAfterGrants.completedPaymentsCount, statsBefore.completedPaymentsCount);

      // Staff cannot forge a Tebex payment record manually
      const spoofedTebexPayRes = await apiFetch(url, rootJar, '/api/v1/staff/payments', {
        method: 'POST',
        body: JSON.stringify({
          playerIdentifier: 'NormalPlayer',
          bundleId: 'bundle-1200',
          bundleName: "1,200 Maple Leaf's Pack",
          shardsAmount: 1200,
          amountCents: 700,
          currency: 'USD',
          provider: 'tebex',
          paymentMethod: 'tebex',
          status: 'completed',
          notes: 'Should be rejected',
        }),
      });
      assert.equal(spoofedTebexPayRes.status, 400);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('30. Tebex Headless API checkout, webhook verification, idempotency, delivery, disputes, and staff audit logs', async () => {
    const webhookSecret = 'whsec_test_maple_secret_9876543210abcdef';
    const publicToken = 'spk3-test-public-token';
    const privateKey = 'priv_test_maple_secret_key';

    // Keep exact existing prices locked in MAPLE_STORE_PRODUCTS
    assert.equal(MAPLE_STORE_PRODUCTS['bundle-1200'].priceCents, 700);
    assert.equal(MAPLE_STORE_PRODUCTS['bundle-3000'].priceCents, 1750);
    assert.equal(MAPLE_STORE_PRODUCTS['bundle-6000'].priceCents, 3400);
    assert.equal(MAPLE_STORE_PRODUCTS['bundle-12000'].priceCents, 6550);
    assert.equal(MAPLE_STORE_PRODUCTS['maple-plus-3m'].priceCents, 1797);
    assert.equal(MAPLE_STORE_PRODUCTS['maple-plus-6m'].priceCents, 3234);
    assert.equal(MAPLE_STORE_PRODUCTS['maple-plus-12m'].priceCents, 4788);

    const cfg = buildTestConfig({
      tebex: {
        publicToken,
        privateKey,
        webhookSecret,
        apiBaseUrl: 'https://headless.tebex.io/api',
        verifyWebhookIp: false,
        packageMappings: {
          'bundle-1200': '61001200',
          'maple-plus-3m': '61003003',
        },
        configured: true,
        webhookConfigured: true,
      },
    });

    const db = createDatabase(cfg);
    await runMigrations(db);

    const tebexCalls: {url: string; auth: string | null; body: Record<string, unknown>}[] = [];
    let basketSeq = 0;

    const mockTebexFetch: typeof fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      tebexCalls.push({
        url: urlStr,
        auth: headers.get('Authorization'),
        body: parsedBody,
      });

      if (urlStr.endsWith(`/accounts/${publicToken}/baskets`)) {
        basketSeq += 1;
        const ident = `bsk_test_${basketSeq}`;
        return new Response(
          JSON.stringify({
            data: {
              ident,
              links: {checkout: `https://checkout.tebex.io/checkout/${ident}`},
            },
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (urlStr.includes('/baskets/') && urlStr.endsWith('/packages')) {
        return new Response(
          JSON.stringify({
            data: {
              ident: `bsk_test_${basketSeq}`,
              links: {checkout: `https://checkout.tebex.io/checkout/bsk_test_${basketSeq}`},
            },
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response(JSON.stringify({detail: 'Not found'}), {status: 404});
    };

    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      tebexFetch: mockTebexFetch,
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = srv.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;

    const signAndSendWebhook = async (payloadObj: Record<string, unknown>, sigOverride?: string) => {
      const raw = JSON.stringify(payloadObj);
      const sig = sigOverride ?? computeTebexWebhookSignature(raw, webhookSecret);
      const res = await fetch(`${url}/api/webhooks/tebex`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': sig,
        },
        body: raw,
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return {status: res.status, json};
    };

    try {
      const buyerJar = new CookieJar();
      const otherJar = new CookieJar();
      const adminJar = new CookieJar();

      // Register buyer, second user, and root admin
      const buyerReg = await apiFetch(url, buyerJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'TebexBuyer',
          email: 'buyer@mapleclient.net',
          password: 'Password!123',
        }),
      });
      assert.equal(buyerReg.status, 201);
      const buyerId = (buyerReg.json.account as {id: string}).id;

      const otherReg = await apiFetch(url, otherJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'OtherPlayer',
          email: 'other@mapleclient.net',
          password: 'Password!123',
        }),
      });
      assert.equal(otherReg.status, 201);

      const adminReg = await apiFetch(url, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'FinanceAdmin',
          email: 'admin@mapleclient.net',
          password: 'Password!123',
        }),
      });
      assert.equal(adminReg.status, 201);

      // 1. Catalog capabilities reflect mapped vs unmapped products accurately
      const catRes = await apiFetch(url, buyerJar, '/api/v1/store/catalog');
      assert.equal(catRes.status, 200);
      assert.equal(catRes.json.tebexCheckoutConfigured, true);
      assert.equal(catRes.json.tebexWebhookConfigured, true);
      const availability = catRes.json.productAvailability as Record<string, boolean>;
      assert.equal(availability['bundle-1200'], true);
      assert.equal(availability['maple-plus-3m'], true);
      assert.equal(availability['bundle-3000'], false);
      assert.equal(availability['maple-plus-12m'], false);

      // 2. Auth, cross-user spoofing, preview-only cosmetic, and unmapped product guards
      const unauthCheckout = await fetch(`${url}/api/v1/store/checkout`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Requested-With': 'maple-web'},
        body: JSON.stringify({productId: 'bundle-1200'}),
      });
      assert.equal(unauthCheckout.status, 401);

      const spoofUserRes = await apiFetch(url, otherJar, '/api/v1/store/checkout', {
        method: 'POST',
        body: JSON.stringify({productId: 'bundle-1200', userId: buyerId}),
      });
      assert.equal(spoofUserRes.status, 403);

      const cosmeticRes = await apiFetch(url, buyerJar, '/api/v1/store/checkout', {
        method: 'POST',
        body: JSON.stringify({productId: 'autumn-cloak'}),
      });
      assert.equal(cosmeticRes.status, 400);

      const unmappedRes = await apiFetch(url, buyerJar, '/api/v1/store/checkout', {
        method: 'POST',
        body: JSON.stringify({productId: 'bundle-3000'}),
      });
      assert.equal(unmappedRes.status, 503);

      // Unverified buyer cannot start Tebex checkout (403), then succeeds once MC Java ownership is verified
      const unlinkedCheckout = await apiFetch(url, buyerJar, '/api/v1/store/checkout', {
        method: 'POST',
        body: JSON.stringify({productId: 'bundle-1200'}),
      });
      assert.equal(unlinkedCheckout.status, 403);

      const buyerMcLink = await linkOrSignInWithMicrosoftAndMinecraft(db, {
        mode: 'link',
        sessionUserId: buyerId,
        microsoftSubject: 'ms-sub-buyer-30',
        minecraftUuid: '30303030303030303030303030303030',
        username: 'TebexBuyer',
        skinUrl: 'https://mc-heads.net/avatar/30303030303030303030303030303030/96',
        skinVariant: 'classic',
      });
      assert.equal(buyerMcLink.ok, true);

      // 3. Valid Headless API basket creation for bundle-1200
      const shardCheckout = await apiFetch(url, buyerJar, '/api/v1/store/checkout', {
        method: 'POST',
        body: JSON.stringify({productId: 'bundle-1200'}),
      });
      assert.equal(shardCheckout.status, 201);
      assert.equal(shardCheckout.json.checkoutUrl, 'https://checkout.tebex.io/checkout/bsk_test_1');
      const shardSessionId = shardCheckout.json.sessionId as string;
      const shardBasketIdent = shardCheckout.json.basketIdent as string;
      assert.equal(shardBasketIdent, 'bsk_test_1');

      // Assert Basic auth & package parameters sent to Tebex
      const expectedAuth = `Basic ${Buffer.from(`${publicToken}:${privateKey}`, 'utf8').toString('base64')}`;
      assert.equal(tebexCalls[0].auth, expectedAuth);
      assert.equal(tebexCalls[1].body.package_id, '61001200');
      assert.equal(tebexCalls[1].body.type, 'single');
      const custom1 = tebexCalls[0].body.custom as Record<string, string>;
      assert.equal(custom1.maple_checkout_id, shardSessionId);
      assert.equal(custom1.maple_user_id, buyerId);
      assert.ok(custom1.maple_assoc_sig);

      // Session lookup authorized for buyer, forbidden for other player
      const ownStatus = await apiFetch(url, buyerJar, `/api/v1/store/checkout/${shardSessionId}`);
      assert.equal(ownStatus.status, 200);
      assert.equal((ownStatus.json.session as {status: string}).status, 'created');
      const otherStatus = await apiFetch(url, otherJar, `/api/v1/store/checkout/${shardSessionId}`);
      assert.equal(otherStatus.status, 403);

      // 4. Webhook validation ping + invalid signature rejection
      const badSigRes = await signAndSendWebhook(
        {id: 'wh_bad_1', type: 'validation.webhook'},
        '0'.repeat(64),
      );
      assert.equal(badSigRes.status, 403);

      const pingRes = await signAndSendWebhook({
        id: 'wh_ping_1',
        type: 'validation.webhook',
        date: new Date().toISOString(),
        subject: {},
      });
      assert.equal(pingRes.status, 200);
      assert.equal(pingRes.json.id, 'wh_ping_1');

      // 5. Tampered custom association fails closed without crediting shards
      const tamperedRes = await signAndSendWebhook({
        id: 'wh_tampered_1',
        type: 'payment.completed',
        subject: {
          transaction_id: 'tbx-tampered-1',
          basket_ident: shardBasketIdent,
          price: {amount: 7.0, currency: 'USD'},
          products: [{id: '61001200'}],
          custom: {
            maple_checkout_id: shardSessionId,
            maple_user_id: buyerId,
            maple_assoc_sig: 'a'.repeat(64),
          },
        },
      });
      assert.equal(tamperedRes.status, 200);
      assert.equal(tamperedRes.json.status, 'unmatched_account');

      const buyerBeforeCredit = await apiFetch(url, buyerJar, '/api/v1/auth/me');
      assert.equal((buyerBeforeCredit.json.account as {shardsBalance: number}).shardsBalance, 0);

      // 6. Valid payment.completed webhook delivers exact Shards atomically & is idempotent
      const validShardWebhook = {
        id: 'wh_shard_pay_1',
        type: 'payment.completed',
        subject: {
          transaction_id: 'tbx-shard-1001',
          basket_ident: shardBasketIdent,
          price: {amount: 7.0, currency: 'USD'},
          customer: {email: 'buyer-tebex@example.com'},
          payment_method: {name: 'Card'},
          products: [{id: '61001200'}],
          custom: custom1,
        },
      };
      const shardPayRes = await signAndSendWebhook(validShardWebhook);
      assert.equal(shardPayRes.status, 200);
      assert.equal(shardPayRes.json.status, 'processed');

      // Duplicate webhook_id replay -> ignored, never double-credits
      const dupWebhookReplay = await signAndSendWebhook(validShardWebhook);
      assert.equal(dupWebhookReplay.status, 200);
      assert.equal(dupWebhookReplay.json.duplicate, true);

      // Different webhook_id with same transaction_id -> ignored, never double-credits
      const dupTxWebhook = await signAndSendWebhook({
        ...validShardWebhook,
        id: 'wh_shard_pay_duplicate_tx',
      });
      assert.equal(dupTxWebhook.status, 200);
      assert.equal(dupTxWebhook.json.status, 'ignored_duplicate');

      const buyerAfterCredit = await apiFetch(url, buyerJar, '/api/v1/auth/me');
      assert.equal((buyerAfterCredit.json.account as {shardsBalance: number}).shardsBalance, 1200);
      const completedSessionRes = await apiFetch(url, buyerJar, `/api/v1/store/checkout/${shardSessionId}`);
      assert.equal((completedSessionRes.json.session as {status: string}).status, 'completed');

      // 7. Dispute opened -> holds/reverses Shards, Dispute won -> restores Shards
      const disputeOpenRes = await signAndSendWebhook({
        id: 'wh_dispute_open_1',
        type: 'payment.dispute.opened',
        subject: {transaction_id: 'tbx-shard-1001'},
      });
      assert.equal(disputeOpenRes.status, 200);
      const buyerAfterDispute = await apiFetch(url, buyerJar, '/api/v1/auth/me');
      assert.equal((buyerAfterDispute.json.account as {shardsBalance: number}).shardsBalance, 0);

      const disputeWonRes = await signAndSendWebhook({
        id: 'wh_dispute_won_1',
        type: 'payment.dispute.won',
        subject: {transaction_id: 'tbx-shard-1001'},
      });
      assert.equal(disputeWonRes.status, 200);
      const buyerAfterDisputeWon = await apiFetch(url, buyerJar, '/api/v1/auth/me');
      assert.equal((buyerAfterDisputeWon.json.account as {shardsBalance: number}).shardsBalance, 1200);

      // Refund -> permanently reverses Shards
      const refundRes = await signAndSendWebhook({
        id: 'wh_refund_1',
        type: 'payment.refunded',
        subject: {transaction_id: 'tbx-shard-1001'},
      });
      assert.equal(refundRes.status, 200);
      const buyerAfterRefund = await apiFetch(url, buyerJar, '/api/v1/auth/me');
      assert.equal((buyerAfterRefund.json.account as {shardsBalance: number}).shardsBalance, 0);

      // 8. Maple+ checkout -> recurring-payment.started -> renewed -> cancel requested -> aborted -> ended
      const plusCheckout = await apiFetch(url, buyerJar, '/api/v1/store/checkout', {
        method: 'POST',
        body: JSON.stringify({productId: 'maple-plus-3m'}),
      });
      assert.equal(plusCheckout.status, 201);
      assert.equal(tebexCalls[3].body.package_id, '61003003');
      assert.equal(tebexCalls[3].body.type, 'subscription');
      const custom2 = tebexCalls[2].body.custom as Record<string, string>;

      const subStartRes = await signAndSendWebhook({
        id: 'wh_plus_start_1',
        type: 'recurring-payment.started',
        subject: {
          reference: 'tbx-rec-555',
          initial_payment: {
            transaction_id: 'tbx-plus-tx-1',
            basket_ident: 'bsk_test_2',
            price: {amount: 17.97, currency: 'USD'},
            products: [{id: '61003003'}],
            custom: custom2,
          },
        },
      });
      assert.equal(subStartRes.status, 200);
      assert.equal(subStartRes.json.status, 'processed');

      const buyerAfterPlus = await apiFetch(url, buyerJar, '/api/v1/auth/me');
      const acctPlus1 = buyerAfterPlus.json.account as {
        maplePlusActive: boolean;
        maplePlusPlanId: string | null;
        maplePlusExpiresAtIso: string | null;
      };
      assert.equal(acctPlus1.maplePlusActive, true);
      assert.equal(acctPlus1.maplePlusPlanId, '3m');
      const exp1 = Date.parse(acctPlus1.maplePlusExpiresAtIso!);

      const subRenewRes = await signAndSendWebhook({
        id: 'wh_plus_renew_1',
        type: 'recurring-payment.renewed',
        subject: {
          reference: 'tbx-rec-555',
          last_payment: {
            transaction_id: 'tbx-plus-tx-2',
            price: {amount: 17.97, currency: 'USD'},
          },
        },
      });
      assert.equal(subRenewRes.status, 200);
      const buyerAfterRenew = await apiFetch(url, buyerJar, '/api/v1/auth/me');
      const exp2 = Date.parse(
        (buyerAfterRenew.json.account as {maplePlusExpiresAtIso: string}).maplePlusExpiresAtIso,
      );
      assert.ok(exp2 > exp1 + 80 * 86_400_000);

      const cancelReq = await signAndSendWebhook({
        id: 'wh_plus_cancel_req_1',
        type: 'recurring-payment.cancellation.requested',
        subject: {reference: 'tbx-rec-555'},
      });
      assert.equal(cancelReq.status, 200);

      const cancelAbort = await signAndSendWebhook({
        id: 'wh_plus_cancel_abort_1',
        type: 'recurring-payment.cancellation.aborted',
        subject: {reference: 'tbx-rec-555'},
      });
      assert.equal(cancelAbort.status, 200);

      const subEnded = await signAndSendWebhook({
        id: 'wh_plus_ended_1',
        type: 'recurring-payment.ended',
        subject: {reference: 'tbx-rec-555'},
      });
      assert.equal(subEnded.status, 200);
      const buyerAfterEnded = await apiFetch(url, buyerJar, '/api/v1/auth/me');
      assert.equal((buyerAfterEnded.json.account as {maplePlusActive: boolean}).maplePlusActive, false);

      // 9. Staff Panel protection & audit visibility (Tebex webhook statuses immutable by staff + webhook logs work)
      const staffPaymentsRes = await apiFetch(url, adminJar, '/api/v1/staff/payments');
      assert.equal(staffPaymentsRes.status, 200);
      const tebexPayRow = (
        staffPaymentsRes.json.payments as {
          id: string;
          verificationSource: string;
          status: string;
        }[]
      ).find((p) => p.verificationSource === 'tebex_webhook');
      assert.ok(tebexPayRow);

      // Staff cannot override status of Tebex-verified payment (403), but can save notes
      const attemptedOverrideStatus = tebexPayRow.status === 'completed' ? 'refunded' : 'completed';
      const blockStatusOverride = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/payments/${tebexPayRow.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({status: attemptedOverrideStatus, notes: 'Attempt override'}),
        },
      );
      assert.equal(blockStatusOverride.status, 403);

      const allowNoteSave = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/payments/${tebexPayRow.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({status: tebexPayRow.status, notes: 'Verified audit note'}),
        },
      );
      assert.equal(allowNoteSave.status, 200);

      const webhookLogsRes = await apiFetch(url, adminJar, '/api/v1/staff/tebex/webhooks');
      assert.equal(webhookLogsRes.status, 200);
      const events = webhookLogsRes.json.events as {id: string; eventType: string; signatureValid: boolean}[];
      assert.ok(events.length >= 6);
      assert.ok(events.some((e) => e.id === 'wh_shard_pay_1' && e.signatureValid === true));

      const financialAuditRes = await apiFetch(url, adminJar, '/api/v1/staff/financial-audit');
      assert.equal(financialAuditRes.status, 200);
      const logs = financialAuditRes.json.logs as {eventType: string; source: string}[];
      assert.ok(logs.some((l) => l.eventType === 'shards_credited' && l.source === 'tebex_webhook'));
      assert.ok(logs.some((l) => l.eventType === 'payment_refunded' && l.source === 'tebex_webhook'));
      assert.ok(logs.some((l) => l.eventType === 'maple_plus_ended' && l.source === 'tebex_webhook'));
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('31. All four Maple Shards Buy Now bundles enforce auth, map Vercel env package IDs, return Tebex URLs, and deliver only on webhook', async () => {
    const savedEnv = {
      TEBEX_PUBLIC_TOKEN: process.env.TEBEX_PUBLIC_TOKEN,
      TEBEX_PRIVATE_KEY: process.env.TEBEX_PRIVATE_KEY,
      TEBEX_WEBHOOK_SECRET: process.env.TEBEX_WEBHOOK_SECRET,
      TEBEX_PACKAGE_BUNDLE_1200: process.env.TEBEX_PACKAGE_BUNDLE_1200,
      TEBEX_PACKAGE_BUNDLE_3000: process.env.TEBEX_PACKAGE_BUNDLE_3000,
      TEBEX_PACKAGE_BUNDLE_6000: process.env.TEBEX_PACKAGE_BUNDLE_6000,
      TEBEX_PACKAGE_BUNDLE_12000: process.env.TEBEX_PACKAGE_BUNDLE_12000,
    };

    const webhookSecret = 'whsec_shards_all_four_secret_1234567890';
    process.env.TEBEX_PUBLIC_TOKEN = 'spk3-shards-all-4';
    process.env.TEBEX_PRIVATE_KEY = 'priv_shards_all_4';
    process.env.TEBEX_WEBHOOK_SECRET = webhookSecret;
    process.env.TEBEX_PACKAGE_BUNDLE_1200 = 'pkg_1200';
    process.env.TEBEX_PACKAGE_BUNDLE_3000 = 'pkg_3000';
    process.env.TEBEX_PACKAGE_BUNDLE_6000 = 'pkg_6000';
    process.env.TEBEX_PACKAGE_BUNDLE_12000 = 'pkg_12000';

    const loaded = loadServerConfig();
    assert.equal(loaded.tebex.configured, true);
    assert.equal(loaded.tebex.packageMappings['bundle-1200'], 'pkg_1200');
    assert.equal(loaded.tebex.packageMappings['bundle-3000'], 'pkg_3000');
    assert.equal(loaded.tebex.packageMappings['bundle-6000'], 'pkg_6000');
    assert.equal(loaded.tebex.packageMappings['bundle-12000'], 'pkg_12000');

    const cfg = buildTestConfig({
      tebex: loaded.tebex,
    });
    const db = createDatabase(cfg);
    await runMigrations(db);

    let seq = 0;
    const basketPackageAdds: {ident: string; packageId: string; custom: Record<string, unknown>}[] = [];
    let lastCustom: Record<string, unknown> = {};

    const mockTebexFetch: typeof fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (urlStr.endsWith(`/accounts/${loaded.tebex.publicToken}/baskets`)) {
        seq += 1;
        lastCustom = (parsedBody.custom as Record<string, unknown>) ?? {};
        const ident = `bsk_all4_${seq}`;
        return new Response(
          JSON.stringify({
            data: {ident, links: {checkout: `https://checkout.tebex.io/checkout/${ident}`}},
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (urlStr.includes('/baskets/') && urlStr.endsWith('/packages')) {
        const identMatch = urlStr.match(/\/baskets\/([^/]+)\/packages$/);
        const ident = identMatch?.[1] ?? `bsk_all4_${seq}`;
        basketPackageAdds.push({
          ident,
          packageId: String(parsedBody.package_id ?? ''),
          custom: lastCustom,
        });
        return new Response(
          JSON.stringify({
            data: {ident, links: {checkout: `https://checkout.tebex.io/checkout/${ident}`}},
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response(JSON.stringify({detail: 'Not found'}), {status: 404});
    };

    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      tebexFetch: mockTebexFetch,
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = srv.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;

    try {
      const expectedBundles = [
        {id: 'bundle-1200', pkg: 'pkg_1200', shards: 1200, price: 7.0},
        {id: 'bundle-3000', pkg: 'pkg_3000', shards: 3000, price: 17.5},
        {id: 'bundle-6000', pkg: 'pkg_6000', shards: 6000, price: 34.0},
        {id: 'bundle-12000', pkg: 'pkg_12000', shards: 12000, price: 65.5},
      ];

      // 1. Unauthenticated requests must be rejected for all 4 Shards bundles
      for (const item of expectedBundles) {
        const unauthRes = await fetch(`${url}/api/v1/store/checkout`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', 'X-Requested-With': 'maple-web'},
          body: JSON.stringify({productId: item.id}),
        });
        assert.equal(unauthRes.status, 401);
      }

      // 2. Register and authenticate buyer
      const buyerJar = new CookieJar();
      const regRes = await apiFetch(url, buyerJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'ShardsBuyer4',
          email: 'shards4@mapleclient.net',
          password: 'Password!123',
        }),
      });
      assert.equal(regRes.status, 201);
      const buyer4Id = (regRes.json.account as {id: string}).id;
      const buyer4McLink = await linkOrSignInWithMicrosoftAndMinecraft(db, {
        mode: 'link',
        sessionUserId: buyer4Id,
        microsoftSubject: 'ms-sub-buyer-31',
        minecraftUuid: '31313131313131313131313131313131',
        username: 'ShardsBuyer4',
        skinUrl: 'https://mc-heads.net/avatar/31313131313131313131313131313131/96',
        skinVariant: 'classic',
      });
      assert.equal(buyer4McLink.ok, true);

      // 3. Each bundle creates a real Tebex checkout URL with the exact mapped package ID and grants 0 shards pre-webhook
      let expectedTotalShards = 0;
      for (let i = 0; i < expectedBundles.length; i += 1) {
        const item = expectedBundles[i];
        const checkoutRes = await apiFetch(url, buyerJar, '/api/v1/store/checkout', {
          method: 'POST',
          body: JSON.stringify({productId: item.id}),
        });
        assert.equal(checkoutRes.status, 201);
        assert.equal(checkoutRes.json.productId, item.id);
        const expectedBasket = `bsk_all4_${i + 1}`;
        assert.equal(checkoutRes.json.basketIdent, expectedBasket);
        assert.equal(
          checkoutRes.json.checkoutUrl,
          `https://checkout.tebex.io/checkout/${expectedBasket}`,
        );
        assert.equal(basketPackageAdds[i].packageId, item.pkg);

        // Must NOT grant shards before signed Tebex webhook arrives
        const meBefore = await apiFetch(url, buyerJar, '/api/v1/auth/me');
        assert.equal(
          (meBefore.json.account as {shardsBalance: number}).shardsBalance,
          expectedTotalShards,
        );

        // Send genuine signed payment.completed webhook -> delivers exact bundle shards
        const payload = JSON.stringify({
          id: `wh_all4_${i + 1}`,
          type: 'payment.completed',
          subject: {
            transaction_id: `tbx_tx_all4_${i + 1}`,
            basket_ident: expectedBasket,
            price: {amount: item.price, currency: 'USD'},
            products: [{id: item.pkg}],
            custom: basketPackageAdds[i].custom,
          },
        });
        const sig = computeTebexWebhookSignature(payload, webhookSecret);
        const whRes = await fetch(`${url}/api/webhooks/tebex`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', 'X-Signature': sig},
          body: payload,
        });
        assert.equal(whRes.status, 200);
        expectedTotalShards += item.shards;

        const meAfter = await apiFetch(url, buyerJar, '/api/v1/auth/me');
        assert.equal(
          (meAfter.json.account as {shardsBalance: number}).shardsBalance,
          expectedTotalShards,
        );
      }

      assert.equal(expectedTotalShards, 22200);

      // 4. Verify Store frontend modules preserve prices and include Buy Now buttons wired to startStoreCheckout
      const storePageSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/pages/StorePage.tsx'),
        'utf8',
      );
      const shardsModalSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/ShardsModal.tsx'),
        'utf8',
      );
      assert.ok(storePageSrc.includes('Buy Now'));
      assert.ok(storePageSrc.includes('startStoreCheckout'));
      assert.ok(storePageSrc.includes('window.location.assign(res.checkoutUrl)'));
      assert.ok(shardsModalSrc.includes('Buy Now'));
      assert.ok(shardsModalSrc.includes('startStoreCheckout'));
    } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('32. Microsoft sign-in opens Maple Account with Minecraft linked or signs into existing Minecraft-linked account', async () => {
    let currentSubject = 'ms_sub_linked_alpha';
    const mcUuid = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const mcName = 'MapleAlphaMC';
    const cfg = buildTestConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);

    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      oauthOverrides: {
        exchangeMicrosoft: async () => ({
          microsoftSubject: currentSubject,
          minecraftUuid: mcUuid,
          username: mcName,
          skinUrl: `https://mc-heads.net/avatar/${mcUuid}/96`,
          skinVariant: 'classic',
        }),
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const u = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const emailJar = new CookieJar();

      // 1. Register an email Maple Account and link Minecraft via Microsoft
      const regRes = await apiFetch(u, emailJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'ExistingMapleOwner',
          email: 'owner-linked@mapleclient.net',
          password: 'LinkedPassword!123',
        }),
      });
      assert.equal(regRes.status, 201);
      const originalUserId = (regRes.json.account as {id: string}).id;

      const linkStart = await apiFetch(u, emailJar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'link'}),
      });
      assert.equal(linkStart.status, 200);
      const linkState = new URL(linkStart.json.authorizationUrl as string).searchParams.get('state')!;
      const linkCb = await apiFetch(
        u,
        emailJar,
        `/api/auth/microsoft/callback?code=ms_link_1&state=${encodeURIComponent(linkState)}`,
      );
      assert.equal(linkCb.status, 200);

      // Logout and sign in with Microsoft in a fresh cookie jar (even with a changed MS subject format)
      const msJar = new CookieJar();
      currentSubject = 'xbl:reformatted_subject_alpha';
      const loginStart = await apiFetch(u, msJar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'login'}),
      });
      assert.equal(loginStart.status, 200);
      const loginState = new URL(loginStart.json.authorizationUrl as string).searchParams.get('state')!;
      const loginCb = await apiFetch(
        u,
        msJar,
        `/api/auth/microsoft/callback?code=ms_login_existing&state=${encodeURIComponent(loginState)}`,
      );
      assert.equal(loginCb.status, 200);
      assert.match(loginCb.text, /signed in to your Maple Account/i);

      const me = await apiFetch(u, msJar, '/api/v1/auth/me');
      assert.equal(me.status, 200);
      const acct = me.json.account as {
        id: string;
        handle: string;
        linkedMinecraft: {minecraftUuid: string; currentUsername: string; ownershipVerifiedViaMicrosoft: boolean} | null;
      };
      assert.equal(acct.id, originalUserId);
      assert.equal(acct.handle, 'ExistingMapleOwner');
      assert.equal(acct.linkedMinecraft?.minecraftUuid, mcUuid);
      assert.equal(acct.linkedMinecraft?.currentUsername, mcName);
      assert.equal(acct.linkedMinecraft?.ownershipVerifiedViaMicrosoft, true);

      // 2. Verify Maple+ icon components no longer carry yellow transparent glow/box behind the icon
      const badgeSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/MaplePlusBadge.tsx'),
        'utf8',
      );
      const modalSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/MaplePlusModal.tsx'),
        'utf8',
      );
      assert.equal(badgeSrc.includes('rgba(251,191,36'), false);
      assert.equal(modalSrc.includes('rgba(251,191,36'), false);
      assert.equal(modalSrc.includes('rounded-xl border border-amber-500/40 bg-amber-500/15'), false);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('33. Vercel Production & Preview require PostgreSQL DATABASE_URL while local dev preserves SQLite', async () => {
    const prevEnv = {...process.env};
    const secret = 'b8e4d2f0a1c3e5f709182736455463728190abcdef123456';
    const sampleProdPgUrl = 'postgresql://maple_prod:s3cr3tPassProd@prod-db.example.com:5432/maple_prod?sslmode=require';
    const samplePreviewPgUrl = 'postgres://maple_prev:s3cr3tPassPrev@preview-db.example.com:5432/maple_preview';

    try {
      // 1. Vercel Production with DATABASE_URL -> PostgreSQL selected, SQLite disabled
      process.env = {
        ...prevEnv,
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        SESSION_SECRET: secret,
        DATABASE_URL: sampleProdPgUrl,
      };
      const prodCfg = loadServerConfig();
      assert.equal(prodCfg.isVercel, true);
      assert.equal(prodCfg.vercelEnv, 'production');
      assert.equal(prodCfg.databaseRequired, true);
      assert.equal(prodCfg.databaseUrl, sampleProdPgUrl);
      assert.equal(prodCfg.sqlitePath, null);
      const prodDb = createDatabase(prodCfg);
      assert.equal(prodDb.dialect, 'postgres');
      await prodDb.close();

      // 2. Vercel Preview with DATABASE_URL -> PostgreSQL selected, SQLite disabled
      process.env = {
        ...prevEnv,
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        SESSION_SECRET: secret,
        DATABASE_URL: samplePreviewPgUrl,
      };
      const previewCfg = loadServerConfig();
      assert.equal(previewCfg.isVercel, true);
      assert.equal(previewCfg.vercelEnv, 'preview');
      assert.equal(previewCfg.databaseRequired, true);
      assert.equal(previewCfg.databaseUrl, samplePreviewPgUrl);
      assert.equal(previewCfg.sqlitePath, null);
      const previewDb = createDatabase(previewCfg);
      assert.equal(previewDb.dialect, 'postgres');
      await previewDb.close();

      // 3. Vercel Production without DATABASE_URL (and invalid/placeholder values) -> fails without leaking credentials
      process.env = {
        ...prevEnv,
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        SESSION_SECRET: secret,
      };
      delete process.env.DATABASE_URL;
      assert.throws(() => loadServerConfig(), /DATABASE_URL must be set in Vercel Production/i);

      const invalidProdSecretUrl = 'sqlite://super_secret_token@internal-host/tmp/maple.sqlite';
      process.env.DATABASE_URL = invalidProdSecretUrl;
      assert.throws(
        () => loadServerConfig(),
        (err: unknown) =>
          err instanceof Error &&
          /DATABASE_URL is invalid in Vercel Production/i.test(err.message) &&
          !err.message.includes('super_secret_token') &&
          !err.message.includes(invalidProdSecretUrl),
      );

      // 4. Vercel Preview without DATABASE_URL (and VERCEL=1 without VERCEL_ENV) -> fails without leaking credentials
      process.env = {
        ...prevEnv,
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        SESSION_SECRET: secret,
      };
      delete process.env.DATABASE_URL;
      assert.throws(() => loadServerConfig(), /DATABASE_URL must be set in Vercel Preview/i);

      process.env.DATABASE_URL = 'postgresql://user:secretPreviewCreds@your_database_host:5432/db';
      assert.throws(
        () => loadServerConfig(),
        (err: unknown) =>
          err instanceof Error &&
          /DATABASE_URL is invalid in Vercel Preview/i.test(err.message) &&
          !err.message.includes('secretPreviewCreds'),
      );

      delete process.env.VERCEL_ENV;
      delete process.env.DATABASE_URL;
      assert.throws(() => loadServerConfig(), /DATABASE_URL must be set in Vercel deployment/i);

      // Defense-in-depth: createDatabase refuses SQLite fallback when databaseRequired or sqlitePath is null
      assert.throws(
        () =>
          createDatabase(
            buildTestConfig({
              databaseRequired: true,
              databaseUrl: null,
              sqlitePath: '/tmp/should-never-open.sqlite',
            }),
          ),
        /DATABASE_URL is required in Vercel Production and Preview/i,
      );
      assert.throws(
        () =>
          createDatabase(
            buildTestConfig({
              databaseRequired: false,
              databaseUrl: null,
              sqlitePath: null,
            }),
          ),
        /SQLite fallback is disabled without a valid sqlitePath/i,
      );

      // Vercel serverless entry returns safe JSON 500 without exposing secrets when DATABASE_URL is missing
      const {default: vercelHandler} = await import('../server/vercel-entry.ts');
      process.env = {
        ...prevEnv,
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        SESSION_SECRET: secret,
      };
      delete process.env.DATABASE_URL;
      let statusCode = 200;
      let bodyText = '';
      const headers: Record<string, string> = {};
      const fakeReq = {method: 'GET', url: '/api/health', headers: {}} as unknown as Parameters<
        typeof vercelHandler
      >[0];
      const fakeRes = {
        headersSent: false,
        setHeader(name: string, value: string) {
          headers[name.toLowerCase()] = value;
        },
        once() {
          return this;
        },
        end(chunk?: string | Buffer) {
          this.headersSent = true;
          bodyText = chunk ? String(chunk) : '';
        },
        set statusCode(code: number) {
          statusCode = code;
        },
        get statusCode() {
          return statusCode;
        },
      } as unknown as Parameters<typeof vercelHandler>[1];
      await vercelHandler(fakeReq, fakeRes);
      assert.equal(statusCode, 500);
      assert.match(headers['content-type'] ?? '', /application\/json/i);
      const errJson = JSON.parse(bodyText) as {ok: boolean; error: string};
      assert.equal(errJson.ok, false);
      assert.equal(
        errJson.error,
        'PostgreSQL DATABASE_URL is missing or invalid in Vercel deployment settings.',
      );

      // 5. Local development without DATABASE_URL -> SQLite remains available
      const localTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-local-sqlite-'));
      try {
        const localDbPath = path.join(localTmpDir, 'local.sqlite');
        process.env = {
          ...prevEnv,
          NODE_ENV: 'development',
          MAPLE_DB_PATH: localDbPath,
        };
        delete process.env.VERCEL;
        delete process.env.VERCEL_ENV;
        delete process.env.DATABASE_URL;
        const localSqliteCfg = loadServerConfig();
        assert.equal(localSqliteCfg.isVercel, false);
        assert.equal(localSqliteCfg.vercelEnv, null);
        assert.equal(localSqliteCfg.databaseRequired, false);
        assert.equal(localSqliteCfg.databaseUrl, null);
        assert.equal(localSqliteCfg.sqlitePath, localDbPath);
        const localSqliteDb = createDatabase(localSqliteCfg);
        assert.equal(localSqliteDb.dialect, 'sqlite');
        await localSqliteDb.close();

        // Also preserve SQLite under explicit vercel dev (VERCEL=1, VERCEL_ENV=development)
        process.env.VERCEL = '1';
        process.env.VERCEL_ENV = 'development';
        const vercelDevCfg = loadServerConfig();
        assert.equal(vercelDevCfg.isVercel, true);
        assert.equal(vercelDevCfg.vercelEnv, 'development');
        assert.equal(vercelDevCfg.databaseRequired, false);
        assert.equal(vercelDevCfg.sqlitePath, localDbPath);
      } finally {
        fs.rmSync(localTmpDir, {recursive: true, force: true});
      }

      // 6. Local development with DATABASE_URL -> existing PostgreSQL behavior remains intact
      process.env = {
        ...prevEnv,
        NODE_ENV: 'development',
        DATABASE_URL: samplePreviewPgUrl,
      };
      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      const localPgCfg = loadServerConfig();
      assert.equal(localPgCfg.databaseRequired, false);
      assert.equal(localPgCfg.databaseUrl, samplePreviewPgUrl);
      const localPgDb = createDatabase(localPgCfg);
      assert.equal(localPgDb.dialect, 'postgres');
      await localPgDb.close();
    } finally {
      process.env = prevEnv;
    }
  });

  await t.test('34. Local dev falls back to SQLite when PostgreSQL is unavailable while production fails loudly', async () => {
    const unreachablePgUrl = 'postgresql://maple:wrongpass@127.0.0.1:1/maple';

    const localApp = await createMapleApp({
      skipFrontend: true,
      config: buildTestConfig({
        nodeEnv: 'development',
        isProduction: false,
        isVercel: false,
        databaseRequired: false,
        databaseUrl: unreachablePgUrl,
        databaseSsl: false,
        sqlitePath: ':memory:',
      }),
    });
    try {
      assert.equal(localApp.db.dialect, 'sqlite');
    } finally {
      await localApp.db.close();
    }

    await assert.rejects(() =>
      createMapleApp({
        skipFrontend: true,
        config: buildTestConfig({
          nodeEnv: 'production',
          isProduction: true,
          isVercel: false,
          databaseRequired: false,
          databaseUrl: unreachablePgUrl,
          databaseSsl: false,
          sqlitePath: ':memory:',
        }),
      }),
    );
  });
});




