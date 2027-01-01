import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  getPublishedCosmeticRuntimeAsset,
  getPublishedCosmeticRuntimePackage,
  listCosmeticRuntimePackageVersions,
  compileAndPublishCosmeticRuntimePackage,
  publishCosmeticRuntimePackage,
  rollbackCosmeticRuntimePackage,
} from '../server/services/cosmeticPackageRepo.ts';
import type {ServerConfig} from '../server/config/env.ts';
import type {R2StorageClient} from '../server/services/r2Storage.ts';
import {cosmeticR2ObjectId, isR2KeyReferencedByCatalog, readCosmeticCatalogCacheVersion, bumpCosmeticCatalogCacheVersion, recordR2Objects} from '../server/services/r2ObjectLifecycle.ts';

function testConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    isVercel: false,
    vercelEnv: null,
    databaseRequired: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'cosmetic-package-test-secret-0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: null, clientSecret: null, publicKey: null,
      redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
      botSecret: null, botToken: null, guildId: null,
      discordLinkedRoleId: null, minecraftLinkedRoleId: null, maplePlusRoleId: null,
      guildJoinConfigured: false, botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: null, clientSecret: null,
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'consumers', scope: 'XboxLive.signin',
      configured: false, secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple Test <no-reply@mapleclient.net>', supportInbox: 'support@mapleclient.net',
      smtpHost: null, smtpPort: 465, smtpSecure: true, smtpUser: null, smtpPass: null,
      configured: false, provider: 'unconfigured', allowDevPreview: true,
    },
    staff: {emails: [], adminPasscode: null},
    tebex: {
      publicToken: null, privateKey: null, webhookSecret: null,
      apiBaseUrl: 'https://headless.tebex.io/api', verifyWebhookIp: false,
      packageMappings: {}, configured: false, webhookConfigured: false,
    },
    support: {cronSecret: 'cosmetic-package-test-cron'},
  };
}

const packageR2 = {
  configured: true,
  getObject: async (key: string) => {
    const model = key.endsWith('/model-v1.json');
    const body = Buffer.alloc(model ? 512 : 128, model ? 0x6d : 0x74);
    return {ok: true as const, body, contentType: model ? 'application/vnd.maple.model+json' : 'image/png', etag: null};
  },
  headObject: async (key: string) => {
    const model = key.endsWith('/model-v1.json');
    return {
      ok: true as const,
      exists: true,
      contentLength: model ? 512 : 128,
      contentType: model ? 'application/vnd.maple.model+json' : 'image/png',
      cacheControl: 'public, max-age=31536000, immutable',
      etag: null,
    };
  },
};

function packageDraft(position = 0, cosmeticId = 'test_hat', ids = {model: 'model', texture: 'texture-main'}) {
  const hash = 'b'.repeat(64);
  const modelBytes = Buffer.alloc(512, 0x6d);
  const textureBytes = Buffer.alloc(128, 0x74);
  return {
    schema: 'maple.cosmetic-package',
    schemaVersion: 1,
    packageVersion: 'draft',
    cosmeticId,
    category: 'headwear',
    subcategory: 'head_top',
    assets: {
      model: {id: ids.model, format: 'maple-model-v1', sha256: createHash('sha256').update(modelBytes).digest('hex'), byteLength: 512, contentType: 'application/vnd.maple.model+json'},
      textures: [{id: ids.texture, sha256: createHash('sha256').update(textureBytes).digest('hex'), byteLength: 128, contentType: 'image/png', width: 32, height: 32}],
    },
    parts: [{
      id: 'main', modelAssetId: ids.model, textureAssetIds: [ids.texture], anchor: 'head_top',
      transform: {units: 'model_pixel', coordinateSpace: 'anchor_local', pivot: [0, 0, 0], position: [position, 0, 0], rotationDegrees: [0, 0, 0], scale: [1, 1, 1]},
      render: {layer: 'cutout', firstPerson: false, thirdPerson: true, multiplayer: true, armorPolicy: 'allow_under_armor', priority: 0},
      behavior: {type: 'static_attachment'},
    }],
    variants: {supportedPlayerModels: ['classic', 'slim']},
    compatibility: {supportedMinecraftVersions: ['1.21.11'], requiredCapabilities: ['anchor.head_top']},
    validation: {compilerVersion: 1, sourceSha256: hash},
  };
}

async function registerPackageAssets(db: Awaited<ReturnType<typeof createDatabase>>, cosmeticId: string) {
  const modelKey = `cosmetics/${cosmeticId}/runtime/model-v1.json`;
  const textureKey = `cosmetics/${cosmeticId}/runtime/texture.png`;
  const modelBytes = Buffer.alloc(512, 0x6d);
  const textureBytes = Buffer.alloc(128, 0x74);
  await recordR2Objects(db, [
    {cosmeticId, storageKey: modelKey, objectRole: 'model', sha256: createHash('sha256').update(modelBytes).digest('hex'), byteLength: modelBytes.length, contentType: 'application/vnd.maple.model+json'},
    {cosmeticId, storageKey: textureKey, objectRole: 'texture', sha256: createHash('sha256').update(textureBytes).digest('hex'), byteLength: textureBytes.length, contentType: 'image/png'},
  ]);
  return {model: cosmeticR2ObjectId(modelKey), texture: cosmeticR2ObjectId(textureKey), modelKey, textureKey};
}

test('runtime package publishing is immutable, versioned, readable, and rollbackable in SQLite', async () => {
  const db = createDatabase(testConfig());
  try {
    await runMigrations(db);
    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO store_cosmetic_catalog
       (id, slug, name, category, description, price_shards, price_usd_cents, bbmodel_json,
        bbmodel_filename, cube_count, texture_count, compatibility, tebex_package_id,
        is_published, sort_order, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 0, NULL, $6, $7, 1, 1, $8, NULL, 1, 1, $9, $9)`,
      ['test_hat', 'test-hat', 'Test Hat', 'hats', 'Test package owner', '{"meta":{"format_version":"4.10","model_format":"free"},"resolution":{"width":16,"height":16},"elements":[],"outliner":[],"textures":[]}', 'test.bbmodel', '1.21.11', now],
    );
    const assets = await registerPackageAssets(db, 'test_hat');
    const multipart = packageDraft(0, 'test_hat', assets);
    const extraPart = structuredClone(multipart.parts[0]!);
    extraPart.id = 'secondary';
    multipart.parts.push(extraPart);
    const unsupportedParts = await publishCosmeticRuntimePackage(db, 'test_hat', multipart, 'staff-1', packageR2);
    assert.equal(unsupportedParts.ok, false);
    if (!unsupportedParts.ok) assert.match(unsupportedParts.error, /exactly one static package part/);

    const unknownCapability = packageDraft(0, 'test_hat', assets);
    unknownCapability.compatibility.requiredCapabilities.push('behavior.flying_follower');
    const unsupportedCapability = await publishCosmeticRuntimePackage(db, 'test_hat', unknownCapability, 'staff-1', packageR2);
    assert.equal(unsupportedCapability.ok, false);
    if (!unsupportedCapability.ok) assert.match(unsupportedCapability.error, /does not support required capability behavior.flying_follower/);

    const corruptR2 = {
      ...packageR2,
      getObject: async (key: string) => {
        const model = key.endsWith('/model-v1.json');
        return {
          ok: true as const,
          body: Buffer.alloc(model ? 512 : 128, 0),
          contentType: model ? 'application/vnd.maple.model+json' : 'image/png',
          etag: null,
        };
      },
    };
    const corruptAsset = await publishCosmeticRuntimePackage(db, 'test_hat', packageDraft(0, 'test_hat', assets), 'staff-1', corruptR2);
    assert.equal(corruptAsset.ok, false);
    if (!corruptAsset.ok) assert.match(corruptAsset.error, /bytes do not match/);

    const first = await publishCosmeticRuntimePackage(db, 'test_hat', packageDraft(0, 'test_hat', assets), 'staff-1', packageR2);
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.match(first.version.packageVersion, /^sha256:[a-f0-9]{64}$/);
    assert.equal(await readCosmeticCatalogCacheVersion(db), 2, 'publishing the first package invalidates shared catalog caches');

    const repeated = await publishCosmeticRuntimePackage(db, 'test_hat', packageDraft(0, 'test_hat', assets), 'staff-1', packageR2);
    assert.equal(repeated.ok, true);
    if (!repeated.ok) return;
    assert.equal(repeated.version.packageVersion, first.version.packageVersion);
    assert.equal(await readCosmeticCatalogCacheVersion(db), 2, 'idempotent publish does not invalidate unchanged catalog data');

    const second = await publishCosmeticRuntimePackage(db, 'test_hat', packageDraft(2, 'test_hat', assets), 'staff-1', packageR2);
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.notEqual(second.version.packageVersion, first.version.packageVersion);
    assert.equal(await readCosmeticCatalogCacheVersion(db), 3, 'publishing a new package version invalidates shared catalog caches');

    const active = await getPublishedCosmeticRuntimePackage(db, 'test-hat');
    assert.equal(active?.package.packageVersion, second.version.packageVersion);
    assert.equal(active?.package.parts[0]?.transform.position[0], 2);

    const versions = await listCosmeticRuntimePackageVersions(db, 'test_hat');
    assert.equal(versions.length, 2);
    assert.equal(versions.filter((version) => version.active).length, 1);

    const rollback = await rollbackCosmeticRuntimePackage(db, 'test_hat', first.version.packageVersion);
    assert.deepEqual(rollback, {ok: true});
    assert.equal(await readCosmeticCatalogCacheVersion(db), 4, 'rolling back the active package invalidates shared catalog caches');
    assert.equal((await getPublishedCosmeticRuntimePackage(db, 'test_hat'))?.package.packageVersion, first.version.packageVersion);
    assert.ok(await getPublishedCosmeticRuntimeAsset(db, 'test_hat', first.version.packageVersion, assets.model));
    assert.equal(await getPublishedCosmeticRuntimeAsset(db, 'test_hat', first.version.packageVersion, 'r2obj_00000000000000000000'), null);
    assert.equal(await isR2KeyReferencedByCatalog(db, assets.modelKey), true, 'R2 cleanup keeps assets referenced by historical immutable packages');
  } finally {
    await db.close();
  }
});

test('runtime package publication refuses mismatched identities and missing cosmetics', async () => {
  const db = createDatabase(testConfig());
  try {
    await runMigrations(db);
    const missing = await publishCosmeticRuntimePackage(db, 'missing', packageDraft(0, 'missing'), 'staff-1', packageR2);
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, 'COSMETIC_NOT_FOUND');

    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO store_cosmetic_catalog
       (id, slug, name, category, description, price_shards, price_usd_cents, bbmodel_json,
        bbmodel_filename, cube_count, texture_count, compatibility, tebex_package_id,
        is_published, sort_order, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 0, NULL, $6, $7, 1, 1, $8, NULL, 1, 1, $9, $9)`,
      ['test_hat', 'test-hat', 'Test Hat', 'hats', 'Test package owner', '{"meta":{"format_version":"4.10","model_format":"free"},"resolution":{"width":16,"height":16},"elements":[],"outliner":[],"textures":[]}', 'test.bbmodel', '1.21.11', now],
    );
    const assets = await registerPackageAssets(db, 'test_hat');
    const mismatch = await publishCosmeticRuntimePackage(db, 'test_hat', packageDraft(1, 'different', assets), 'staff-1', packageR2);
    assert.equal(mismatch.ok, false);
    if (!mismatch.ok) assert.equal(mismatch.code, 'INVALID_RUNTIME_PACKAGE');
    const unresolved = await publishCosmeticRuntimePackage(db, 'test_hat', packageDraft(0, 'test_hat'), 'staff-1', packageR2);
    assert.equal(unresolved.ok, false);
    if (!unresolved.ok) assert.equal(unresolved.code, 'RUNTIME_ASSET_NOT_PUBLISHED');
    const missingR2 = {
      configured: true,
      headObject: async () => ({ok: true as const, exists: false, contentLength: null, contentType: null, cacheControl: null, etag: null}),
      getObject: async () => ({ok: false as const, notFound: true, error: 'missing'}),
    };
    const unavailable = await publishCosmeticRuntimePackage(db, 'test_hat', packageDraft(2, 'test_hat', assets), 'staff-1', missingR2);
    assert.equal(unavailable.ok, false);
    if (!unavailable.ok) assert.equal(unavailable.code, 'RUNTIME_ASSET_NOT_PUBLISHED');
  } finally {
    await db.close();
  }
});

const mapleCompilerPath = process.env.MAPLE_MODEL_COMPILER_PATH?.trim();
const mapleHatFixturePath = process.env.MAPLE_HAT_FIXTURE_PATH?.trim();
test('Maple-UI compiler publishes the actual hat source as immutable model and texture assets', {skip: !mapleCompilerPath || !mapleHatFixturePath}, async () => {
  const db = createDatabase(testConfig());
  const objects = new Map<string, {body: Buffer; contentType: string; cacheControl: string | null}>();
  let failTextureUpload = false;
  const localR2: R2StorageClient = {
    configured: true,
    publicDeliveryConfigured: true,
    bucketName: 'maple-cosmetics-test',
    publicBaseUrl: 'https://assets.example.test',
    getPublicUrl: (key) => `https://assets.example.test/${key}`,
    async putObject({key, body, contentType, cacheControl, sha256Hex}) {
      const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
      if (failTextureUpload && key.endsWith('.png')) return {ok: false as const, error: 'simulated isolated upload failure'};
      if (sha256Hex && createHash('sha256').update(bytes).digest('hex') !== sha256Hex) return {ok: false as const, error: 'hash mismatch'};
      objects.set(key, {body: bytes, contentType, cacheControl: cacheControl ?? null});
      return {ok: true as const, key, url: `https://assets.example.test/${key}`, etag: null, sha256: sha256Hex ?? createHash('sha256').update(bytes).digest('hex')};
    },
    async headObject(key) {
      const value = objects.get(key);
      return {ok: true as const, exists: Boolean(value), contentLength: value?.body.length ?? null, contentType: value?.contentType ?? null, cacheControl: value?.cacheControl ?? null, etag: null};
    },
    async getObject(key) {
      const value = objects.get(key);
      return value ? {ok: true as const, body: value.body, contentType: value.contentType, etag: null} : {ok: false as const, notFound: true, error: 'missing'};
    },
    async deleteObject(key) {
      objects.delete(key);
      return {ok: true as const};
    },
    createPresignedPutUrl: () => null,
  };
  try {
    await runMigrations(db);
    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO store_cosmetic_catalog
       (id, slug, name, category, description, price_shards, price_usd_cents, bbmodel_json,
        bbmodel_filename, cube_count, texture_count, compatibility, tebex_package_id,
        is_published, sort_order, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 0, NULL, $6, $7, 1, 1, $8, NULL, 1, 1, $9, $9)`,
      ['test_hat', 'test-hat', 'Test Hat', 'hats', 'Test package owner', '{"meta":{"format_version":"4.10","model_format":"free"},"resolution":{"width":16,"height":16},"elements":[],"outliner":[],"textures":[]}', 'hat.bbmodel', '1.21.11', now],
    );
    const source = await readFile(mapleHatFixturePath!);
    const sourceSha = createHash('sha256').update(source).digest('hex');
    const sourceKey = 'cosmetics/test_hat/source/hat.bbmodel';
    objects.set(sourceKey, {body: source, contentType: 'application/json', cacheControl: null});
    await recordR2Objects(db, [{
      cosmeticId: 'test_hat', storageKey: sourceKey, objectRole: 'model', sha256: sourceSha,
      byteLength: source.length, contentType: 'application/json', bucketName: localR2.bucketName,
    }]);
    const sourceId = cosmeticR2ObjectId(sourceKey);
    const published = await compileAndPublishCosmeticRuntimePackage(
      db, 'test_hat', sourceId, packageDraft(0, 'test_hat'), 'staff-compiler-test', localR2, mapleCompilerPath,
    );
    assert.equal(published.ok, true);
    if (!published.ok) return;
    assert.equal(published.version.sourceSha256, sourceSha);
    assert.equal(published.modelSha256, '042c4689eb3e802116a97844579593c5c5dba0741239cdc4aa005fc0760e7bf9');
    assert.equal(published.textureSha256, '922b23476723269a333faf29ac14a67006d9823149068437b823939b0d4f16c3');
    const runtime = await getPublishedCosmeticRuntimePackage(db, 'test_hat');
    assert.ok(runtime);
    assert.equal(runtime.package.assets.model.format, 'maple-model-v1');
    assert.equal(runtime.package.assets.model.sha256, published.modelSha256);
    assert.equal(runtime.package.assets.textures[0]?.sha256, published.textureSha256);
    assert.equal(objects.size, 3, 'the source and both generated immutable assets are present');
    assert.equal((await getPublishedCosmeticRuntimeAsset(db, 'test_hat', published.version.packageVersion, runtime.package.assets.model.id))?.byteLength, runtime.package.assets.model.byteLength);
    const modelKey = `cosmetics/test_hat/runtime/${published.modelSha256}.maple-model-v1.json`;
    const textureKey = `cosmetics/test_hat/runtime/${published.textureSha256}.png`;
    for (const [key, reference] of [[modelKey, runtime.package.assets.model], [textureKey, runtime.package.assets.textures[0]!]] as const) {
      const head = await localR2.headObject(key);
      const fetched = await localR2.getObject(key);
      assert.equal(head.ok && head.exists, true);
      assert.equal(head.contentLength, reference.byteLength);
      assert.equal(head.contentType, reference.contentType);
      assert.equal(head.cacheControl, 'public, max-age=31536000, immutable');
      assert.equal(fetched.ok, true);
      if (fetched.ok) {
        assert.equal(fetched.body.length, reference.byteLength);
        assert.equal(createHash('sha256').update(fetched.body).digest('hex'), reference.sha256);
      }
    }
    const sourceVariant = Buffer.from(source.toString('utf8').replace('"name":"hat"', '"name":"hat-test-variant"'));
    const sourceVariantSha = createHash('sha256').update(sourceVariant).digest('hex');
    objects.set(sourceKey, {body: sourceVariant, contentType: 'application/json', cacheControl: null});
    await recordR2Objects(db, [{
      cosmeticId: 'test_hat', storageKey: sourceKey, objectRole: 'model', sha256: sourceVariantSha,
      byteLength: sourceVariant.length, contentType: 'application/json', bucketName: localR2.bucketName,
    }]);
    failTextureUpload = true;
    const failedUpload = await compileAndPublishCosmeticRuntimePackage(
      db, 'test_hat', sourceId, packageDraft(1, 'test_hat'), 'staff-compiler-test', localR2, mapleCompilerPath,
    );
    assert.equal(failedUpload.ok, false);
    if (!failedUpload.ok) assert.equal(failedUpload.code, 'RUNTIME_UPLOAD_FAILED');
    assert.equal((await getPublishedCosmeticRuntimePackage(db, 'test_hat'))?.package.packageVersion, published.version.packageVersion);
    assert.equal(objects.size, 3, 'failed texture upload removes its newly uploaded model and leaves historical assets intact');
    assert.equal(await readCosmeticCatalogCacheVersion(db), 2, 'failed package publication does not invalidate or replace the active package');
  } finally {
    await db.close();
  }
});

test('Maple-UI compiler publishes distinct hat, wing, backpack, and cloak fixtures with their runtime attachments', {skip: !mapleCompilerPath}, async () => {
  const db = createDatabase(testConfig());
  const objects = new Map<string, {body: Buffer; contentType: string; cacheControl: string | null}>();
  const localR2: R2StorageClient = {
    configured: true,
    publicDeliveryConfigured: true,
    bucketName: 'maple-category-fixtures-test',
    publicBaseUrl: 'https://assets.example.test',
    getPublicUrl: (key) => `https://assets.example.test/${key}`,
    async putObject({key, body, contentType, cacheControl, sha256Hex}) {
      const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
      const actualSha = createHash('sha256').update(bytes).digest('hex');
      if (sha256Hex && actualSha !== sha256Hex) return {ok: false as const, error: 'hash mismatch'};
      objects.set(key, {body: bytes, contentType, cacheControl: cacheControl ?? null});
      return {ok: true as const, key, url: `https://assets.example.test/${key}`, etag: null, sha256: actualSha};
    },
    async headObject(key) {
      const object = objects.get(key);
      return {ok: true as const, exists: Boolean(object), contentLength: object?.body.length ?? null,
        contentType: object?.contentType ?? null, cacheControl: object?.cacheControl ?? null, etag: null};
    },
    async getObject(key) {
      const object = objects.get(key);
      return object ? {ok: true as const, body: object.body, contentType: object.contentType, etag: null}
        : {ok: false as const, notFound: true, error: 'missing'};
    },
    async deleteObject(key) { objects.delete(key); return {ok: true as const}; },
    createPresignedPutUrl: () => null,
  };
  const cases = [
    {id: 'fixture_hat', file: 'hat.bbmodel', catalogCategory: 'hats', category: 'headwear', subcategory: 'head_top', anchor: 'head_top'},
    {id: 'fixture_wings', file: 'wings.bbmodel', catalogCategory: 'back_items', category: 'back', subcategory: 'wings', anchor: 'back'},
    {id: 'fixture_backpack', file: 'backpack.bbmodel', catalogCategory: 'back_items', category: 'back', subcategory: 'backpack', anchor: 'back'},
    {id: 'fixture_cloak', file: 'cloak.bbmodel', catalogCategory: 'back_items', category: 'back', subcategory: 'cape', anchor: 'back'},
  ];
  const modelHashes = new Set<string>();
  const textureHashes = new Set<string>();
  try {
    await runMigrations(db);
    const now = new Date().toISOString();
    for (const item of cases) {
      await db.execute(
        `INSERT INTO store_cosmetic_catalog
         (id, slug, name, category, description, price_shards, price_usd_cents, bbmodel_json,
          bbmodel_filename, cube_count, texture_count, compatibility, tebex_package_id,
          is_published, sort_order, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 0, NULL, $6, $7, 1, 1, $8, NULL, 1, 1, $9, $9)`,
        [item.id, item.id, item.id, item.catalogCategory, 'Category compiler fixture', '{}', item.file, '1.21.11', now],
      );
      const source = await readFile(new URL(`./fixtures/cosmetics/${item.file}`, import.meta.url));
      const sourceSha = createHash('sha256').update(source).digest('hex');
      const sourceKey = `cosmetics/${item.id}/source/${item.file}`;
      objects.set(sourceKey, {body: source, contentType: 'application/json', cacheControl: null});
      await recordR2Objects(db, [{cosmeticId: item.id, storageKey: sourceKey, objectRole: 'model', sha256: sourceSha,
        byteLength: source.length, contentType: 'application/json', bucketName: localR2.bucketName}]);

      const draft = packageDraft(0, item.id);
      draft.category = item.category;
      draft.subcategory = item.subcategory;
      draft.parts[0]!.anchor = item.anchor;
      draft.parts[0]!.render.layer = 'translucent';
      draft.compatibility.requiredCapabilities = [`anchor.${item.anchor}`, 'behavior.static_attachment'];
      const published = await compileAndPublishCosmeticRuntimePackage(
        db, item.id, cosmeticR2ObjectId(sourceKey), draft, 'staff-category-test', localR2, mapleCompilerPath!,
      );
      assert.equal(published.ok, true, `${item.id} compiles and publishes through the Website package service`);
      if (!published.ok) continue;
      modelHashes.add(published.modelSha256);
      textureHashes.add(published.textureSha256);
      const stored = await getPublishedCosmeticRuntimePackage(db, item.id);
      assert.ok(stored, `${item.id} has a discoverable immutable package`);
      assert.equal(stored.package.category, item.category);
      assert.equal(stored.package.subcategory, item.subcategory);
      assert.equal(stored.package.parts[0]?.anchor, item.anchor);
      assert.equal(stored.package.parts[0]?.render.layer, 'translucent');
      assert.deepEqual(stored.package.variants.supportedPlayerModels, ['classic', 'slim']);
      assert.match(stored.package.packageVersion, /^sha256:[a-f0-9]{64}$/);
      assert.ok(await getPublishedCosmeticRuntimeAsset(db, item.id, stored.package.packageVersion, stored.package.assets.model.id));
    }
    assert.equal(modelHashes.size, cases.length, 'each category fixture compiled to distinct geometry');
    assert.equal(textureHashes.size, cases.length, 'each category fixture compiled to a distinct texture atlas');
    assert.equal(objects.size, cases.length * 3, 'the local R2 boundary received source, model, and texture for every fixture');
  } finally {
    await db.close();
  }
});

test('R2 lifecycle tables and shared cosmetic cache state are migrated', async () => {
  const db = createDatabase(testConfig());
  try {
    await runMigrations(db);
    await recordR2Objects(db, [{
      cosmeticId: 'test_hat',
      storageKey: 'cosmetics/test_hat/models/fixture123.bbmodel',
      objectRole: 'model',
      sha256: 'b'.repeat(64),
      byteLength: 512,
      contentType: 'application/json',
    }]);
    const objects = await db.queryAll<{storage_key: string; status: string}>(
      `SELECT storage_key, status FROM cosmetic_r2_objects WHERE cosmetic_id = $1`,
      ['test_hat'],
    );
    assert.equal(objects.length, 1);
    assert.equal(objects[0]?.storage_key, 'cosmetics/test_hat/models/fixture123.bbmodel');
    assert.equal(objects[0]?.status, 'active');

    const before = await readCosmeticCatalogCacheVersion(db);
    assert.equal(before, 1);
    await bumpCosmeticCatalogCacheVersion(db);
    assert.equal(await readCosmeticCatalogCacheVersion(db), 2);
  } finally {
    await db.close();
  }
});
