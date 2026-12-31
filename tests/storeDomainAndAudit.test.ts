import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import type {Request, Response} from 'express';
import {createMapleApiApp} from '../server/app.ts';
import {loadServerConfig, type ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  ensureMinecraftEntitlementRow,
  upsertUserAndSessionForTest,
} from '../server/services/accountRepo.ts';
import {createTebexCheckoutSession} from '../server/services/tebexService.ts';
import {
  clearAuthCookie,
  isOriginAllowed,
  OAUTH_BIND_COOKIE_NAME,
  resolveTrustedBaseUrl,
  SESSION_COOKIE_NAME,
  setAuthCookie,
} from '../server/utils/cookies.ts';
import {injectLinkPreviewIntoHtml} from '../server/utils/linkPreview.ts';
import {buildCanonicalCapeBbmodel} from '../shared/cape.ts';
import {
  classifyStoreDomainPagePath,
  isAllowedMapleHostname,
  isBlockedStoreApiPath,
  isStoreHostname,
  normalizeSafeSlug,
  normalizeStoreCategorySlug,
  resolveOldStoreRedirectUrl,
  storeCategoryToUrlSlug,
} from '../shared/storeSurface.ts';
import {buildStorePath, normalizeSafeReturnTo, parseLocation} from '../src/lib/router.ts';
import {resolveLinkPreviewForPath} from '../src/config/linkPreview.ts';

function makeStoreTestConfig(
  sqlitePath: string,
  overrides: Partial<ServerConfig> = {},
): ServerConfig {
  const base = loadServerConfig();
  return {
    ...base,
    port: 0,
    nodeEnv: 'test',
    isProduction: true,
    isVercel: false,
    vercelEnv: null,
    databaseRequired: false,
    appUrl: 'https://mapleclient.net',
    storeUrl: 'https://store.mapleclient.net',
    storeHosts: ['store.mapleclient.net'],
    allowedOriginHosts: ['mapleclient.net', 'www.mapleclient.net', 'store.mapleclient.net'],
    sessionSecret: 'store-domain-audit-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath,
    tebex: {
      publicToken: 'pub_store_test',
      privateKey: 'priv_store_test',
      webhookSecret: 'whsec_store_test_0123456789abcdef',
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: true,
      packageMappings: {
        'bundle-1200': '710001',
      },
      configured: true,
      webhookConfigured: true,
    },
    ...overrides,
  };
}

function makeTempDbPath(): {dir: string; sqlitePath: string} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-store-domain-'));
  return {dir, sqlitePath: path.join(dir, 'test.sqlite')};
}

function makeMockReq(headers: Record<string, string>, opts: {secure?: boolean; path?: string} = {}): Request {
  return {
    headers,
    secure: opts.secure ?? true,
    path: opts.path ?? '/',
    protocol: opts.secure === false ? 'http' : 'https',
    get(name: string) {
      return headers[name.toLowerCase()];
    },
  } as unknown as Request;
}

function makeMockRes(): {res: Response; getCookies: () => string[]} {
  const headerMap = new Map<string, string | string[]>();
  const res = {
    getHeader(name: string) {
      return headerMap.get(name.toLowerCase());
    },
    setHeader(name: string, value: string | string[]) {
      headerMap.set(name.toLowerCase(), value);
    },
  } as unknown as Response;
  return {
    res,
    getCookies() {
      const val = headerMap.get('set-cookie');
      if (!val) return [];
      return Array.isArray(val) ? val : [val];
    },
  };
}

test('storeSurface helpers enforce strict Store host, origin allowlist, and blocked API rules', () => {
  assert.equal(isStoreHostname('store.mapleclient.net'), true);
  assert.equal(isStoreHostname('STORE.MAPLECLIENT.NET:443'), true);
  assert.equal(isStoreHostname('mapleclient.net'), false);
  assert.equal(isStoreHostname('evil.mapleclient.net'), false);
  assert.equal(isStoreHostname('store.localhost', {includeLocalDev: true}), true);
  assert.equal(isStoreHostname('store.localhost', {includeLocalDev: false}), false);

  assert.equal(isAllowedMapleHostname('mapleclient.net', {isProduction: true}), true);
  assert.equal(isAllowedMapleHostname('www.mapleclient.net', {isProduction: true}), true);
  assert.equal(isAllowedMapleHostname('store.mapleclient.net', {isProduction: true}), true);
  assert.equal(isAllowedMapleHostname('evil.mapleclient.net', {isProduction: true}), false);
  assert.equal(isAllowedMapleHostname('preview.vercel.app', {isProduction: true}), false);
  assert.equal(isAllowedMapleHostname('localhost', {isProduction: true}), false);
  assert.equal(isAllowedMapleHostname('localhost', {isProduction: false}), true);

  assert.equal(isBlockedStoreApiPath('/api/v1/staff/cosmetics'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/support/admin/overview'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/support/agent/tickets'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/discord/bot/punishments'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/feedback/uninstall'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/client/config'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/launcher/manifest'), true);
  assert.equal(isBlockedStoreApiPath('/api/webhooks/tebex'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/store/catalog'), false);
  assert.equal(isBlockedStoreApiPath('/api/v1/store/cosmetics/aurora-cape'), false);
  assert.equal(isBlockedStoreApiPath('/api/health'), false);

  assert.equal(classifyStoreDomainPagePath('/'), 'allow');
  assert.equal(classifyStoreDomainPagePath('/category/capes'), 'allow');
  assert.equal(classifyStoreDomainPagePath('/item/aurora-cape'), 'allow');
  assert.equal(classifyStoreDomainPagePath('/checkout/return'), 'allow');
  assert.equal(classifyStoreDomainPagePath('/staff'), 'not_found');
  assert.equal(classifyStoreDomainPagePath('/admin/settings'), 'not_found');
  assert.equal(classifyStoreDomainPagePath('/support/agent'), 'not_found');
  assert.equal(classifyStoreDomainPagePath('/support/admin'), 'not_found');
  assert.equal(classifyStoreDomainPagePath('/shards'), 'allow');
  assert.equal(classifyStoreDomainPagePath('/canopy'), 'redirect_main');
  assert.equal(classifyStoreDomainPagePath('/support'), 'redirect_main');
  assert.equal(classifyStoreDomainPagePath('/feedback'), 'redirect_main');
  assert.equal(classifyStoreDomainPagePath('/auth/login'), 'redirect_main');

  assert.equal(normalizeStoreCategorySlug('capes'), 'cloaks');
  assert.equal(normalizeStoreCategorySlug('back-items'), 'back_items');
  assert.equal(normalizeStoreCategorySlug('unknown'), 'all');
  assert.equal(storeCategoryToUrlSlug('cloaks'), 'capes');
  assert.equal(storeCategoryToUrlSlug('back_items'), 'back-items');
  assert.equal(normalizeSafeSlug('aurora-cape_v2'), 'aurora-cape_v2');
  assert.equal(normalizeSafeSlug('../admin'), null);
});

test('cookies and origin checks keep maple_oauth_bind host-only and reject untrusted subdomains', () => {
  const {dir, sqlitePath} = makeTempDbPath();
  try {
    const config = makeStoreTestConfig(sqlitePath);
    const storeReq = makeMockReq({host: 'store.mapleclient.net', 'x-forwarded-proto': 'https'});
    const mainReq = makeMockReq({host: 'mapleclient.net', 'x-forwarded-proto': 'https'});
    const evilReq = makeMockReq({host: 'evil.mapleclient.net', 'x-forwarded-proto': 'https'});

    assert.equal(isOriginAllowed('https://store.mapleclient.net', mainReq, config), true);
    assert.equal(isOriginAllowed('https://mapleclient.net', storeReq, config), true);
    assert.equal(isOriginAllowed('http://store.mapleclient.net', mainReq, config), false);
    assert.equal(isOriginAllowed('https://evil.mapleclient.net', mainReq, config), false);
    assert.equal(isOriginAllowed('https://attacker.example', storeReq, config), false);

    assert.equal(resolveTrustedBaseUrl(storeReq, config), 'https://store.mapleclient.net');
    assert.equal(resolveTrustedBaseUrl(evilReq, config), 'https://mapleclient.net');

    const oauthBindRes = makeMockRes();
    setAuthCookie(storeReq, oauthBindRes.res, config, OAUTH_BIND_COOKIE_NAME, 'bind123', 300);
    const oauthCookies = oauthBindRes.getCookies();
    assert.equal(oauthCookies.length, 1);
    assert.doesNotMatch(oauthCookies[0], /Domain=/i);
    assert.match(oauthCookies[0], /HttpOnly/i);
    assert.match(oauthCookies[0], /SameSite=Lax/i);
    assert.match(oauthCookies[0], /Secure/i);

    const sessionStoreRes = makeMockRes();
    setAuthCookie(storeReq, sessionStoreRes.res, config, SESSION_COOKIE_NAME, 'sess123', 3600);
    assert.ok(
      sessionStoreRes.getCookies().some((c) => c.includes('Domain=mapleclient.net') && c.includes('sess123')),
    );

    const sessionEvilRes = makeMockRes();
    setAuthCookie(evilReq, sessionEvilRes.res, config, SESSION_COOKIE_NAME, 'sess456', 3600);
    assert.equal(
      sessionEvilRes.getCookies().some((c) => /Domain=/i.test(c)),
      false,
    );

    const clearBindRes = makeMockRes();
    clearAuthCookie(storeReq, clearBindRes.res, config, OAUTH_BIND_COOKIE_NAME);
    assert.equal(clearBindRes.getCookies().some((c) => /Domain=/i.test(c)), false);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('Store domain API isolates Staff/Admin/Bot/Webhook routes, serves item details, and applies strict CORS', async () => {
  const {dir, sqlitePath} = makeTempDbPath();
  const config = makeStoreTestConfig(sqlitePath);
  const {app, db} = await createMapleApiApp({config});

  const nowIso = new Date().toISOString();
  const sampleCapePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAQklEQVR42u3PMQ0AAAzDsJU/aR1H0gU4yQkkCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJf3wBqX0BQQf8p2oAAAAASUVORK5CYII=';
  const sampleBbmodel = JSON.stringify(
    buildCanonicalCapeBbmodel({name: 'Aurora Cape', pngDataUri: sampleCapePng}),
  );
  await db.execute(
    `UPDATE platform_feature_flags SET is_enabled = 1, updated_at = $1 WHERE key = 'beta_cosmetics_showcase'`,
    [nowIso],
  );
  await db.execute(
    `INSERT INTO store_cosmetic_catalog (
       id, slug, name, category, description, price_shards, price_usd_cents,
       bbmodel_json, bbmodel_filename, cube_count, texture_count, compatibility,
       tebex_package_id, is_published, is_archived, sort_order, storage_backend, is_animated, created_at, updated_at
     ) VALUES
       ('cos_pub_aurora', 'aurora-cape', 'Aurora Cape', 'cloaks', 'Shimmering cape', 350, 500, $2, 'aurora.bbmodel', 1, 1, '1.21.4+', '720001', 1, 0, 10, 'database', 0, $1, $1),
       ('cos_hidden_draft', 'secret-draft', 'Secret Draft', 'hats', 'Hidden', 100, 200, $2, 'draft.bbmodel', 1, 1, '1.21.4+', NULL, 0, 0, 20, 'database', 0, $1, $1),
       ('cos_archived_item', 'archived-wings', 'Archived Wings', 'wings', 'Archived', 200, 300, $2, 'archived.bbmodel', 1, 1, '1.21.4+', NULL, 1, 1, 30, 'database', 0, $1, $1)`,
    [nowIso, sampleBbmodel],
  );

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1) Blocked API routes return 404 on store.mapleclient.net
    for (const blockedPath of [
      '/api/v1/staff/cosmetics',
      '/api/v1/support/admin/overview',
      '/api/v1/discord/bot/punishments',
      '/api/webhooks/tebex',
    ]) {
      const res = await fetch(`${baseUrl}${blockedPath}`, {
        method: blockedPath.includes('webhooks') ? 'POST' : 'GET',
        headers: {
          'x-forwarded-host': 'store.mapleclient.net',
          'x-forwarded-proto': 'https',
        },
      });
      assert.equal(res.status, 404, `Expected 404 on Store host for ${blockedPath}`);
    }

    // 2) Same staff route on mapleclient.net is NOT blocked by Store isolation (returns 401/403 instead of 404)
    const mainStaffRes = await fetch(`${baseUrl}/api/v1/staff/cosmetics`, {
      headers: {
        'x-forwarded-host': 'mapleclient.net',
        'x-forwarded-proto': 'https',
      },
    });
    assert.notEqual(mainStaffRes.status, 404);

    // 3) Health endpoint reports storeSurfaceConfigured
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: {
        'x-forwarded-host': 'store.mapleclient.net',
        'x-forwarded-proto': 'https',
      },
    });
    assert.equal(healthRes.status, 200);
    const healthBody = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(healthBody.storeSurfaceConfigured, true);

    // 4) Single-item detail endpoint returns published item by slug & id, 404 for unpublished/missing
    const bySlugRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/aurora-cape`, {
      headers: {
        'x-forwarded-host': 'store.mapleclient.net',
        'x-forwarded-proto': 'https',
        origin: 'https://store.mapleclient.net',
      },
    });
    assert.equal(bySlugRes.status, 200);
    assert.equal(bySlugRes.headers.get('access-control-allow-origin'), 'https://store.mapleclient.net');
    assert.equal(bySlugRes.headers.get('access-control-allow-credentials'), 'true');
    assert.match(bySlugRes.headers.get('vary') ?? '', /origin/i);
    assert.match(bySlugRes.headers.get('cache-control') ?? '', /max-age=60/i);
    const bySlugJson = (await bySlugRes.json()) as {
      cosmetic: {id: string; slug: string; bbmodel?: unknown};
    };
    assert.equal(bySlugJson.cosmetic.id, 'cos_pub_aurora');
    assert.equal(bySlugJson.cosmetic.slug, 'aurora-cape');
    assert.equal(
      bySlugJson.cosmetic.bbmodel,
      undefined,
      'default summary detail response should omit bbmodel',
    );

    const bySlugWithModelRes = await fetch(
      `${baseUrl}/api/v1/store/cosmetics/aurora-cape?includeModel=true`,
      {
        headers: {
          'x-forwarded-host': 'store.mapleclient.net',
          'x-forwarded-proto': 'https',
          origin: 'https://store.mapleclient.net',
        },
      },
    );
    assert.equal(bySlugWithModelRes.status, 200);
    const bySlugWithModelJson = (await bySlugWithModelRes.json()) as {
      cosmetic: {id: string; bbmodel?: {elements?: unknown[]}};
    };
    assert.equal(bySlugWithModelJson.cosmetic.id, 'cos_pub_aurora');
    assert.ok(
      Array.isArray(bySlugWithModelJson.cosmetic.bbmodel?.elements),
      'includeModel=true should return bbmodel for published items',
    );

    const byIdRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/cos_pub_aurora`);
    assert.equal(byIdRes.status, 200);

    const draftRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/secret-draft`);
    assert.equal(draftRes.status, 404);

    const draftModelRes = await fetch(
      `${baseUrl}/api/v1/store/cosmetics/secret-draft?includeModel=true`,
    );
    assert.equal(draftModelRes.status, 404);

    const archivedModelRes = await fetch(
      `${baseUrl}/api/v1/store/cosmetics/archived-wings?includeModel=true`,
    );
    assert.equal(archivedModelRes.status, 404);

    const missingRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/does-not-exist`);
    assert.equal(missingRes.status, 404);

    // 4b) Public Store asset proxy serves published DB/R2 cosmetics on store.mapleclient.net with CORS
    // while strictly returning 404 for drafts, archived items, and leaving /api/v1/client/* blocked.
    const storeSpriteRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/aurora-cape/assets/sprite`, {
      headers: {
        'x-forwarded-host': 'store.mapleclient.net',
        'x-forwarded-proto': 'https',
        origin: 'https://store.mapleclient.net',
      },
    });
    assert.equal(storeSpriteRes.status, 200);
    assert.equal(storeSpriteRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(storeSpriteRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(storeSpriteRes.headers.get('content-type') ?? '', /^image\/png/i);
    assert.equal(storeSpriteRes.headers.get('x-maple-storage-backend'), 'database');
    const spriteBytes = Buffer.from(await storeSpriteRes.arrayBuffer());
    assert.equal(
      spriteBytes.subarray(0, 8).toString('hex'),
      '89504e470d0a1a0a',
      'Store sprite proxy must return valid PNG bytes',
    );

    const storeTexRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/cos_pub_aurora/assets/textures/0`, {
      headers: {'x-forwarded-host': 'store.mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    assert.equal(storeTexRes.status, 200);
    assert.equal(storeTexRes.headers.get('access-control-allow-origin'), '*');

    const storeModelRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/aurora-cape/assets/model`, {
      headers: {'x-forwarded-host': 'store.mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    assert.equal(storeModelRes.status, 404);
    const storeModelError = (await storeModelRes.json()) as {code?: string};
    assert.equal(storeModelError.code, 'CAPE_MODEL_NOT_EXPOSED');

    const draftSpriteRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/secret-draft/assets/sprite`, {
      headers: {'x-forwarded-host': 'store.mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    assert.equal(draftSpriteRes.status, 404);

    const archivedSpriteRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/archived-wings/assets/sprite`, {
      headers: {'x-forwarded-host': 'store.mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    assert.equal(archivedSpriteRes.status, 404);

    const blockedClientAssetRes = await fetch(`${baseUrl}/api/v1/client/cosmetics/cos_pub_aurora/sprite`, {
      headers: {'x-forwarded-host': 'store.mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    assert.equal(blockedClientAssetRes.status, 404);

    // 5) CORS rejects untrusted Origin on preflight and omits Allow-Origin on GET
    const evilPreflight = await fetch(`${baseUrl}/api/v1/store/cosmetics/aurora-cape`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://evil.mapleclient.net',
        'access-control-request-method': 'GET',
      },
    });
    assert.equal(evilPreflight.status, 403);
    assert.equal(evilPreflight.headers.get('access-control-allow-origin'), null);

    const evilGet = await fetch(`${baseUrl}/api/v1/store/cosmetics/aurora-cape`, {
      headers: {origin: 'https://evil.mapleclient.net'},
    });
    assert.equal(evilGet.headers.get('access-control-allow-origin'), null);

    const goodPreflight = await fetch(`${baseUrl}/api/v1/store/cosmetics/aurora-cape`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://store.mapleclient.net',
        'access-control-request-method': 'GET',
      },
    });
    assert.equal(goodPreflight.status, 204);
    assert.equal(goodPreflight.headers.get('access-control-allow-origin'), 'https://store.mapleclient.net');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('Tebex checkout returns Shards checkouts to /shards and cosmetics to originating Store surface', async () => {
  const {dir, sqlitePath} = makeTempDbPath();
  const config = makeStoreTestConfig(sqlitePath);
  const db = createDatabase(config);
  await runMigrations(db);

  try {
    const nowIso = new Date().toISOString();
    const mcUuid = '1234567890ab4cde8f01234567890abc';
    const userId = 'usr_store_checkout_test';

    await db.execute(
      `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, shards_balance, pending_shards_balance, created_at, updated_at)
       VALUES ($1, 'Buyer', 'buyer', 'buyer@mapleclient.net', 'buyer@mapleclient.net', 1, 0, 0, $2, $2)`,
      [userId, nowIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (
         id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at
       ) VALUES ('lmc_buyer', $1, 'ms_sub_buyer', $2, 'BuyerMC', 'https://textures.minecraft.net/texture/default', 'classic', 1, $3, $3)`,
      [userId, mcUuid, nowIso],
    );
    await ensureMinecraftEntitlementRow(db, {minecraftUuid: mcUuid, username: 'BuyerMC'});
    await db.execute(
      `INSERT INTO store_cosmetic_catalog (
         id, slug, name, category, description, price_shards, price_usd_cents,
         bbmodel_json, bbmodel_filename, cube_count, texture_count, compatibility,
         tebex_package_id, is_published, sort_order, created_at, updated_at
       ) VALUES ('cos_chk_1', 'starlight-cape', 'Starlight Cape', 'cloaks', '', 300, 499, '{}', 'star.bbmodel', 1, 1, '1.21.4+', '730001', 1, 1, $1, $1)`,
      [nowIso],
    );

    const capturedPayloads: Array<Record<string, unknown>> = [];
    let basketSeq = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/baskets') && init?.method === 'POST') {
        basketSeq += 1;
        capturedPayloads.push(JSON.parse(String(init.body)));
        return new Response(
          JSON.stringify({
            data: {
              ident: `basket_test_${basketSeq}`,
              links: {checkout: `https://checkout.tebex.io/basket_test_${basketSeq}`},
            },
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      if (url.includes('/packages')) {
        return new Response(JSON.stringify({data: {}}), {
          status: 200,
          headers: {'content-type': 'application/json'},
        });
      }
      throw new Error(`Unexpected Tebex mock fetch URL: ${url}`);
    };

    const shardsCheckout = await createTebexCheckoutSession(db, config, {
      userId,
      productId: 'bundle-1200',
      returnBaseUrl: 'https://store.mapleclient.net',
      returnSurface: 'store_domain',
      fetchImpl: mockFetch,
    });
    assert.equal(shardsCheckout.ok, true);
    assert.match(String(capturedPayloads[0].complete_url), /^https:\/\/store\.mapleclient\.net\/shards\?checkout=returned&session=/);
    assert.match(String(capturedPayloads[0].cancel_url), /^https:\/\/store\.mapleclient\.net\/shards\?checkout=cancelled&session=/);

    const storeCosmeticCheckout = await createTebexCheckoutSession(db, config, {
      userId,
      productId: 'cos_chk_1',
      returnBaseUrl: 'https://store.mapleclient.net',
      returnSurface: 'store_domain',
      fetchImpl: mockFetch,
    });
    assert.equal(storeCosmeticCheckout.ok, true);
    assert.match(
      String(capturedPayloads[1].complete_url),
      /^https:\/\/store\.mapleclient\.net\/checkout\/return\?session=/,
    );
    assert.match(
      String(capturedPayloads[1].cancel_url),
      /^https:\/\/store\.mapleclient\.net\/checkout\/cancelled\?session=/,
    );

    const mainCosmeticCheckout = await createTebexCheckoutSession(db, config, {
      userId,
      productId: 'cos_chk_1',
      returnBaseUrl: 'https://mapleclient.net',
      returnSurface: 'main_site',
      fetchImpl: mockFetch,
    });
    assert.equal(mainCosmeticCheckout.ok, true);
    assert.match(
      String(capturedPayloads[2].complete_url),
      /^https:\/\/mapleclient\.net\/store\?checkout=returned&session=/,
    );
    assert.match(
      String(capturedPayloads[2].cancel_url),
      /^https:\/\/mapleclient\.net\/store\?checkout=cancelled&session=/,
    );
  } finally {
    await db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('router and link preview handle dedicated Store routes, safe returnTo, and noindex blocked pages', () => {
  const catRoute = parseLocation('/category/capes', '', {isStoreSurface: true});
  assert.equal(catRoute.page, 'store');
  assert.equal(catRoute.storeCategory, 'cloaks');

  const itemRoute = parseLocation('/item/aurora-cape', '', {isStoreSurface: true});
  assert.equal(itemRoute.page, 'store');
  assert.equal(itemRoute.storeItemSlug, 'aurora-cape');

  const checkoutReturn = parseLocation('/checkout/return', '', {
    isStoreSurface: true,
  });
  assert.equal(checkoutReturn.page, 'store');
  assert.equal(checkoutReturn.storeCheckoutState, 'returned');

  const staffBlocked = parseLocation('/staff', '', {isStoreSurface: true});
  assert.equal(staffBlocked.storeBlocked, 'not_found');

  const shardsStoreRoute = parseLocation('/shards', '', {isStoreSurface: true});
  assert.equal(shardsStoreRoute.page, 'shards');
  assert.equal(shardsStoreRoute.storeBlocked, undefined);

  assert.equal(buildStorePath('cloaks', null, true), '/category/capes');
  assert.equal(buildStorePath('all', 'aurora-cape', true), '/item/aurora-cape');
  assert.equal(buildStorePath('cloaks', null, false), '/store/category/capes');
  assert.equal(buildStorePath('all', 'aurora-cape', false), '/store/item/aurora-cape');

  assert.equal(
    normalizeSafeReturnTo('https://store.mapleclient.net/item/aurora-cape'),
    'https://store.mapleclient.net/item/aurora-cape',
  );
  assert.equal(
    normalizeSafeReturnTo('https://store.mapleclient.net/shards'),
    'https://store.mapleclient.net/shards',
  );
  assert.equal(normalizeSafeReturnTo('https://evil.mapleclient.net/item/aurora-cape'), null);
  assert.equal(normalizeSafeReturnTo('https://evil.example/store'), null);
  assert.equal(normalizeSafeReturnTo('/category/capes'), '/category/capes');
  assert.equal(normalizeSafeReturnTo('/item/aurora-cape'), '/item/aurora-cape');

  const storePreview = resolveLinkPreviewForPath('/category/capes', {isStoreSurface: true});
  assert.match(storePreview.title, /Maple Store/i);
  assert.equal(storePreview.canonicalPath, '/category/capes');

  const shardsStorePreview = resolveLinkPreviewForPath('/shards', {isStoreSurface: true});
  assert.equal(shardsStorePreview.routeKey, 'shards');
  assert.equal(shardsStorePreview.canonicalPath, '/shards');
  assert.match(shardsStorePreview.title, /Maple Store/i);

  const blockedPreview = resolveLinkPreviewForPath('/staff', {isStoreSurface: true});
  assert.equal(blockedPreview.robots, 'noindex, nofollow');

  const checkoutPreview = resolveLinkPreviewForPath('/checkout/return', {isStoreSurface: true});
  assert.equal(checkoutPreview.robots, 'noindex, nofollow');

  const sampleHtml = '<html><head><title>Default</title></head><body></body></html>';
  const rendered = injectLinkPreviewIntoHtml(
    sampleHtml,
    makeMockReq(
      {'x-forwarded-host': 'store.mapleclient.net', 'x-forwarded-proto': 'https'},
      {path: '/item/aurora-cape'},
    ),
    'https://mapleclient.net',
  );
  assert.match(rendered, /property="og:site_name" content="Maple Store"/);
  assert.match(rendered, /rel="canonical" href="https:\/\/store\.mapleclient\.net\/item\/aurora-cape"/);
});

test('old main-site /store routes permanently redirect to store.mapleclient.net without loops', () => {
  assert.equal(resolveOldStoreRedirectUrl('/store'), 'https://store.mapleclient.net/');
  assert.equal(resolveOldStoreRedirectUrl('/store/'), 'https://store.mapleclient.net/');
  assert.equal(resolveOldStoreRedirectUrl('/shop'), 'https://store.mapleclient.net/');
  assert.equal(
    resolveOldStoreRedirectUrl('/store', '?utm_source=discord'),
    'https://store.mapleclient.net/?utm_source=discord',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store/category/capes', '?sort=price'),
    'https://store.mapleclient.net/category/capes?sort=price',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store/item/aurora-cape', '?ref=home'),
    'https://store.mapleclient.net/item/aurora-cape?ref=home',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store/items/aurora-cape'),
    'https://store.mapleclient.net/item/aurora-cape',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store/product/aurora-cape'),
    'https://store.mapleclient.net/item/aurora-cape',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store/capes'),
    'https://store.mapleclient.net/category/capes',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store/capes/aurora-cape'),
    'https://store.mapleclient.net/item/aurora-cape',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store/shards'),
    'https://store.mapleclient.net/shards',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store', '?checkout=returned&session=chk_123'),
    'https://store.mapleclient.net/checkout/return?session=chk_123',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store', '?checkout=cancelled&session=chk_456'),
    'https://store.mapleclient.net/checkout/cancelled?session=chk_456',
  );
  assert.equal(resolveOldStoreRedirectUrl('/account'), null);
  assert.equal(resolveOldStoreRedirectUrl('/shards'), null);
  assert.equal(resolveOldStoreRedirectUrl('/support'), null);
  assert.equal(resolveOldStoreRedirectUrl('/staff'), null);

  const vercelRaw = fs.readFileSync(path.resolve('vercel.json'), 'utf8');
  const vercelCfg = JSON.parse(vercelRaw) as {
    redirects?: Array<{
      source: string;
      destination: string;
      permanent?: boolean;
      has?: Array<{type: string; value?: string}>;
    }>;
  };
  assert.ok(Array.isArray(vercelCfg.redirects) && vercelCfg.redirects.length > 0);
  for (const rule of vercelCfg.redirects) {
    assert.equal(rule.permanent, true, `Redirect rule for ${rule.source} must be permanent`);
    const expectedOrigin =
      rule.source.startsWith('/panel') ||
      rule.source.startsWith('/staff') ||
      rule.source.startsWith('/admin')
        ? 'https://panel.mapleclient.net/'
        : rule.source.startsWith('/support')
          ? 'https://support.mapleclient.net/'
          : 'https://store.mapleclient.net/';
    assert.ok(
      rule.destination.startsWith(expectedOrigin),
      `Redirect destination must target ${expectedOrigin}: ${rule.destination}`,
    );
    const hostCond = rule.has?.find((h) => h.type === 'host');
    assert.ok(hostCond && hostCond.value, `Redirect rule for ${rule.source} must be host-scoped`);
    const re = new RegExp(`^${hostCond.value}$`);
    assert.equal(re.test('mapleclient.net'), true);
    assert.equal(re.test('www.mapleclient.net'), true);
    for (const subdomain of [
      'store.mapleclient.net',
      'panel.mapleclient.net',
      'support.mapleclient.net',
    ]) {
      assert.equal(
        re.test(subdomain),
        false,
        `Redirect rule for ${rule.source} must never match ${subdomain}`,
      );
    }
  }
});

test('GET /api/v1/store/catalog exposes real backend Shards packages and checkout availability', async () => {
  const {dir, sqlitePath} = makeTempDbPath();
  const config = makeStoreTestConfig(sqlitePath);
  const {app, db} = await createMapleApiApp({config});
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const {port} = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/store/catalog`, {
      headers: {
        'x-forwarded-host': 'store.mapleclient.net',
        'x-forwarded-proto': 'https',
        origin: 'https://store.mapleclient.net',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://store.mapleclient.net');
    const body = (await res.json()) as {
      tebexCheckoutConfigured: boolean;
      products: Array<{
        id: string;
        productType: string;
        priceCents: number;
        shardsAmount: number;
        checkoutEnabled: boolean;
      }>;
    };
    assert.equal(body.tebexCheckoutConfigured, true);
    const shards = body.products.filter((p) => p.productType === 'shards_bundle');
    assert.equal(shards.length, 4);
    const b1200 = shards.find((p) => p.id === 'bundle-1200');
    const b3000 = shards.find((p) => p.id === 'bundle-3000');
    assert.ok(b1200 && b1200.shardsAmount === 1200 && b1200.priceCents === 700 && b1200.checkoutEnabled === true);
    assert.ok(b3000 && b3000.shardsAmount === 3000 && b3000.priceCents === 1750 && b3000.checkoutEnabled === false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
