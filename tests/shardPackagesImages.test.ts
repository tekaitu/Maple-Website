import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import {loadServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runStartupMigrationsAndSeed} from '../server/db/migrations.ts';
import {
  MAX_SHARD_PACKAGE_IMAGE_BYTES,
  buildShardPackageImageUrl,
  getShardPackageImageBlob,
  isOwnShardPackageImageUrl,
  listShardPackages,
  parseOwnShardPackageImageId,
  parseShardPackageDataUrl,
  upsertShardPackage,
  validateShardPackageImageUrl,
} from '../server/services/shardPackagesRepo.ts';
import {
  estimateDataUrlBytes,
  formatBytesShort,
  isInternalPackageImageUrl,
  isSupportedShardPackageImageFile,
} from '../src/lib/shardPackageImage.ts';

// Minimal valid 1x1 PNG bytes (67 bytes)
const VALID_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const VALID_PNG_DATA_URL = `data:image/png;base64,${VALID_PNG_BYTES.toString('base64')}`;

// Minimal valid JPEG header + padding (>= 12 bytes)
const VALID_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0xff, 0xd9,
]);
const VALID_JPEG_DATA_URL = `data:image/jpg;base64,${VALID_JPEG_BYTES.toString('base64')}`;

// Minimal valid WebP header + padding (>= 12 bytes)
const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);
const VALID_WEBP_DATA_URL = `data:image/webp;base64,${VALID_WEBP_BYTES.toString('base64')}`;

async function createTestDb() {
  const baseConfig = loadServerConfig();
  const config = {
    ...baseConfig,
    nodeEnv: 'test' as const,
    isProduction: false,
    databaseUrl: null,
    databaseRequired: false,
    sqlitePath: ':memory:',
    sessionSecret: 'test-secret-0123456789abcdef0123456789abcdef',
  };
  const db = createDatabase(config);
  await runStartupMigrationsAndSeed(db, async () => {});
  return {db, config};
}

test('parseShardPackageDataUrl accepts valid PNG/JPEG/WebP and normalizes image/jpg & whitespace', () => {
  const png = parseShardPackageDataUrl(VALID_PNG_DATA_URL);
  assert.equal(png.ok, true);
  if (png.ok) {
    assert.equal(png.mimeType, 'image/png');
    assert.deepEqual(png.buffer, VALID_PNG_BYTES);
  }

  const jpgWithWhitespace = VALID_JPEG_DATA_URL.slice(0, 26) + '\n  ' + VALID_JPEG_DATA_URL.slice(26);
  const jpg = parseShardPackageDataUrl(jpgWithWhitespace);
  assert.equal(jpg.ok, true);
  if (jpg.ok) {
    assert.equal(jpg.mimeType, 'image/jpeg');
    assert.ok(jpg.normalizedDataUrl.startsWith('data:image/jpeg;base64,'));
  }

  const webp = parseShardPackageDataUrl(VALID_WEBP_DATA_URL);
  assert.equal(webp.ok, true);
  if (webp.ok) {
    assert.equal(webp.mimeType, 'image/webp');
  }
});

test('parseShardPackageDataUrl rejects SVG, spoofed magic bytes, corrupt base64, and oversized blobs', () => {
  assert.equal(
    parseShardPackageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').ok,
    false,
  );
  assert.equal(
    parseShardPackageDataUrl(`data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`).ok,
    false,
  );
  assert.equal(parseShardPackageDataUrl('data:image/png;base64,not!valid!b64').ok, false);
  assert.equal(parseShardPackageDataUrl('data:image/png;base64,AAAA').ok, false);

  const oversized = Buffer.alloc(MAX_SHARD_PACKAGE_IMAGE_BYTES + 100);
  VALID_PNG_BYTES.copy(oversized, 0);
  assert.equal(
    parseShardPackageDataUrl(`data:image/png;base64,${oversized.toString('base64')}`).ok,
    false,
  );
});

test('validateShardPackageImageUrl validates external URLs, relative paths, and empty inputs', () => {
  assert.deepEqual(validateShardPackageImageUrl(null), {ok: true, value: null});
  assert.deepEqual(validateShardPackageImageUrl('   '), {ok: true, value: null});
  assert.deepEqual(validateShardPackageImageUrl('/assets/shards.png'), {
    ok: true,
    value: '/assets/shards.png',
  });
  assert.equal(validateShardPackageImageUrl('https://cdn.example.com/shards.png').ok, true);
  assert.equal(validateShardPackageImageUrl('http://cdn.example.com/shards.png').ok, true);
  assert.equal(validateShardPackageImageUrl('//evil.example.com/x.png').ok, false);
  assert.equal(validateShardPackageImageUrl('javascript:alert(1)').ok, false);
  assert.equal(validateShardPackageImageUrl('not-a-url').ok, false);
});

test('own shard package image URL helpers round-trip safely', () => {
  const url = buildShardPackageImageUrl('bundle-1200', 'abc123');
  assert.equal(url, '/api/v1/public/shard-packages/bundle-1200/image?v=abc123');
  assert.equal(parseOwnShardPackageImageId(url), 'bundle-1200');
  assert.equal(isOwnShardPackageImageUrl(url, 'bundle-1200'), true);
  assert.equal(isOwnShardPackageImageUrl(url, 'bundle-3000'), false);
  assert.equal(isOwnShardPackageImageUrl('https://example.com/a.png'), false);
  assert.equal(isInternalPackageImageUrl(url), true);
  assert.equal(isInternalPackageImageUrl('https://example.com/a.png'), false);
});

test('client image helper accepts legacy MIME types and empty MIME with valid extension', () => {
  assert.equal(isSupportedShardPackageImageFile({type: 'image/png', name: 'a.png'}), true);
  assert.equal(isSupportedShardPackageImageFile({type: 'image/jpg', name: 'a.jpg'}), true);
  assert.equal(isSupportedShardPackageImageFile({type: 'image/pjpeg', name: 'a.jpeg'}), true);
  assert.equal(isSupportedShardPackageImageFile({type: '', name: 'render.WEBP'}), true);
  assert.equal(isSupportedShardPackageImageFile({type: 'application/octet-stream', name: 'p.png'}), true);
  assert.equal(isSupportedShardPackageImageFile({type: 'image/svg+xml', name: 'bad.svg'}), false);
  assert.equal(isSupportedShardPackageImageFile({type: '', name: 'notes.txt'}), false);
  assert.equal(estimateDataUrlBytes(VALID_PNG_DATA_URL), VALID_PNG_BYTES.length);
  assert.equal(formatBytesShort(1536), '2 KB');
});

test('shard package image upload, preserve-on-edit, replace, external URL, and reset work end-to-end', async () => {
  const {db} = await createTestDb();
  try {
    // 1. Upload PNG image on an existing default package
    const uploaded = await upsertShardPackage(
      db,
      {userId: 'staff-1', role: 'admin'},
      {
        name: '1,200 Shards Pack',
        description: 'Custom PNG artwork',
        shardsAmount: 1200,
        bonusShards: 100,
        priceCents: 700,
        imageUrl: VALID_PNG_DATA_URL,
        isFeatured: false,
        isPublished: true,
        sortOrder: 10,
      },
      'bundle-1200',
    );
    assert.equal(uploaded.ok, true);
    if (!uploaded.ok) return;
    assert.ok(uploaded.pkg.imageUrl);
    assert.equal(uploaded.pkg.imageUrl.startsWith('data:'), false);
    assert.equal(isOwnShardPackageImageUrl(uploaded.pkg.imageUrl, 'bundle-1200'), true);

    const blob1 = await getShardPackageImageBlob(db, 'bundle-1200');
    assert.ok(blob1);
    assert.equal(blob1.mimeType, 'image/png');
    assert.deepEqual(blob1.buffer, VALID_PNG_BYTES);

    // 2. Edit price/name while echoing back the DTO's own imageUrl -> preserves original image bytes!
    const edited = await upsertShardPackage(
      db,
      {userId: 'staff-1', role: 'admin'},
      {
        name: '1,200 Shards Starter',
        description: 'Updated text',
        shardsAmount: 1200,
        bonusShards: 150,
        priceCents: 650,
        imageUrl: uploaded.pkg.imageUrl,
        isFeatured: true,
        isPublished: true,
        sortOrder: 10,
      },
      'bundle-1200',
    );
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    assert.equal(edited.pkg.imageUrl, uploaded.pkg.imageUrl);
    const blob2 = await getShardPackageImageBlob(db, 'bundle-1200');
    assert.ok(blob2);
    assert.deepEqual(blob2.buffer, VALID_PNG_BYTES);

    // 3. Reject reusing another package's internal image URL
    const crossRef = await upsertShardPackage(
      db,
      {userId: 'staff-1', role: 'admin'},
      {
        name: '3,000 Shards Pack',
        shardsAmount: 3000,
        priceCents: 1750,
        imageUrl: uploaded.pkg.imageUrl,
      },
      'bundle-3000',
    );
    assert.equal(crossRef.ok, false);

    // 4. Replace image with WebP -> updates bytes and cache-busting query version
    const replaced = await upsertShardPackage(
      db,
      {userId: 'staff-1', role: 'admin'},
      {
        name: '1,200 Shards Starter',
        shardsAmount: 1200,
        priceCents: 650,
        imageUrl: VALID_WEBP_DATA_URL,
        isPublished: true,
      },
      'bundle-1200',
    );
    assert.equal(replaced.ok, true);
    if (!replaced.ok) return;
    assert.notEqual(replaced.pkg.imageUrl, uploaded.pkg.imageUrl);
    const blob3 = await getShardPackageImageBlob(db, 'bundle-1200');
    assert.ok(blob3);
    assert.equal(blob3.mimeType, 'image/webp');
    assert.deepEqual(blob3.buffer, VALID_WEBP_BYTES);

    // 5. Switch to external URL
    const ext = await upsertShardPackage(
      db,
      {userId: 'staff-1', role: 'admin'},
      {
        name: '1,200 Shards Starter',
        shardsAmount: 1200,
        priceCents: 650,
        imageUrl: 'https://cdn.example.com/shards-1200.png',
        isPublished: true,
      },
      'bundle-1200',
    );
    assert.equal(ext.ok, true);
    if (!ext.ok) return;
    assert.equal(ext.pkg.imageUrl, 'https://cdn.example.com/shards-1200.png');
    assert.equal(await getShardPackageImageBlob(db, 'bundle-1200'), null);

    // 6. Reset to default artwork (null)
    const cleared = await upsertShardPackage(
      db,
      {userId: 'staff-1', role: 'admin'},
      {
        name: '1,200 Shards Starter',
        shardsAmount: 1200,
        priceCents: 650,
        imageUrl: null,
        isPublished: true,
      },
      'bundle-1200',
    );
    assert.equal(cleared.ok, true);
    if (!cleared.ok) return;
    assert.equal(cleared.pkg.imageUrl, null);
    const all = await listShardPackages(db, {includeUnpublished: true});
    assert.equal(all.find((p) => p.id === 'bundle-1200')?.imageUrl, null);
  } finally {
    await db.close();
  }
});

test('public HTTP routes serve shard package image bytes and keep catalog JSON compact', async () => {
  const {db, config} = await createTestDb();
  const saved = await upsertShardPackage(
    db,
    {userId: 'staff-1', role: 'admin'},
    {
      name: '1,200 Shards Pack',
      shardsAmount: 1200,
      priceCents: 700,
      imageUrl: VALID_PNG_DATA_URL,
      isPublished: true,
    },
    'bundle-1200',
  );
  assert.equal(saved.ok, true);
  if (!saved.ok || !saved.pkg.imageUrl) {
    await db.close();
    return;
  }

  const {app} = await createMapleApiApp({config, db});
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address() as {port: number};
    const base = `http://127.0.0.1:${addr.port}`;

    // Catalog returns compact URL, not raw data URI
    const catalogRes = await fetch(`${base}/api/v1/store/catalog`);
    assert.equal(catalogRes.status, 200);
    const catalogJson = (await catalogRes.json()) as {
      products: Array<{id: string; imageUrl: string | null}>;
    };
    const bundle = catalogJson.products.find((p) => p.id === 'bundle-1200');
    assert.ok(bundle?.imageUrl);
    assert.equal(bundle.imageUrl, saved.pkg.imageUrl);
    assert.equal(bundle.imageUrl.startsWith('data:'), false);

    // Public image endpoint serves verified PNG bytes with safe headers
    const imgRes = await fetch(`${base}${bundle.imageUrl}`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/png');
    assert.equal(imgRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(imgRes.headers.get('cache-control') ?? '', /immutable/);
    const imgBuf = Buffer.from(await imgRes.arrayBuffer());
    assert.deepEqual(imgBuf, VALID_PNG_BYTES);

    // Missing package returns 404
    const missingRes = await fetch(`${base}/api/v1/public/shard-packages/does-not-exist/image`);
    assert.equal(missingRes.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
