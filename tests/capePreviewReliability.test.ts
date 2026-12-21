import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCapeCandidateUrls,
  buildStableAnimationKey,
  CapeLoadError,
  computeCapeFrameAtTime,
  formatCapeLoadDiagnostic,
  loadCapeTextureImage,
  resolveCapeFrameConfig,
  resolveStaffCapePreviewSources,
  resolveStoreCapePreviewSources,
  sanitizeCustomerCosmeticDescription,
} from '../src/lib/capeLoader.ts';

test('resolveCapeFrameConfig handles static 64x32, 22x17, and HD 256x128 capes', () => {
  const std = resolveCapeFrameConfig(64, 32, null);
  assert.equal(std.isAnimated, false);
  assert.equal(std.frameWidth, 64);
  assert.equal(std.frameHeight, 32);
  assert.equal(std.frameCount, 1);

  const mini = resolveCapeFrameConfig(22, 17, null);
  assert.equal(mini.isAnimated, false);
  assert.equal(mini.frameWidth, 22);
  assert.equal(mini.frameHeight, 17);
  assert.equal(mini.frameCount, 1);

  const hd = resolveCapeFrameConfig(256, 128, null);
  assert.equal(hd.isAnimated, false);
  assert.equal(hd.frameWidth, 256);
  assert.equal(hd.frameHeight, 128);
  assert.equal(hd.frameCount, 1);
});

test('resolveCapeFrameConfig slices animated PNG sprite sheets with or without metadata', () => {
  // Missing metadata on a 64x256 vertical strip (8 frames of 64x32)
  const inferred = resolveCapeFrameConfig(64, 256, null);
  assert.equal(inferred.isAnimated, true);
  assert.equal(inferred.frameWidth, 64);
  assert.equal(inferred.frameHeight, 32);
  assert.equal(inferred.frameCount, 8);
  assert.equal(inferred.totalCycleMs, 800);

  // Explicit metadata with converted GIF per-frame delays
  const gifMeta = resolveCapeFrameConfig(64, 128, {
    frameWidth: 64,
    frameHeight: 32,
    frameCount: 4,
    frameTimeMs: 100,
    frameDelaysMs: [60, 120, 80, 140],
    loop: true,
  });
  assert.equal(gifMeta.isAnimated, true);
  assert.equal(gifMeta.frameCount, 4);
  assert.deepEqual(gifMeta.frameDelaysMs, [60, 120, 80, 140]);
  assert.equal(gifMeta.totalCycleMs, 400);
});

test('resolveCapeFrameConfig recovers from corrupted or mismatched metadata', () => {
  // Metadata claims wrong frame width (128 > 64) on a real 64x128 animated cape
  const recovered = resolveCapeFrameConfig(64, 128, {
    frameWidth: 128,
    frameHeight: 64,
    frameCount: 2,
    frameTimeMs: 90,
    loop: true,
  });
  assert.equal(recovered.isAnimated, true);
  assert.equal(recovered.frameWidth, 64);
  assert.equal(recovered.frameHeight, 32);
  assert.equal(recovered.frameCount, 4);

  // Metadata claims animated on a static 64x32 cape -> treats as static safely
  const staticRecovered = resolveCapeFrameConfig(64, 32, {
    frameWidth: 64,
    frameHeight: 32,
    frameCount: 8,
    frameTimeMs: 100,
    loop: true,
  });
  assert.equal(staticRecovered.isAnimated, false);
  assert.equal(staticRecovered.frameCount, 1);

  // Legacy square-frame vertical strip (64x128 = 2 square frames? Wait: 2:1 takes priority as 4x 64x32;
  // 128x192 has 128x64 frames -> 3 frames)
  const triple = resolveCapeFrameConfig(128, 192, null);
  assert.equal(triple.isAnimated, true);
  assert.equal(triple.frameWidth, 128);
  assert.equal(triple.frameHeight, 64);
  assert.equal(triple.frameCount, 3);
});

test('computeCapeFrameAtTime preserves uniform timing, variable GIF delays, and loop/hold', () => {
  const uniform = resolveCapeFrameConfig(64, 128, {
    frameWidth: 64,
    frameHeight: 32,
    frameCount: 4,
    frameTimeMs: 100,
    loop: true,
  });
  assert.deepEqual(computeCapeFrameAtTime(uniform, 0), {idx: 0, ended: false});
  assert.deepEqual(computeCapeFrameAtTime(uniform, 150), {idx: 1, ended: false});
  assert.deepEqual(computeCapeFrameAtTime(uniform, 399), {idx: 3, ended: false});
  assert.deepEqual(computeCapeFrameAtTime(uniform, 450), {idx: 0, ended: false});

  const variableGif = resolveCapeFrameConfig(64, 96, {
    frameWidth: 64,
    frameHeight: 32,
    frameCount: 3,
    frameTimeMs: 100,
    frameDelaysMs: [50, 150, 100],
    loop: true,
  });
  assert.equal(computeCapeFrameAtTime(variableGif, 49).idx, 0);
  assert.equal(computeCapeFrameAtTime(variableGif, 50).idx, 1);
  assert.equal(computeCapeFrameAtTime(variableGif, 199).idx, 1);
  assert.equal(computeCapeFrameAtTime(variableGif, 200).idx, 2);
  assert.equal(computeCapeFrameAtTime(variableGif, 320).idx, 0);

  const once = resolveCapeFrameConfig(64, 96, {
    frameWidth: 64,
    frameHeight: 32,
    frameCount: 3,
    frameTimeMs: 100,
    loop: false,
  });
  assert.deepEqual(computeCapeFrameAtTime(once, 300), {idx: 2, ended: true});
  assert.deepEqual(computeCapeFrameAtTime(once, 999), {idx: 2, ended: true});
});

test('buildStableAnimationKey produces identical string for equal inline objects', () => {
  const a = buildStableAnimationKey({
    frameWidth: 64,
    frameHeight: 32,
    frameCount: 4,
    frameTimeMs: 100,
    frameDelaysMs: [80, 120, 80, 120],
    loop: true,
  });
  const b = buildStableAnimationKey({
    frameWidth: 64,
    frameHeight: 32,
    frameCount: 4,
    frameTimeMs: 100,
    frameDelaysMs: [80, 120, 80, 120],
    loop: true,
  });
  assert.equal(a, b);
  assert.equal(buildStableAnimationKey(null), 'static');
});

test('sanitizeCustomerCosmeticDescription removes technical leaks and keeps marketing copy', () => {
  const clean = sanitizeCustomerCosmeticDescription(
    'Woven in warm ember hues for autumn nights.\n64×32 · Frame count: 8 · 10 FPS\nSHA-256: abc123',
  );
  assert.equal(clean, 'Woven in warm ember hues for autumn nights.');

  const inline = sanitizeCustomerCosmeticDescription(
    'A classic Maple cloak (vertical PNG sprite sheet) synced directly to your verified Minecraft UUID.',
  );
  assert.equal(inline, 'A classic Maple cloak ready to wear in-game.');

  const pure = sanitizeCustomerCosmeticDescription(
    'Forged in crimson silk with a gentle golden trim.',
  );
  assert.equal(pure, 'Forged in crimson silk with a gentle golden trim.');
});

test('buildCapeCandidateUrls deduplicates and strips empty values', () => {
  assert.deepEqual(
    buildCapeCandidateUrls([null, ' https://cdn.example/a.png ', '', 'https://cdn.example/a.png', 'https://cdn.example/b.png']),
    ['https://cdn.example/a.png', 'https://cdn.example/b.png'],
  );
});

test('loadCapeTextureImage retries transient failures and falls back to secondary URLs', async () => {
  const origImage = globalThis.Image;
  const attempts: string[] = [];
  const revoked: string[] = [];

  class MockImage {
    decoding = 'async';
    crossOrigin = '';
    naturalWidth = 64;
    naturalHeight = 32;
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
    const result = await loadCapeTextureImage(
      ['https://cdn.example/broken.png', 'https://cdn.example/fallback.png'],
      {
        retries: 1,
        retryDelayMs: 1,
        fetchImpl: (async (input: RequestInfo | URL) => {
          const url = String(input);
          attempts.push(url);
          if (url.includes('broken')) {
            return new Response('missing', {status: 500});
          }
          return new Response(new Uint8Array([137, 80, 78, 71]), {
            status: 200,
            headers: {'content-type': 'image/png'},
          });
        }) as typeof fetch,
        createObjectUrl: () => 'blob:mock-cape-1',
        revokeObjectUrl: (url) => {
          revoked.push(url);
        },
      },
    );

    assert.equal(result.sourceUrl, 'https://cdn.example/fallback.png');
    assert.equal(result.naturalWidth, 64);
    assert.equal(result.naturalHeight, 32);
    assert.deepEqual(attempts, [
      'https://cdn.example/broken.png',
      'https://cdn.example/broken.png',
      'https://cdn.example/fallback.png',
    ]);
    result.dispose();
    assert.deepEqual(revoked, ['blob:mock-cape-1']);
  } finally {
    globalThis.Image = origImage;
  }
});

test('resolveStoreCapePreviewSources adds same-origin published proxy fallback and rewrites legacy client URLs without using thumbnails', () => {
  const r2Animated = resolveStoreCapePreviewSources({
    id: 'cos_19d5ebf7628e4471',
    slug: 'lunar-car',
    isPublished: true,
    isAnimated: true,
    animationSpriteUrl: 'https://assets.mapleclient.net/cosmetics/cos_19d5ebf7628e4471/sprites/0-3b2a4683775a.png',
    textureUrl: 'https://assets.mapleclient.net/cosmetics/cos_19d5ebf7628e4471/sprites/0-3b2a4683775a.png',
    thumbnailUrl: 'https://assets.mapleclient.net/cosmetics/cos_19d5ebf7628e4471/thumbnails/926bf138bf90.png',
  });
  assert.equal(
    r2Animated.src,
    'https://assets.mapleclient.net/cosmetics/cos_19d5ebf7628e4471/sprites/0-3b2a4683775a.png',
  );
  assert.deepEqual(r2Animated.fallbackSrcs, [
    '/api/v1/store/cosmetics/cos_19d5ebf7628e4471/assets/sprite',
    '/api/v1/store/cosmetics/cos_19d5ebf7628e4471/assets/textures/0',
  ]);
  assert.ok(
    !r2Animated.fallbackSrcs.some((u) => u.includes('thumbnail')),
    'must never fall back to thumbnail URL',
  );

  // Legacy Neon-backed cosmetic with /api/v1/client/... URLs gets rewritten to public Store proxy
  const legacyDb = resolveStoreCapePreviewSources({
    id: 'cos_legacy_1',
    slug: 'legacy-cloak',
    isPublished: true,
    isAnimated: false,
    textureUrl: 'https://mapleclient.net/api/v1/client/cosmetics/cos_legacy_1/textures/0?v=deadbeef',
    thumbnailUrl: 'https://mapleclient.net/api/v1/client/cosmetics/cos_legacy_1/thumbnail?v=deadbeef',
  });
  assert.equal(
    legacyDb.src,
    '/api/v1/store/cosmetics/cos_legacy_1/assets/textures/0?v=deadbeef',
  );
  assert.deepEqual(legacyDb.fallbackSrcs, []);

  // Staff published cape with id also includes same-origin Store asset proxy fallback
  const staffPub = resolveStaffCapePreviewSources({
    id: 'cos_19d5ebf7628e4471',
    isPublished: true,
    isAnimated: true,
    animationSpriteUrl: 'https://assets.mapleclient.net/cosmetics/cos_19d5ebf7628e4471/sprites/0-abc.png',
    textureUrl: 'https://assets.mapleclient.net/cosmetics/cos_19d5ebf7628e4471/sprites/0-abc.png',
    thumbnailUrl: 'https://assets.mapleclient.net/cosmetics/cos_19d5ebf7628e4471/thumbnails/t.png',
  });
  assert.equal(
    staffPub.src,
    'https://assets.mapleclient.net/cosmetics/cos_19d5ebf7628e4471/sprites/0-abc.png',
  );
  assert.deepEqual(staffPub.fallbackSrcs, [
    '/api/v1/store/cosmetics/cos_19d5ebf7628e4471/assets/sprite',
  ]);
});

test('loadCapeTextureImage fails over immediately on cross-origin CORS TypeError without cache:reload preflights', async () => {
  const origImage = globalThis.Image;
  const calls: Array<{url: string; cache?: RequestCache; mode?: RequestMode}> = [];

  class MockImage {
    decoding = 'async';
    crossOrigin = '';
    naturalWidth = 256;
    naturalHeight = 2048;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      if (value) queueMicrotask(() => this.onload?.());
    }
  }
  globalThis.Image = MockImage as unknown as typeof Image;

  try {
    const res = await loadCapeTextureImage(
      [
        'https://assets.mapleclient.net/cosmetics/cos_1/sprites/0-abc.png',
        '/api/v1/store/cosmetics/cos_1/assets/sprite',
      ],
      {
        retries: 2,
        retryDelayMs: 5,
        fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          calls.push({url, cache: init?.cache, mode: init?.mode});
          if (url.startsWith('https://assets.mapleclient.net/')) {
            throw new TypeError('Failed to fetch');
          }
          return new Response(new Uint8Array([137, 80, 78, 71]), {
            status: 200,
            headers: {'content-type': 'image/png'},
          });
        }) as typeof fetch,
        createObjectUrl: () => 'blob:mock-proxy',
        revokeObjectUrl: () => {},
      },
    );

    assert.equal(res.sourceUrl, '/api/v1/store/cosmetics/cos_1/assets/sprite');
    assert.equal(calls.length, 2, 'must fall back immediately on cross-origin CORS TypeError');
    assert.equal(calls[0].mode, 'cors');
    assert.equal(calls[0].cache, 'default');
    assert.equal(calls[1].mode, 'same-origin');
    res.dispose();
  } finally {
    globalThis.Image = origImage;
  }
});

test('loadCapeTextureImage classifies error stages accurately', async () => {
  await assert.rejects(
    () => loadCapeTextureImage([]),
    (err: unknown) => {
      assert.ok(err instanceof CapeLoadError);
      assert.equal(err.stage, 'url_resolution');
      assert.match(formatCapeLoadDiagnostic(err), /stage=url_resolution/);
      return true;
    },
  );

  await assert.rejects(
    () =>
      loadCapeTextureImage('https://assets.mapleclient.net/missing.png', {
        retries: 0,
        fetchImpl: (async () => new Response('nope', {status: 404})) as typeof fetch,
        createObjectUrl: () => 'blob:unused',
        revokeObjectUrl: () => {},
      }),
    (err: unknown) => {
      assert.ok(err instanceof CapeLoadError);
      assert.equal(err.stage, 'http');
      assert.equal(err.httpStatus, 404);
      return true;
    },
  );

  await assert.rejects(
    () =>
      loadCapeTextureImage('https://assets.mapleclient.net/blocked.png', {
        retries: 0,
        fetchImpl: (async () => {
          throw new TypeError('Failed to fetch');
        }) as typeof fetch,
        createObjectUrl: () => 'blob:unused',
        revokeObjectUrl: () => {},
      }),
    (err: unknown) => {
      assert.ok(err instanceof CapeLoadError);
      assert.equal(err.stage, 'cors_or_auth');
      return true;
    },
  );

  await assert.rejects(
    () =>
      loadCapeTextureImage('/api/v1/store/cosmetics/c1/assets/sprite', {
        retries: 0,
        fetchImpl: (async () =>
          new Response('<html>error</html>', {
            status: 200,
            headers: {'content-type': 'text/html'},
          })) as typeof fetch,
        createObjectUrl: () => 'blob:unused',
        revokeObjectUrl: () => {},
      }),
    (err: unknown) => {
      assert.ok(err instanceof CapeLoadError);
      assert.equal(err.stage, 'content_type');
      assert.equal(err.contentType, 'text/html');
      return true;
    },
  );
});
