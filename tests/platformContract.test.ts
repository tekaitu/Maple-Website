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
import {encodePixelArtPngDataUri, VALID_COSMETIC_CATEGORIES} from '../shared/bbmodel.ts';
import {createSession} from '../server/services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {buildPath, normalizeSafeReturnTo, parseLocation} from '../src/lib/router.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';

function buildPlatformTestConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'platform-contract-session-secret-0123456789abcdef0123456789abcdef',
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
      emails: ['platformadmin@mapleclient.net'],
      adminPasscode: 'platform-staff-secret-01',
    },
    tebex: {
      publicToken: 'spk3-platform-public',
      privateKey: 'priv-platform-private',
      webhookSecret: 'whsec_platform_secret_0123456789',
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
        uuid: 'cube_1',
        name: 'main',
        type: 'cube',
        from: [-2, 0, -2],
        to: [2, 4, 2],
        origin: [0, 2, 0],
        faces: {
          north: {uv: [0, 0, 8, 8], texture: 0},
          south: {uv: [0, 0, 8, 8], texture: 0},
        },
      },
    ],
    outliner: ['cube_1'],
  };
}

function computeS256Challenge(verifier: string): string {
  return crypto
    .createHash('sha256')
    .update(verifier, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

test('Maple Website Platform Integration Blockers: 500 Fixes, PKCE Handoff, Launcher Endpoints, 3D Assets & OpenAPI Parity', async (t) => {
  await t.test('1. Router & safe returnTo helpers handle /auth/launcher-handoff and reject open redirects', () => {
    const parsed = parseLocation('/auth/launcher-handoff', '');
    assert.equal(parsed.page, 'launcher_handoff');
    assert.equal(buildPath('launcher_handoff'), '/auth/launcher-handoff');

    assert.equal(
      normalizeSafeReturnTo('/auth/launcher-handoff?redirect_uri=http%3A%2F%2F127.0.0.1%3A4000%2Fcb&state=abc'),
      '/auth/launcher-handoff?redirect_uri=http%3A%2F%2F127.0.0.1%3A4000%2Fcb&state=abc',
    );
    assert.equal(normalizeSafeReturnTo('//evil.example/steal'), null);
    assert.equal(normalizeSafeReturnTo('https://evil.example/steal'), null);
    assert.equal(normalizeSafeReturnTo('/auth/launcher-handoff/evil'), null);
    assert.equal(normalizeSafeReturnTo('/auth/launcher-handoff\\evil'), null);
    assert.equal(normalizeSafeReturnTo('/support?view=new\nHeader: bad'), null);
  });

  await t.test('2. Public client endpoints never 500 unauthenticated or with malformed Bearer tokens', async () => {
    const cfg = buildPlatformTestConfig({
      approvedAssetCdnHosts: ['cdn.mapleclient.net'],
      assetCdnUrl: 'https://cdn.mapleclient.net',
    });
    const db = createDatabase(cfg);
    await runMigrations(db);
    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      for (const endpoint of [
        '/api/v1/client/launcher/config',
        '/api/v1/client/cosmetics',
        '/api/v1/client/badges',
      ]) {
        const res = await fetch(`${url}${endpoint}`);
        assert.equal(res.status, 200, `${endpoint} must return 200 unauthenticated`);
        for (const authHeader of [
          'Bearer invalid_or_expired_token_123',
          'Basic dGVzdDp0ZXN0',
          'Bearer mpl_la_nonexistent_token_999',
        ]) {
          const badAuthRes = await fetch(`${url}${endpoint}`, {
            headers: {Authorization: authHeader},
          });
          assert.equal(
            badAuthRes.status,
            200,
            `${endpoint} must ignore optional auth (${authHeader}) without 500`,
          );
        }
      }

      // Malformed JSON and oversized payload return structured JSON ErrorEnvelope (never HTML 500)
      const badJsonRes = await fetch(`${url}/api/v1/client/auth/pkce/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: '{"code":',
      });
      assert.equal(badJsonRes.status, 400);
      const badJsonBody = (await badJsonRes.json()) as {code?: string; status?: number; error?: string};
      assert.equal(badJsonBody.code, 'INVALID_JSON');
      assert.equal(badJsonBody.status, 400);

      const largeBody = JSON.stringify({padding: 'x'.repeat(300 * 1024)});
      const largeRes = await fetch(`${url}/api/v1/client/auth/pkce/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: largeBody,
      });
      assert.equal(largeRes.status, 413);
      const largeJson = (await largeRes.json()) as {code?: string; status?: number};
      assert.equal(largeJson.code, 'PAYLOAD_TOO_LARGE');
      assert.equal(largeJson.status, 413);

      const cfgJson = (await (await fetch(`${url}/api/v1/client/launcher/config`)).json()) as {
        auth: {pkceHandoffPath: string; pkceAuthorizeEndpoint: string; pkceExchangeEndpoint: string};
        assetDelivery: {supportedModelFormats: string[]; approvedCdnHosts: string[]; assetBaseUrl: string};
      };
      assert.equal(cfgJson.auth.pkceHandoffPath, '/auth/launcher-handoff');
      assert.equal(cfgJson.auth.pkceAuthorizeEndpoint, '/api/v1/client/auth/pkce/authorize');
      assert.equal(cfgJson.auth.pkceExchangeEndpoint, '/api/v1/client/auth/pkce/exchange');
      assert.deepEqual(cfgJson.assetDelivery.supportedModelFormats, ['bbmodel']);
      assert.ok(cfgJson.assetDelivery.approvedCdnHosts.includes('cdn.mapleclient.net'));
      assert.equal(cfgJson.assetDelivery.assetBaseUrl, 'https://cdn.mapleclient.net');

      const cosJson = (await (await fetch(`${url}/api/v1/client/cosmetics`)).json()) as {
        authenticated: boolean;
        catalog: unknown[];
        bundles: unknown[];
      };
      assert.equal(cosJson.authenticated, false);
      assert.ok(Array.isArray(cosJson.catalog));
      assert.ok(Array.isArray(cosJson.bundles));

      const badgeJson = (await (await fetch(`${url}/api/v1/client/badges`)).json()) as {
        authenticated: boolean;
        catalog: unknown[];
        purchasableBadges: unknown[];
      };
      assert.equal(badgeJson.authenticated, false);
      assert.equal(badgeJson.catalog.length, 0);
      assert.ok(Array.isArray(badgeJson.purchasableBadges));

      // Protected client endpoints must emit structured ErrorEnvelope 401 (never 500) when unauthenticated
      for (const protectedPath of [
        '/api/v1/client/identity',
        '/api/v1/client/player',
        '/api/v1/client/entitlements',
        '/api/v1/client/mod/bootstrap',
        '/api/v1/launcher/auth/discord-link-url',
        '/api/v1/launcher/transactions',
        '/api/v1/launcher/settings',
      ]) {
        const res = await fetch(`${url}${protectedPath}`);
        assert.equal(res.status, 401, `${protectedPath} must return 401 unauthenticated`);
        const err = (await res.json()) as {error?: string; code?: string; status?: number};
        assert.equal(err.code, 'UNAUTHORIZED');
        assert.equal(err.status, 401);
        assert.ok(typeof err.error === 'string' && err.error.length > 0);
      }
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('3. PKCE authorize -> exchange flow, launcher repaired endpoints, scope guards, and 3D cosmetic assets & ownership auth', async () => {
    const cfg = buildPlatformTestConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);

    const playerUuid = '11112222333344445555666677778888';
    const otherUuid = '99998888777766665555444433332222';
    const otherMcToken = 'mojang-token-other-player';

    let msMode: 'player' | 'other' = 'player';
    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      minecraftFetch: async (_input, init) => {
        const auth = new Headers(init?.headers).get('Authorization') ?? '';
        if (auth === `Bearer ${otherMcToken}`) {
          return new Response(
            JSON.stringify({id: otherUuid, name: 'NonOwnerPlayer', skins: []}),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }
        return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
      },
      oauthOverrides: {
        authenticateMicrosoft: async () => {
          if (msMode === 'other') {
            return {
              microsoftSubject: 'ms-sub-other-99',
              microsoftLabel: 'NonOwnerPlayer',
              minecraft: {
                ok: true,
                profile: {
                  minecraftUuid: otherUuid,
                  username: 'NonOwnerPlayer',
                  skinUrl: `https://mc-heads.net/avatar/${otherUuid}/96`,
                  skinVariant: 'classic',
                },
              },
            };
          }
          return {
            microsoftSubject: 'ms-sub-pkce-11',
            microsoftLabel: 'PkceHero',
            minecraft: {
              ok: true,
              profile: {
                minecraftUuid: playerUuid,
                username: 'PkceHero',
                skinUrl: `https://mc-heads.net/avatar/${playerUuid}/96`,
                skinVariant: 'slim',
              },
            },
          };
        },
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      // A. Seed Staff/Admin (verified UUID primary role) & publish + unpublish .bbmodel cosmetics, a bundle, and a purchasable badge
      const adminJar = new CookieJar();
      const adminUser = await createVerifiedMicrosoftUser(db, {
        handle: 'PlatformAdmin',
        email: 'platformadmin@mapleclient.net',
        role: 'admin',
      });
      adminJar.capture(new Response(null, {headers: {'set-cookie': adminUser.cookieHeader!}}));

      const pubRes = await apiFetch(url, adminJar, '/api/v1/staff/cosmetics', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Maple Emerald Cloak',
          category: 'cloaks',
          description: 'Published 3D bbmodel cloak.',
          priceShards: 100,
          priceUsdCents: 499,
          bbmodel: createSampleBbmodel('Maple Emerald Cloak', [34, 197, 94, 255]),
          bbmodelFilename: 'emerald_cloak.bbmodel',
          isPublished: true,
        }),
      });
      assert.equal(pubRes.status, 201);
      const pubCosmetic = pubRes.json.cosmetic as {
        id: string;
        slug: string;
        modelFormat: string;
        assetVersion: string;
        modelUrl: string;
        modelSha256: string;
        textureUrl: string;
        textureSha256: string;
      };
      assert.equal(pubCosmetic.modelFormat, 'bbmodel');
      assert.ok(pubCosmetic.modelUrl.startsWith(`http://127.0.0.1:3000/api/v1/client/cosmetics/${pubCosmetic.id}/model`));
      assert.ok(pubCosmetic.textureUrl.startsWith(`http://127.0.0.1:3000/api/v1/client/cosmetics/${pubCosmetic.id}/textures/0`));
      assert.match(pubCosmetic.modelSha256, /^[a-f0-9]{64}$/);
      assert.match(pubCosmetic.textureSha256, /^[a-f0-9]{64}$/);

      const privRes = await apiFetch(url, adminJar, '/api/v1/staff/cosmetics', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Creator Vault Halo',
          category: 'hats',
          description: 'Unpublished creator-exclusive bbmodel cosmetic.',
          priceShards: 0,
          bbmodel: createSampleBbmodel('Creator Vault Halo', [245, 158, 11, 255]),
          bbmodelFilename: 'vault_halo.bbmodel',
          isPublished: false,
        }),
      });
      assert.equal(privRes.status, 201);
      const privCosmetic = privRes.json.cosmetic as {id: string; modelSha256: string; textureSha256: string};

      const bundleRes = await apiFetch(url, adminJar, '/api/v1/staff/cosmetic-bundles', {
        method: 'POST',
        body: JSON.stringify({
          id: 'emerald-starter-pack',
          name: 'Emerald Starter Bundle',
          description: 'Includes published Emerald Cloak.',
          priceShards: 90,
          priceUsdCents: 399,
          cosmeticIds: [pubCosmetic.id],
          isActive: true,
        }),
      });
      assert.equal(bundleRes.status, 201);

      const badgeRes = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
        method: 'POST',
        body: JSON.stringify({
          id: 'supporter_gold',
          name: 'Gold Leaf',
          category: 'purchasable',
          colorHex: '#F59E0B',
          colorToken: 'amber',
          iconKey: 'sparkles',
          imageDataUri: encodePixelArtPngDataUri(8, 8, () => [245, 158, 11, 255]),
          description: 'Purchasable supporter badge.',
          associationType: 'event',
          eventName: 'Gold Launch',
          availabilityCondition: 'Unlockable in the Maple Store.',
          priceShards: 250,
          priceUsdCents: 299,
          isPurchasable: true,
          isPublic: true,
          isPublished: true,
          isActive: true,
        }),
      });
      assert.equal(badgeRes.status, 201);

      // Verify /api/v1/client/cosmetics & /api/v1/client/badges reflect created catalog, bundles & purchasable badges
      const clientCos = (await (await fetch(`${url}/api/v1/client/cosmetics`)).json()) as {
        catalog: Array<{id: string; modelUrl: string; textureUrl: string; modelSha256: string}>;
        bundles: Array<{id: string; items: Array<{id: string; modelUrl: string; textureUrl: string}>}>;
      };
      assert.equal(clientCos.catalog.length, 1);
      assert.equal(clientCos.catalog[0].id, pubCosmetic.id);
      assert.equal(clientCos.catalog[0].modelSha256, pubCosmetic.modelSha256);
      assert.equal(clientCos.bundles.length, 1);
      assert.equal(clientCos.bundles[0].id, 'emerald-starter-pack');
      assert.equal(clientCos.bundles[0].items[0].modelUrl, pubCosmetic.modelUrl);
      assert.equal(clientCos.bundles[0].items[0].textureUrl, pubCosmetic.textureUrl);

      const clientBadges = (await (await fetch(`${url}/api/v1/client/badges`)).json()) as {
        purchasableBadges: Array<{id: string; isPurchasable: boolean}>;
      };
      assert.equal(clientBadges.purchasableBadges.some((b) => b.id === 'supporter_gold'), true);

      // Verify published model + texture asset endpoints, headers, immutable Cache-Control, SHA-256 & 304 ETag
      const pubModelPath = pubCosmetic.modelUrl.replace('http://127.0.0.1:3000', '');
      const pubModelRes = await fetch(`${url}${pubModelPath}`);
      assert.equal(pubModelRes.status, 200);
      assert.equal(pubModelRes.headers.get('x-maple-model-format'), 'bbmodel');
      assert.equal(pubModelRes.headers.get('x-maple-asset-sha256'), pubCosmetic.modelSha256);
      assert.equal(pubModelRes.headers.get('x-content-type-options'), 'nosniff');
      assert.match(pubModelRes.headers.get('cache-control') ?? '', /immutable/);
      const pubModelBytes = Buffer.from(await pubModelRes.arrayBuffer());
      assert.equal(
        crypto.createHash('sha256').update(pubModelBytes).digest('hex'),
        pubCosmetic.modelSha256,
      );
      const pubModelEtag = pubModelRes.headers.get('etag');
      assert.ok(pubModelEtag);
      const pubModel304 = await fetch(`${url}${pubModelPath}`, {
        headers: {'If-None-Match': pubModelEtag},
      });
      assert.equal(pubModel304.status, 304);

      const pubTexPath = pubCosmetic.textureUrl.replace('http://127.0.0.1:3000', '');
      const pubTexRes = await fetch(`${url}${pubTexPath}`);
      assert.equal(pubTexRes.status, 200);
      assert.equal(pubTexRes.headers.get('content-type')?.includes('image/png'), true);
      assert.equal(pubTexRes.headers.get('x-maple-asset-sha256'), pubCosmetic.textureSha256);
      const pubTexBytes = Buffer.from(await pubTexRes.arrayBuffer());
      assert.equal(
        crypto.createHash('sha256').update(pubTexBytes).digest('hex'),
        pubCosmetic.textureSha256,
      );

      // Unpublished cosmetic assets require auth & ownership (401 guest, 403 non-owner, 200 staff)
      const privModelUnauth = await fetch(`${url}/api/v1/client/cosmetics/${privCosmetic.id}/model`);
      assert.equal(privModelUnauth.status, 401);
      const privModelStaff = await apiFetch(
        url,
        adminJar,
        `/api/v1/client/cosmetics/${privCosmetic.id}/model`,
      );
      assert.equal(privModelStaff.status, 200);
      assert.equal(privModelStaff.headers.get('cache-control'), 'private, no-store');

      // B. PKCE authorize validation & Microsoft-verified web user flow
      const unauthPkce = await fetch(`${url}/api/v1/client/auth/pkce/authorize`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Requested-With': 'maple-web'},
        body: JSON.stringify({}),
      });
      assert.equal(unauthPkce.status, 401);

      // Seed web user WITHOUT linked Minecraft -> PKCE authorize rejects 403 MINECRAFT_OWNERSHIP_REQUIRED
      const webUserJar = new CookieJar();
      const nomcNow = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
         VALUES ('usr_nomc_pkce', 'MP-PKCE1', 'NoMcYet', 'nomcyet', 'nomcyet@mapleclient.net', 'nomcyet@mapleclient.net', 1, 1, 'player', 'active', $1, $1)`,
        [nomcNow],
      );
      const nomcSess = await createSession(db, 'usr_nomc_pkce', {userAgent: 'test', ipAddress: '127.0.0.1'});
      webUserJar.capture(new Response(null, {headers: {'set-cookie': `${SESSION_COOKIE_NAME}=${nomcSess.token}`}}));

      const verifier = 'maple_pkce_verifier_sample_0123456789abcdefghijklmnopqrstuvwxyz';
      const challenge = computeS256Challenge(verifier);
      const redirectUri = 'http://127.0.0.1:43210/callback';

      const noMcPkce = await apiFetch(url, webUserJar, '/api/v1/client/auth/pkce/authorize', {
        method: 'POST',
        body: JSON.stringify({
          codeChallenge: challenge,
          codeChallengeMethod: 'S256',
          redirectUri,
          deviceLabel: 'Test Laptop',
        }),
      });
      assert.equal(noMcPkce.status, 403);
      assert.equal(noMcPkce.json.code, 'MINECRAFT_VERIFICATION_REQUIRED');

      // Sign in with Microsoft OAuth (verified MC UUID) -> PKCE authorize succeeds cleanly
      msMode = 'player';
      const msJar = new CookieJar();
      const msStart = await apiFetch(url, msJar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'login'}),
      });
      assert.equal(msStart.status, 200);
      const msState = new URL(msStart.json.authorizationUrl as string).searchParams.get('state')!;
      const msCb = await apiFetch(
        url,
        msJar,
        `/api/auth/microsoft/callback?code=ms_pkce&state=${encodeURIComponent(msState)}`,
      );
      assert.equal(msCb.status, 200);

      // Unsafe redirect URI & non-S256 rejected
      const badMethodRes = await apiFetch(url, msJar, '/api/v1/client/auth/pkce/authorize', {
        method: 'POST',
        body: JSON.stringify({
          codeChallenge: challenge,
          codeChallengeMethod: 'plain',
          redirectUri,
        }),
      });
      assert.equal(badMethodRes.status, 400);

      const badRedirectRes = await apiFetch(url, msJar, '/api/v1/client/auth/pkce/authorize', {
        method: 'POST',
        body: JSON.stringify({
          codeChallenge: challenge,
          codeChallengeMethod: 'S256',
          redirectUri: 'https://evil.example/cb',
        }),
      });
      assert.equal(badRedirectRes.status, 400);

      // Valid PKCE authorize
      const pkceAuthRes = await apiFetch(url, msJar, '/api/v1/client/auth/pkce/authorize', {
        method: 'POST',
        body: JSON.stringify({
          codeChallenge: challenge,
          codeChallengeMethod: 'S256',
          redirectUri,
          deviceLabel: 'Maple Desktop Test',
        }),
      });
      assert.equal(pkceAuthRes.status, 201);
      const authCode = pkceAuthRes.json.code as string;
      assert.ok(authCode.startsWith('mpl_pk_'));
      assert.equal(pkceAuthRes.json.minecraftUuid, playerUuid);

      // Wrong verifier must fail WITHOUT consuming or with failed exchange
      const wrongVerifierRes = await fetch(`${url}/api/v1/client/auth/pkce/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          code: authCode,
          codeVerifier: 'wrong_verifier_0123456789abcdefghijklmnopqrstuvwxyz_invalid',
          redirectUri,
        }),
      });
      assert.equal(wrongVerifierRes.status, 401);

      // Correct PKCE exchange returns launcher session & 3D metadata once granted
      const grantPubRes = await apiFetch(url, adminJar, '/api/v1/staff/entitlements/grant', {
        method: 'POST',
        body: JSON.stringify({
          minecraftUuid: playerUuid,
          entitlementType: 'cosmetic',
          itemKey: pubCosmetic.id,
          reason: 'Contract test grant',
        }),
      });
      assert.equal(grantPubRes.status, 201);

      const grantPrivRes = await apiFetch(url, adminJar, '/api/v1/staff/entitlements/grant', {
        method: 'POST',
        body: JSON.stringify({
          minecraftUuid: playerUuid,
          entitlementType: 'cosmetic',
          itemKey: privCosmetic.id,
          reason: 'Owner access test grant',
        }),
      });
      assert.equal(grantPrivRes.status, 201);

      // Grant also activates owned cosmetic rows? Let's verify /api/v1/client/auth/pkce/exchange & equip!
      const pkceExRes = await fetch(`${url}/api/v1/client/auth/pkce/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          code: authCode,
          codeVerifier: verifier,
          redirectUri,
          deviceLabel: 'Maple Desktop Test',
        }),
      });
      assert.equal(pkceExRes.status, 200);
      const pkceSession = (await pkceExRes.json()) as {
        accessToken: string;
        refreshToken: string;
        snapshot: {
          minecraftUuid: string;
          cosmetics: Array<{cosmeticId: string; modelUrl?: string | null; textureUrl?: string | null}>;
        };
      };
      assert.ok(pkceSession.accessToken.startsWith('mpl_la_'));
      assert.ok(pkceSession.refreshToken.startsWith('mpl_lr_'));
      assert.equal(pkceSession.snapshot.minecraftUuid, playerUuid);

      // Replaying consumed PKCE code fails
      const replayCodeRes = await fetch(`${url}/api/v1/client/auth/pkce/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({code: authCode, codeVerifier: verifier, redirectUri}),
      });
      assert.equal(replayCodeRes.status, 401);

      // Equip published cosmetic, verify Mod Bootstrap + Launcher Snapshot + Public Profile + /auth/me have HTTP textureUrl & 3D metadata
      const equipRes = await fetch(`${url}/api/v1/client/cosmetics/equipped`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${pkceSession.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({cosmeticIds: [pubCosmetic.id, privCosmetic.id]}),
      });
      assert.equal(equipRes.status, 200);
      const equipJson = (await equipRes.json()) as {
        equippedCosmetics: Array<{
          cosmeticId: string;
          modelFormat?: string;
          modelUrl?: string | null;
          textureUrl?: string | null;
          modelSha256?: string | null;
          textureSha256?: string | null;
        }>;
      };
      const eqPub = equipJson.equippedCosmetics.find((c) => c.cosmeticId === pubCosmetic.id);
      assert.ok(eqPub);
      assert.equal(eqPub.modelFormat, 'bbmodel');
      assert.equal(eqPub.modelUrl, pubCosmetic.modelUrl);
      assert.equal(eqPub.textureUrl, pubCosmetic.textureUrl);
      assert.equal(eqPub.modelSha256, pubCosmetic.modelSha256);
      assert.equal(eqPub.textureSha256, pubCosmetic.textureSha256);

      // Unpublished asset returns 200 for owning player (Launcher Bearer + web cookie), and 403 for non-owner!
      const ownerPrivModelRes = await fetch(
        `${url}/api/v1/client/cosmetics/${privCosmetic.id}/model`,
        {headers: {Authorization: `Bearer ${pkceSession.accessToken}`}},
      );
      assert.equal(ownerPrivModelRes.status, 200);
      assert.equal(ownerPrivModelRes.headers.get('cache-control'), 'private, no-store');

      // Other player exchanges Mojang token -> 403 on unpublished asset, and 409 on discord-link-url (unlinked)
      const otherExRes = await fetch(`${url}/api/v1/launcher/auth/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({minecraftAccessToken: otherMcToken}),
      });
      assert.equal(otherExRes.status, 200);
      const otherJson = (await otherExRes.json()) as {accessToken: string};

      const nonOwnerPrivRes = await fetch(
        `${url}/api/v1/client/cosmetics/${privCosmetic.id}/textures/0`,
        {headers: {Authorization: `Bearer ${otherJson.accessToken}`}},
      );
      assert.equal(nonOwnerPrivRes.status, 403);
      assert.equal(((await nonOwnerPrivRes.json()) as {code: string}).code, 'ASSET_OWNERSHIP_REQUIRED');

      const unlinkedDiscordRes = await fetch(`${url}/api/v1/launcher/auth/discord-link-url`, {
        headers: {Authorization: `Bearer ${otherJson.accessToken}`},
      });
      assert.equal(unlinkedDiscordRes.status, 409);
      assert.equal(((await unlinkedDiscordRes.json()) as {code: string}).code, 'MAPLE_ACCOUNT_LINK_REQUIRED');

      // Verify /api/v1/client/identity & /api/v1/client/player return 200 without TDZ crash
      const identityRes = await fetch(`${url}/api/v1/client/identity`, {
        headers: {Authorization: `Bearer ${pkceSession.accessToken}`},
      });
      assert.equal(identityRes.status, 200);
      const identityJson = (await identityRes.json()) as {
        minecraftUuid: string;
        tokenScope: string;
      };
      assert.equal(identityJson.minecraftUuid, playerUuid);
      assert.equal(identityJson.tokenScope, 'launcher');

      const playerRes = await fetch(`${url}/api/v1/client/player`, {
        headers: {Authorization: `Bearer ${pkceSession.accessToken}`},
      });
      assert.equal(playerRes.status, 200);
      const playerJson = (await playerRes.json()) as {
        minecraftUuid: string;
        cosmetics: Array<{cosmeticId: string; modelUrl?: string; textureUrl?: string}>;
      };
      assert.equal(playerJson.minecraftUuid, playerUuid);
      assert.ok(playerJson.cosmetics.some((c) => c.cosmeticId === pubCosmetic.id));

      // Linked Maple Account gets 200 discord-link-url, transactions, PUT/GET settings
      const linkedDiscordRes = await fetch(`${url}/api/v1/launcher/auth/discord-link-url`, {
        headers: {Authorization: `Bearer ${pkceSession.accessToken}`},
      });
      assert.equal(linkedDiscordRes.status, 200);
      const linkedDiscordJson = (await linkedDiscordRes.json()) as {
        linkedMapleAccount: boolean;
        authorizeUrl: string;
      };
      assert.equal(linkedDiscordJson.linkedMapleAccount, true);
      assert.ok(linkedDiscordJson.authorizeUrl.endsWith('/account/connections'));

      const txRes = await fetch(`${url}/api/v1/launcher/transactions`, {
        headers: {Authorization: `Bearer ${pkceSession.accessToken}`},
      });
      assert.equal(txRes.status, 200);

      const putSettingsRes = await fetch(`${url}/api/v1/launcher/settings`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${pkceSession.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({reduceMotion: true, performancePackChoice: 'accepted'}),
      });
      assert.equal(putSettingsRes.status, 200);

      const getSettingsRes = await fetch(`${url}/api/v1/launcher/settings`, {
        headers: {Authorization: `Bearer ${pkceSession.accessToken}`},
      });
      assert.equal(getSettingsRes.status, 200);
      const getSettingsJson = (await getSettingsRes.json()) as {
        settings: {reduceMotion: boolean; performancePackChoice: string};
      };
      assert.equal(getSettingsJson.settings.reduceMotion, true);
      assert.equal(getSettingsJson.settings.performancePackChoice, 'accepted');

      // Verify /api/v1/features public + /api/v1/staff/features* RBAC and store toggle
      const featPublicRes = await fetch(`${url}/api/v1/features`);
      assert.equal(featPublicRes.status, 200);
      const featNonStaffRes = await apiFetch(url, msJar, '/api/v1/staff/features');
      assert.equal(featNonStaffRes.status, 403);
      const featStaffRes = await apiFetch(url, adminJar, '/api/v1/staff/features');
      assert.equal(featStaffRes.status, 200);
      const toggleOffRes = await apiFetch(url, adminJar, '/api/v1/staff/features/beta_cosmetics_showcase', {
        method: 'PATCH',
        body: JSON.stringify({isEnabled: false}),
      });
      assert.equal(toggleOffRes.status, 200);
      const disabledCosRes = await fetch(`${url}/api/v1/store/cosmetics`);
      assert.equal(((await disabledCosRes.json()) as {enabled: boolean}).enabled, false);
      const toggleOnRes = await apiFetch(url, adminJar, '/api/v1/staff/features/beta_cosmetics_showcase', {
        method: 'PATCH',
        body: JSON.stringify({isEnabled: true}),
      });
      assert.equal(toggleOnRes.status, 200);

      // Mint scoped Mod token (mpl_md_*) and verify read-only boundary + mod/bootstrap 3D assets
      const modMintRes = await fetch(`${url}/api/v1/client/auth/mod-token`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${pkceSession.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({deviceLabel: 'Fabric 1.21.4'}),
      });
      assert.equal(modMintRes.status, 200);
      const modToken = ((await modMintRes.json()) as {accessToken: string}).accessToken;
      assert.ok(modToken.startsWith('mpl_md_'));

      // Mod token works on mod/bootstrap & GET /launcher/settings & unpublished owned asset
      const modBootRes = await fetch(`${url}/api/v1/client/mod/bootstrap`, {
        headers: {Authorization: `Bearer ${modToken}`},
      });
      assert.equal(modBootRes.status, 200);
      const modBootJson = (await modBootRes.json()) as {
        equippedCosmetics: Array<{id: string; modelUrl?: string; textureUrl?: string; modelSha256?: string}>;
      };
      const bootPub = modBootJson.equippedCosmetics.find((c) => c.id === pubCosmetic.id);
      assert.ok(bootPub);
      assert.equal(bootPub.modelUrl, pubCosmetic.modelUrl);
      assert.equal(bootPub.textureUrl, pubCosmetic.textureUrl);

      const modPrivAsset = await fetch(`${url}/api/v1/client/cosmetics/${privCosmetic.id}/model`, {
        headers: {Authorization: `Bearer ${modToken}`},
      });
      assert.equal(modPrivAsset.status, 200);

      // Mod token is blocked (403 INSUFFICIENT_SCOPE) on write/sensitive launcher endpoints
      for (const [m, p] of [
        ['PUT', '/api/v1/launcher/settings'],
        ['GET', '/api/v1/launcher/transactions'],
        ['GET', '/api/v1/launcher/auth/discord-link-url'],
        ['PATCH', '/api/v1/client/cosmetics/equipped'],
      ] as const) {
        const scopeRes = await fetch(`${url}${p}`, {
          method: m,
          headers: {
            Authorization: `Bearer ${modToken}`,
            'Content-Type': 'application/json',
          },
          body: m === 'PUT' || m === 'PATCH' ? JSON.stringify({}) : undefined,
        });
        assert.equal(scopeRes.status, 403, `Mod token must receive 403 on ${m} ${p}`);
      }

      // Public profile and /api/v1/auth/me include HTTP textureUrl & 3D metadata
      const profileRes = await fetch(`${url}/api/v1/client/players/PkceHero/profile`);
      assert.equal(profileRes.status, 200);
      const profileJson = (await profileRes.json()) as {
        equippedCosmetics: Array<{id: string; textureUrl: string | null; modelUrl?: string}>;
      };
      const profPub = profileJson.equippedCosmetics.find((c) => c.id === pubCosmetic.id);
      assert.ok(profPub);
      assert.equal(profPub.textureUrl, pubCosmetic.textureUrl);
      assert.equal(profPub.modelUrl, pubCosmetic.modelUrl);

      const meRes = await apiFetch(url, msJar, '/api/v1/auth/me');
      assert.equal(meRes.status, 200);
      const meCosmetics = (meRes.json.account as {
        ownedCosmetics: Array<{cosmeticId: string; textureUrl: string | null; modelUrl?: string}>;
      }).ownedCosmetics;
      const mePub = meCosmetics.find((c) => c.cosmeticId === pubCosmetic.id);
      assert.ok(mePub);
      assert.equal(mePub.textureUrl, pubCosmetic.textureUrl);
      assert.equal(mePub.modelUrl, pubCosmetic.modelUrl);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('4. OpenAPI 3.1 live spec documents every Client, Launcher, Store, Features & Entitlements route with matching methods', async () => {
    const cfg = buildPlatformTestConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);
    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});

    try {
      const spec = getOpenApiSpec('https://mapleclient.net') as {
        openapi: string;
        paths: Record<string, Record<string, unknown>>;
      };
      assert.equal(spec.openapi, '3.1.0');

      // Extract registered Express routes from app._router / app.router
      const router = (app as unknown as {
        _router?: {stack?: Array<{route?: {path: string | string[]; methods: Record<string, boolean>}}>};
        router?: {stack?: Array<{route?: {path: string | string[]; methods: Record<string, boolean>}}>};
      });
      const stack = router._router?.stack ?? router.router?.stack ?? [];
      const registeredRoutes: Array<{method: string; path: string}> = [];

      const relevantPrefixes = [
        '/api/v1/openapi.json',
        '/api/v1/client/',
        '/api/v1/launcher/',
        '/api/v1/mod/',
        '/api/v1/players/',
        '/api/v1/features',
        '/api/v1/store/',
        '/api/v1/webhooks/tebex',
        '/api/v1/staff/features',
        '/api/v1/staff/entitlements',
        '/api/v1/staff/badges',
        '/api/v1/staff/cosmetic-bundles',
        '/api/v1/staff/cosmetics',
        '/api/v1/staff/launcher-announcements',
      ];

      for (const layer of stack) {
        if (!layer.route) continue;
        const routePaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
        for (const rawPath of routePaths) {
          if (!relevantPrefixes.some((pfx) => rawPath.startsWith(pfx))) continue;
          const openApiPath = rawPath.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
          for (const [m, enabled] of Object.entries(layer.route.methods)) {
            if (!enabled) continue;
            registeredRoutes.push({method: m.toLowerCase(), path: openApiPath});
          }
        }
      }

      assert.ok(registeredRoutes.length >= 45, `Expected >=45 relevant Express routes, found ${registeredRoutes.length}`);

      const missingFromOpenApi: string[] = [];
      for (const r of registeredRoutes) {
        const pathItem = spec.paths[r.path];
        if (!pathItem || !pathItem[r.method]) {
          missingFromOpenApi.push(`${r.method.toUpperCase()} ${r.path}`);
        }
      }
      assert.deepEqual(
        missingFromOpenApi,
        [],
        `Missing routes from OpenAPI specification: ${missingFromOpenApi.join(', ')}`,
      );

      // Verify static docs/openapi.json matches live getOpenApiSpec() and StoreCosmetic.category matches VALID_COSMETIC_CATEGORIES
      const staticSpecPath = path.resolve(process.cwd(), 'docs/openapi.json');
      const staticSpecRaw = fs.readFileSync(staticSpecPath, 'utf8');
      const staticSpec = JSON.parse(staticSpecRaw) as typeof spec & {
        components: {
          schemas: {
            StoreCosmetic: {properties: {category: {enum: string[]}}};
          };
        };
      };
      assert.deepEqual(staticSpec, spec);
      assert.deepEqual(
        [...staticSpec.components.schemas.StoreCosmetic.properties.category.enum].sort(),
        Array.from(VALID_COSMETIC_CATEGORIES).sort(),
      );

      // Explicitly verify key blocker endpoints requested in the audit
      for (const [m, p] of [
        ['get', '/api/v1/client/launcher/config'],
        ['get', '/api/v1/client/cosmetics'],
        ['get', '/api/v1/client/cosmetics/{id}/model'],
        ['get', '/api/v1/client/cosmetics/{id}/textures/{textureIndex}'],
        ['get', '/api/v1/client/badges'],
        ['post', '/api/v1/client/auth/pkce/authorize'],
        ['post', '/api/v1/client/auth/pkce/exchange'],
        ['get', '/api/v1/launcher/auth/discord-link-url'],
        ['get', '/api/v1/launcher/transactions'],
        ['get', '/api/v1/launcher/settings'],
        ['put', '/api/v1/launcher/settings'],
        ['get', '/api/v1/staff/features'],
        ['post', '/api/v1/staff/features'],
        ['patch', '/api/v1/staff/features/bulk'],
        ['patch', '/api/v1/staff/features/{key}'],
        ['delete', '/api/v1/staff/features/{key}'],
        ['get', '/api/v1/client/openapi.json'],
      ] as const) {
        assert.ok(spec.paths[p]?.[m], `Expected ${m.toUpperCase()} ${p} in OpenAPI spec`);
      }

      // Live HTTP /api/v1/openapi.json & /api/v1/client/openapi.json with ETag/304
      const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      try {
        const res1 = await fetch(`${url}/api/v1/openapi.json`);
        assert.equal(res1.status, 200);
        const etag = res1.headers.get('etag');
        assert.ok(etag);
        const res2 = await fetch(`${url}/api/v1/client/openapi.json`, {
          headers: {'If-None-Match': etag},
        });
        assert.equal(res2.status, 304);
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    } finally {
      await db.close();
    }
  });
});
