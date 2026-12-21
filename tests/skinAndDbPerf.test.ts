import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  clearMinecraftSkinServerCache,
  normalizeSkinUuid,
  resolveMojangSkinByUuid,
  sanitizeMojangTextureUrl,
} from '../api/minecraft-skin.ts';
import skinHandler from '../api/minecraft-skin.ts';
import {createDatabase} from '../server/db/client.ts';
import {runStartupMigrationsAndSeed} from '../server/db/migrations.ts';
import {ensureSupportSeeded} from '../server/services/supportSeed.ts';
import {loadServerConfig} from '../server/config/env.ts';
import {createSession, resolveSession} from '../server/services/accountRepo.ts';
import {
  invalidateStoreCosmeticCache,
  listStoreCosmeticSummaries,
} from '../server/services/cosmeticsRepo.ts';
import {
  isFeatureEnabled,
  listFeatureFlags,
  updateFeatureFlag,
} from '../server/services/featureFlagsRepo.ts';
import {listCosmeticBundles, upsertCosmeticBundle} from '../server/services/entitlementsRepo.ts';
import {listBadgeCatalog} from '../server/services/badgesRepo.ts';
import {resolvePlayerIdentityPresentation} from '../server/services/rolesRepo.ts';
import {buildCanonicalCapeBbmodel} from '../shared/cape.ts';

function makeTempDb(tag: string) {
  const file = path.join(os.tmpdir(), `maple-perf-test-${tag}-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`);
  const config = {
    ...loadServerConfig(),
    databaseRequired: false,
    databaseUrl: null,
    sqlitePath: file,
    sessionSecret: 'test-secret-32-chars-minimum-xxxxx',
  };
  const rawDb = createDatabase(config);
  const queries: {op: string; sql: string}[] = [];
  const wrapExec = (exec: typeof rawDb) => ({
    dialect: exec.dialect,
    async queryOne<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
      queries.push({op: 'queryOne', sql});
      return exec.queryOne<T>(sql, params as never);
    },
    async queryAll<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
      queries.push({op: 'queryAll', sql});
      return exec.queryAll<T>(sql, params as never);
    },
    async execute(sql: string, params?: unknown[]) {
      queries.push({op: 'execute', sql});
      return exec.execute(sql, params as never);
    },
  });
  const trackedDb = {
    ...wrapExec(rawDb),
    transaction: <T>(fn: (tx: typeof rawDb) => Promise<T>) =>
      rawDb.transaction((tx) => fn(wrapExec(tx as typeof rawDb) as typeof rawDb)),
    withStartupLock: rawDb.withStartupLock
      ? <T>(fn: (locked: typeof rawDb) => Promise<T>) =>
          rawDb.withStartupLock!(fn)
      : undefined,
    close: () => rawDb.close(),
  } as typeof rawDb;
  const cleanup = async () => {
    await rawDb.close();
    fs.rmSync(file, {force: true});
    fs.rmSync(`${file}-wal`, {force: true});
    fs.rmSync(`${file}-shm`, {force: true});
  };
  return {rawDb, trackedDb, queries, cleanup};
}

test('minecraft-skin normalizes UUIDs and skips username/OptiFine round-trips when includeCape=0', async () => {
  assert.equal(
    normalizeSkinUuid('069a79f4-44e9-4726-a5be-fca90e38aaf5'),
    '069a79f444e94726a5befca90e38aaf5',
  );
  assert.equal(normalizeSkinUuid('not-a-uuid'), null);

  const requestedUrls: string[] = [];
  const origFetch = globalThis.fetch;
  const payload = Buffer.from(
    JSON.stringify({
      textures: {
        SKIN: {
          url: 'http://textures.minecraft.net/texture/abc123',
          metadata: {model: 'slim'},
        },
        CAPE: {
          url: 'http://textures.minecraft.net/texture/cape999',
        },
      },
    }),
  ).toString('base64');

  const fakePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  globalThis.fetch = (async (input: string | URL | Request) => {
    const u = String(input);
    requestedUrls.push(u);
    if (u.includes('sessionserver.mojang.com')) {
      return new Response(
        JSON.stringify({
          id: '069a79f444e94726a5befca90e38aaf5',
          name: 'VerifiedAlex',
          properties: [{name: 'textures', value: payload}],
        }),
        {status: 200, headers: {'content-type': 'application/json'}},
      );
    }
    return new Response(fakePng, {status: 200, headers: {'content-type': 'image/png'}});
  }) as typeof fetch;

  try {
    const result = await resolveMojangSkinByUuid('069a79f4-44e9-4726-a5be-fca90e38aaf5', {
      includeCape: false,
    });
    assert.equal(result.username, 'VerifiedAlex');
    assert.equal(result.variant, 'slim');
    assert.equal(result.capeDataUrl, null);
    assert.ok(result.dataUrl.startsWith('data:image/png;base64,'));
    assert.equal(
      requestedUrls.some((u) => u.includes('api.mojang.com/users/profiles')),
      false,
      'UUID lookup must skip Mojang username lookup round-trip',
    );
    assert.equal(
      requestedUrls.some((u) => u.includes('optifine.net') || u.includes('cape999')),
      false,
      'includeCape=false must skip cape/OptiFine downloads',
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('minecraft-skin handler rejects missing params instead of returning a random player skin', async () => {
  let statusCode = 0;
  let body = '';
  const fakeReq = {url: '/api/minecraft-skin'} as never;
  const fakeRes = {
    setHeader() {},
    set statusCode(code: number) {
      statusCode = code;
    },
    get statusCode() {
      return statusCode;
    },
    end(chunk?: string) {
      body = chunk ?? '';
    },
  } as never;
  await skinHandler(fakeReq, fakeRes);
  assert.equal(statusCode, 400);
  assert.ok(body.includes('uuid or username'));
});

test('minecraft-skin handler rejects malformed usernames and UUIDs with 400 before Mojang lookup', async () => {
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('Mojang fetch should not be called for malformed input');
  }) as typeof fetch;

  try {
    for (const bad of ['bad!name', 'has space', 'way_too_long_username_999']) {
      let statusCode = 0;
      let body = '';
      const fakeReq = {url: `/api/minecraft-skin?username=${encodeURIComponent(bad)}`} as never;
      const fakeRes = {
        setHeader() {},
        set statusCode(code: number) {
          statusCode = code;
        },
        get statusCode() {
          return statusCode;
        },
        end(chunk?: string) {
          body = chunk ?? '';
        },
      } as never;
      await skinHandler(fakeReq, fakeRes);
      assert.equal(statusCode, 400, `Expected 400 for username "${bad}"`);
      assert.ok(body.includes('Invalid Minecraft username'));
    }

    let uuidStatus = 0;
    let uuidBody = '';
    const badUuidReq = {url: '/api/minecraft-skin?uuid=not-a-valid-uuid'} as never;
    const badUuidRes = {
      setHeader() {},
      set statusCode(code: number) {
        uuidStatus = code;
      },
      get statusCode() {
        return uuidStatus;
      },
      end(chunk?: string) {
        uuidBody = chunk ?? '';
      },
    } as never;
    await skinHandler(badUuidReq, badUuidRes);
    assert.equal(uuidStatus, 400);
    assert.ok(uuidBody.includes('Invalid Minecraft UUID'));

    assert.equal(fetchCalled, false, 'Malformed inputs must be rejected before hitting Mojang');
  } finally {
    globalThis.fetch = origFetch;
  }

  // Also ensure client-side validator enforces the strict 2–16 alphanumeric/underscore rule
  const clientSrc = fs.readFileSync(path.resolve('src/lib/minecraftSkin.ts'), 'utf8');
  assert.match(clientSrc, /export function validateMinecraftUsername\(/);
  assert.match(clientSrc, /trimmed\.length < 2 \|\| trimmed\.length > 16/);
  assert.match(clientSrc, /\/\^\[a-zA-Z0-9_\]\+\$\//);
});

test('WeakMap caches isolate databases, invalidate on writes, and skip redundant reads/writes', async () => {
  const dbA = makeTempDb('a');
  const dbB = makeTempDb('b');
  try {
    await runStartupMigrationsAndSeed(dbA.rawDb, ensureSupportSeeded);
    await runStartupMigrationsAndSeed(dbB.rawDb, ensureSupportSeeded);

    const capePng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAQklEQVR42u3PMQ0AAAzDsJU/aR1H0gU4yQkkCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJf3wBqX0BQQf8p2oAAAAASUVORK5CYII=';
    const bb = buildCanonicalCapeBbmodel({name: 'Cache Cape', pngDataUri: capePng});
    const nowIso = new Date().toISOString();
    await dbA.rawDb.execute(
      `INSERT INTO store_cosmetic_catalog (id, slug, name, category, description, price_shards, bbmodel_json, bbmodel_filename, cube_count, texture_count, compatibility, is_published, is_archived, sort_order, storage_backend, is_animated, created_at, updated_at)
       VALUES ($1,$2,$3,'cape','desc',100,$4,'c.bbmodel',1,1,'1.21',1,0,1,'database',0,$5,$5)`,
      ['c-only-a', 'c-only-a', 'Only In A', JSON.stringify(bb), nowIso],
    );

    // 1. Summary cache hits on 2nd call for dbA AND never leaks to dbB
    dbA.queries.length = 0;
    const listA1 = await listStoreCosmeticSummaries(dbA.trackedDb);
    assert.ok(listA1.some((c) => c.id === 'c-only-a'));
    const firstQueryCount = dbA.queries.length;
    assert.ok(firstQueryCount >= 1);

    dbA.queries.length = 0;
    const listA2 = await listStoreCosmeticSummaries(dbA.trackedDb);
    assert.equal(listA2.length, listA1.length);
    assert.equal(dbA.queries.length, 0, '2nd summary read must hit cache');

    const listB = await listStoreCosmeticSummaries(dbB.trackedDb);
    assert.equal(listB.some((c) => c.id === 'c-only-a'), false, 'cache must never leak across databases');
    assert.equal(listA1.length, listB.length + 1);

    invalidateStoreCosmeticCache(dbA.trackedDb);
    dbA.queries.length = 0;
    await listStoreCosmeticSummaries(dbA.trackedDb);
    assert.ok(dbA.queries.length >= 1, 'invalidation must clear cache for dbA');

    // 2. Feature flag cache hits and invalidates immediately on updateFeatureFlag
    await listFeatureFlags(dbA.trackedDb);
    dbA.queries.length = 0;
    const enabledBefore = await isFeatureEnabled(dbA.trackedDb, 'beta_cosmetics_showcase');
    assert.equal(dbA.queries.length, 0);
    await updateFeatureFlag(
      dbA.trackedDb,
      {userId: 'admin_1', handle: 'Admin'},
      'beta_cosmetics_showcase',
      {isEnabled: !enabledBefore},
    );
    const enabledAfter = await isFeatureEnabled(dbA.trackedDb, 'beta_cosmetics_showcase');
    assert.equal(enabledAfter, !enabledBefore);

    // 3. Bundles & badges caches serve repeated public reads with 0 queries
    await upsertCosmeticBundle(dbA.trackedDb, {
      name: 'Perf Bundle',
      cosmeticIds: ['c-only-a'],
      priceShards: 100,
      isActive: true,
    });
    await listCosmeticBundles(dbA.trackedDb, {includeInactive: false});
    dbA.queries.length = 0;
    const cachedBundles = await listCosmeticBundles(dbA.trackedDb, {includeInactive: false});
    assert.equal(cachedBundles.length, 1);
    assert.equal(dbA.queries.length, 0);

    await listBadgeCatalog(dbA.trackedDb, {includeInactive: false});
    dbA.queries.length = 0;
    await listBadgeCatalog(dbA.trackedDb, {includeInactive: false});
    assert.equal(dbA.queries.length, 0);

    // 4. resolvePlayerIdentityPresentation performs zero blocking UPDATE writes
    const mcUuid = '069a79f444e94726a5befca90e38aaf5';
    dbA.queries.length = 0;
    await resolvePlayerIdentityPresentation(dbA.trackedDb, mcUuid);
    assert.equal(
      dbA.queries.some((q) => q.op === 'execute' && /UPDATE\s+minecraft_secondary_roles/i.test(q.sql)),
      false,
      'read-only identity presentation must not issue unconditional UPDATE writes',
    );

    // 5. resolveSession throttles sessions.last_seen_at writes
    const userId = 'usr_sess_throttle';
    await dbA.rawDb.execute(
      `INSERT INTO maple_users (id, handle, handle_lower, role, account_status, shards_balance, created_at, updated_at)
       VALUES ($1,$2,$3,'player','active',0,$4,$4)`,
      [userId, 'ThrottleUser', 'throttleuser', nowIso],
    );
    const sess = await createSession(dbA.rawDb, userId, {userAgent: 'test', ipAddress: '127.0.0.1'});
    dbA.queries.length = 0;
    const resolved = await resolveSession(dbA.trackedDb, sess.token);
    assert.ok(resolved);
    assert.equal(
      dbA.queries.some((q) => q.op === 'execute' && /UPDATE\s+sessions/i.test(q.sql)),
      false,
      'fresh session must not trigger blocking UPDATE sessions write',
    );
  } finally {
    await dbA.cleanup();
    await dbB.cleanup();
  }
});

test('official Mojang default skins manifest and all 18 PNGs match SHA-256 and 64x64 dimensions', () => {
  const baseDir = path.resolve('public/assets/minecraft-skins');
  const manifestPath = path.join(baseDir, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'manifest.json must exist');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    version: string;
    clientJarSha1: string;
    skins: Array<{
      variant: 'slim' | 'wide';
      file: string;
      w: number;
      h: number;
      bytes: number;
      sha256: string;
    }>;
  };

  assert.equal(manifest.version, '26.4.1');
  assert.match(manifest.clientJarSha1, /^[0-9a-f]{40}$/);
  assert.equal(manifest.skins.length, 18, 'Expected wide+slim PNGs for all 9 official skins');

  const expectedCharacters = new Set([
    'alex.png',
    'ari.png',
    'efe.png',
    'kai.png',
    'makena.png',
    'noor.png',
    'steve.png',
    'sunny.png',
    'zuri.png',
  ]);

  for (const entry of manifest.skins) {
    assert.ok(expectedCharacters.has(entry.file), `Unexpected skin file ${entry.file}`);
    const fullPath = path.join(baseDir, entry.variant, entry.file);
    assert.ok(fs.existsSync(fullPath), `Missing skin PNG ${fullPath}`);
    const buf = fs.readFileSync(fullPath);
    assert.equal(buf.length, entry.bytes);
    // Verify PNG magic signature
    assert.deepEqual(Array.from(buf.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
    // Verify IHDR width/height
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(width, 64, `${entry.variant}/${entry.file} must be 64px wide`);
    assert.equal(height, 64, `${entry.variant}/${entry.file} must be 64px tall`);
    // Verify SHA-256 matches manifest
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(hash, entry.sha256, `SHA-256 mismatch for ${entry.variant}/${entry.file}`);
  }
});

test('sanitizeMojangTextureUrl allows only textures.minecraft.net and propagates 429 cleanly', async () => {
  assert.equal(
    sanitizeMojangTextureUrl('http://textures.minecraft.net/texture/abc123'),
    'https://textures.minecraft.net/texture/abc123',
  );
  assert.equal(
    sanitizeMojangTextureUrl('https://textures.minecraft.net/texture/def456'),
    'https://textures.minecraft.net/texture/def456',
  );
  for (const bad of [
    'https://evil.example/skin.png',
    'https://minotar.net/skin/Notch',
    'https://api.ashcon.app/mojang/v2/user/Notch',
    'http://s.optifine.net/capes/Notch.png',
    'ftp://textures.minecraft.net/texture/abc',
    '',
    null,
  ]) {
    assert.equal(sanitizeMojangTextureUrl(bad), null, `Expected reject for ${String(bad)}`);
  }

  clearMinecraftSkinServerCache();
  await assert.rejects(
    () =>
      resolveMojangSkinByUuid('069a79f444e94726a5befca90e38aaf5', {
        includeCape: false,
        bypassCache: true,
        fetchImpl: (async () => new Response('rate limited', {status: 429})) as typeof fetch,
      }),
    (err: unknown) =>
      err instanceof Error &&
      /rate limit/i.test(err.message) &&
      (err as {status?: number}).status === 429,
  );
});

test('client skin library removes third-party proxies and Store PDP preserves 3D character rig', () => {
  const skinSrc = fs.readFileSync(path.resolve('src/lib/minecraftSkin.ts'), 'utf8');
  for (const forbidden of ['ashcon.app', 'minotar.net', 'optifine.net']) {
    assert.equal(
      skinSrc.includes(forbidden),
      false,
      `src/lib/minecraftSkin.ts must not contain third-party proxy "${forbidden}"`,
    );
  }
  for (const id of ['steve', 'alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'sunny', 'zuri']) {
    assert.match(skinSrc, new RegExp(`makeOfficialSkinDef\\('${id}'`));
  }

  const bbmodelThreeSrc = fs.readFileSync(path.resolve('src/lib/bbmodelThree.ts'), 'utf8');
  assert.match(bbmodelThreeSrc, /export function buildBbmodelCharacterAttachment\(/);

  const viewerSrc = fs.readFileSync(path.resolve('src/components/Cape3DViewer.tsx'), 'utf8');
  assert.equal(
    viewerSrc.includes("pointer-events-none opacity-0"),
    false,
    'Cape3DViewer must keep the 3D character visible while assets load or fail',
  );
  assert.match(viewerSrc, /buildBbmodelCharacterAttachment\(/);
  assert.match(viewerSrc, /loadOfficialDefaultSkin\(/);
  assert.match(viewerSrc, /preserveCosmetic:\s*true/);

  const storePageSrc = fs.readFileSync(path.resolve('src/pages/StorePage.tsx'), 'utf8');
  assert.equal(
    storePageSrc.includes('key={detailItem.id}'),
    false,
    'StorePage must not key Cape3DViewer by product id so WebGL & selected skin persist',
  );
  assert.equal(
    storePageSrc.includes('<BbmodelViewer'),
    false,
    'StorePage PDP must render non-cape cosmetics on the 3D Minecraft character',
  );
});

