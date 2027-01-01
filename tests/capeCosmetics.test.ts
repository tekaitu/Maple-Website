import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {GifWriter} from 'omggif';
import {decode as decodePng} from 'fast-png';
import {
  buildCanonicalCapeBbmodel,
  CAPE_MAX_FILE_BYTES,
  computeCapeUvRect,
  GIF_UNSUPPORTED_CAPE_REASON,
  parsePngHeader,
  validateCapePngBytes,
} from '../shared/cape.ts';
import {
  convertGifToCapeSpriteSheet,
  GIF_CAPE_MAX_FRAMES,
  GIF_CAPE_MAX_INPUT_BYTES,
} from '../shared/gifCape.ts';
import {parseAndValidateBbmodel} from '../shared/bbmodel.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  createStoreCosmetic,
  listStoreCosmeticSummaries,
  purchaseStoreCosmeticWithShards,
  updateStoreCosmeticTexture,
} from '../server/services/cosmeticsRepo.ts';
import {createR2StorageClient} from '../server/services/r2Storage.ts';
import {ensureMinecraftEntitlementRow, registerWithEmail} from '../server/services/accountRepo.ts';
import {
  getLauncherSnapshot,
  lookupVerifiedPlayersForMod,
} from '../server/services/launcherRepo.ts';

function buildTestPngBuffer(
  width: number,
  height: number,
  options: {colorType?: number; bitDepth?: number; includeTrns?: boolean} = {},
): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = options.bitDepth ?? 8;
  ihdr[9] = options.colorType ?? 6; // RGBA by default

  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    return Buffer.concat([len, typeBuf, data, crc]);
  };

  const parts: Buffer[] = [sig, chunk('IHDR', ihdr)];
  if (options.includeTrns) {
    parts.push(chunk('tRNS', Buffer.from([0x00, 0xff])));
  }
  parts.push(chunk('IDAT', Buffer.from([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])));
  parts.push(Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]));
  return Buffer.concat(parts);
}

function toDataUri(buf: Buffer, mime = 'image/png'): string {
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function buildMockR2() {
  const objects = new Map<string, {body: Buffer; contentType: string; etag: string}>();
  let putCount = 0;

  const fetchImpl: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const parsed = new URL(urlStr);
    const key = parsed.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent).join('/');

    if (method === 'PUT') {
      putCount += 1;
      const bodyBuf =
        init?.body instanceof Uint8Array
          ? Buffer.from(init.body)
          : Buffer.from(String(init?.body ?? ''));
      const h = new Headers(init?.headers);
      const etag = `"${crypto.createHash('md5').update(bodyBuf).digest('hex')}"`;
      objects.set(key, {
        body: bodyBuf,
        contentType: h.get('content-type') || 'application/octet-stream',
        etag,
      });
      return new Response('', {status: 200, headers: {ETag: etag}});
    }
    if (method === 'DELETE') {
      objects.delete(key);
      return new Response('', {status: 204});
    }
    if (method === 'GET' || method === 'HEAD') {
      const obj = objects.get(key);
      if (!obj) return new Response('Not Found', {status: 404});
      return new Response(method === 'HEAD' ? null : new Uint8Array(obj.body), {
        status: 200,
        headers: {'Content-Type': obj.contentType, ETag: obj.etag},
      });
    }
    return new Response('Method Not Allowed', {status: 405});
  };

  const client = createR2StorageClient(
    {
      accountId: 'test-account',
      accessKeyId: 'test-access-key',
      secretAccessKey: 'test-secret-key',
      bucketName: 'maple-assets-test',
      publicBaseUrl: 'https://assets.mapleclient.net',
      configured: true,
      publicDeliveryConfigured: true,
      source: 'production',
      endpoint: 'https://test-account.r2.cloudflarestorage.com',
      missingKeys: [],
    },
    {fetchImpl},
  );

  return {client, objects, getPutCount: () => putCount};
}

test('parsePngHeader detects dimensions and alpha transparency accurately', () => {
  const rgba = buildTestPngBuffer(64, 32, {colorType: 6});
  const parsedRgba = parsePngHeader(rgba);
  assert.ok(parsedRgba);
  assert.equal(parsedRgba.width, 64);
  assert.equal(parsedRgba.height, 32);
  assert.equal(parsedRgba.hasAlpha, true);

  const rgbOpaque = buildTestPngBuffer(128, 64, {colorType: 2, includeTrns: false});
  const parsedRgb = parsePngHeader(rgbOpaque);
  assert.ok(parsedRgb);
  assert.equal(parsedRgb.hasAlpha, false);

  const indexedWithTrns = buildTestPngBuffer(64, 32, {colorType: 3, includeTrns: true});
  const parsedTrns = parsePngHeader(indexedWithTrns);
  assert.ok(parsedTrns);
  assert.equal(parsedTrns.hasAlpha, true);

  assert.equal(parsePngHeader(Buffer.from('not a png')), null);
});

test('validateCapePngBytes validates static/animated PNG capes and rejects GIF/invalid layouts', () => {
  // Static 64x32 RGBA
  const staticOk = validateCapePngBytes({
    bytes: buildTestPngBuffer(64, 32, {colorType: 6}),
    contentType: 'image/png',
    filename: 'autumn.png',
  });
  assert.equal(staticOk.ok, true);
  if (staticOk.ok) {
    assert.equal(staticOk.format, 'static_png');
    assert.equal(staticOk.isAnimated, false);
    assert.equal(staticOk.hasAlpha, true);
    assert.equal(staticOk.animationMetadata, null);
  }

  // Animated vertical 64x256 (8 frames of 64x32)
  const animOk = validateCapePngBytes({
    bytes: buildTestPngBuffer(64, 256, {colorType: 6}),
    contentType: 'image/png',
    filename: 'ember-anim.png',
    animationMetadata: {frameTimeMs: 80, loop: true},
  });
  assert.equal(animOk.ok, true);
  if (animOk.ok) {
    assert.equal(animOk.format, 'animated_png_vertical');
    assert.equal(animOk.isAnimated, true);
    assert.equal(animOk.frameWidth, 64);
    assert.equal(animOk.frameHeight, 32);
    assert.equal(animOk.frameCount, 8);
    assert.equal(animOk.frameTimeMs, 80);
    assert.equal(animOk.fps, 12.5);
  }

  // Explicit GIF rejected
  const gifBuf = Buffer.from('GIF89a\x40\x00\x20\x00\x00\x00\x00;', 'binary');
  const gifRejected = validateCapePngBytes({
    bytes: gifBuf,
    contentType: 'image/gif',
    filename: 'cape.gif',
  });
  assert.equal(gifRejected.ok, false);
  if (!gifRejected.ok) {
    assert.equal(gifRejected.error, GIF_UNSUPPORTED_CAPE_REASON);
  }

  // Spoofed GIF disguised as PNG rejected
  const spoofRejected = validateCapePngBytes({
    bytes: gifBuf,
    contentType: 'image/png',
    filename: 'sneaky.png',
  });
  assert.equal(spoofRejected.ok, false);
  if (!spoofRejected.ok) {
    assert.equal(spoofRejected.error, GIF_UNSUPPORTED_CAPE_REASON);
  }

  // Non-divisible vertical strip rejected
  const badStrip = validateCapePngBytes({
    bytes: buildTestPngBuffer(64, 100),
    contentType: 'image/png',
    mode: 'auto',
  });
  assert.equal(badStrip.ok, false);

  // Explicit frame mismatch rejected
  const badFrameCount = validateCapePngBytes({
    bytes: buildTestPngBuffer(64, 128),
    contentType: 'image/png',
    mode: 'animated',
    animationMetadata: {frameWidth: 64, frameHeight: 32, frameCount: 6, frameTimeMs: 100},
  });
  assert.equal(badFrameCount.ok, false);

  // Out-of-range frameTimeMs rejected
  const badTiming = validateCapePngBytes({
    bytes: buildTestPngBuffer(64, 128),
    contentType: 'image/png',
    animationMetadata: {frameTimeMs: 5},
  });
  assert.equal(badTiming.ok, false);

  // Oversized > 3MB rejected
  const oversized = Buffer.alloc(CAPE_MAX_FILE_BYTES + 16);
  buildTestPngBuffer(64, 32).copy(oversized, 0);
  const sizeRejected = validateCapePngBytes({
    bytes: oversized,
    contentType: 'image/png',
  });
  assert.equal(sizeRejected.ok, false);

  // Oversized dimensions rejected
  const hugeDims = validateCapePngBytes({
    bytes: buildTestPngBuffer(5000, 2500),
    contentType: 'image/png',
  });
  assert.equal(hugeDims.ok, false);
});

test('buildCanonicalCapeBbmodel produces valid .bbmodel preserving original PNG and Minecraft cape UV', () => {
  const pngUri = toDataUri(buildTestPngBuffer(128, 64));
  const model = buildCanonicalCapeBbmodel({
    name: 'Autumn HD Cape',
    pngDataUri: pngUri,
    frameWidth: 128,
    frameHeight: 64,
    textureName: 'autumn_hd.png',
  });
  const validated = parseAndValidateBbmodel(model);
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.summary.cubeCount, 1);
    assert.equal(validated.summary.textureCount, 1);
    assert.equal(validated.model.textures[0]?.source, pngUri);
  }
  const backUv = computeCapeUvRect(128, 64, 'back');
  assert.deepEqual(backUv, {sx: 2, sy: 2, sw: 20, sh: 32});
  const frontUv = computeCapeUvRect(128, 64, 'front');
  assert.deepEqual(frontUv, {sx: 24, sy: 2, sw: 20, sh: 32});
});

function buildTestGifBuffer(
  width: number,
  height: number,
  frames: Array<{
    pixels: number[]; // palette indices length = width * height
    delayCs?: number; // centiseconds (10ms units)
    disposal?: number; // 0, 1, 2, 3
    transparent?: number;
  }>,
  options: {
    palette?: number[]; // 24-bit RGB ints, length power of 2
    loop?: number; // 0 = infinite
  } = {},
): Buffer {
  const palette = options.palette ?? [
    0x000000, // 0: transparent
    0xff0000, // 1: red
    0x00ff00, // 2: green
    0x0000ff, // 3: blue
  ];
  const estimatedSize = Math.max(4096, width * height * Math.max(1, frames.length) * 2);
  const out = Buffer.alloc(estimatedSize);
  const writer = new GifWriter(out, width, height, {
    palette,
    loop: options.loop ?? 0,
  });
  for (const frame of frames) {
    writer.addFrame(0, 0, width, height, frame.pixels, {
      delay: frame.delayCs ?? 10,
      disposal: frame.disposal ?? 0,
      transparent: frame.transparent,
    });
  }
  return out.subarray(0, writer.end());
}

function getPixelRgba(
  decoded: {width: number; data: Uint8Array | Uint16Array; channels: number},
  x: number,
  y: number,
): [number, number, number, number] {
  const idx = (y * decoded.width + x) * decoded.channels;
  return [
    decoded.data[idx] ?? 0,
    decoded.data[idx + 1] ?? 0,
    decoded.data[idx + 2] ?? 0,
    decoded.channels >= 4 ? (decoded.data[idx + 3] ?? 255) : 255,
  ];
}

test('convertGifToCapeSpriteSheet decodes animated transparent GIF with variable delays losslessly', () => {
  const w = 64;
  const h = 32;
  const f0 = new Array(w * h).fill(0); // transparent
  f0[1 * w + 1] = 1; // red pixel
  const f1 = new Array(w * h).fill(0);
  f1[1 * w + 1] = 2; // green pixel
  const f2 = new Array(w * h).fill(0);
  f2[1 * w + 1] = 3; // blue pixel

  const gif = buildTestGifBuffer(w, h, [
    {pixels: f0, delayCs: 10, disposal: 2, transparent: 0}, // 100ms
    {pixels: f1, delayCs: 20, disposal: 2, transparent: 0}, // 200ms
    {pixels: f2, delayCs: 8, disposal: 2, transparent: 0},  // 80ms
  ]);

  const res = convertGifToCapeSpriteSheet(gif);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.isAnimated, true);
  assert.equal(res.frameWidth, 64);
  assert.equal(res.frameHeight, 32);
  assert.equal(res.width, 64);
  assert.equal(res.height, 96);
  assert.equal(res.frameCount, 3);
  assert.equal(res.hasAlpha, true);
  assert.equal(res.hasVariableTiming, true);
  assert.deepEqual(res.frameDelaysMs, [100, 200, 80]);
  assert.equal(res.frameTimeMs, 127); // Math.round((100+200+80)/3)
  assert.equal(res.loop, true);
  assert.deepEqual(res.animationMetadata, {
    frameWidth: 64,
    frameHeight: 32,
    frameCount: 3,
    frameTimeMs: 127,
    frameDelaysMs: [100, 200, 80],
    loop: true,
  });

  const decoded = decodePng(res.pngBytes);
  assert.equal(decoded.width, 64);
  assert.equal(decoded.height, 96);
  assert.equal(decoded.channels, 4);
  assert.deepEqual(getPixelRgba(decoded, 0, 0), [0, 0, 0, 0]);
  assert.deepEqual(getPixelRgba(decoded, 1, 1), [255, 0, 0, 255]);
  assert.deepEqual(getPixelRgba(decoded, 1, 33), [0, 255, 0, 255]);
  assert.deepEqual(getPixelRgba(decoded, 1, 65), [0, 0, 255, 255]);
});

test('convertGifToCapeSpriteSheet handles disposal methods 1 (keep), 2 (clear), and 3 (restore previous)', () => {
  const w = 64;
  const h = 32;

  // Frame 0: paint (2,2) red, disposal 1 (do not dispose)
  const f0 = new Array(w * h).fill(0);
  f0[2 * w + 2] = 1;

  // Frame 1: paint (4,2) green (leaving (2,2) transparent), disposal 2 (clear to transparent)
  const f1 = new Array(w * h).fill(0);
  f1[2 * w + 4] = 2;

  // Frame 2: paint (6,2) blue, disposal 3 (restore to previous -> transparent)
  const f2 = new Array(w * h).fill(0);
  f2[2 * w + 6] = 3;

  // Frame 3: all transparent -> should see empty canvas because frame 2 restored previous cleared canvas
  const f3 = new Array(w * h).fill(0);

  const gif = buildTestGifBuffer(w, h, [
    {pixels: f0, delayCs: 10, disposal: 1, transparent: 0},
    {pixels: f1, delayCs: 10, disposal: 2, transparent: 0},
    {pixels: f2, delayCs: 10, disposal: 3, transparent: 0},
    {pixels: f3, delayCs: 10, disposal: 1, transparent: 0},
  ]);

  const res = convertGifToCapeSpriteSheet(gif);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const decoded = decodePng(res.pngBytes);
  // Frame 0: (2,2) is red
  assert.deepEqual(getPixelRgba(decoded, 2, 2), [255, 0, 0, 255]);
  // Frame 1 (y+32): disposal 1 kept (2,2) red AND drew (4,2) green
  assert.deepEqual(getPixelRgba(decoded, 2, 32 + 2), [255, 0, 0, 255]);
  assert.deepEqual(getPixelRgba(decoded, 4, 32 + 2), [0, 255, 0, 255]);
  // Frame 2 (y+64): disposal 2 cleared frame 1's rect to transparent, leaving only (6,2) blue
  assert.deepEqual(getPixelRgba(decoded, 2, 64 + 2), [0, 0, 0, 0]);
  assert.deepEqual(getPixelRgba(decoded, 4, 64 + 2), [0, 0, 0, 0]);
  assert.deepEqual(getPixelRgba(decoded, 6, 64 + 2), [0, 0, 255, 255]);
  // Frame 3 (y+96): disposal 3 restored canvas before frame 2 -> (6,2) is transparent again
  assert.deepEqual(getPixelRgba(decoded, 6, 96 + 2), [0, 0, 0, 0]);

  // Also verify disposal 3 restoring a NON-empty previous canvas!
  const base = new Array(w * h).fill(0);
  base[5 * w + 5] = 1; // red base kept by disposal 1
  const tempOverlay = new Array(w * h).fill(0);
  tempOverlay[5 * w + 5] = 2; // green temporary override with disposal 3
  const afterOverlay = new Array(w * h).fill(0); // transparent -> should reveal restored red base!

  const restoreGif = buildTestGifBuffer(w, h, [
    {pixels: base, delayCs: 10, disposal: 1, transparent: 0},
    {pixels: tempOverlay, delayCs: 10, disposal: 3, transparent: 0},
    {pixels: afterOverlay, delayCs: 10, disposal: 1, transparent: 0},
  ]);
  const restoreRes = convertGifToCapeSpriteSheet(restoreGif);
  assert.equal(restoreRes.ok, true);
  if (!restoreRes.ok) return;
  const restored = decodePng(restoreRes.pngBytes);
  assert.deepEqual(getPixelRgba(restored, 5, 5), [255, 0, 0, 255]); // frame 0: red
  assert.deepEqual(getPixelRgba(restored, 5, 32 + 5), [0, 255, 0, 255]); // frame 1: green
  assert.deepEqual(getPixelRgba(restored, 5, 64 + 5), [255, 0, 0, 255]); // frame 2: red restored!
});

test('convertGifToCapeSpriteSheet converts single-frame GIF to static PNG and enforces resource limits', () => {
  // Single-frame static GIF
  const staticPixels = new Array(64 * 32).fill(1);
  const staticGif = buildTestGifBuffer(64, 32, [{pixels: staticPixels, delayCs: 10}]);
  const staticRes = convertGifToCapeSpriteSheet(staticGif);
  assert.equal(staticRes.ok, true);
  if (staticRes.ok) {
    assert.equal(staticRes.isAnimated, false);
    assert.equal(staticRes.animationMetadata, null);
    assert.equal(staticRes.width, 64);
    assert.equal(staticRes.height, 32);
    assert.equal(staticRes.hasAlpha, false);
  }

  // Wrong aspect ratio rejected
  const badRatioGif = buildTestGifBuffer(64, 60, [{pixels: new Array(64 * 60).fill(1)}]);
  assert.equal(convertGifToCapeSpriteSheet(badRatioGif).ok, false);

  // Corrupt GIF header rejected
  assert.equal(convertGifToCapeSpriteSheet(Buffer.from('GIF89aINVALID')).ok, false);

  // Oversized input (> 3MB) rejected
  const huge = Buffer.alloc(GIF_CAPE_MAX_INPUT_BYTES + 32);
  huge.write('GIF89a', 0, 'ascii');
  assert.equal(convertGifToCapeSpriteSheet(huge).ok, false);

  // Too many frames (> 128) rejected
  const tinyFrame = new Array(64 * 32).fill(0);
  const tooManyFrames = buildTestGifBuffer(
    64,
    32,
    Array.from({length: GIF_CAPE_MAX_FRAMES + 1}, () => ({pixels: tinyFrame, delayCs: 10})),
  );
  const manyRes = convertGifToCapeSpriteSheet(tooManyFrames);
  assert.equal(manyRes.ok, false);

  // Decoded RGBA memory limit (> 32 MB): 1024x512x4 = 2 MB/frame -> 17 frames = 34 MB > 32 MB!
  // Craft a valid minimal multi-frame 1024x512 GIF header via GifWriter? Actually 1024x512x17 pixels is huge to allocate in JS,
  // so use 512x512 (1 MB/frame) — still fast, OR test totalHeight guard (>8192px): 512x256 * 33 frames = 8448px (>8192px)
  // Using sub-rect frames in omggif stays super fast and tiny in bytes while logical screen is 1024x512!
  const out = Buffer.alloc(16 * 1024);
  const writer = new GifWriter(out, 1024, 512, {palette: [0x000000, 0xff0000], loop: 0});
  for (let i = 0; i < 17; i += 1) {
    writer.addFrame(0, 0, 1, 1, [1], {delay: 10});
  }
  const overBudgetGif = out.subarray(0, writer.end());
  const budgetRes = convertGifToCapeSpriteSheet(overBudgetGif);
  assert.equal(budgetRes.ok, false);
  if (!budgetRes.ok) {
    assert.match(budgetRes.error, /32 MB|safety limit|exceeds/i);
  }
});

test('End-to-end cape upload (PNG & automatic GIF conversion) -> R2 -> DB -> Storefront summary -> Purchase -> Launcher & Mod APIs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-cape-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const db = await createDatabase({
    databaseUrl: '',
    sqlitePath: dbPath,
  });
  await runMigrations(db);
  const mockR2 = buildMockR2();

  try {
    const actor = {userId: 'usr_staff_1', handle: 'staffadmin', role: 'admin' as const};
    const staticPngBuf = buildTestPngBuffer(64, 32, {colorType: 6});
    const staticPngSha = crypto.createHash('sha256').update(staticPngBuf).digest('hex');

    // 1. Direct static cape PNG upload (no .bbmodel authored manually!)
    const staticRes = await createStoreCosmetic(db, actor, {
      name: 'Ember Static Cape',
      category: 'cloaks',
      description: 'Crisp static transparent cape uploaded as raw PNG.',
      priceShards: 250,
      priceUsdCents: 499,
      capeImageData: toDataUri(staticPngBuf),
      capeFilename: 'ember-static.png',
      capeMode: 'static',
      isPublished: true,
      assetBaseUrl: 'https://mapleclient.net',
      r2Client: mockR2.client,
    });
    assert.equal(staticRes.ok, true);
    if (!staticRes.ok) return;
    assert.equal(staticRes.cosmetic.isAnimated, false);
    assert.equal(staticRes.cosmetic.storageBackend, 'r2');
    assert.equal(staticRes.cosmetic.textureSha256, staticPngSha);
    assert.ok(staticRes.cosmetic.textureUrl?.startsWith('https://assets.mapleclient.net/cosmetics/'));

    // Verify original PNG bytes in R2 match byte-for-byte
    const storedTexKey = Array.from(mockR2.objects.keys()).find((k) => k.includes('/textures/0-'));
    assert.ok(storedTexKey);
    assert.deepEqual(mockR2.objects.get(storedTexKey)!.body, staticPngBuf);

    // 2. Direct animated vertical PNG sprite sheet upload
    const animPngBuf = buildTestPngBuffer(64, 256, {colorType: 6}); // 8 frames of 64x32
    const animPngSha = crypto.createHash('sha256').update(animPngBuf).digest('hex');
    const animRes = await createStoreCosmetic(db, actor, {
      name: 'Solaris Animated Cape',
      category: 'cloaks',
      description: 'Animated 8-frame vertical PNG cape sprite sheet.',
      priceShards: 500,
      priceUsdCents: 899,
      capeImageData: toDataUri(animPngBuf),
      capeFilename: 'solaris-anim.png',
      capeMode: 'animated',
      animationMetadata: {
        frameWidth: 64,
        frameHeight: 32,
        frameCount: 8,
        frameTimeMs: 80,
        loop: true,
      },
      isPublished: true,
      assetBaseUrl: 'https://mapleclient.net',
      r2Client: mockR2.client,
    });
    assert.equal(animRes.ok, true);
    if (!animRes.ok) return;
    assert.equal(animRes.cosmetic.isAnimated, true);
    assert.equal(animRes.cosmetic.storageBackend, 'r2');
    assert.equal(animRes.cosmetic.animationSpriteSha256, animPngSha);
    assert.ok(animRes.cosmetic.animationSpriteUrl?.includes('/sprites/'));
    assert.deepEqual(animRes.cosmetic.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 8,
      frameTimeMs: 80,
      loop: true,
    });

    // 3. Corrupt GIF upload rejected with ZERO additional R2 writes
    const putsBeforeInvalid = mockR2.getPutCount();
    const corruptGifBuf = Buffer.from('GIF89a\x40\x00\x20\x00\x00\x00\x00;', 'binary');
    const corruptGifUpload = await createStoreCosmetic(db, actor, {
      name: 'Bad GIF Cape',
      category: 'cloaks',
      description: 'Should be rejected cleanly.',
      priceShards: 100,
      priceUsdCents: null,
      capeImageData: toDataUri(corruptGifBuf, 'image/gif'),
      capeFilename: 'bad.gif',
      isPublished: true,
      r2Client: mockR2.client,
    });
    assert.equal(corruptGifUpload.ok, false);
    assert.equal(corruptGifUpload.status, 400);
    assert.equal(mockR2.getPutCount(), putsBeforeInvalid);

    // 3b. Raw GIF embedded directly inside .bbmodel JSON is still rejected with ZERO R2 writes
    const embeddedGifModel = buildCanonicalCapeBbmodel({
      name: 'Embedded GIF Cape',
      pngDataUri: toDataUri(corruptGifBuf, 'image/gif'),
      frameWidth: 64,
      frameHeight: 32,
      textureName: 'bad.gif',
    });
    const embeddedGifRes = await createStoreCosmetic(db, actor, {
      name: 'Embedded GIF Cape',
      category: 'cloaks',
      description: 'Should reject embedded raw GIF inside bbmodel.',
      priceShards: 100,
      priceUsdCents: null,
      bbmodel: embeddedGifModel,
      isPublished: true,
      r2Client: mockR2.client,
    });
    assert.equal(embeddedGifRes.ok, false);
    assert.equal(embeddedGifRes.status, 400);
    assert.equal(mockR2.getPutCount(), putsBeforeInvalid);

    // 4. Valid animated GIF uploaded directly -> auto-converted to PNG sprite sheet, NO .gif stored in R2!
    const gifF0 = new Array(64 * 32).fill(0);
    gifF0[0] = 1;
    const gifF1 = new Array(64 * 32).fill(0);
    gifF1[0] = 2;
    const gifF2 = new Array(64 * 32).fill(0);
    gifF2[0] = 3;
    const validGifBuf = buildTestGifBuffer(64, 32, [
      {pixels: gifF0, delayCs: 10, disposal: 2, transparent: 0}, // 100ms
      {pixels: gifF1, delayCs: 20, disposal: 2, transparent: 0}, // 200ms
      {pixels: gifF2, delayCs: 15, disposal: 2, transparent: 0}, // 150ms
    ]);

    const gifCreateRes = await createStoreCosmetic(db, actor, {
      name: 'Prism GIF Cape',
      category: 'cloaks',
      description: 'Uploaded as animated GIF and auto-converted to PNG sprite sheet.',
      priceShards: 400,
      priceUsdCents: 699,
      capeImageData: toDataUri(validGifBuf, 'image/gif'),
      capeFilename: 'prism.gif',
      isPublished: true,
      assetBaseUrl: 'https://mapleclient.net',
      r2Client: mockR2.client,
    });
    assert.equal(gifCreateRes.ok, true);
    if (!gifCreateRes.ok) return;

    assert.equal(gifCreateRes.cosmetic.isAnimated, true);
    assert.equal(gifCreateRes.cosmetic.storageBackend, 'r2');
    assert.ok(gifCreateRes.cosmetic.animationSpriteUrl?.includes('/sprites/'));
    assert.ok(gifCreateRes.cosmetic.animationSpriteUrl?.endsWith('.png'));
    assert.deepEqual(gifCreateRes.cosmetic.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 3,
      frameTimeMs: 150,
      frameDelaysMs: [100, 200, 150],
      loop: true,
    });

    // Confirm ZERO .gif objects exist in R2!
    const r2Keys = Array.from(mockR2.objects.keys());
    assert.equal(r2Keys.some((k) => k.toLowerCase().endsWith('.gif')), false);

    // Confirm stored R2 sprite sheet is a genuine 64x96 PNG matching sha256!
    const prismSpriteKey = r2Keys.find(
      (k) => k.includes(gifCreateRes.cosmetic.id) && k.includes('/sprites/'),
    );
    assert.ok(prismSpriteKey);
    const prismSpriteObj = mockR2.objects.get(prismSpriteKey)!;
    assert.equal(prismSpriteObj.contentType, 'image/png');
    const prismSpriteHeader = parsePngHeader(prismSpriteObj.body);
    assert.ok(prismSpriteHeader);
    assert.equal(prismSpriteHeader.width, 64);
    assert.equal(prismSpriteHeader.height, 96);
    assert.equal(prismSpriteHeader.hasAlpha, true);
    assert.equal(
      crypto.createHash('sha256').update(prismSpriteObj.body).digest('hex'),
      gifCreateRes.cosmetic.animationSpriteSha256,
    );

    // Confirm stored .bbmodel texture is PNG (not GIF)
    assert.ok(gifCreateRes.cosmetic.bbmodel?.textures[0]?.source.startsWith('data:image/png;base64,'));

    // Replacing an existing cape texture with a GIF also converts cleanly to PNG
    const replaceGifBuf = buildTestGifBuffer(64, 32, [
      {pixels: gifF0, delayCs: 12, disposal: 2, transparent: 0}, // 120ms
      {pixels: gifF2, delayCs: 24, disposal: 2, transparent: 0}, // 240ms
    ]);
    const gifReplace = await updateStoreCosmeticTexture(db, actor, gifCreateRes.cosmetic.id, {
      dataUri: toDataUri(replaceGifBuf, 'image/gif'),
      name: 'prism-v2.gif',
      r2Client: mockR2.client,
    });
    assert.equal(gifReplace.ok, true);
    if (!gifReplace.ok) return;
    assert.equal(gifReplace.cosmetic.isAnimated, true);
    assert.deepEqual(gifReplace.cosmetic.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 2,
      frameTimeMs: 180,
      frameDelaysMs: [120, 240],
      loop: true,
    });
    assert.equal(
      Array.from(mockR2.objects.keys()).some((k) => k.toLowerCase().endsWith('.gif')),
      false,
    );

    // 5. Storefront summary exposes animationMetadata & frameDelaysMs without heavy bbmodel
    const summaries = await listStoreCosmeticSummaries(db, {
      assetBaseUrl: 'https://mapleclient.net',
    });
    const animSummary = summaries.find((c) => c.id === animRes.cosmetic.id);
    assert.ok(animSummary);
    assert.equal('bbmodel' in animSummary, false);
    assert.equal(animSummary.isAnimated, true);
    assert.equal(animSummary.animationSpriteSha256, animPngSha);
    assert.deepEqual(animSummary.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 8,
      frameTimeMs: 80,
      loop: true,
    });

    const gifSummary = summaries.find((c) => c.id === gifCreateRes.cosmetic.id);
    assert.ok(gifSummary);
    assert.equal(gifSummary.isAnimated, true);
    assert.ok(gifSummary.animationSpriteUrl?.endsWith('.png'));
    assert.deepEqual(gifSummary.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 2,
      frameTimeMs: 180,
      frameDelaysMs: [120, 240],
      loop: true,
    });

    // 6. Player purchases & equips both PNG and converted-GIF animated capes -> Launcher & Mod APIs
    const uuid = '11111111222233334444555566667777';
    await ensureMinecraftEntitlementRow(db, {
      minecraftUuid: uuid,
      username: 'CapeTester',
    });
    await db.execute(
      `UPDATE minecraft_entitlements SET shards_balance = 2000 WHERE minecraft_uuid = $1`,
      [uuid],
    );
    const reg = await registerWithEmail(db, {
      email: 'capetester@example.com',
      password: 'Password123!@#',
      handle: 'capetester',
    });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;

    await db.execute(
      `UPDATE maple_users SET shards_balance = 2000 WHERE id = $1`,
      [reg.account.id],
    );

    const playerAcct = {
      ...reg.account,
      shardsBalance: 2000,
      linkedMinecraft: {
        minecraftUuid: uuid,
        currentUsername: 'CapeTester',
        ownershipVerifiedViaMicrosoft: true,
        skinPreviewUrl: null,
        skinVariant: 'classic',
      },
    } as Parameters<typeof purchaseStoreCosmeticWithShards>[1];

    const purchasePng = await purchaseStoreCosmeticWithShards(
      db,
      playerAcct,
      animRes.cosmetic.id,
      'https://mapleclient.net',
    );
    assert.equal(purchasePng.ok, true);

    const purchaseGif = await purchaseStoreCosmeticWithShards(
      db,
      playerAcct,
      gifCreateRes.cosmetic.id,
      'https://mapleclient.net',
    );
    assert.equal(purchaseGif.ok, true);

    // Equip both animated capes (DB test check to inspect both contracts simultaneously)
    await db.execute(
      `UPDATE minecraft_owned_cosmetics SET equipped = 1 WHERE minecraft_uuid = $1 AND cosmetic_id IN ($2, $3)`,
      [uuid, animRes.cosmetic.id, gifCreateRes.cosmetic.id],
    );

    // Launcher snapshot includes full animated cape metadata (including frameDelaysMs for GIF-converted cape)!
    const snapshot = await getLauncherSnapshot(db, uuid, 'https://mapleclient.net', null, 'https://mapleclient.net');
    assert.ok(snapshot);
    const launcherCape = snapshot.cosmetics.find((c) => c.cosmeticId === animRes.cosmetic.id);
    assert.ok(launcherCape);
    assert.equal(launcherCape.isAnimated, true);
    assert.equal(launcherCape.animationSpriteUrl, animRes.cosmetic.animationSpriteUrl);
    assert.equal(launcherCape.animationSpriteSha256, animPngSha);
    assert.equal(launcherCape.storageBackend, 'r2');
    assert.deepEqual(launcherCape.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 8,
      frameTimeMs: 80,
      loop: true,
    });

    const launcherGifCape = snapshot.cosmetics.find((c) => c.cosmeticId === gifCreateRes.cosmetic.id);
    assert.ok(launcherGifCape);
    assert.equal(launcherGifCape.isAnimated, true);
    assert.ok(launcherGifCape.animationSpriteUrl?.endsWith('.png'));
    assert.deepEqual(launcherGifCape.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 2,
      frameTimeMs: 180,
      frameDelaysMs: [120, 240],
      loop: true,
    });

    // Fabric mod batch lookup includes full animated cape metadata (including frameDelaysMs)!
    const modBatch = await lookupVerifiedPlayersForMod(db, [uuid], 'https://mapleclient.net');
    const modPlayer = modBatch.players[uuid];
    assert.ok(modPlayer);
    const modCape = modPlayer.equippedCosmetics.find((c) => c.id === animRes.cosmetic.id);
    assert.ok(modCape);
    assert.equal(modCape.isAnimated, true);
    assert.equal(modCape.animationSpriteUrl, animRes.cosmetic.animationSpriteUrl);
    assert.equal(modCape.animationSpriteSha256, animPngSha);
    assert.equal(modCape.storageBackend, 'r2');
    assert.deepEqual(modCape.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 8,
      frameTimeMs: 80,
      loop: true,
    });

    const modGifCape = modPlayer.equippedCosmetics.find((c) => c.id === gifCreateRes.cosmetic.id);
    assert.ok(modGifCape);
    assert.equal(modGifCape.isAnimated, true);
    assert.ok(modGifCape.animationSpriteUrl?.endsWith('.png'));
    assert.deepEqual(modGifCape.animationMetadata, {
      frameWidth: 64,
      frameHeight: 32,
      frameCount: 2,
      frameTimeMs: 180,
      frameDelaysMs: [120, 240],
      loop: true,
    });
  } finally {
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
