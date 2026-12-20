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
  const detected = detectAnimatedTexture(decoded, 'cloaks', null);
  assert.equal(detected.animated, true);
  assert.equal(detected.metadata?.frameWidth, 64);
  assert.equal(detected.metadata?.frameHeight, 64);
  assert.equal(detected.metadata?.frameCount, 2);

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
