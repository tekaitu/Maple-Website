import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {createSession, registerWithEmail} from '../server/services/accountRepo.ts';
import {
  buildCosmeticAssetMetadata,
  buildCosmeticAssetMetadataFromStoredRow,
  isValidExternalR2AssetUrl,
  resolveApiAssetBaseUrl,
  resolveAssetBaseUrl,
  resolveAssetCdnBaseUrl,
} from '../server/services/cosmeticAssets.ts';
import {createStoreCosmetic} from '../server/services/cosmeticsRepo.ts';
import {createR2StorageClient} from '../server/services/r2Storage.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {buildCanonicalCapeBbmodel} from '../shared/cape.ts';
import {
  loadCapeTextureImage,
  resolveCapeFrameConfig,
  resolveStaffCapePreviewSources,
} from '../src/lib/capeLoader.ts';

// Minimal valid PNG bytes with arbitrary width/height header for metadata/dimension checks.
function makePngDataUri(width: number, height: number): string {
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
  return `data:image/png;base64,${Buffer.concat([sig, len, type, ihdr, crc, iend]).toString('base64')}`;
}

function makeTestConfig(sqlitePath: string, overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'https://mapleclient.net',
    assetCdnUrl: 'https://assets.mapleclient.net',
    approvedAssetCdnHosts: ['mapleclient.net', 'assets.mapleclient.net'],
    sessionSecret: 'test-session-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath,
    discord: {
      clientId: null,
      clientSecret: null,
      publicKey: null,
      redirectUri: 'https://mapleclient.net/api/auth/discord/callback',
      configured: false,
      botSecret: null,
      botToken: null,
      guildId: '1',
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: false,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: null,
      clientSecret: null,
      redirectUri: 'https://mapleclient.net/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple <noreply@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: false,
      provider: 'unconfigured',
      allowDevPreview: true,
    },
    staff: {
      emails: ['admin@mapleclient.net'],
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
    r2: {
      accountId: 'testacct123456',
      accessKeyId: 'AKIA_TEST_KEY',
      secretAccessKey: 'TEST_SECRET_KEY_VALUE',
      bucketName: 'maple-assets-test',
      publicBaseUrl: 'https://assets.mapleclient.net',
      endpoint: 'https://testacct123456.r2.cloudflarestorage.com',
      configured: true,
      publicDeliveryConfigured: true,
    },
    ...overrides,
  };
}

function createMockR2Fetch() {
  const objects = new Map<string, {body: Buffer; contentType: string; etag: string}>();
  const fetchImpl: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const parsed = new URL(urlStr);
    const key = parsed.pathname.split('/').filter(Boolean).slice(1).map((p) => decodeURIComponent(p)).join('/');

    if (method === 'PUT') {
      const bodyBuf =
        init?.body instanceof Uint8Array
          ? Buffer.from(init.body)
          : Buffer.from(String(init?.body ?? ''));
      const headers = new Headers(init?.headers);
      const etag = `"${crypto.createHash('md5').update(bodyBuf).digest('hex')}"`;
      objects.set(key, {
        body: bodyBuf,
        contentType: headers.get('content-type') || 'application/octet-stream',
        etag,
      });
      return new Response('', {status: 200, headers: {ETag: etag}});
    }
    if (method === 'GET') {
      const obj = objects.get(key);
      if (!obj) return new Response('Not found', {status: 404});
      return new Response(new Uint8Array(obj.body), {
        status: 200,
        headers: {'Content-Type': obj.contentType, ETag: obj.etag},
      });
    }
    if (method === 'DELETE') {
      objects.delete(key);
      return new Response('', {status: 204});
    }
    return new Response('', {status: 405});
  };
  return {objects, fetchImpl};
}

test('API URLs always use APP_URL (mapleclient.net) and never MAPLE_ASSET_CDN_URL (assets.mapleclient.net)', () => {
  const cfg = {
    appUrl: 'https://mapleclient.net/',
    assetCdnUrl: 'https://assets.mapleclient.net/',
    r2: {
      accountId: 'testacct123456',
      accessKeyId: 'k',
      secretAccessKey: 's',
      bucketName: 'maple-assets-production',
      publicBaseUrl: 'https://assets.mapleclient.net',
      endpoint: 'https://testacct123456.r2.cloudflarestorage.com',
      configured: true,
      publicDeliveryConfigured: true,
    },
  };

  assert.equal(resolveApiAssetBaseUrl(cfg), 'https://mapleclient.net');
  assert.equal(resolveAssetBaseUrl(cfg), 'https://mapleclient.net');
  assert.equal(resolveAssetCdnBaseUrl(cfg), 'https://assets.mapleclient.net');
  assert.equal(resolveAssetBaseUrl('https://assets.mapleclient.net'), '');
  assert.equal(resolveAssetBaseUrl('https://mapleclient.net/'), 'https://mapleclient.net');

  assert.equal(
    isValidExternalR2AssetUrl('https://assets.mapleclient.net/cosmetics/c1/sprites/0-abc.png'),
    true,
  );
  assert.equal(
    isValidExternalR2AssetUrl('https://assets.mapleclient.net/api/v1/client/cosmetics/c1/sprite?v=abc'),
    false,
  );
  assert.equal(
    isValidExternalR2AssetUrl('https://mapleclient.net/api/v1/client/cosmetics/c1/textures/0?v=abc'),
    false,
  );

  // Unpublished animated cape metadata must point API proxy URLs to mapleclient.net, never assets.mapleclient.net
  const animUri = makePngDataUri(64, 128);
  const bbmodel = buildCanonicalCapeBbmodel({
    name: 'Draft Ember Cape',
    pngDataUri: animUri,
    frameWidth: 64,
    frameHeight: 32,
    animated: true,
  });

  const draftMeta = buildCosmeticAssetMetadata(
    {
      id: 'cape_draft_1',
      category: 'cloaks',
      isPublished: false,
      bbmodel,
      previewImageData: makePngDataUri(10, 16),
      storedMeta: {
        is_animated: 1,
        animation_metadata_json: JSON.stringify({
          frameWidth: 64,
          frameHeight: 32,
          frameCount: 4,
          frameTimeMs: 100,
          loop: true,
        }),
        // Simulate stale/misrouted stored URLs written before the fix
        animation_sprite_url:
          'https://assets.mapleclient.net/api/v1/client/cosmetics/cape_draft_1/sprite?v=stale',
        primary_texture_url:
          'https://assets.mapleclient.net/api/v1/client/cosmetics/cape_draft_1/textures/0?v=stale',
        model_url:
          'https://assets.mapleclient.net/api/v1/client/cosmetics/cape_draft_1/model?v=stale',
      },
    },
    resolveAssetBaseUrl(cfg),
  );

  assert.ok(draftMeta.modelUrl.startsWith('https://mapleclient.net/api/v1/client/cosmetics/cape_draft_1/model?v='));
  assert.ok(draftMeta.textureUrl?.startsWith('https://mapleclient.net/api/v1/client/cosmetics/cape_draft_1/textures/0?v='));
  assert.ok(draftMeta.animationSpriteUrl?.startsWith('https://mapleclient.net/api/v1/client/cosmetics/cape_draft_1/sprite?v='));
  assert.ok(draftMeta.previewImageUrl?.startsWith('https://mapleclient.net/api/v1/client/cosmetics/cape_draft_1/preview?v='));
  for (const url of [draftMeta.modelUrl, draftMeta.textureUrl, draftMeta.animationSpriteUrl, draftMeta.previewImageUrl]) {
    assert.ok(!url?.includes('assets.mapleclient.net'), `Unexpected CDN host on API proxy URL: ${url}`);
  }

  // Published animated cape keeps genuine R2 URLs while healing misrouted /api/ URLs
  const pubMeta = buildCosmeticAssetMetadata(
    {
      id: 'cape_pub_1',
      category: 'cloaks',
      isPublished: true,
      bbmodel,
      storedMeta: {
        storage_backend: 'r2',
        model_url: 'https://assets.mapleclient.net/cosmetics/cape_pub_1/models/v1.bbmodel',
        animation_sprite_url: 'https://assets.mapleclient.net/cosmetics/cape_pub_1/sprites/0-abc123.png',
        textures_manifest_json: JSON.stringify([
          {
            index: 0,
            id: '0',
            name: 'cape.png',
            contentType: 'image/png',
            byteLength: 100,
            sha256: 'abc123def456abc123def456abc123def456abc123def456abc123def456abc1',
            url: 'https://assets.mapleclient.net/cosmetics/cape_pub_1/sprites/0-abc123.png',
            storageKey: 'cosmetics/cape_pub_1/sprites/0-abc123.png',
            animated: true,
          },
        ]),
        is_animated: 1,
        animation_metadata_json: JSON.stringify({
          frameWidth: 64,
          frameHeight: 32,
          frameCount: 4,
          frameTimeMs: 100,
          loop: true,
        }),
      },
    },
    resolveAssetBaseUrl(cfg),
  );
  assert.equal(pubMeta.modelUrl, 'https://assets.mapleclient.net/cosmetics/cape_pub_1/models/v1.bbmodel');
  assert.equal(pubMeta.animationSpriteUrl, 'https://assets.mapleclient.net/cosmetics/cape_pub_1/sprites/0-abc123.png');
  assert.equal(pubMeta.textureUrl, 'https://assets.mapleclient.net/cosmetics/cape_pub_1/sprites/0-abc123.png');

  // Stored-row summary builder heals stale misrouted /api/ URLs on assets.mapleclient.net
  const healedRow = buildCosmeticAssetMetadataFromStoredRow(
    {
      id: 'cape_stale_pub',
      is_published: 1,
      asset_version: '112233445566',
      model_sha256: '1122334455667788990011223344556677889900112233445566778899001122',
      model_url: 'https://assets.mapleclient.net/api/v1/client/cosmetics/cape_stale_pub/model?v=112233445566',
      primary_texture_sha256: 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899',
      primary_texture_url: 'https://assets.mapleclient.net/api/v1/client/cosmetics/cape_stale_pub/textures/0?v=aabbccddeeff',
      is_animated: 1,
      animation_sprite_sha256: 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899',
      animation_sprite_url: 'https://assets.mapleclient.net/api/v1/client/cosmetics/cape_stale_pub/sprite?v=aabbccddeeff',
    },
    'https://assets.mapleclient.net', // even if called with a CDN host directly!
  );
  assert.ok(healedRow);
  assert.equal(healedRow.modelUrl, '/api/v1/client/cosmetics/cape_stale_pub/model?v=112233445566');
  assert.equal(healedRow.textureUrl, '/api/v1/client/cosmetics/cape_stale_pub/textures/0?v=aabbccddeeff');
  assert.equal(healedRow.animationSpriteUrl, '/api/v1/client/cosmetics/cape_stale_pub/sprite?v=aabbccddeeff');
});

test('resolveStaffCapePreviewSources prioritizes valid sprite, falls back to embedded full-res texture, and excludes thumbnails', () => {
  const animDataUri = makePngDataUri(64, 128);
  const staticDataUri = makePngDataUri(64, 32);

  // Unpublished animated cape: API sprite URL becomes same-origin relative path, embedded data URI is fallback
  const draftAnim = resolveStaffCapePreviewSources({
    isPublished: false,
    isAnimated: true,
    animationSpriteUrl: 'https://mapleclient.net/api/v1/client/cosmetics/c1/sprite?v=abc123',
    textureUrl: 'https://mapleclient.net/api/v1/client/cosmetics/c1/textures/0?v=abc123',
    thumbnailUrl: 'https://mapleclient.net/api/v1/client/cosmetics/c1/thumbnail?v=thumb',
    previewImageUrl: 'https://mapleclient.net/api/v1/client/cosmetics/c1/preview?v=prev',
    embeddedTextureSource: animDataUri,
  });
  assert.equal(draftAnim.src, '/api/v1/client/cosmetics/c1/sprite?v=abc123');
  assert.deepEqual(draftAnim.fallbackSrcs, [
    animDataUri,
    '/api/v1/client/cosmetics/c1/textures/0?v=abc123',
  ]);

  // Misrouted assets.mapleclient.net/api/... sprite URL is dropped in favor of embedded full-res texture
  const misrouted = resolveStaffCapePreviewSources({
    isPublished: false,
    isAnimated: true,
    animationSpriteUrl: 'https://assets.mapleclient.net/api/v1/client/cosmetics/c1/sprite?v=abc123',
    textureUrl: 'https://assets.mapleclient.net/api/v1/client/cosmetics/c1/textures/0?v=abc123',
    thumbnailUrl: 'https://assets.mapleclient.net/cosmetics/c1/thumbnails/thumb.png',
    previewImageUrl: 'https://assets.mapleclient.net/cosmetics/c1/previews/prev.png',
    embeddedTextureSource: animDataUri,
  });
  assert.equal(misrouted.src, animDataUri);
  assert.deepEqual(misrouted.fallbackSrcs, []);

  // Published animated cape keeps R2 sprite URL first and embedded texture as fallback
  const pubAnim = resolveStaffCapePreviewSources({
    isPublished: true,
    isAnimated: true,
    animationSpriteUrl: 'https://assets.mapleclient.net/cosmetics/c2/sprites/0-def.png',
    textureUrl: 'https://assets.mapleclient.net/cosmetics/c2/sprites/0-def.png',
    thumbnailUrl: 'https://assets.mapleclient.net/cosmetics/c2/thumbnails/t.png',
    previewImageUrl: 'https://assets.mapleclient.net/cosmetics/c2/previews/p.png',
    embeddedTextureSource: animDataUri,
  });
  assert.equal(pubAnim.src, 'https://assets.mapleclient.net/cosmetics/c2/sprites/0-def.png');
  assert.deepEqual(pubAnim.fallbackSrcs, [animDataUri]);

  // Thumbnails and preview URLs are NEVER used even when nothing else is present
  const thumbOnly = resolveStaffCapePreviewSources({
    isPublished: true,
    isAnimated: true,
    animationSpriteUrl: 'https://assets.mapleclient.net/cosmetics/c3/thumbnails/t.png',
    textureUrl: 'https://mapleclient.net/api/v1/client/cosmetics/c3/preview?v=1',
    thumbnailUrl: 'https://assets.mapleclient.net/cosmetics/c3/thumbnails/t.png',
    previewImageUrl: 'https://mapleclient.net/api/v1/client/cosmetics/c3/preview?v=1',
    embeddedTextureSource: null,
  });
  assert.equal(thumbOnly.src, '');
  assert.deepEqual(thumbOnly.fallbackSrcs, []);

  // Static cape uses embedded full-res texture first, then textureUrl
  const staticCape = resolveStaffCapePreviewSources({
    isPublished: true,
    isAnimated: false,
    textureUrl: 'https://assets.mapleclient.net/cosmetics/c4/textures/0-aaa.png',
    thumbnailUrl: 'https://assets.mapleclient.net/cosmetics/c4/thumbnails/t.png',
    embeddedTextureSource: staticDataUri,
  });
  assert.equal(staticCape.src, staticDataUri);
  assert.deepEqual(staticCape.fallbackSrcs, [
    'https://assets.mapleclient.net/cosmetics/c4/textures/0-aaa.png',
  ]);
});

test('loadCapeTextureImage immediately falls back to embedded full-res sprite sheet on 404/401', async () => {
  const origImage = globalThis.Image;
  const attempts: string[] = [];
  const animDataUri = makePngDataUri(64, 128);

  class MockImage {
    decoding = 'async';
    crossOrigin = '';
    naturalWidth = 64;
    naturalHeight = 128;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      if (value) {
        queueMicrotask(() => this.onload?.());
      }
    }
  }
  globalThis.Image = MockImage as unknown as typeof Image;

  try {
    const resolved = resolveStaffCapePreviewSources({
      isPublished: false,
      isAnimated: true,
      animationSpriteUrl: 'https://mapleclient.net/api/v1/client/cosmetics/c5/sprite?v=missing',
      embeddedTextureSource: animDataUri,
    });

    const loaded = await loadCapeTextureImage([resolved.src, ...resolved.fallbackSrcs], {
      retries: 2,
      retryDelayMs: 5,
      fetchImpl: (async (input: RequestInfo | URL) => {
        attempts.push(String(input));
        return new Response('not found', {status: 404, headers: {'content-type': 'text/html'}});
      }) as typeof fetch,
      createObjectUrl: () => 'blob:unused',
      revokeObjectUrl: () => {},
    });

    // Only 1 attempt on 404 (no wasted retries), then fell back immediately to embedded sprite sheet
    assert.deepEqual(attempts, ['/api/v1/client/cosmetics/c5/sprite?v=missing']);
    assert.equal(loaded.sourceUrl, animDataUri);
    assert.equal(loaded.naturalWidth, 64);
    assert.equal(loaded.naturalHeight, 128);

    // Verify animation metadata still slices all 4 frames cleanly
    const frameCfg = resolveCapeFrameConfig(loaded.naturalWidth, loaded.naturalHeight, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 4,
      frameTimeMs: 100,
      loop: true,
    });
    assert.equal(frameCfg.isAnimated, true);
    assert.equal(frameCfg.frameCount, 4);
  } finally {
    globalThis.Image = origImage;
  }
});

test('End-to-end: unpublished animated capes stay auth-protected for staff while published animated capes use R2', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-cape-cdn-test-'));
  const sqlitePath = path.join(tmpDir, 'test.sqlite');
  const cfg = makeTestConfig(sqlitePath);
  const db = createDatabase(cfg);
  const mockR2 = createMockR2Fetch();
  const r2Client = createR2StorageClient(cfg.r2, {fetchImpl: mockR2.fetchImpl});

  const {app} = await createMapleApiApp({config: cfg, db, r2Client});
  const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(srv.address() as {port: number}).port}`;

  try {
    // Register admin and regular user
    const adminReg = await registerWithEmail(db, {
      email: 'admin@mapleclient.net',
      handle: 'maple_admin',
      password: 'StrongPassword!12345',
    });
    assert.equal(adminReg.ok, true);
    if (!adminReg.ok) return;
    await db.execute(`UPDATE maple_users SET role = 'admin' WHERE id = $1`, [adminReg.account.id]);

    const userReg = await registerWithEmail(db, {
      email: 'player@example.com',
      handle: 'maple_player',
      password: 'StrongPassword!12345',
    });
    assert.equal(userReg.ok, true);
    if (!userReg.ok) return;

    const adminSession = await createSession(db, adminReg.account.id, {userAgent: 'test'});
    const userSession = await createSession(db, userReg.account.id, {userAgent: 'test'});

    const animPng = makePngDataUri(64, 128);
    const animMeta = {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 4,
      frameTimeMs: 100,
      loop: true,
    };

    // 1. Unpublished animated cape
    const draftRes = await createStoreCosmetic(
      db,
      {userId: adminReg.account.id, handle: adminReg.account.handle, role: 'admin'},
      {
        name: 'Unpublished Ember Cape',
        category: 'cloaks',
        description: 'Draft animated cape',
        priceShards: 500,
        capeImageData: animPng,
        capeFilename: 'ember.png',
        capeMode: 'animated',
        animationMetadata: animMeta,
        isPublished: false,
        assetBaseUrl: resolveAssetBaseUrl(cfg),
        r2Client,
      },
    );
    assert.equal(draftRes.ok, true);
    if (!draftRes.ok) return;
    assert.equal(draftRes.cosmetic.storageBackend, 'database');
    assert.ok(
      draftRes.cosmetic.animationSpriteUrl?.startsWith('https://mapleclient.net/api/v1/client/cosmetics/'),
      `Draft sprite URL must use canonical APP_URL, got ${draftRes.cosmetic.animationSpriteUrl}`,
    );
    assert.ok(!draftRes.cosmetic.animationSpriteUrl?.includes('assets.mapleclient.net'));

    const draftPath = `/api/v1/client/cosmetics/${encodeURIComponent(draftRes.cosmetic.id)}/sprite`;

    // Unauthenticated -> 401
    const unauthRes = await fetch(`${baseUrl}${draftPath}`);
    assert.equal(unauthRes.status, 401);
    assert.equal(unauthRes.headers.get('access-control-allow-origin'), null);

    // Regular non-owner user -> 403
    const userRes = await fetch(`${baseUrl}${draftPath}`, {
      headers: {Cookie: `${SESSION_COOKIE_NAME}=${userSession.token}`},
    });
    assert.equal(userRes.status, 403);
    assert.equal(userRes.headers.get('access-control-allow-origin'), null);

    // Authenticated staff -> 200 image/png (private, no-store, no wildcard CORS)
    const staffRes = await fetch(`${baseUrl}${draftPath}`, {
      headers: {Cookie: `${SESSION_COOKIE_NAME}=${adminSession.token}`},
    });
    assert.equal(staffRes.status, 200);
    assert.equal(staffRes.headers.get('content-type'), 'image/png');
    assert.equal(staffRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(staffRes.headers.get('access-control-allow-origin'), null);

    // CSRF protection remains enforced on staff cosmetic write endpoints
    const csrfBlockedRes = await fetch(`${baseUrl}/api/v1/staff/cosmetics`, {
      method: 'POST',
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=${adminSession.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({name: 'Should Fail CSRF'}),
    });
    assert.equal(csrfBlockedRes.status, 403);

    // 2. Published animated cape -> uploaded to R2 & served with public R2 URL
    const pubRes = await createStoreCosmetic(
      db,
      {userId: adminReg.account.id, handle: adminReg.account.handle, role: 'admin'},
      {
        name: 'Published Frost Cape',
        category: 'cloaks',
        description: 'Live animated cape',
        priceShards: 800,
        capeImageData: animPng,
        capeFilename: 'frost.png',
        capeMode: 'animated',
        animationMetadata: animMeta,
        isPublished: true,
        assetBaseUrl: resolveAssetBaseUrl(cfg),
        r2Client,
      },
    );
    assert.equal(pubRes.ok, true);
    if (!pubRes.ok) return;
    assert.equal(pubRes.cosmetic.storageBackend, 'r2');
    assert.ok(pubRes.cosmetic.animationSpriteUrl?.startsWith('https://assets.mapleclient.net/cosmetics/'));
    assert.ok(pubRes.cosmetic.animationSpriteUrl?.includes('/sprites/'));

    // Staff list endpoint returns full embedded texture + clean separated URLs
    const staffListRes = await fetch(`${baseUrl}/api/v1/staff/cosmetics`, {
      headers: {Cookie: `${SESSION_COOKIE_NAME}=${adminSession.token}`},
    });
    assert.equal(staffListRes.status, 200);
    const staffListJson = (await staffListRes.json()) as {
      cosmetics: Array<{
        id: string;
        isPublished: boolean;
        animationSpriteUrl: string | null;
        bbmodel: {textures: Array<{source?: string}>};
      }>;
    };
    const draftInList = staffListJson.cosmetics.find((c) => c.id === draftRes.cosmetic.id);
    assert.ok(draftInList);
    assert.ok(draftInList.animationSpriteUrl?.startsWith('https://mapleclient.net/api/v1/client/cosmetics/'));
    assert.ok(draftInList.bbmodel.textures[0]?.source?.startsWith('data:image/png;base64,'));
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
