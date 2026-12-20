import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import {loadServerConfig, type ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {
  buildCosmeticModelKey,
  buildCosmeticTextureKey,
  assertSafeR2Key,
  createR2StorageClient,
  R2_IMMUTABLE_CACHE_CONTROL,
  signR2Request,
} from '../server/services/r2Storage.ts';
import {
  detectAnimatedTexture,
  decodeDataUriTexture,
  resolveApprovedAssetCdnHosts,
} from '../server/services/cosmeticAssets.ts';
import {
  createStoreCosmetic,
  purchaseStoreCosmeticWithShards,
  updateStoreCosmetic,
} from '../server/services/cosmeticsRepo.ts';
import {
  ensureMinecraftEntitlementRow,
  registerWithEmail,
} from '../server/services/accountRepo.ts';
import {migrateCosmeticsToR2} from '../scripts/migrate-cosmetics-to-r2.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';

// Minimal valid 1x1 PNG
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TINY_PNG_URI = `data:image/png;base64,${TINY_PNG_BASE64}`;

// Build a valid minimal PNG with custom dimensions (e.g., 64x64 or 64x128 vertical cape strip)
function makePngDataUriWithDimensions(width: number, height: number): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(13, 0);
  const type = Buffer.from('IHDR', 'ascii');
  const crc = Buffer.alloc(4);
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  const png = Buffer.concat([sig, len, type, ihdr, crc, iend]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

function makeBbmodel(textureDataUri = TINY_PNG_URI, name = 'Test Cape') {
  return {
    meta: {format_version: '4.10', model_format: 'free'},
    name,
    resolution: {width: 64, height: 32},
    elements: [
      {
        name: 'cloak',
        from: [-5, 0, 1],
        to: [5, 16, 2],
        faces: {
          north: {uv: [0, 0, 10, 16], texture: 0},
          south: {uv: [0, 0, 10, 16], texture: 0},
        },
      },
    ],
    textures: [{id: '0', name: 'cape.png', source: textureDataUri}],
  };
}

interface MockStoredObject {
  body: Buffer;
  contentType: string;
  cacheControl: string | null;
  etag: string;
}

function createMockR2Fetch(options: {failReads?: boolean; failWrites?: boolean} = {}) {
  const objects = new Map<string, MockStoredObject>();
  const requests: Array<{method: string; url: string; headers: Record<string, string>}> = [];

  const fetchImpl: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headersObj: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((v, k) => {
        headersObj[k.toLowerCase()] = v;
      });
    }
    requests.push({method, url: urlStr, headers: headersObj});

    const parsed = new URL(urlStr);
    // Strip leading /{bucket}/ prefix
    const parts = parsed.pathname.split('/').filter(Boolean);
    const key = parts.slice(1).map((p) => decodeURIComponent(p)).join('/');

    if (method === 'PUT') {
      if (options.failWrites) {
        return new Response('R2 unavailable', {status: 503});
      }
      const bodyBuf =
        init?.body instanceof Uint8Array
          ? Buffer.from(init.body)
          : Buffer.from(String(init?.body ?? ''));
      const etag = `"${crypto.createHash('md5').update(bodyBuf).digest('hex')}"`;
      objects.set(key, {
        body: bodyBuf,
        contentType: headersObj['content-type'] || 'application/octet-stream',
        cacheControl: headersObj['cache-control'] || null,
        etag,
      });
      return new Response('', {status: 200, headers: {ETag: etag}});
    }

    if (method === 'HEAD') {
      if (options.failReads) return new Response('', {status: 503});
      const obj = objects.get(key);
      if (!obj) return new Response('', {status: 404});
      return new Response('', {
        status: 200,
        headers: {
          'Content-Type': obj.contentType,
          'Content-Length': String(obj.body.length),
          ETag: obj.etag,
          ...(obj.cacheControl ? {'Cache-Control': obj.cacheControl} : {}),
        },
      });
    }

    if (method === 'GET') {
      if (options.failReads) return new Response('R2 read outage', {status: 500});
      const obj = objects.get(key);
      if (!obj) return new Response('Not found', {status: 404});
      return new Response(new Uint8Array(obj.body), {
        status: 200,
        headers: {
          'Content-Type': obj.contentType,
          'Content-Length': String(obj.body.length),
          ETag: obj.etag,
          ...(obj.cacheControl ? {'Cache-Control': obj.cacheControl} : {}),
        },
      });
    }

    if (method === 'DELETE') {
      objects.delete(key);
      return new Response('', {status: 204});
    }

    return new Response('Method not allowed', {status: 405});
  };

  return {fetchImpl, objects, requests};
}

function makeTestConfig(sqlitePath: string, overrides: Partial<ServerConfig> = {}): ServerConfig {
  const base = loadServerConfig();
  return {
    ...base,
    sqlitePath,
    databaseUrl: null,
    r2: {
      accountId: '0123456789abcdef0123456789abcdef',
      accessKeyId: 'test_r2_access_key_id',
      secretAccessKey: 'test_r2_secret_access_key_never_leak',
      bucketName: 'maple-cosmetics-test',
      publicBaseUrl: 'https://assets.mapleclient.net',
      endpoint: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
      configured: true,
      publicDeliveryConfigured: true,
    },
    ...overrides,
  };
}

function makeTempSqlitePath(name: string): {dir: string; sqlitePath: string} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `maple-r2-${name}-`));
  return {dir, sqlitePath: path.join(dir, 'maple.sqlite')};
}

async function startServer(app: Parameters<typeof http.createServer>[1]) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as {port: number};
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('R2 key validation, SigV4 signing, and config validation', () => {
  assert.equal(assertSafeR2Key('cosmetics/c1/models/abc123.bbmodel'), 'cosmetics/c1/models/abc123.bbmodel');
  assert.throws(() => assertSafeR2Key('../etc/passwd'));
  assert.throws(() => assertSafeR2Key('cosmetics//bad.png'));
  assert.throws(() => assertSafeR2Key('/leading-slash.png'));
  assert.throws(() => assertSafeR2Key('cosmetics/has\\backslash.png'));

  const modelKey = buildCosmeticModelKey('cos_1', 'abcdef123456');
  assert.equal(modelKey, 'cosmetics/cos_1/models/abcdef123456.bbmodel');
  const texKey = buildCosmeticTextureKey('cos_1', 0, 'abcdef123456', 'image/png', false);
  assert.equal(texKey, 'cosmetics/cos_1/textures/0-abcdef123456.png');
  const spriteKey = buildCosmeticTextureKey('cos_1', 0, 'abcdef123456', 'image/png', true);
  assert.equal(spriteKey, 'cosmetics/cos_1/sprites/0-abcdef123456.png');

  const signed = signR2Request({
    method: 'PUT',
    endpoint: 'https://acc123.r2.cloudflarestorage.com',
    bucketName: 'maple-test',
    key: modelKey,
    accessKeyId: 'AKID_TEST',
    secretAccessKey: 'SECRET_TEST',
    payloadHash: crypto.createHash('sha256').update(Buffer.from('{}')).digest('hex'),
    headers: {
      'content-type': 'application/json',
      'cache-control': R2_IMMUTABLE_CACHE_CONTROL,
    },
    now: new Date('2026-12-19T12:00:00Z'),
  });
  assert.ok(signed.url.startsWith('https://acc123.r2.cloudflarestorage.com/maple-test/'));
  const authHeader = signed.headers.authorization ?? signed.headers.Authorization;
  assert.ok(authHeader.startsWith('AWS4-HMAC-SHA256 Credential=AKID_TEST/20261219/auto/s3/aws4_request'));
  assert.equal(signed.headers['x-amz-date'], '20261219T120000Z');
  assert.ok(!authHeader.includes('SECRET_TEST'));

  const withEnv = <T>(vars: Record<string, string | undefined>, fn: () => T): T => {
    const prev: Record<string, string | undefined> = {};
    for (const key of Object.keys(vars)) {
      prev[key] = process.env[key];
      if (vars[key] === undefined) delete process.env[key];
      else process.env[key] = vars[key];
    }
    try {
      return fn();
    } finally {
      for (const key of Object.keys(vars)) {
        if (prev[key] === undefined) delete process.env[key];
        else process.env[key] = prev[key];
      }
    }
  };

  // Config rejects placeholder values and requires HTTPS in production
  const cfgPlaceholder = withEnv(
    {
      NODE_ENV: 'test',
      SESSION_SECRET: 'test-session-secret-0123456789abcdef',
      R2_ACCOUNT_ID: 'your-account-id',
      R2_ACCESS_KEY_ID: 'test-key',
      R2_SECRET_ACCESS_KEY: 'test-secret',
      R2_BUCKET_NAME: 'test-bucket',
      R2_PUBLIC_BASE_URL: undefined,
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgPlaceholder.r2?.configured, false);

  const cfgProd = withEnv(
    {
      NODE_ENV: 'production',
      APP_URL: 'https://mapleclient.net',
      SESSION_SECRET: 'prod-session-secret-0123456789abcdef0123456789abcdef',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/maple',
      R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      R2_ACCESS_KEY_ID: 'real_key_id',
      R2_SECRET_ACCESS_KEY: 'real_secret_key',
      R2_BUCKET_NAME: 'maple-prod',
      R2_PUBLIC_BASE_URL: 'http://insecure.example.com',
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgProd.r2?.publicBaseUrl, null);
  assert.equal(cfgProd.r2?.publicDeliveryConfigured, false);

  const cfgValid = withEnv(
    {
      NODE_ENV: 'production',
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      APP_URL: 'https://mapleclient.net',
      SESSION_SECRET: 'prod-session-secret-0123456789abcdef0123456789abcdef',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/maple',
      R2_PRODUCTION_ACCOUNT_ID: undefined,
      R2_PRODUCTION_ACCESS_KEY_ID: undefined,
      R2_PRODUCTION_SECRET_ACCESS_KEY: undefined,
      R2_PRODUCTION_BUCKET_NAME: undefined,
      R2_PRODUCTION_PUBLIC_BASE_URL: undefined,
      R2_PREVIEW_ACCOUNT_ID: undefined,
      R2_PREVIEW_ACCESS_KEY_ID: undefined,
      R2_PREVIEW_SECRET_ACCESS_KEY: undefined,
      R2_PREVIEW_BUCKET_NAME: undefined,
      R2_PREVIEW_PUBLIC_BASE_URL: undefined,
      R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      R2_ACCESS_KEY_ID: 'real_key_id',
      R2_SECRET_ACCESS_KEY: 'real_secret_key',
      R2_BUCKET_NAME: 'maple-prod',
      R2_PUBLIC_BASE_URL: 'https://assets.mapleclient.net/',
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgValid.r2?.configured, true);
  assert.equal(cfgValid.r2?.publicBaseUrl, 'https://assets.mapleclient.net');
  const hosts = resolveApprovedAssetCdnHosts(cfgValid);
  assert.ok(hosts.includes('assets.mapleclient.net'));

  // Vercel Production reads R2_PRODUCTION_* in preference to legacy R2_* and ignores R2_PREVIEW_*
  const cfgVercelProdPrefixed = withEnv(
    {
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
      APP_URL: 'https://mapleclient.net',
      SESSION_SECRET: 'prod-session-secret-0123456789abcdef0123456789abcdef',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/maple',
      R2_PRODUCTION_ACCOUNT_ID: '11112222333344445555666677778888',
      R2_PRODUCTION_ACCESS_KEY_ID: 'prod_key_id',
      R2_PRODUCTION_SECRET_ACCESS_KEY: 'prod_secret_key',
      R2_PRODUCTION_BUCKET_NAME: 'maple-assets-production',
      R2_PRODUCTION_PUBLIC_BASE_URL: 'https://assets.mapleclient.net/',
      R2_PREVIEW_BUCKET_NAME: 'maple-assets-preview',
      R2_PREVIEW_PUBLIC_BASE_URL: 'https://assets-preview.mapleclient.net',
      R2_BUCKET_NAME: 'maple-legacy',
      R2_PUBLIC_BASE_URL: 'https://legacy.mapleclient.net',
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgVercelProdPrefixed.r2?.configured, true);
  assert.equal(cfgVercelProdPrefixed.r2?.publicDeliveryConfigured, true);
  assert.equal(cfgVercelProdPrefixed.r2?.bucketName, 'maple-assets-production');
  assert.equal(cfgVercelProdPrefixed.r2?.publicBaseUrl, 'https://assets.mapleclient.net');
  assert.ok(resolveApprovedAssetCdnHosts(cfgVercelProdPrefixed).includes('assets.mapleclient.net'));

  // Partial R2_PRODUCTION_* profile does NOT silently mix with legacy R2_* fields
  const cfgProdPartial = withEnv(
    {
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
      APP_URL: 'https://mapleclient.net',
      SESSION_SECRET: 'prod-session-secret-0123456789abcdef0123456789abcdef',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/maple',
      R2_PRODUCTION_ACCOUNT_ID: '11112222333344445555666677778888',
      R2_PRODUCTION_ACCESS_KEY_ID: 'prod_key_id',
      R2_PRODUCTION_SECRET_ACCESS_KEY: 'prod_secret_key',
      R2_PRODUCTION_BUCKET_NAME: 'maple-assets-production',
      R2_PRODUCTION_PUBLIC_BASE_URL: undefined,
      R2_PUBLIC_BASE_URL: 'https://legacy-should-not-mix.mapleclient.net',
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgProdPartial.r2?.configured, true);
  assert.equal(cfgProdPartial.r2?.publicBaseUrl, null);
  assert.equal(cfgProdPartial.r2?.publicDeliveryConfigured, false);

  // Vercel Preview (NODE_ENV=production, VERCEL_ENV=preview) reads R2_PREVIEW_* and never R2_PRODUCTION_*
  const cfgVercelPreview = withEnv(
    {
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      APP_URL: 'https://preview.mapleclient.net',
      SESSION_SECRET: 'prod-session-secret-0123456789abcdef0123456789abcdef',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/maple',
      R2_PRODUCTION_ACCOUNT_ID: '11112222333344445555666677778888',
      R2_PRODUCTION_ACCESS_KEY_ID: 'prod_key_id',
      R2_PRODUCTION_SECRET_ACCESS_KEY: 'prod_secret_key',
      R2_PRODUCTION_BUCKET_NAME: 'maple-assets-production',
      R2_PRODUCTION_PUBLIC_BASE_URL: 'https://assets.mapleclient.net',
      R2_PREVIEW_ACCOUNT_ID: 'aaaa2222bbbb4444cccc6666dddd8888',
      R2_PREVIEW_ACCESS_KEY_ID: 'preview_key_id',
      R2_PREVIEW_SECRET_ACCESS_KEY: 'preview_secret_key',
      R2_PREVIEW_BUCKET_NAME: 'maple-assets-preview',
      R2_PREVIEW_PUBLIC_BASE_URL: 'https://assets-preview.mapleclient.net/',
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgVercelPreview.r2?.configured, true);
  assert.equal(cfgVercelPreview.r2?.bucketName, 'maple-assets-preview');
  assert.equal(cfgVercelPreview.r2?.publicBaseUrl, 'https://assets-preview.mapleclient.net');

  // Vercel Preview without R2_PREVIEW_* ignores R2_PRODUCTION_* and does not fall through to production creds
  const cfgVercelPreviewIsolated = withEnv(
    {
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      APP_URL: 'https://preview.mapleclient.net',
      SESSION_SECRET: 'prod-session-secret-0123456789abcdef0123456789abcdef',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/maple',
      R2_PRODUCTION_ACCOUNT_ID: '11112222333344445555666677778888',
      R2_PRODUCTION_ACCESS_KEY_ID: 'prod_key_id',
      R2_PRODUCTION_SECRET_ACCESS_KEY: 'prod_secret_key',
      R2_PRODUCTION_BUCKET_NAME: 'maple-assets-production',
      R2_PRODUCTION_PUBLIC_BASE_URL: 'https://assets.mapleclient.net',
      R2_PREVIEW_ACCOUNT_ID: undefined,
      R2_PREVIEW_ACCESS_KEY_ID: undefined,
      R2_PREVIEW_SECRET_ACCESS_KEY: undefined,
      R2_PREVIEW_BUCKET_NAME: undefined,
      R2_PREVIEW_PUBLIC_BASE_URL: undefined,
      R2_ACCOUNT_ID: undefined,
      R2_ACCESS_KEY_ID: undefined,
      R2_SECRET_ACCESS_KEY: undefined,
      R2_BUCKET_NAME: undefined,
      R2_PUBLIC_BASE_URL: undefined,
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgVercelPreviewIsolated.r2?.configured, false);
  assert.equal(cfgVercelPreviewIsolated.r2?.publicDeliveryConfigured, false);

  // Vercel Preview falls back to legacy R2_* when R2_PREVIEW_* is unset
  const cfgVercelPreviewLegacy = withEnv(
    {
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      APP_URL: 'https://preview.mapleclient.net',
      SESSION_SECRET: 'prod-session-secret-0123456789abcdef0123456789abcdef',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/maple',
      R2_PREVIEW_ACCOUNT_ID: undefined,
      R2_PREVIEW_ACCESS_KEY_ID: undefined,
      R2_PREVIEW_SECRET_ACCESS_KEY: undefined,
      R2_PREVIEW_BUCKET_NAME: undefined,
      R2_PREVIEW_PUBLIC_BASE_URL: undefined,
      R2_ACCOUNT_ID: '99992222333344445555666677778888',
      R2_ACCESS_KEY_ID: 'legacy_key_id',
      R2_SECRET_ACCESS_KEY: 'legacy_secret_key',
      R2_BUCKET_NAME: 'maple-legacy-preview',
      R2_PUBLIC_BASE_URL: 'https://assets-legacy.mapleclient.net',
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgVercelPreviewLegacy.r2?.configured, true);
  assert.equal(cfgVercelPreviewLegacy.r2?.bucketName, 'maple-legacy-preview');
  assert.equal(cfgVercelPreviewLegacy.r2?.publicBaseUrl, 'https://assets-legacy.mapleclient.net');

  // Local development ignores R2_PRODUCTION_* and R2_PREVIEW_*
  const cfgLocalDevIsolated = withEnv(
    {
      NODE_ENV: 'development',
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      R2_PRODUCTION_ACCOUNT_ID: '11112222333344445555666677778888',
      R2_PRODUCTION_ACCESS_KEY_ID: 'prod_key_id',
      R2_PRODUCTION_SECRET_ACCESS_KEY: 'prod_secret_key',
      R2_PRODUCTION_BUCKET_NAME: 'maple-assets-production',
      R2_PRODUCTION_PUBLIC_BASE_URL: 'https://assets.mapleclient.net',
      R2_ACCOUNT_ID: undefined,
      R2_ACCESS_KEY_ID: undefined,
      R2_SECRET_ACCESS_KEY: undefined,
      R2_BUCKET_NAME: undefined,
      R2_PUBLIC_BASE_URL: undefined,
    },
    () => loadServerConfig(),
  );
  assert.equal(cfgLocalDevIsolated.r2?.configured, false);
});

test('Animated cape sprite sheet detection works for vertical strips and explicit metadata', () => {
  const stripUri = makePngDataUriWithDimensions(64, 128);
  const decoded = decodeDataUriTexture(stripUri);
  assert.ok(decoded);
  // Minecraft capes use 2:1 frames (64x32), so 64x128 is 4 stacked cape frames.
  const detectedCape = detectAnimatedTexture(decoded, 'cloaks', null);
  assert.equal(detectedCape.animated, true);
  assert.equal(detectedCape.metadata?.frameWidth, 64);
  assert.equal(detectedCape.metadata?.frameHeight, 32);
  assert.equal(detectedCape.metadata?.frameCount, 4);

  // Non-cape vertical strips keep square-frame heuristic (64x128 = 2 frames of 64x64).
  const detectedOther = detectAnimatedTexture(decoded, 'wings', null);
  assert.equal(detectedOther.animated, true);
  assert.equal(detectedOther.metadata?.frameWidth, 64);
  assert.equal(detectedOther.metadata?.frameHeight, 64);
  assert.equal(detectedOther.metadata?.frameCount, 2);

  const staticUri = makePngDataUriWithDimensions(64, 32);
  const staticDecoded = decodeDataUriTexture(staticUri);
  assert.ok(staticDecoded);
  assert.equal(detectAnimatedTexture(staticDecoded, 'cloaks', null).animated, false);
  const explicit = detectAnimatedTexture(staticDecoded, 'cloaks', {
    frameWidth: 32,
    frameHeight: 32,
    frameCount: 4,
    frameTimeMs: 80,
    loop: true,
  });
  assert.equal(explicit.animated, true);
  assert.equal(explicit.metadata?.frameCount, 4);
  assert.equal(explicit.metadata?.frameTimeMs, 80);
});

test('End-to-end R2 upload, private draft protection, CDN delivery, fallback, caching, purchase sync, and migration', async () => {
  const {dir, sqlitePath} = makeTempSqlitePath('e2e');
  const mockR2 = createMockR2Fetch();
  const config = makeTestConfig(sqlitePath);
  const {app, db} = await createMapleApiApp({config, r2Fetch: mockR2.fetchImpl});
  const server = await startServer(app);
  const r2Client = createR2StorageClient(config.r2, {fetchImpl: mockR2.fetchImpl});

  try {
    // Health endpoint exposes non-secret booleans only
    const healthRes = await fetch(`${server.baseUrl}/api/health`);
    const health = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(health.r2StorageConfigured, true);
    assert.equal(health.r2PublicDeliveryConfigured, true);
    assert.ok(!JSON.stringify(health).includes('test_r2_secret_access_key_never_leak'));

    // Register staff user
    const reg = await registerWithEmail(db, {
      email: 'staff-r2@mapleclient.net',
      handle: 'R2Staff',
      password: 'StrongPassword123!',
    });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    await db.execute(`UPDATE maple_users SET role = 'admin', shards_balance = 5000 WHERE id = $1`, [
      reg.account.id,
    ]);
    await ensureMinecraftEntitlementRow(db, {
      minecraftUuid: '11111111-2222-3333-4444-555555555555',
      username: 'MapleTester',
    });
    await db.execute(
      `UPDATE minecraft_entitlements SET shards_balance = 5000 WHERE minecraft_uuid = $1`,
      ['11111111222233334444555555555555'],
    );

    // 1. Unpublished cosmetic MUST NOT be uploaded to public R2
    const draftRes = await createStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'R2Staff'},
      {
        name: 'Secret Draft Cape',
        category: 'cloaks',
        description: 'Unpublished draft cosmetic must remain private.',
        priceShards: 500,
        priceUsdCents: null,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'Secret Draft Cape'),
        isPublished: false,
        assetBaseUrl: server.baseUrl,
        r2Client,
      },
    );
    assert.equal(draftRes.ok, true);
    if (!draftRes.ok) return;
    assert.equal(draftRes.cosmetic.storageBackend, 'database');
    assert.equal(mockR2.objects.size, 0, 'Unpublished cosmetic must not be written to public R2');

    // Public unauthenticated access to unpublished cosmetic MUST return 401
    const unauthDraft = await fetch(`${server.baseUrl}/api/v1/client/cosmetics/${draftRes.cosmetic.id}/model`);
    assert.equal(unauthDraft.status, 401);

    // 2. Published animated cape uploads model, sprite, preview, and thumbnail to R2 with immutable cache headers
    const animatedStripUri = makePngDataUriWithDimensions(64, 128);
    const pubRes = await createStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'R2Staff'},
      {
        name: 'Aurora Animated Cape',
        category: 'cloaks',
        description: 'Animated vertical sprite sheet cape delivered from R2.',
        priceShards: 1200,
        priceUsdCents: 699,
        bbmodel: makeBbmodel(animatedStripUri, 'Aurora Animated Cape'),
        previewImageData: TINY_PNG_URI,
        thumbnailImageData: TINY_PNG_URI,
        isPublished: true,
        assetBaseUrl: server.baseUrl,
        r2Client,
      },
    );
    assert.equal(pubRes.ok, true);
    if (!pubRes.ok) return;
    const pub = pubRes.cosmetic;
    assert.equal(pub.storageBackend, 'r2');
    assert.equal(pub.isAnimated, true);
    assert.ok(pub.modelUrl?.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.ok(pub.textureUrl?.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.ok(pub.thumbnailUrl?.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.ok(pub.animationSpriteUrl?.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.ok(mockR2.objects.size >= 4);

    // Verify every uploaded R2 object has immutable Cache-Control
    for (const obj of mockR2.objects.values()) {
      assert.equal(obj.cacheControl, R2_IMMUTABLE_CACHE_CONTROL);
    }

    // 3. Summary storefront endpoint omits heavy bbmodel payload and sends cache headers
    const summaryRes = await fetch(`${server.baseUrl}/api/v1/store/cosmetics?summary=true`);
    assert.equal(summaryRes.status, 200);
    assert.ok(summaryRes.headers.get('cache-control')?.includes('max-age=60'));
    const summaryBody = (await summaryRes.json()) as {
      summary: boolean;
      cosmetics: Array<Record<string, unknown>>;
    };
    assert.equal(summaryBody.summary, true);
    const pubSummary = summaryBody.cosmetics.find((c) => c.id === pub.id);
    assert.ok(pubSummary);
    assert.equal(pubSummary.bbmodel, undefined);
    assert.equal(pubSummary.storageBackend, 'r2');
    assert.equal(pubSummary.isAnimated, true);
    assert.ok(typeof pubSummary.thumbnailUrl === 'string');

    // 4. Client delivery endpoints serve from R2, support ETag/304 and ?redirect=1
    const modelRes = await fetch(
      `${server.baseUrl}/api/v1/client/cosmetics/${pub.id}/model?v=${pub.assetVersion}`,
    );
    assert.equal(modelRes.status, 200);
    assert.equal(modelRes.headers.get('x-maple-storage-backend'), 'r2');
    assert.equal(modelRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    const etag = modelRes.headers.get('etag');
    assert.ok(etag);

    const notModifiedRes = await fetch(
      `${server.baseUrl}/api/v1/client/cosmetics/${pub.id}/model?v=${pub.assetVersion}`,
      {headers: {'If-None-Match': etag}},
    );
    assert.equal(notModifiedRes.status, 304);

    const redirectRes = await fetch(
      `${server.baseUrl}/api/v1/client/cosmetics/${pub.id}/model?redirect=1`,
      {redirect: 'manual'},
    );
    assert.equal(redirectRes.status, 302);
    assert.equal(redirectRes.headers.get('location'), pub.modelUrl);

    const thumbRes = await fetch(`${server.baseUrl}/api/v1/client/cosmetics/${pub.id}/thumbnail`);
    assert.equal(thumbRes.status, 200);
    assert.equal(thumbRes.headers.get('x-maple-storage-backend'), 'r2');

    const spriteRes = await fetch(`${server.baseUrl}/api/v1/client/cosmetics/${pub.id}/sprite`);
    assert.equal(spriteRes.status, 200);
    assert.equal(spriteRes.headers.get('x-maple-storage-backend'), 'r2');

    // 5. Purchase preserves R2 versioned texture URL on minecraft_owned_cosmetics
    const purchase = await purchaseStoreCosmeticWithShards(
      db,
      {
        ...reg.account,
        linkedMinecraft: {
          minecraftUuid: '11111111-2222-3333-4444-555555555555',
          currentUsername: 'MapleTester',
          ownershipVerifiedViaMicrosoft: true,
          skinPreviewUrl: null,
          skinVariant: 'classic',
        },
      } as Parameters<typeof purchaseStoreCosmeticWithShards>[1],
      pub.id,
      server.baseUrl,
    );
    assert.equal(purchase.ok, true);
    const ownedRow = await db.queryOne<{texture_url: string | null}>(
      `SELECT texture_url FROM minecraft_owned_cosmetics WHERE cosmetic_id = $1`,
      [pub.id],
    );
    assert.equal(ownedRow?.texture_url, pub.textureUrl);

    // 6. R2 outage during upload degrades gracefully to database backend with warning
    const failingMock = createMockR2Fetch({failWrites: true, failReads: true});
    const failingClient = createR2StorageClient(config.r2, {fetchImpl: failingMock.fetchImpl});
    const fallbackUpload = await createStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'R2Staff'},
      {
        name: 'Fallback Wings',
        category: 'wings',
        description: 'Should persist to DB even when R2 is temporarily down.',
        priceShards: 800,
        priceUsdCents: null,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'Fallback Wings'),
        isPublished: true,
        assetBaseUrl: server.baseUrl,
        r2Client: failingClient,
      },
    );
    assert.equal(fallbackUpload.ok, true);
    if (!fallbackUpload.ok) return;
    assert.equal(fallbackUpload.cosmetic.storageBackend, 'database');
    assert.ok((fallbackUpload.assetWarnings ?? []).length > 0);
    // Still downloadable via Neon fallback
    const fbModelRes = await fetch(
      `${server.baseUrl}/api/v1/client/cosmetics/${fallbackUpload.cosmetic.id}/model`,
    );
    assert.equal(fbModelRes.status, 200);
    assert.equal(fbModelRes.headers.get('x-maple-storage-backend'), 'database');

    // 7. Migration script dry-run, execute, and verify (preserves bbmodel_json & skips unpublished draft)
    const dryRun = await migrateCosmeticsToR2(db, r2Client, {execute: false});
    assert.equal(dryRun.mode, 'dry-run');
    assert.equal(dryRun.skippedUnpublished, 1);
    assert.equal(dryRun.skippedAlreadySynced, 1);
    assert.equal(dryRun.details.some((d) => d.id === fallbackUpload.cosmetic.id && d.status === 'would_migrate'), true);

    const execReport = await migrateCosmeticsToR2(db, r2Client, {execute: true});
    assert.equal(execReport.migrated, 1);
    const afterMigrate = await db.queryOne<{storage_backend: string; bbmodel_json: string}>(
      `SELECT storage_backend, bbmodel_json FROM store_cosmetic_catalog WHERE id = $1`,
      [fallbackUpload.cosmetic.id],
    );
    assert.equal(afterMigrate?.storage_backend, 'r2');
    assert.ok(afterMigrate?.bbmodel_json.length, 'bbmodel_json must be preserved for safe rollback');

    const verifyReport = await migrateCosmeticsToR2(db, r2Client, {verify: true});
    assert.equal(verifyReport.verifyFailed, 0);
    assert.equal(verifyReport.verifiedOk, 2);

    // 8. Updating cosmetic to unpublished keeps draft safe; asset delivery descriptor advertises R2
    const unpub = await updateStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'R2Staff'},
      pub.id,
      {isPublished: false, r2Client},
    );
    assert.equal(unpub.ok, true);
    if (unpub.ok) {
      assert.ok(!unpub.cosmetic.modelUrl?.startsWith('https://assets.mapleclient.net'));
    }

    const clientCatalogRes = await fetch(`${server.baseUrl}/api/v1/client/cosmetics?summary=true`);
    const clientCatalog = (await clientCatalogRes.json()) as {
      assetDelivery: {r2StorageConfigured: boolean; thumbnailEndpointTemplate: string; spriteEndpointTemplate: string};
    };
    assert.equal(clientCatalog.assetDelivery.r2StorageConfigured, true);
    assert.equal(
      clientCatalog.assetDelivery.thumbnailEndpointTemplate,
      '/api/v1/client/cosmetics/{cosmeticId}/thumbnail',
    );
    assert.equal(
      clientCatalog.assetDelivery.spriteEndpointTemplate,
      '/api/v1/client/cosmetics/{cosmeticId}/sprite',
    );

    // Silence unused cookie constant warning while verifying CSRF helper import stays clean
    assert.ok(SESSION_COOKIE_NAME);
  } finally {
    await server.close();
    await db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('R2 read outage transparently falls back to Neon PostgreSQL', async () => {
  const {dir, sqlitePath} = makeTempSqlitePath('fallback');
  const writableR2 = createMockR2Fetch();
  const outageR2 = createMockR2Fetch({failReads: true, failWrites: true});
  const config = makeTestConfig(sqlitePath);

  // First create the cosmetic with working R2 so DB stores storage_backend='r2'
  const seedDb = createDatabase({...config});
  const {app: seedApp, db: readyDb} = await createMapleApiApp({
    config,
    db: seedDb,
    r2Fetch: writableR2.fetchImpl,
  });
  const reg = await registerWithEmail(readyDb, {
    email: 'staff-fb@mapleclient.net',
    handle: 'FbStaff',
    password: 'StrongPassword123!',
  });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  const created = await createStoreCosmetic(
    readyDb,
    {userId: reg.account.id, handle: 'FbStaff'},
    {
      name: 'Outage Test Hat',
      category: 'hats',
      description: 'Verifies R2 read outage fallback to database.',
      priceShards: 300,
      priceUsdCents: null,
      bbmodel: makeBbmodel(TINY_PNG_URI, 'Outage Test Hat'),
      isPublished: true,
      r2Client: createR2StorageClient(config.r2, {fetchImpl: writableR2.fetchImpl}),
    },
  );
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.cosmetic.storageBackend, 'r2');
  void seedApp;

  // Now mount app with R2 read outage
  const {app: outageApp} = await createMapleApiApp({
    config,
    db: readyDb,
    r2Fetch: outageR2.fetchImpl,
  });
  const server = await startServer(outageApp);
  try {
    const res = await fetch(`${server.baseUrl}/api/v1/client/cosmetics/${created.cosmetic.id}/model`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-maple-storage-backend'), 'database');
    const body = (await res.json()) as {name: string};
    assert.equal(body.name, 'Outage Test Hat');
  } finally {
    await server.close();
    await readyDb.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('Failed metadata persistence cleans up newly uploaded R2 objects and preserves existing live objects', async () => {
  const {dir, sqlitePath} = makeTempSqlitePath('orphan-cleanup');
  const mockR2 = createMockR2Fetch();
  const config = makeTestConfig(sqlitePath);
  const {app, db} = await createMapleApiApp({config, r2Fetch: mockR2.fetchImpl});
  const r2Client = createR2StorageClient(config.r2, {fetchImpl: mockR2.fetchImpl});
  void app;

  try {
    const reg = await registerWithEmail(db, {
      email: 'staff-cleanup@mapleclient.net',
      handle: 'CleanupStaff',
      password: 'StrongPassword123!',
    });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    await db.execute(`UPDATE maple_users SET role = 'admin' WHERE id = $1`, [reg.account.id]);

    // 1. Simulate a DB failure during createStoreCosmetic -> newly uploaded R2 objects MUST be deleted
    const failingCreateDb = Object.create(db) as typeof db;
    failingCreateDb.transaction = async () => {
      throw new Error('Simulated DB write outage during create');
    };
    await assert.rejects(
      () =>
        createStoreCosmetic(
          failingCreateDb,
          {userId: reg.account.id, handle: 'CleanupStaff'},
          {
            name: 'Orphaned Create Cape',
            category: 'cloaks',
            description: 'Must clean up uploaded R2 objects if DB insert fails.',
            priceShards: 400,
            priceUsdCents: null,
            bbmodel: makeBbmodel(TINY_PNG_URI, 'Orphaned Create Cape'),
            previewImageData: TINY_PNG_URI,
            thumbnailImageData: TINY_PNG_URI,
            isPublished: true,
            assetBaseUrl: 'https://mapleclient.net',
            r2Client,
          },
        ),
      /Simulated DB write outage during create/,
    );
    assert.ok(
      mockR2.requests.some((r) => r.method === 'PUT'),
      'Expected R2 PUT attempts before DB write failure',
    );
    assert.ok(
      mockR2.requests.some((r) => r.method === 'DELETE'),
      'Expected R2 DELETE cleanup after DB write failure',
    );
    assert.equal(mockR2.objects.size, 0, 'No orphaned R2 objects should remain after failed create');

    // 2. Create a valid published cosmetic and verify persisted metadata + public URLs
    const created = await createStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'CleanupStaff'},
      {
        name: 'Persisted Live Cape',
        category: 'cloaks',
        description: 'Live cosmetic whose R2 objects must stay untouched on failed updates.',
        priceShards: 700,
        priceUsdCents: 499,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'Persisted Live Cape'),
        previewImageData: TINY_PNG_URI,
        thumbnailImageData: TINY_PNG_URI,
        isPublished: true,
        assetBaseUrl: 'https://mapleclient.net',
        r2Client,
      },
    );
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const liveRow = await db.queryOne<{
      storage_backend: string;
      model_storage_key: string;
      model_url: string;
      model_sha256: string;
      model_byte_length: number;
      asset_version: string;
      primary_texture_storage_key: string;
      primary_texture_url: string;
      preview_storage_key: string;
      preview_url: string;
      thumbnail_storage_key: string;
      thumbnail_url: string;
      r2_synced_at: string;
    }>(`SELECT * FROM store_cosmetic_catalog WHERE id = $1`, [created.cosmetic.id]);
    assert.equal(liveRow?.storage_backend, 'r2');
    assert.ok(liveRow?.model_storage_key.startsWith(`cosmetics/${created.cosmetic.id}/models/`));
    assert.ok(liveRow?.model_url.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.match(liveRow?.model_sha256 ?? '', /^[0-9a-f]{64}$/);
    assert.ok((liveRow?.model_byte_length ?? 0) > 0);
    assert.equal(liveRow?.asset_version, liveRow?.model_sha256.slice(0, 12));
    assert.ok(liveRow?.primary_texture_url.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.ok(liveRow?.preview_url.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.ok(liveRow?.thumbnail_url.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.ok(liveRow?.r2_synced_at);

    const existingKeysSnapshot = new Set(mockR2.objects.keys());
    const putsBeforeReuse = mockR2.requests.filter((r) => r.method === 'PUT').length;

    // 3. Re-saving unchanged content reuses existing immutable R2 keys without overwriting
    const unchanged = await updateStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'CleanupStaff'},
      created.cosmetic.id,
      {
        bbmodel: makeBbmodel(TINY_PNG_URI, 'Persisted Live Cape'),
        previewImageData: TINY_PNG_URI,
        thumbnailImageData: TINY_PNG_URI,
        assetBaseUrl: 'https://mapleclient.net',
        r2Client,
      },
    );
    assert.equal(unchanged.ok, true);
    const putsAfterReuse = mockR2.requests.filter((r) => r.method === 'PUT').length;
    assert.equal(putsAfterReuse, putsBeforeReuse, 'Unchanged immutable assets must not be overwritten in R2');

    // 4. Simulate a DB failure during updateStoreCosmetic with NEW model ->
    //    newly uploaded object MUST be deleted while ALL existing live objects stay intact
    const failingUpdateDb = Object.create(db) as typeof db;
    failingUpdateDb.transaction = async () => {
      throw new Error('Simulated DB write outage during update');
    };
    const updatedModel = makeBbmodel(makePngDataUriWithDimensions(64, 32), 'Persisted Live Cape v2');
    await assert.rejects(
      () =>
        updateStoreCosmetic(
          failingUpdateDb,
          {userId: reg.account.id, handle: 'CleanupStaff'},
          created.cosmetic.id,
          {
            bbmodel: updatedModel,
            assetBaseUrl: 'https://mapleclient.net',
            r2Client,
          },
        ),
      /Simulated DB write outage during update/,
    );
    assert.equal(mockR2.objects.size, existingKeysSnapshot.size);
    for (const liveKey of existingKeysSnapshot) {
      assert.ok(mockR2.objects.has(liveKey), `Existing live R2 key ${liveKey} must not be deleted on rollback`);
    }

    // 5. Reject spoofed magic bytes, disallowed MIME on thumbnail, and oversized payloads before any R2 write
    const spoofedPng = `data:image/png;base64,${Buffer.from('NOT_A_REAL_PNG_FILE').toString('base64')}`;
    const putsBeforeValidation = mockR2.requests.filter((r) => r.method === 'PUT').length;
    const spoofedPreview = await createStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'CleanupStaff'},
      {
        name: 'Spoofed Preview Cape',
        category: 'cloaks',
        description: 'Must reject spoofed preview bytes before uploading to R2.',
        priceShards: 100,
        priceUsdCents: null,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'Spoofed Preview Cape'),
        previewImageData: spoofedPng,
        isPublished: true,
        r2Client,
      },
    );
    assert.equal(spoofedPreview.ok, false);
    if (!spoofedPreview.ok) assert.equal(spoofedPreview.status, 400);

    const bmpHeader = Buffer.from([0x42, 0x4d, 0x36, 0x00, 0x00, 0x00]);
    const bmpUri = `data:image/bmp;base64,${bmpHeader.toString('base64')}`;
    const disallowedThumb = await createStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'CleanupStaff'},
      {
        name: 'BMP Thumb Cape',
        category: 'cloaks',
        description: 'Must reject disallowed BMP MIME type for thumbnails.',
        priceShards: 100,
        priceUsdCents: null,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'BMP Thumb Cape'),
        thumbnailImageData: bmpUri,
        isPublished: true,
        r2Client,
      },
    );
    assert.equal(disallowedThumb.ok, false);
    if (!disallowedThumb.ok) assert.equal(disallowedThumb.status, 400);

    const oversizedPngBuf = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(1_100_000),
    ]);
    const oversizedThumb = await createStoreCosmetic(
      db,
      {userId: reg.account.id, handle: 'CleanupStaff'},
      {
        name: 'Huge Thumb Cape',
        category: 'cloaks',
        description: 'Must reject thumbnails exceeding 1 MB decoded binary limit.',
        priceShards: 100,
        priceUsdCents: null,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'Huge Thumb Cape'),
        thumbnailImageData: `data:image/png;base64,${oversizedPngBuf.toString('base64')}`,
        isPublished: true,
        r2Client,
      },
    );
    assert.equal(oversizedThumb.ok, false);
    if (!oversizedThumb.ok) assert.equal(oversizedThumb.status, 400);

    const putsAfterValidation = mockR2.requests.filter((r) => r.method === 'PUT').length;
    assert.equal(putsAfterValidation, putsBeforeValidation, 'Rejected uploads must never call R2 PUT');
  } finally {
    await db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('Upload routes enforce auth/staff permissions and existing Neon-backed assets keep working without migration', async () => {
  const {dir, sqlitePath} = makeTempSqlitePath('auth-and-legacy');
  const mockR2 = createMockR2Fetch();
  const config = makeTestConfig(sqlitePath);
  const {app, db} = await createMapleApiApp({config, r2Fetch: mockR2.fetchImpl});
  const server = await startServer(app);

  try {
    // 1. Missing Origin/CSRF is blocked with 403 and performs zero R2 writes
    const noOriginRes = await fetch(`${server.baseUrl}/api/v1/staff/cosmetics`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'NoOrigin Cape',
        category: 'cloaks',
        description: 'Should be rejected by CSRF.',
        priceShards: 100,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'NoOrigin Cape'),
        isPublished: true,
      }),
    });
    assert.equal(noOriginRes.status, 403);
    assert.equal(mockR2.objects.size, 0);

    // 2. Unauthenticated upload request with valid CSRF header MUST return 401 and perform zero R2 writes
    const unauthRes = await fetch(`${server.baseUrl}/api/v1/staff/cosmetics`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: server.baseUrl,
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({
        name: 'Unauth Cape',
        category: 'cloaks',
        description: 'Should be rejected.',
        priceShards: 100,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'Unauth Cape'),
        isPublished: true,
      }),
    });
    assert.equal(unauthRes.status, 401);
    assert.equal(mockR2.objects.size, 0);

    // 3. Non-staff authenticated user MUST return 403 and perform zero R2 writes
    const memberRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: server.baseUrl,
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({
        email: 'member-no-upload@mapleclient.net',
        handle: 'RegularMember',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(memberRes.status, 201);
    const cookieHeader = memberRes.headers.get('set-cookie')?.split(';')[0] ?? '';
    assert.ok(cookieHeader.includes(SESSION_COOKIE_NAME));

    const forbiddenRes = await fetch(`${server.baseUrl}/api/v1/staff/cosmetics`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: server.baseUrl,
        'X-Requested-With': 'maple-web',
        Cookie: cookieHeader,
      },
      body: JSON.stringify({
        name: 'Forbidden Cape',
        category: 'cloaks',
        description: 'Member cannot upload.',
        priceShards: 100,
        bbmodel: makeBbmodel(TINY_PNG_URI, 'Forbidden Cape'),
        isPublished: true,
      }),
    });
    assert.equal(forbiddenRes.status, 403);
    assert.equal(mockR2.objects.size, 0);

    // 3. Legacy Neon-backed cosmetic inserted with NO R2 metadata continues serving cleanly
    const legacyId = 'cos_legacy_neon_only_01';
    const nowIso = new Date().toISOString();
    await db.execute(
      `INSERT INTO store_cosmetic_catalog (
         id, slug, name, category, description, price_shards, price_usd_cents,
         bbmodel_json, bbmodel_filename, cube_count, texture_count,
         compatibility, is_published, is_archived, preview_image_data, sort_order,
         created_at, updated_at, storage_backend
       ) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, 1, 1, '1.8.9 – 1.21.4+', 1, 0, $9, 50, $10, $10, 'database')`,
      [
        legacyId,
        'legacy-neon-cape',
        'Legacy Neon Cape',
        'cloaks',
        'Existing Neon-only cosmetic without R2 migration.',
        250,
        JSON.stringify(makeBbmodel(TINY_PNG_URI, 'Legacy Neon Cape')),
        'legacy-neon-cape.bbmodel',
        TINY_PNG_URI,
        nowIso,
      ],
    );

    const legacyModel = await fetch(`${server.baseUrl}/api/v1/client/cosmetics/${legacyId}/model`);
    assert.equal(legacyModel.status, 200);
    assert.equal(legacyModel.headers.get('x-maple-storage-backend'), 'database');
    const legacyTex = await fetch(`${server.baseUrl}/api/v1/client/cosmetics/${legacyId}/textures/0`);
    assert.equal(legacyTex.status, 200);
    assert.equal(legacyTex.headers.get('x-maple-storage-backend'), 'database');
    const legacyPrev = await fetch(`${server.baseUrl}/api/v1/client/cosmetics/${legacyId}/preview`);
    assert.equal(legacyPrev.status, 200);
    assert.equal(legacyPrev.headers.get('x-maple-storage-backend'), 'database');

    const summaryRes = await fetch(`${server.baseUrl}/api/v1/store/cosmetics?summary=true`);
    assert.equal(summaryRes.status, 200);
    const summaryData = (await summaryRes.json()) as {
      cosmetics: Array<{id: string; storageBackend: string; modelUrl: string; previewUrl: string}>;
    };
    const foundLegacy = summaryData.cosmetics.find((c) => c.id === legacyId);
    assert.ok(foundLegacy);
    assert.equal(foundLegacy.storageBackend, 'database');
    assert.ok(foundLegacy.modelUrl.includes(`/api/v1/client/cosmetics/${legacyId}/model?v=`));
    assert.ok(foundLegacy.previewUrl.includes(`/api/v1/client/cosmetics/${legacyId}/preview?v=`));
  } finally {
    await server.close();
    await db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
