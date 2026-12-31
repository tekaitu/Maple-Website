import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {looksLikeProductionBucketName} from '../server/config/env.ts';
import {createR2StorageClient, R2_IMMUTABLE_CACHE_CONTROL} from '../server/services/r2Storage.ts';
import {compileBlockbenchWithMapleUi} from '../server/services/mapleModelCompiler.ts';

const optedIn = process.env.MAPLE_R2_INTEGRATION === '1';
const accountId = process.env.R2_PREVIEW_ACCOUNT_ID?.trim() ?? '';
const accessKeyId = process.env.R2_PREVIEW_ACCESS_KEY_ID?.trim() ?? '';
const secretAccessKey = process.env.R2_PREVIEW_SECRET_ACCESS_KEY?.trim() ?? '';
const previewBucket = process.env.R2_PREVIEW_BUCKET_NAME?.trim() ?? '';
const requestedBucket = process.env.MAPLE_R2_INTEGRATION_BUCKET?.trim() ?? '';
const compilerPath = process.env.MAPLE_MODEL_COMPILER_PATH?.trim() ?? '';
const fixturePath = process.env.MAPLE_HAT_FIXTURE_PATH?.trim() ?? '';

const skipReason = !optedIn
  ? 'Set MAPLE_R2_INTEGRATION=1 to opt into the isolated live R2 test.'
  : !accountId || !accessKeyId || !secretAccessKey || !previewBucket || !requestedBucket
    ? 'The R2_PREVIEW_* credentials and MAPLE_R2_INTEGRATION_BUCKET are required.'
    : requestedBucket !== previewBucket || looksLikeProductionBucketName(requestedBucket)
      ? 'The requested bucket must exactly match a non-production R2_PREVIEW_BUCKET_NAME.'
      : !compilerPath || !fixturePath
        ? 'MAPLE_MODEL_COMPILER_PATH and MAPLE_HAT_FIXTURE_PATH are required.'
        : false;

test('live preview R2 stores immutable compiled hat assets and preserves earlier revision objects', {skip: skipReason}, async () => {
  const storage = createR2StorageClient({
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName: requestedBucket,
    publicBaseUrl: process.env.R2_PREVIEW_PUBLIC_BASE_URL?.trim() || null,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    configured: true,
    publicDeliveryConfigured: Boolean(process.env.R2_PREVIEW_PUBLIC_BASE_URL?.trim()),
  });
  assert.equal(storage.configured, true);
  assert.equal(storage.bucketName, requestedBucket);

  const source = await readFile(fixturePath);
  const compiled = await compileBlockbenchWithMapleUi(source, 'hats', compilerPath);
  const runPrefix = `maple-cosmetics-integration/${Date.now()}-${randomUUID().replaceAll('-', '')}`;
  const modelKey = `${runPrefix}/runtime/${compiled.modelSha256}.maple-model-v1.json`;
  const textureKey = `${runPrefix}/runtime/${compiled.textureSha256}.png`;
  const historicalKey = `${runPrefix}/history/${compiled.sourceSha256}.source.bbmodel`;
  const keys = [modelKey, textureKey, historicalKey];

  try {
    for (const key of keys) {
      assert.equal(key.startsWith(`${runPrefix}/`), true);
    }
    const modelUpload = await storage.putObject({
      key: modelKey,
      body: compiled.modelJson,
      contentType: 'application/vnd.maple.model+json',
      cacheControl: R2_IMMUTABLE_CACHE_CONTROL,
      sha256Hex: compiled.modelSha256,
    });
    assert.equal(modelUpload.ok, true);
    const textureUpload = await storage.putObject({
      key: textureKey,
      body: compiled.texturePng,
      contentType: 'image/png',
      cacheControl: R2_IMMUTABLE_CACHE_CONTROL,
      sha256Hex: compiled.textureSha256,
    });
    assert.equal(textureUpload.ok, true);
    const historicalUpload = await storage.putObject({
      key: historicalKey,
      body: source,
      contentType: 'application/json',
      cacheControl: R2_IMMUTABLE_CACHE_CONTROL,
      sha256Hex: compiled.sourceSha256,
    });
    assert.equal(historicalUpload.ok, true);

    for (const [key, bytes, contentType, expectedHash] of [
      [modelKey, compiled.modelJson, 'application/vnd.maple.model+json', compiled.modelSha256],
      [textureKey, compiled.texturePng, 'image/png', compiled.textureSha256],
      [historicalKey, source, 'application/json', compiled.sourceSha256],
    ] as const) {
      const head = await storage.headObject(key);
      assert.equal(head.ok, true);
      if (!head.ok) continue;
      assert.equal(head.exists, true);
      assert.equal(head.contentLength, bytes.length);
      assert.equal(head.contentType, contentType);
      assert.equal(head.cacheControl, R2_IMMUTABLE_CACHE_CONTROL);

      const downloaded = await storage.getObject(key);
      assert.equal(downloaded.ok, true);
      if (!downloaded.ok) continue;
      assert.equal(downloaded.body.length, bytes.length);
      assert.equal(downloaded.contentType, contentType);
      assert.equal(createHash('sha256').update(downloaded.body).digest('hex'), expectedHash);
    }
  } finally {
    for (const key of keys) {
      const removed = await storage.deleteObject(key);
      assert.equal(removed.ok, true, `only the unique integration prefix object may be removed: ${key}`);
    }
  }
});
