import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type {AddressInfo} from 'node:net';
import path from 'node:path';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {getOpenApiSpec} from '../server/docs/openApiSpec.ts';
import {createSession, SESSION_TTL_SECONDS} from '../server/services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {encodePixelArtPngDataUri} from '../shared/bbmodel.ts';
import {buildPath, parseLocation} from '../src/lib/router.ts';

function buildVerificationConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'cross-repo-verify-session-secret-0123456789abcdef0123456789abcdef',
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
      emails: ['rootadmin@mapleclient.net'],
      adminPasscode: 'cross-repo-staff-passcode-01',
    },
    tebex: {
      publicToken: 'spk3-verify-public',
      privateKey: 'priv-verify-private',
      webhookSecret: 'whsec_verify_secret_0123456789',
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {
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

  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }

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

async function apiFetch(baseUrl: string, jar: CookieJar, reqPath: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) headers.set('Cookie', cookieHeader);
  headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${reqPath}`, {...init, headers, redirect: 'manual'});
  jar.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // non-json payload
  }
  return {status: res.status, ok: res.ok, json, text, headers: res.headers};
}

async function bearerFetch(baseUrl: string, token: string | null, reqPath: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${reqPath}`, {...init, headers, redirect: 'manual'});
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // binary or plain text
  }
  return {status: res.status, ok: res.ok, json, text, headers: res.headers};
}

function createSampleBbmodel(name: string, rgba: [number, number, number, number]) {
  const tex = encodePixelArtPngDataUri(8, 8, () => rgba);
  return {
    meta: {format_version: '4.10', model_format: 'free'},
    name,
    resolution: {width: 8, height: 8},
    textures: [{id: '0', name: `${name.toLowerCase().replace(/\s+/g, '_')}.png`, source: tex}],
    elements: [
      {
        name: 'wing_panel',
        from: [0, 0, 0],
        to: [4, 8, 1],
        faces: {
          north: {uv: [0, 0, 4, 8], texture: 0},
          south: {uv: [0, 0, 4, 8], texture: 0},
        },
      },
    ],
  };
}

function createMockMinecraftFetch(players: Record<string, {uuid: string; name: string; ownsGame?: boolean}>): typeof fetch {
  return (async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const auth = headers.get('Authorization') ?? '';
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    const player = players[token];

    if (!player) {
      return new Response(JSON.stringify({errorMessage: 'Invalid token'}), {
        status: 401,
        headers: {'Content-Type': 'application/json'},
      });
    }

    if (url.endsWith('/entitlements/mcstore')) {
      if (player.ownsGame === false) {
        return new Response(JSON.stringify({items: []}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      return new Response(
        JSON.stringify({
          items: [{name: 'product_minecraft'}, {name: 'game_minecraft'}],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }

    if (url.endsWith('/minecraft/profile')) {
      if (player.ownsGame === false) {
        return new Response(
          JSON.stringify({error: 'NOT_FOUND', errorMessage: 'The server has not found anything matching the Request-URI'}),
          {status: 404, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response(
        JSON.stringify({
          id: player.uuid,
          name: player.name,
          skins: [
            {
              id: `skin-${player.uuid}`,
              state: 'ACTIVE',
              url: `https://textures.minecraft.net/texture/${player.uuid}`,
              variant: 'CLASSIC',
            },
          ],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }

    return new Response('Not Found', {status: 404});
  }) as typeof fetch;
}

test('Maple Ecosystem Cross-Repo Integration & Security Verification Suite', async (t) => {
  const db = createDatabase(buildVerificationConfig());
  await runMigrations(db);

  const uuidA = '11111111222243338444555555555551';
  const uuidB = 'aaaaaaaa222243338444555555555552';
  const uuidC = 'cccccccc222243338444555555555553';

  const mockMinecraftFetch = createMockMinecraftFetch({
    'mc-token-alpha': {uuid: uuidA, name: 'MapleAlpha', ownsGame: true},
    'mc-token-beta': {uuid: uuidB, name: 'MapleBeta', ownsGame: true},
    'mc-token-gamma': {uuid: uuidC, name: 'MapleGamma', ownsGame: true},
    'mc-token-no-java': {uuid: '99999999222243338444555555555559', name: 'NoJavaOwner', ownsGame: false},
  });

  const config = buildVerificationConfig();
  const {app} = await createMapleApp({
    config,
    db,
    minecraftFetch: mockMinecraftFetch,
    skipFrontend: true,
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await db.close();
  });

  // Register root admin for catalog/role seeding
  const adminJar = new CookieJar();
  const adminReg = await apiFetch(baseUrl, adminJar, '/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      handle: 'VerifyAdmin',
      email: 'rootadmin@mapleclient.net',
      password: 'VerifyAdminPassword!123',
    }),
  });
  assert.equal(adminReg.status, 201);
  assert.equal((adminReg.json.account as Record<string, unknown>).role, 'admin');

  // Seed a published 3D cosmetic + unpublished 3D cosmetic + published custom badge
  const cloakRes = await apiFetch(baseUrl, adminJar, '/api/v1/staff/cosmetics', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Autumn Verify Cloak',
      category: 'cloaks',
      description: 'Published verification cloak',
      priceShards: 300,
      bbmodel: createSampleBbmodel('Autumn Verify Cloak', [226, 83, 3, 255]),
      isPublished: true,
    }),
  });
  assert.equal(cloakRes.status, 201);
  const cloak = cloakRes.json.cosmetic as Record<string, unknown>;
  const cloakId = String(cloak.id);

  const secretCosRes = await apiFetch(baseUrl, adminJar, '/api/v1/staff/cosmetics', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Unpublished Vault Wings',
      category: 'wings',
      description: 'Draft wings',
      priceShards: 900,
      bbmodel: createSampleBbmodel('Unpublished Vault Wings', [97, 122, 235, 255]),
      isPublished: false,
    }),
  });
  assert.equal(secretCosRes.status, 201);
  const unpublishedCosmeticId = String((secretCosRes.json.cosmetic as Record<string, unknown>).id);

  const badgeIconData = encodePixelArtPngDataUri(8, 8, () => [217, 70, 239, 255]);
  const badgeRes1 = await apiFetch(baseUrl, adminJar, '/api/v1/staff/badges/catalog', {
    method: 'POST',
    body: JSON.stringify({
      id: 'winter_summit_2026',
      name: 'Winter Summit',
      category: 'event',
      description: 'Participated in the Winter Summit 2026 event.',
      availabilityCondition: 'Attend the Winter Summit community showcase.',
      associationType: 'event',
      eventName: 'Winter Summit 2026',
      colorHex: '#38BDF8',
      colorToken: 'sky',
      iconKey: 'snowflake',
      imageDataUri: badgeIconData,
      isPublic: true,
      isPublished: true,
      priority: 45,
    }),
  });
  assert.equal(badgeRes1.status, 201, `Badge 1 failed: ${badgeRes1.text}`);

  const badgeIconData2 = encodePixelArtPngDataUri(8, 8, () => [56, 189, 248, 255]);
  const badgeRes2 = await apiFetch(baseUrl, adminJar, '/api/v1/staff/badges/catalog', {
    method: 'POST',
    body: JSON.stringify({
      id: 'skyline_partner_badge',
      name: 'Skyline Partner',
      category: 'event',
      description: 'Awarded for Skyline event community quests.',
      availabilityCondition: 'Complete Skyline seasonal community quests.',
      associationType: 'event',
      eventName: 'Skyline Showcase',
      colorHex: '#D946EF',
      colorToken: 'magenta',
      iconKey: 'sparkles',
      imageDataUri: badgeIconData2,
      isPublic: true,
      isPublished: true,
      priority: 55,
    }),
  });
  assert.equal(badgeRes2.status, 201, `Badge 2 failed: ${badgeRes2.text}`);

  let tokenA = '';
  let refreshA = '';
  let modTokenA = '';
  let tokenB = '';
  let modTokenB = '';
  let tokenC = '';

  await t.test('1. Minecraft Java Auth Exchange, Refresh Rotation, Reuse Detection & Mod Token Scope', async () => {
    const missingToken = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(missingToken.status, 400);

    const invalidToken = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'bad-token'}),
    });
    assert.equal(invalidToken.status, 401);

    const noJava = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'mc-token-no-java'}),
    });
    assert.equal(noJava.status, 403);
    assert.equal(noJava.json.code, 'MINECRAFT_OWNERSHIP_REQUIRED');

    // Player A signs in with ONLY Minecraft Java (no Maple Account created!)
    const exA = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'mc-token-alpha', deviceLabel: 'Maple Verify A'}),
    });
    assert.equal(exA.status, 200);
    assert.ok(String(exA.json.accessToken).startsWith('mpl_la_'));
    assert.ok(String(exA.json.refreshToken).startsWith('mpl_lr_'));
    assert.equal(exA.json.tokenType, 'Bearer');

    const snapA = exA.json.snapshot as Record<string, unknown>;
    assert.equal(snapA.minecraftUuid, uuidA);
    assert.equal(snapA.username, 'MapleAlpha');
    assert.equal(snapA.minecraftVerified, true);
    assert.equal(snapA.accountId, null);
    assert.equal(snapA.rank, 'player');
    assert.equal(snapA.role, 'player');
    assert.equal((snapA.primaryRole as Record<string, unknown>).id, 'player');
    assert.equal((snapA.mapleIcon as Record<string, unknown>).source, 'default');
    assert.deepEqual(snapA.badges, []);
    assert.equal(snapA.equippedBadgeId, null);
    assert.equal(snapA.equippedBadge, null);
    const optA = snapA.optionalMapleAccount as Record<string, unknown>;
    assert.equal(optA.linked, false);
    assert.equal(optA.mapleAccountCompleted, false);

    tokenA = String(exA.json.accessToken);
    refreshA = String(exA.json.refreshToken);

    // Mint scoped mod:read token
    const modMintA = await bearerFetch(baseUrl, tokenA, '/api/v1/client/auth/mod-token', {
      method: 'POST',
      body: JSON.stringify({deviceLabel: 'Fabric Mod A'}),
    });
    assert.equal(modMintA.status, 200);
    assert.ok(String(modMintA.json.accessToken).startsWith('mpl_md_'));
    assert.equal(modMintA.json.scope, 'mod');
    assert.deepEqual(modMintA.json.scopes, ['mod:read']);
    modTokenA = String(modMintA.json.accessToken);

    // Normal refresh rotates mpl_la_* & mpl_lr_*.
    // DOCUMENTED CROSS-REPO DRIFT: launcherRepo.ts:1356-1364 checks parent.revoked_at without excluding revoke_reason='rotated',
    // so normal refresh invalidates previously derived active mpl_md_* tokens (unlike Maple-Client maple_auth.rs:2496 expectation).
    const refreshRes = await bearerFetch(baseUrl, null, '/api/v1/client/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({refreshToken: refreshA}),
    });
    assert.equal(refreshRes.status, 200);
    const newTokenA = String(refreshRes.json.accessToken);
    const newRefreshA = String(refreshRes.json.refreshToken);
    assert.notEqual(newTokenA, tokenA);
    assert.notEqual(newRefreshA, refreshA);

    // Old launcher access token invalidated; prior derived mod token also gets 401 due to parent_session_id revoked_at check
    const oldAccessCheck = await bearerFetch(baseUrl, tokenA, '/api/v1/client/identity');
    assert.equal(oldAccessCheck.status, 401);
    const modAfterNormalRefresh = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/mod/bootstrap');
    assert.equal(modAfterNormalRefresh.status, 401);

    // Minting a fresh mod token from the rotated launcher token succeeds (how bridge.rs recovers via 401 callback)
    const modMintA2 = await bearerFetch(baseUrl, newTokenA, '/api/v1/client/auth/mod-token', {
      method: 'POST',
      body: JSON.stringify({deviceLabel: 'Fabric Mod A2'}),
    });
    assert.equal(modMintA2.status, 200);
    const modTokenA2 = String(modMintA2.json.accessToken);
    const modA2Alive = await bearerFetch(baseUrl, modTokenA2, '/api/v1/client/mod/bootstrap');
    assert.equal(modA2Alive.status, 200);

    // List and individually revoke a disposable mod session cleanly
    const modMintDisposable = await bearerFetch(baseUrl, newTokenA, '/api/v1/client/auth/mod-token', {
      method: 'POST',
      body: JSON.stringify({deviceLabel: 'Disposable Mod'}),
    });
    assert.equal(modMintDisposable.status, 200);
    const disposableModToken = String(modMintDisposable.json.accessToken);
    const sessionsList = await bearerFetch(baseUrl, newTokenA, '/api/v1/client/auth/sessions');
    assert.equal(sessionsList.status, 200);
    const disposableSession = (sessionsList.json.sessions as Array<Record<string, unknown>>).find(
      (s) => s.deviceLabel === 'Disposable Mod',
    );
    assert.ok(disposableSession);
    const revokeDisposable = await bearerFetch(
      baseUrl,
      newTokenA,
      `/api/v1/client/auth/sessions/${String(disposableSession.id)}`,
      {method: 'DELETE'},
    );
    assert.equal(revokeDisposable.status, 200);
    const disposableCheck = await bearerFetch(baseUrl, disposableModToken, '/api/v1/client/mod/bootstrap');
    assert.equal(disposableCheck.status, 401);

    // Reuse detection: replaying old refresh token revokes the ENTIRE family + derived mod token
    const replayRes = await bearerFetch(baseUrl, null, '/api/v1/client/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({refreshToken: refreshA}),
    });
    assert.equal(replayRes.status, 401);
    assert.equal(replayRes.json.code, 'REFRESH_TOKEN_REUSE_DETECTED');

    const killedRotated = await bearerFetch(baseUrl, newTokenA, '/api/v1/client/identity');
    assert.equal(killedRotated.status, 401);
    const killedMod = await bearerFetch(baseUrl, modTokenA2, '/api/v1/client/mod/bootstrap');
    assert.equal(killedMod.status, 401);

    // Re-authenticate A, B, and C cleanly for subsequent tests
    const reA = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'mc-token-alpha'}),
    });
    assert.equal(reA.status, 200);
    tokenA = String(reA.json.accessToken);
    refreshA = String(reA.json.refreshToken);
    modTokenA = String(
      (
        await bearerFetch(baseUrl, tokenA, '/api/v1/client/auth/mod-token', {
          method: 'POST',
          body: JSON.stringify({deviceLabel: 'Mod A'}),
        })
      ).json.accessToken,
    );

    const exB = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'mc-token-beta'}),
    });
    assert.equal(exB.status, 200);
    tokenB = String(exB.json.accessToken);
    modTokenB = String(
      (
        await bearerFetch(baseUrl, tokenB, '/api/v1/client/auth/mod-token', {
          method: 'POST',
          body: JSON.stringify({deviceLabel: 'Mod B'}),
        })
      ).json.accessToken,
    );

    const exC = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'mc-token-gamma'}),
    });
    assert.equal(exC.status, 200);
    tokenC = String(exC.json.accessToken);

    // PKCE exchange verification (via uncompleted Maple Account linked to A, or via separate user)
    const pkceVerifier = 'verifier_cross_repo_0123456789abcdefghijklmnopqrstuvwxyz';
    const pkceChallenge = crypto.createHash('sha256').update(pkceVerifier).digest('base64url');
    const pkceUserJar = new CookieJar();
    const pkceReg = await apiFetch(baseUrl, pkceUserJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'PkcePlayer',
        email: 'pkce@mapleclient.net',
        password: 'PkcePassword!123',
      }),
    });
    assert.equal(pkceReg.status, 201);
    const pkceUserId = String((pkceReg.json.account as Record<string, unknown>).id);
    // Link verified Minecraft UUID C to this web user directly via verified identity row
    await db.execute(
      `INSERT INTO linked_minecraft_identities (
         id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, ownership_verified, verified_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $7)
       ON CONFLICT (minecraft_uuid) DO UPDATE SET user_id = EXCLUDED.user_id, ownership_verified = 1`,
      [
        'lmi_pkce_c',
        pkceUserId,
        'ms_sub_pkce_c',
        uuidC,
        'MapleGamma',
        `https://textures.minecraft.net/texture/${uuidC}`,
        new Date().toISOString(),
      ],
    );

    const pkceAuthRes = await apiFetch(baseUrl, pkceUserJar, '/api/v1/client/auth/pkce/authorize', {
      method: 'POST',
      body: JSON.stringify({
        codeChallenge: pkceChallenge,
        codeChallengeMethod: 'S256',
        redirectUri: 'http://127.0.0.1:41234/callback',
      }),
    });
    assert.equal(pkceAuthRes.status, 201);
    const pkceCode = String(pkceAuthRes.json.code);

    const shortVerifierRes = await bearerFetch(baseUrl, null, '/api/v1/client/auth/pkce/exchange', {
      method: 'POST',
      body: JSON.stringify({
        code: pkceCode,
        codeVerifier: 'too_short',
        redirectUri: 'http://127.0.0.1:41234/callback',
      }),
    });
    assert.equal(shortVerifierRes.status, 400);

    const badVerifierRes = await bearerFetch(baseUrl, null, '/api/v1/client/auth/pkce/exchange', {
      method: 'POST',
      body: JSON.stringify({
        code: pkceCode,
        codeVerifier: 'wrong_verifier_0123456789abcdefghijklmnopqrstuvwxyz',
        redirectUri: 'http://127.0.0.1:41234/callback',
      }),
    });
    assert.equal(badVerifierRes.status, 401);

    // Expired PKCE code is rejected (401 PKCE_CODE_EXPIRED)
    const pkceAuthExpiredRes = await apiFetch(baseUrl, pkceUserJar, '/api/v1/client/auth/pkce/authorize', {
      method: 'POST',
      body: JSON.stringify({
        codeChallenge: pkceChallenge,
        codeChallengeMethod: 'S256',
        redirectUri: 'http://127.0.0.1:41234/callback',
      }),
    });
    assert.equal(pkceAuthExpiredRes.status, 201);
    const expiredPkceHash = crypto
      .createHash('sha256')
      .update(String(pkceAuthExpiredRes.json.code), 'utf8')
      .digest('hex');
    await db.execute(
      `UPDATE client_pkce_codes SET expires_at = '2020-01-01T00:00:00.000Z' WHERE code_hash = $1`,
      [expiredPkceHash],
    );
    const expiredPkceEx = await bearerFetch(baseUrl, null, '/api/v1/client/auth/pkce/exchange', {
      method: 'POST',
      body: JSON.stringify({
        code: pkceAuthExpiredRes.json.code,
        codeVerifier: pkceVerifier,
        redirectUri: 'http://127.0.0.1:41234/callback',
      }),
    });
    assert.equal(expiredPkceEx.status, 401);
    assert.equal(expiredPkceEx.json.code, 'PKCE_CODE_EXPIRED');

    // Re-issue PKCE code after failed exchange (single-use or rejected)
    const pkceAuthRes2 = await apiFetch(baseUrl, pkceUserJar, '/api/v1/client/auth/pkce/authorize', {
      method: 'POST',
      body: JSON.stringify({
        codeChallenge: pkceChallenge,
        codeChallengeMethod: 'S256',
        redirectUri: 'http://127.0.0.1:41234/callback',
      }),
    });
    assert.equal(pkceAuthRes2.status, 201);
    const pkceEx = await bearerFetch(baseUrl, null, '/api/v1/client/auth/pkce/exchange', {
      method: 'POST',
      body: JSON.stringify({
        code: pkceAuthRes2.json.code,
        codeVerifier: pkceVerifier,
        redirectUri: 'http://127.0.0.1:41234/callback',
      }),
    });
    assert.equal(pkceEx.status, 200);
    assert.equal((pkceEx.json.snapshot as Record<string, unknown>).minecraftUuid, uuidC);

    // Explicit token expiration & single-session revocation checks (mpl_la_*, mpl_md_*, mpl_lr_*)
    const tempEx = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'mc-token-gamma', deviceLabel: 'Expiry Check'}),
    });
    assert.equal(tempEx.status, 200);
    const tempLa = String(tempEx.json.accessToken);
    const tempLr = String(tempEx.json.refreshToken);
    const tempModRes = await bearerFetch(baseUrl, tempLa, '/api/v1/client/auth/mod-token', {
      method: 'POST',
      body: JSON.stringify({deviceLabel: 'Expiry Mod'}),
    });
    assert.equal(tempModRes.status, 200);
    const tempMd = String(tempModRes.json.accessToken);

    await db.execute(
      `UPDATE launcher_sessions SET access_expires_at = '2020-01-01T00:00:00.000Z' WHERE access_token_hash = $1 OR access_token_hash = $2`,
      [
        crypto.createHash('sha256').update(tempLa, 'utf8').digest('hex'),
        crypto.createHash('sha256').update(tempMd, 'utf8').digest('hex'),
      ],
    );
    assert.equal((await bearerFetch(baseUrl, tempLa, '/api/v1/client/identity')).status, 401);
    assert.equal((await bearerFetch(baseUrl, tempLa, '/api/v1/launcher/me')).status, 401);
    assert.equal((await bearerFetch(baseUrl, tempMd, '/api/v1/client/mod/bootstrap')).status, 401);

    await db.execute(
      `UPDATE launcher_sessions SET refresh_expires_at = '2020-01-01T00:00:00.000Z' WHERE refresh_token_hash = $1`,
      [crypto.createHash('sha256').update(tempLr, 'utf8').digest('hex')],
    );
    const expiredRefreshRes = await bearerFetch(baseUrl, null, '/api/v1/client/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({refreshToken: tempLr}),
    });
    assert.equal(expiredRefreshRes.status, 401);

    // Revoking an active token via /api/v1/client/auth/revoke immediately invalidates it
    const tempEx2 = await bearerFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({minecraftAccessToken: 'mc-token-gamma', deviceLabel: 'Revoke Check'}),
    });
    assert.equal(tempEx2.status, 200);
    const revToken = String(tempEx2.json.accessToken);
    const revRes = await bearerFetch(baseUrl, revToken, '/api/v1/client/auth/revoke', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(revRes.status, 200);
    assert.equal((await bearerFetch(baseUrl, revToken, '/api/v1/client/identity')).status, 401);
  });

  await t.test('2. Entitlements, Roles, Maple Icons, Badges & 3D Cosmetics Wire Contract', async () => {
    // Grant Maple+ to Player A and Primary Role 'development' to Player A, plus Maple+ ONLY to Player B
    const maplePlusExp = new Date(Date.now() + 90 * 86400 * 1000).toISOString();
    const gPlusA = await apiFetch(baseUrl, adminJar, '/api/v1/staff/entitlements/grant', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUuid: uuidA,
        entitlementType: 'maple_plus',
        itemKey: 'maple-plus-3m',
        expiresAtIso: maplePlusExp,
      }),
    });
    assert.equal(gPlusA.status, 201);

    const gPlusB = await apiFetch(baseUrl, adminJar, '/api/v1/staff/entitlements/grant', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUuid: uuidB,
        entitlementType: 'maple_plus',
        itemKey: 'maple-plus-3m',
        expiresAtIso: maplePlusExp,
      }),
    });
    assert.equal(gPlusB.status, 201);

    const roleResA = await apiFetch(baseUrl, adminJar, `/api/v1/staff/roles/players/${uuidA}/primary`, {
      method: 'PUT',
      body: JSON.stringify({roleId: 'development', reason: 'Lead engineer verification'}),
    });
    assert.equal(roleResA.status, 200);

    // Grant published cloak & two badges to Player A; unpublished wings NOT granted to A
    const gCosA = await apiFetch(baseUrl, adminJar, '/api/v1/staff/entitlements/grant', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUuid: uuidA,
        entitlementType: 'cosmetic',
        itemKey: cloakId,
      }),
    });
    assert.equal(gCosA.status, 201);

    const gBadge1 = await apiFetch(baseUrl, adminJar, '/api/v1/staff/badges/grant', {
      method: 'POST',
      body: JSON.stringify({minecraftUuid: uuidA, badgeId: 'winter_summit_2026'}),
    });
    assert.equal(gBadge1.status, 201);
    const gBadge2 = await apiFetch(baseUrl, adminJar, '/api/v1/staff/badges/grant', {
      method: 'POST',
      body: JSON.stringify({minecraftUuid: uuidA, badgeId: 'skyline_partner_badge'}),
    });
    assert.equal(gBadge2.status, 201);

    // Equip cloak via /api/v1/client/cosmetics/equipped
    const equipCos = await bearerFetch(baseUrl, tokenA, '/api/v1/client/cosmetics/equipped', {
      method: 'PATCH',
      body: JSON.stringify({cosmeticId: cloakId, equipped: true}),
    });
    assert.equal(equipCos.status, 200);
    assert.equal((equipCos.json.equippedCosmetics as unknown[]).length, 1);

    // Equip badge 1, then equip badge 2 (single equipped badge atomicity), then unequip
    const eqBadge1 = await bearerFetch(baseUrl, tokenA, '/api/v1/client/badges/equipped', {
      method: 'PATCH',
      body: JSON.stringify({badgeId: 'winter_summit_2026'}),
    });
    assert.equal(eqBadge1.status, 200);
    assert.equal(eqBadge1.json.equippedBadgeId, 'winter_summit_2026');

    const eqBadge2 = await bearerFetch(baseUrl, tokenA, '/api/v1/client/badges/equip', {
      method: 'POST',
      body: JSON.stringify({badgeId: 'skyline_partner_badge'}),
    });
    assert.equal(eqBadge2.status, 200);
    assert.equal(eqBadge2.json.equippedBadgeId, 'skyline_partner_badge');
    const b2List = eqBadge2.json.badges as Array<{id: string; equipped: boolean}>;
    assert.equal(b2List.filter((b) => b.equipped).length, 1);

    // Re-equip winter_summit_2026 (has uploaded PNG iconUrl)
    await bearerFetch(baseUrl, tokenA, '/api/v1/client/badges/equipped', {
      method: 'PATCH',
      body: JSON.stringify({badgeId: 'winter_summit_2026'}),
    });
    const getEquippedBadge = await bearerFetch(baseUrl, tokenA, '/api/v1/client/badges/equipped');
    assert.equal(getEquippedBadge.status, 200);
    assert.equal(getEquippedBadge.json.equippedBadgeId, 'winter_summit_2026');
    const equippedBadgeObj = getEquippedBadge.json.equippedBadge as Record<string, unknown>;
    assert.match(String(equippedBadgeObj.iconUrl), /\/api\/v1\/client\/badges\/winter_summit_2026\/image/);

    // Verify badge image binary & CORS
    const badgeImgPath = new URL(String(equippedBadgeObj.iconUrl)).pathname;
    const badgeImgRes = await fetch(`${baseUrl}${badgeImgPath}`);
    assert.equal(badgeImgRes.status, 200);
    assert.equal(badgeImgRes.headers.get('access-control-allow-origin'), '*');
    assert.match(badgeImgRes.headers.get('content-type') ?? '', /^image\/png/);

    // Verify Mod Bootstrap ETag + 304 + MapleRank + MapleIcon + flat features + approvedCdnHosts
    const boot1 = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/mod/bootstrap');
    assert.equal(boot1.status, 200);
    const bootEtag = boot1.headers.get('etag');
    assert.ok(bootEtag);
    assert.equal(boot1.json.minecraftUuid, uuidA);
    assert.equal(boot1.json.mapleVerified, true);
    assert.equal(boot1.json.tokenScope, 'mod');
    assert.deepEqual(boot1.json.scopes, ['mod:read']);
    assert.equal(boot1.json.rank, 'development');
    assert.equal(boot1.json.role, 'development');
    assert.equal((boot1.json.mapleIcon as Record<string, unknown>).roleId, 'development');
    assert.equal((boot1.json.mapleIcon as Record<string, unknown>).source, 'primary_role');
    assert.equal(boot1.json.maplePlusActive, true);
    assert.equal((boot1.json.maplePlus as Record<string, unknown>).grantsAdminPermissions, false);
    assert.equal(boot1.json.equippedBadgeId, 'winter_summit_2026');
    assert.ok(Array.isArray(boot1.json.approvedCdnHosts));
    assert.ok(typeof (boot1.json.features as Record<string, unknown>) === 'object');
    const bootCos = (boot1.json.equippedCosmetics as Array<Record<string, unknown>>)[0];
    assert.equal(bootCos.modelFormat, 'bbmodel');
    assert.match(String(bootCos.modelSha256), /^[0-9a-f]{64}$/);
    assert.match(String(bootCos.textureSha256), /^[0-9a-f]{64}$/);

    const boot304 = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/mod/bootstrap', {
      headers: {'If-None-Match': bootEtag},
    });
    assert.equal(boot304.status, 304);

    // Verify 3D Cosmetic Model & Texture & Preview SHA-256 + CORS + ETag + Unpublished protection
    const modelPath = new URL(String(bootCos.modelUrl)).pathname + new URL(String(bootCos.modelUrl)).search;
    const modelRes = await fetch(`${baseUrl}${modelPath}`);
    assert.equal(modelRes.status, 200);
    assert.equal(modelRes.headers.get('x-maple-asset-sha256'), String(bootCos.modelSha256));
    assert.equal(modelRes.headers.get('x-maple-model-format'), 'bbmodel');
    assert.equal(modelRes.headers.get('access-control-allow-origin'), '*');
    const modelBody = await modelRes.text();
    assert.equal(crypto.createHash('sha256').update(modelBody, 'utf8').digest('hex'), String(bootCos.modelSha256));

    const texPath = new URL(String(bootCos.textureUrl)).pathname + new URL(String(bootCos.textureUrl)).search;
    const texRes = await fetch(`${baseUrl}${texPath}`);
    assert.equal(texRes.status, 200);
    const texBuf = Buffer.from(await texRes.arrayBuffer());
    assert.equal(crypto.createHash('sha256').update(texBuf).digest('hex'), String(bootCos.textureSha256));

    // Unpublished cosmetic model fails closed for unauthenticated and non-owning player
    const unpubAnon = await bearerFetch(baseUrl, null, `/api/v1/client/cosmetics/${unpublishedCosmeticId}/model`);
    assert.equal(unpubAnon.status, 401);
    const unpubNonOwner = await bearerFetch(baseUrl, tokenA, `/api/v1/client/cosmetics/${unpublishedCosmeticId}/model`);
    assert.equal(unpubNonOwner.status, 403);

    // Multiplayer lookup: verify Primary Role precedence (A=development, B=maple_plus Gold) and zero role badges
    const lookupRes = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/mod/players/lookup', {
      method: 'POST',
      body: JSON.stringify({uuids: [uuidA, uuidB, '00000000000000000000000000000000']}),
    });
    assert.equal(lookupRes.status, 200);
    const playersMap = lookupRes.json.players as Record<string, Record<string, unknown>>;
    assert.equal(playersMap[uuidA].rank, 'development');
    assert.equal(playersMap[uuidA].role, 'development');
    assert.equal((playersMap[uuidA].mapleIcon as Record<string, unknown>).roleId, 'development');
    assert.equal(playersMap[uuidA].equippedBadgeId, 'winter_summit_2026');
    // Player B has no staff/creator role and active Maple+ -> +Maple Gold icon (source='maple_plus', roleId='player'), zero badges in badges[]
    assert.equal(playersMap[uuidB].rank, 'player');
    assert.equal((playersMap[uuidB].mapleIcon as Record<string, unknown>).roleId, 'player');
    assert.equal((playersMap[uuidB].mapleIcon as Record<string, unknown>).source, 'maple_plus');
    assert.equal((playersMap[uuidB].mapleIcon as Record<string, unknown>).colorHex, '#EAB308');
    assert.deepEqual(playersMap[uuidB].badges, []);

    // Verify /api/v1/client/identity, /player, /entitlements, /maple-plus, /players/:id/profile
    const identityRes = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/identity');
    assert.equal(identityRes.status, 200);
    assert.equal(identityRes.json.minecraftUuid, uuidA);
    assert.equal(identityRes.json.rank, 'development');

    const playerRes = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/player');
    assert.equal(playerRes.status, 200);
    assert.equal(playerRes.json.maplePlusActive, true);

    const entRes = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/entitlements');
    assert.equal(entRes.status, 200);
    assert.equal((entRes.json.maplePlus as Record<string, unknown>).active, true);

    const mpRes = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/maple-plus');
    assert.equal(mpRes.status, 200);
    assert.equal(mpRes.json.active, true);

    const pubProfileRes = await bearerFetch(baseUrl, null, '/api/v1/players/MapleAlpha/profile');
    assert.equal(pubProfileRes.status, 200);
    assert.equal(pubProfileRes.json.minecraftUuid, uuidA);
    assert.equal((pubProfileRes.json.mapleIcon as Record<string, unknown>).roleId, 'development');
    // Confirm zero PII on public profile
    assert.equal('email' in pubProfileRes.json, false);
    assert.equal('shardsBalance' in pubProfileRes.json, false);
  });

  await t.test('3. Social Ecosystem: Friends, Presence, Privacy, 1-to-1 DMs, Idempotency & Polling', async () => {
    // Player search
    const searchRes = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/social/players/search?q=MapleBeta');
    assert.equal(searchRes.status, 200);
    const searchPlayers = searchRes.json.players as Array<Record<string, unknown>>;
    assert.equal(searchPlayers[0].minecraftUuid, uuidB);
    assert.equal((searchPlayers[0].mapleIcon as Record<string, unknown>).roleId, 'player');
    assert.equal((searchPlayers[0].mapleIcon as Record<string, unknown>).source, 'maple_plus');
    assert.equal((searchPlayers[0].mapleIcon as Record<string, unknown>).colorHex, '#EAB308');

    // Reciprocal simultaneous friend requests auto-accept -> 201 then 200
    const req1 = await bearerFetch(baseUrl, tokenA, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      body: JSON.stringify({targetUuid: uuidB}),
    });
    assert.equal(req1.status, 201);
    assert.equal(req1.json.action, 'request_sent');

    const req2 = await bearerFetch(baseUrl, tokenB, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      body: JSON.stringify({targetUuid: uuidA}),
    });
    assert.equal(req2.status, 200);
    assert.equal(req2.json.action, 'accepted_mutual');

    // Presence heartbeat + privacy filtering
    const hbB = await bearerFetch(baseUrl, modTokenB, '/api/v1/client/social/presence/heartbeat', {
      method: 'POST',
      body: JSON.stringify({status: 'online', serverAddress: 'play.hypixel.net'}),
    });
    assert.equal(hbB.status, 200);
    assert.equal((hbB.json.presence as Record<string, unknown>).status, 'online');

    const friendsA = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/social/friends');
    assert.equal(friendsA.status, 200);
    const friendListA = friendsA.json.friends as Array<Record<string, unknown>>;
    assert.equal(friendListA.length, 1);
    assert.equal((friendListA[0].presence as Record<string, unknown>).status, 'online');
    assert.equal((friendListA[0].presence as Record<string, unknown>).serverAddress, 'play.hypixel.net');

    // Player C cannot see Player B's friends-only presence
    const presC = await bearerFetch(baseUrl, tokenC, `/api/v1/client/social/presence?uuids=${uuidB}`);
    assert.equal(presC.status, 200);
    const presMapC = presC.json.presences as Record<string, Record<string, unknown>>;
    assert.equal(presMapC[uuidB].status, 'offline');
    assert.equal(presMapC[uuidB].hidden, true);

    // Open DM conversation & send message with clientNonce idempotency
    const openDm = await bearerFetch(baseUrl, tokenA, '/api/v1/client/social/conversations', {
      method: 'POST',
      body: JSON.stringify({peerUuid: uuidB}),
    });
    assert.equal(openDm.status, 201);
    const convId = String((openDm.json.conversation as Record<string, unknown>).id);

    const nonce = 'verify-nonce-001';
    const send1 = await bearerFetch(baseUrl, modTokenA, `/api/v1/client/social/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify({body: 'Hello from Maple Mod!', clientNonce: nonce}),
    });
    assert.equal(send1.status, 201);
    assert.equal(send1.json.deduplicated, false);

    const sendDup = await bearerFetch(baseUrl, modTokenA, `/api/v1/client/social/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify({body: 'Hello from Maple Mod!', clientNonce: nonce}),
    });
    assert.equal(sendDup.status, 200);
    assert.equal(sendDup.json.deduplicated, true);
    assert.equal(
      (sendDup.json.message as Record<string, unknown>).id,
      (send1.json.message as Record<string, unknown>).id,
    );

    // B sees unreadCount === 1, polls /events, then marks read -> unreadCount === 0
    const convsB = await bearerFetch(baseUrl, modTokenB, '/api/v1/client/social/conversations');
    assert.equal(convsB.status, 200);
    assert.equal(((convsB.json.conversations as Array<Record<string, unknown>>)[0]).unreadCount, 1);

    const eventsB = await bearerFetch(
      baseUrl,
      modTokenB,
      `/api/v1/client/social/events?after=${encodeURIComponent(new Date(Date.now() - 60_000).toISOString())}`,
    );
    assert.equal(eventsB.status, 200);
    const evTypes = (eventsB.json.events as Array<{type: string}>).map((e) => e.type);
    assert.ok(evTypes.includes('dm_message'));
    assert.ok(evTypes.includes('friendship_created'));

    const readB = await bearerFetch(baseUrl, modTokenB, `/api/v1/client/social/conversations/${convId}/read`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(readB.status, 200);
    assert.equal(readB.json.unreadCount, 0);

    // Block clears friendship and forbids subsequent DM sends
    const blockB = await bearerFetch(baseUrl, tokenB, '/api/v1/client/social/blocks', {
      method: 'POST',
      body: JSON.stringify({targetUuid: uuidC, reason: 'Verification block test'}),
    });
    assert.equal(blockB.status, 201);
    const blockedDm = await bearerFetch(baseUrl, tokenC, '/api/v1/client/social/conversations', {
      method: 'POST',
      body: JSON.stringify({peerUuid: uuidB}),
    });
    assert.equal(blockedDm.status, 403);
    assert.equal(blockedDm.json.code, 'USER_BLOCKED');

    // Social player report works from mod token
    const reportRes = await bearerFetch(baseUrl, modTokenB, '/api/v1/client/social/reports', {
      method: 'POST',
      body: JSON.stringify({
        reportedUuid: uuidC,
        category: 'spam',
        reason: 'Verification report submission check',
      }),
    });
    assert.equal(reportRes.status, 201);
    assert.equal(reportRes.json.ok, true);
  });

  await t.test('4. UUID Identity Spoofing Prevention, Account Boundary & Token Scope Verification', async () => {
    // 4a. Spoofing query/body UUIDs as Player A never accesses/mutates Player B's data
    const spoofIdentity = await bearerFetch(
      baseUrl,
      tokenA,
      `/api/v1/client/identity?minecraftUuid=${uuidB}&uuid=${uuidB}`,
    );
    assert.equal(spoofIdentity.status, 200);
    assert.equal(spoofIdentity.json.minecraftUuid, uuidA);

    const spoofHeartBeat = await bearerFetch(baseUrl, tokenA, '/api/v1/client/social/presence/heartbeat', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUuid: uuidB,
        callerUuid: uuidB,
        senderUuid: uuidB,
        status: 'away',
      }),
    });
    assert.equal(spoofHeartBeat.status, 200);
    assert.equal((spoofHeartBeat.json.presence as Record<string, unknown>).minecraftUuid, uuidA);

    // B's presence remains 'online' (unaffected by A's spoof attempt)
    const checkB = await bearerFetch(baseUrl, tokenB, `/api/v1/client/social/presence?uuids=${uuidB}`);
    assert.equal(((checkB.json.presences as Record<string, Record<string, unknown>>)[uuidB]).status, 'online');

    // A cannot read B's block list or delete B's session
    const sessionsB = await bearerFetch(baseUrl, tokenB, '/api/v1/client/auth/sessions');
    const sessionBId = String(((sessionsB.json.sessions as Array<Record<string, unknown>>)[0]).id);
    const deleteOtherSession = await bearerFetch(baseUrl, tokenA, `/api/v1/client/auth/sessions/${sessionBId}`, {
      method: 'DELETE',
    });
    assert.equal(deleteOtherSession.status, 404);

    // C cannot read A<->B DM messages
    const openAB = await bearerFetch(baseUrl, tokenA, '/api/v1/client/social/conversations', {
      method: 'POST',
      body: JSON.stringify({peerUuid: uuidB}),
    });
    const convABId = String((openAB.json.conversation as Record<string, unknown>).id);
    const readOtherDm = await bearerFetch(baseUrl, tokenC, `/api/v1/client/social/conversations/${convABId}/messages`);
    assert.equal(readOtherDm.status, 403);

    // 4b. Incomplete Maple Account CAN use Minecraft endpoints, CANNOT open Support tickets
    const incompleteUserId = `usr_incomplete_${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    await db.execute(
      `INSERT INTO maple_users (
         id, handle, handle_lower, primary_email, primary_email_lower, email_verified, role, account_status,
         maple_account_completed, maple_account_completed_at, created_at, updated_at
       ) VALUES ($1, $2, $3, NULL, NULL, 0, 'user', 'active', 0, NULL, $4, $4)`,
      [incompleteUserId, 'IncompleteMC', 'incompletemc', nowIso],
    );
    const incompleteUuid = 'dddddddd222243338444555555555554';
    await db.execute(
      `INSERT INTO linked_minecraft_identities (
         id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, ownership_verified, verified_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $7)`,
      [
        `lmi_${crypto.randomUUID().slice(0, 8)}`,
        incompleteUserId,
        'ms_sub_incomplete_mc',
        incompleteUuid,
        'IncompleteMC',
        `https://textures.minecraft.net/texture/${incompleteUuid}`,
        nowIso,
      ],
    );
    const incompleteSession = await createSession(db, incompleteUserId, {
      userAgent: 'VerifySuite',
      ipAddress: '127.0.0.1',
    });
    const incompleteJar = new CookieJar();
    incompleteJar.set(SESSION_COOKIE_NAME, incompleteSession.token);

    // Incomplete Maple Account blocked from Support Ticket creation (403 MAPLE_ACCOUNT_INCOMPLETE)
    const supportDenied1 = await apiFetch(baseUrl, incompleteJar, '/api/v1/support/tickets', {
      method: 'POST',
      body: JSON.stringify({
        category: 'Account & Linking',
        subject: 'Should be blocked until Maple Account completed',
        description: 'Testing account completion gate for support',
      }),
    });
    assert.equal(supportDenied1.status, 403);
    assert.equal(supportDenied1.json.code, 'MAPLE_ACCOUNT_INCOMPLETE');

    const supportDenied2 = await apiFetch(baseUrl, incompleteJar, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        category: 'Account & Linking',
        subject: 'Should also be blocked until Maple Account completed',
        description: 'Testing support platform route account completion gate',
      }),
    });
    assert.equal(supportDenied2.status, 403);
    assert.equal(supportDenied2.json.code, 'MAPLE_ACCOUNT_INCOMPLETE');

    // Yet Player A with NO Maple Account at all (accountId: null) passes every MC endpoint cleanly
    const mcCheck = await bearerFetch(baseUrl, tokenA, '/api/v1/launcher/me');
    assert.equal(mcCheck.status, 200);
    assert.equal((mcCheck.json.snapshot as Record<string, unknown>).accountId, null);

    // 4c. Mod token scope (`mpl_md_*`, `mod:read`) boundaries
    const modForbiddenCases: Array<[string, string, unknown?]> = [
      ['POST', '/api/v1/client/auth/mod-token', {}],
      ['DELETE', `/api/v1/client/auth/sessions/${sessionBId}`],
      ['PUT', '/api/v1/launcher/settings', {reduceMotion: true, performancePackChoice: 'balanced'}],
      ['GET', '/api/v1/launcher/transactions'],
      ['GET', '/api/v1/launcher/auth/discord-link-url'],
      ['PATCH', '/api/v1/client/cosmetics/equipped', {cosmeticId: cloakId, equipped: false}],
      ['PUT', '/api/v1/client/cosmetics/equipped', {cosmeticId: cloakId, equipped: false}],
      ['PATCH', '/api/v1/client/badges/equipped', {badgeId: null}],
      ['POST', '/api/v1/client/badges/equip', {badgeId: 'winter_summit_2026'}],
      ['POST', '/api/v1/client/badges/unequip', {}],
      ['PATCH', '/api/v1/launcher/cosmetics/equip', {cosmeticId: cloakId, equipped: false}],
    ];
    for (const [method, endpoint, body] of modForbiddenCases) {
      const res = await bearerFetch(baseUrl, modTokenA, endpoint, {
        method,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      assert.equal(res.status, 403, `Expected 403 INSUFFICIENT_SCOPE for mpl_md_* on ${method} ${endpoint}, got ${res.status}`);
      assert.equal(res.json.code, 'INSUFFICIENT_SCOPE');
    }

    // Launcher and Mod tokens must never access Staff endpoints
    const staffBadgesWithLauncher = await bearerFetch(baseUrl, tokenA, '/api/v1/staff/badges');
    assert.equal(staffBadgesWithLauncher.status, 401);
    const staffFeedbackWithMod = await bearerFetch(baseUrl, modTokenA, '/api/v1/staff/feedback/uninstall');
    assert.equal(staffFeedbackWithMod.status, 401);
    const staffPostWithLauncher = await bearerFetch(baseUrl, tokenA, '/api/v1/staff/badges/catalog', {
      method: 'POST',
      headers: {'X-Requested-With': 'maple-web'},
      body: JSON.stringify({id: 'bad_attempt'}),
    });
    assert.equal(staffPostWithLauncher.status, 401);

    // IMPORTANT CONTRACT FINDING: Social routes currently accept BOTH `mpl_la_*` and `mpl_md_*`
    // because the Fabric Mod social overlay (`bridge.rs`) relies on `mpl_md_*` to perform social actions.
    const modSocialWrite = await bearerFetch(baseUrl, modTokenA, '/api/v1/client/social/privacy', {
      method: 'PATCH',
      body: JSON.stringify({presencePolicy: 'friends'}),
    });
    assert.equal(modSocialWrite.status, 200);
    assert.equal((modSocialWrite.json.settings as Record<string, unknown>).presencePolicy, 'friends');

    // 4a-extra: Query/body UUID spoofing across player, entitlements, transactions, settings, and cross-player equips
    const spoofPlayer = await bearerFetch(baseUrl, tokenA, `/api/v1/client/player?minecraftUuid=${uuidB}&uuid=${uuidB}`);
    assert.equal(spoofPlayer.status, 200);
    assert.equal(spoofPlayer.json.minecraftUuid, uuidA);

    const spoofEntitlements = await bearerFetch(baseUrl, tokenA, `/api/v1/client/entitlements?minecraftUuid=${uuidB}`);
    assert.equal(spoofEntitlements.status, 200);
    assert.equal(spoofEntitlements.json.minecraftUuid, uuidA);

    const spoofSettings = await bearerFetch(baseUrl, tokenA, '/api/v1/launcher/settings', {
      method: 'PUT',
      body: JSON.stringify({
        minecraftUuid: uuidB,
        reduceMotion: true,
        performancePackChoice: 'competitive',
      }),
    });
    assert.equal(spoofSettings.status, 200);
    const settingsB = await bearerFetch(baseUrl, tokenB, '/api/v1/launcher/settings');
    assert.equal((settingsB.json.settings as Record<string, unknown>).reduceMotion, null);

    // Player B cannot equip Player A's cloak or badge
    const stealCosmetic = await bearerFetch(baseUrl, tokenB, '/api/v1/client/cosmetics/equipped', {
      method: 'PUT',
      body: JSON.stringify({cosmeticIds: [cloakId]}),
    });
    assert.equal(stealCosmetic.status, 403);
    assert.equal(stealCosmetic.json.code, 'COSMETIC_NOT_OWNED');

    const stealBadge = await bearerFetch(baseUrl, tokenB, '/api/v1/client/badges/equipped', {
      method: 'PATCH',
      body: JSON.stringify({badgeId: 'winter_summit_2026'}),
    });
    assert.equal(stealBadge.status, 403);

    // Completed Maple Account CAN create a Support Ticket (contrast with incomplete 403 MAPLE_ACCOUNT_INCOMPLETE above)
    const completedUserJar = new CookieJar();
    const compReg = await apiFetch(baseUrl, completedUserJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'CompletedTicketUser',
        email: 'completed-support@mapleclient.net',
        password: 'CompletedPassword!123',
      }),
    });
    assert.equal(compReg.status, 201);
    const compTicketRes = await apiFetch(baseUrl, completedUserJar, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        senderName: 'CompletedTicketUser',
        senderEmail: 'completed-support@mapleclient.net',
        category: 'store-support',
        subject: 'Completed account ticket works',
        description: 'Verifying completed Maple Account passes ticket creation gate.',
      }),
    });
    assert.equal(compTicketRes.status, 201, `Expected 201 for completed support request, got ${compTicketRes.status}: ${compTicketRes.text}`);

    // Note: keep refreshA untouched from earlier assertion if needed; silence unused check
    assert.ok(refreshA.startsWith('mpl_lr_'));
    assert.ok(SESSION_TTL_SECONDS > 0);
  });

  await t.test('5. Uninstall Feedback Catalog, Multi-Select Submission, Skip & Router Parity', async () => {
    const reasonsRes = await bearerFetch(baseUrl, null, '/api/v1/feedback/uninstall/reasons');
    assert.equal(reasonsRes.status, 200);
    const reasons = reasonsRes.json.reasons as Array<{code: string; label: string}>;
    assert.equal(reasons.length, 9);

    // Invalid reason code rejected cleanly
    const invalidReasonRes = await bearerFetch(baseUrl, null, '/api/v1/feedback/uninstall', {
      method: 'POST',
      body: JSON.stringify({reasons: ['not_a_real_reason']}),
    });
    assert.equal(invalidReasonRes.status, 400);

    // Anonymous multi-select + details submission (no auth, no CSRF header)
    const submitRes = await fetch(`${baseUrl}/api/v1/feedback/uninstall`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        reasons: ['performance_issues', 'bugs_or_crashes'],
        details: 'FPS drops with shader pack active.',
        skipped: false,
        clientVersion: '1.21.4',
        launcherVersion: '0.4.2',
        osPlatform: 'windows',
        source: 'uninstaller',
      }),
    });
    assert.equal(submitRes.status, 201);
    const submitJson = (await submitRes.json()) as {
      ok: boolean;
      id: string;
      skipped: boolean;
      reasons: string[];
      primaryReason: string | null;
      recordedAtIso: string;
    };
    assert.equal(submitJson.ok, true);
    assert.ok(typeof submitJson.id === 'string' && submitJson.id.length > 0);
    assert.equal(submitJson.skipped, false);
    assert.deepEqual(submitJson.reasons, ['performance_issues', 'bugs_or_crashes']);
    assert.equal(submitJson.primaryReason, 'performance_issues');
    assert.ok(typeof submitJson.recordedAtIso === 'string' && submitJson.recordedAtIso.length > 0);

    // Skip submission
    const skipRes = await fetch(`${baseUrl}/api/v1/feedback/uninstall`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({skipped: true, source: 'uninstaller'}),
    });
    assert.equal(skipRes.status, 201);
    const skipJson = (await skipRes.json()) as {ok: boolean; id: string; skipped: boolean; reasons: string[]};
    assert.equal(skipJson.ok, true);
    assert.ok(typeof skipJson.id === 'string' && skipJson.id.length > 0);
    assert.equal(skipJson.skipped, true);
    assert.deepEqual(skipJson.reasons, []);

    // Client uninstaller compatibility: single `reason` alias + launcher/os metadata succeeds cleanly
    const singleReasonRes = await fetch(`${baseUrl}/api/v1/feedback/uninstall`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        reason: 'compatibility_problems',
        clientVersion: '1.21.11',
        launcherVersion: '2.4.0',
        osPlatform: 'linux',
        source: 'uninstaller',
      }),
    });
    assert.equal(singleReasonRes.status, 201);
    const singleJson = (await singleReasonRes.json()) as {
      ok: boolean;
      reasons: string[];
      primaryReason: string;
    };
    assert.equal(singleJson.ok, true);
    assert.deepEqual(singleJson.reasons, ['compatibility_problems']);
    assert.equal(singleJson.primaryReason, 'compatibility_problems');

    // Non-blocking / optional uninstall feedback guarantees:
    // 1. Failing feedback submission leaves launcher/client auth and gameplay APIs completely unaffected
    // 2. Frontend UninstallFeedbackPage explicitly fails open on 500/429/network errors so exit is never blocked
    const pageSrc = fs.readFileSync(path.join(process.cwd(), 'src/pages/UninstallFeedbackPage.tsx'), 'utf8');
    assert.ok(pageSrc.includes("setCompletionState('submitted')"));
    assert.ok(pageSrc.includes("setCompletionState('skipped')"));
    assert.ok(pageSrc.includes('Fail open if offline'));
    const tokenStillWorksAfterFeedbackErr = await bearerFetch(baseUrl, tokenA, '/api/v1/client/identity');
    assert.equal(tokenStillWorksAfterFeedbackErr.status, 200);

    // Verify router maps /feedback/uninstall <-> uninstall_feedback cleanly
    assert.equal(parseLocation('/feedback/uninstall', '').page, 'uninstall_feedback');
    assert.equal(buildPath('uninstall_feedback'), '/feedback/uninstall');
  });

  await t.test('6. OpenAPI Spec Parity & Live Auth Boundary Across Client/Launcher Routes', async () => {
    const liveSpec = getOpenApiSpec('https://mapleclient.net');
    const diskSpec = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'docs/openapi.json'), 'utf8'),
    ) as unknown;
    assert.deepEqual(liveSpec, diskSpec);

    const httpOpenApi = await bearerFetch(baseUrl, null, '/api/v1/openapi.json');
    assert.equal(httpOpenApi.status, 200);
    assert.ok(httpOpenApi.json.paths);
    const httpClientOpenApi = await bearerFetch(baseUrl, null, '/api/v1/client/openapi.json');
    assert.equal(httpClientOpenApi.status, 200);
    assert.ok(httpClientOpenApi.json.paths);

    // Unauthenticated requests to protected launcher/client/social endpoints return structured 401 (never 500)
    const protectedEndpoints: Array<[string, string]> = [
      ['GET', '/api/v1/client/identity'],
      ['GET', '/api/v1/client/player'],
      ['GET', '/api/v1/client/entitlements'],
      ['GET', '/api/v1/client/cosmetics/fixture/package'],
      ['GET', `/api/v1/client/cosmetics/fixture/package/${'sha256:' + 'a'.repeat(64)}/assets/r2obj_${'b'.repeat(20)}`],
      ['GET', '/api/v1/client/maple-plus'],
      ['GET', '/api/v1/client/badges/equipped'],
      ['GET', '/api/v1/client/mod/bootstrap'],
      ['GET', '/api/v1/client/social/friends'],
      ['GET', '/api/v1/launcher/me'],
      ['GET', '/api/v1/launcher/settings'],
      ['GET', '/api/v1/launcher/transactions'],
      ['GET', '/api/v1/launcher/punishments'],
    ];
    for (const [method, endpoint] of protectedEndpoints) {
      const res = await bearerFetch(baseUrl, null, endpoint, {method});
      assert.equal(res.status, 401, `Expected 401 for unauthed ${method} ${endpoint}, got ${res.status}`);
      assert.equal(res.json.code, 'UNAUTHORIZED');
    }

    const routes: string[] = [];
    const partnershipRoutes: string[] = [];
    const stack = ((app as unknown as {router?: {stack?: unknown[]}; _router?: {stack?: unknown[]}}).router ||
      (app as unknown as {_router?: {stack?: unknown[]}})._router)?.stack ?? [];
    for (const layer of stack as Array<{
      route?: {path: string | string[]; methods: Record<string, boolean>};
    }>) {
      if (!layer.route) continue;
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      for (const p of paths) {
        for (const m of Object.keys(layer.route.methods)) {
          const route = `${m.toUpperCase()} ${p.replace(/:[^/]+/g, ':param')}`;
          if (/^\/api\/v1\/(?:client|launcher|feedback|partners|players)(?:\/|$)/.test(p)) routes.push(route);
          if (/^\/api\/v1\/partnerships(?:\/|$)/.test(p)) partnershipRoutes.push(route);
        }
      }
    }

    const specOps = new Set<string>();
    for (const [p, item] of Object.entries(liveSpec.paths)) {
      const normalized = p.replace(/\{[^}]+\}/g, ':param');
      for (const m of Object.keys(item as Record<string, unknown>)) {
        if (['get', 'post', 'put', 'patch', 'delete'].includes(m.toLowerCase())) {
          specOps.add(`${m.toUpperCase()} ${normalized}`);
        }
      }
    }

    const missingFromOpenApi = Array.from(new Set(routes)).filter((r) => !specOps.has(r));
    assert.deepEqual(missingFromOpenApi, []);
    const missingPartnershipRoutes = Array.from(new Set(partnershipRoutes)).filter((route) => !specOps.has(route));
    assert.deepEqual(missingPartnershipRoutes, []);
  });
});
