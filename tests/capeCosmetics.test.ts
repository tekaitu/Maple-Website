import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildCanonicalCapeBbmodel,
  CAPE_MAX_FILE_BYTES,
  computeCapeUvRect,
  GIF_UNSUPPORTED_CAPE_REASON,
  parsePngHeader,
  validateCapePngBytes,
} from '../shared/cape.ts';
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

test('End-to-end cape upload -> R2 -> DB -> Storefront summary -> Purchase -> Launcher & Mod APIs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-cape-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const db = await createDatabase({
    databaseUrl: '',
    sqlitePath: dbPath,
  });
  await runMigrations(db);
  const mockR2 = buildMockR2();

  try {
    const actor = {userId: 'usr_staff_1', handle: 'staffadmin'};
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

    // 3. Invalid GIF cape upload blocked with ZERO additional R2 writes
    const putsBeforeInvalid = mockR2.getPutCount();
    const gifBuf = Buffer.from('GIF89a\x40\x00\x20\x00\x00\x00\x00;', 'binary');
    const gifUpload = await createStoreCosmetic(db, actor, {
      name: 'Bad GIF Cape',
      category: 'cloaks',
      description: 'Should be rejected cleanly.',
      priceShards: 100,
      priceUsdCents: null,
      capeImageData: toDataUri(gifBuf, 'image/gif'),
      capeFilename: 'bad.gif',
      isPublished: true,
      r2Client: mockR2.client,
    });
    assert.equal(gifUpload.ok, false);
    assert.equal(gifUpload.status, 400);
    assert.equal(mockR2.getPutCount(), putsBeforeInvalid);

    // Replacing existing cape texture with GIF is also rejected
    const gifReplace = await updateStoreCosmeticTexture(db, actor, animRes.cosmetic.id, {
      dataUri: toDataUri(gifBuf, 'image/gif'),
      name: 'bad.gif',
      r2Client: mockR2.client,
    });
    assert.equal(gifReplace.ok, false);
    assert.equal(gifReplace.status, 400);
    assert.equal(mockR2.getPutCount(), putsBeforeInvalid);

    // 4. Storefront summary exposes animationMetadata & sprite URL without heavy bbmodel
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

    // 5. Player purchases & unlocks animated cape -> verify Launcher & Mod APIs receive full animation metadata
    const uuid = '11111111222233334444555566667777';
    await ensureMinecraftEntitlementRow(db, {
      minecraftUuid: uuid,
      username: 'CapeTester',
    });
    await db.execute(
      `UPDATE minecraft_entitlements SET shards_balance = 1000 WHERE minecraft_uuid = $1`,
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
      `UPDATE maple_users SET shards_balance = 1000 WHERE id = $1`,
      [reg.account.id],
    );

    const purchase = await purchaseStoreCosmeticWithShards(
      db,
      {
        ...reg.account,
        shardsBalance: 1000,
        linkedMinecraft: {
          minecraftUuid: uuid,
          currentUsername: 'CapeTester',
          ownershipVerifiedViaMicrosoft: true,
          skinPreviewUrl: null,
          skinVariant: 'classic',
        },
      } as Parameters<typeof purchaseStoreCosmeticWithShards>[1],
      animRes.cosmetic.id,
      'https://mapleclient.net',
    );
    assert.equal(purchase.ok, true);

    // Equip the animated cape
    await db.execute(
      `UPDATE minecraft_owned_cosmetics SET equipped = 1 WHERE minecraft_uuid = $1 AND cosmetic_id = $2`,
      [uuid, animRes.cosmetic.id],
    );

    // Launcher snapshot includes full animated cape metadata!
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

    // Fabric mod batch lookup includes full animated cape metadata!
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
  } finally {
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
