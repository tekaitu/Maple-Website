import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import type {R2StorageClient} from './r2Storage.ts';
import {
  COSMETIC_PACKAGE_SCHEMA_VERSION,
  validateCosmeticRuntimePackage,
  validateCosmeticRuntimePackageForMapleUiV1,
  type CosmeticAssetReference,
  type CosmeticRuntimePackage,
} from '../../shared/cosmeticPackage.ts';
import {
  validateCosmeticRuntimeDraftConfig,
  type CosmeticRuntimeDraftConfig,
} from '../../shared/cosmeticPackageDraft.ts';
import {bumpCosmeticCatalogCacheVersion, cosmeticR2ObjectId, isR2KeyReferencedByCatalog, recordR2Objects} from './r2ObjectLifecycle.ts';
import {compileBlockbenchWithMapleUi, type MapleCompiledModel} from './mapleModelCompiler.ts';

export interface CosmeticRuntimePackageVersionDto {
  cosmeticId: string;
  packageVersion: string;
  schemaVersion: number;
  packageSha256: string;
  sourceSha256: string;
  createdAtIso: string;
  active: boolean;
  createdByUserId: string | null;
  createdByHandle: string | null;
}

export interface CosmeticRuntimePackageEventDto {
  id: string;
  eventType: 'published' | 'rollback';
  packageVersion: string;
  previousPackageVersion: string | null;
  actorUserId: string | null;
  actorHandle: string | null;
  createdAtIso: string;
}

export interface CosmeticRuntimeSourceAssetDto {
  id: string;
  filename: string;
  sha256: string;
  byteLength: number;
  createdAtIso: string;
}

export interface CosmeticRuntimePackageVersionDetailsDto {
  package: CosmeticRuntimePackage;
  packageSha256: string;
  createdAtIso: string;
  createdByUserId: string | null;
  createdByHandle: string | null;
  validationStatus: 'valid' | 'invalid';
  validationIssues: string[];
  assets: Array<{
    id: string;
    role: 'model' | 'texture' | 'preview';
    contentType: string;
    byteLength: number;
    sha256: string;
    availability: 'available' | 'missing' | 'unverified';
  }>;
}

export interface StoredCosmeticRuntimePackage {
  package: CosmeticRuntimePackage;
  packageSha256: string;
  createdAtIso: string;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function packageAssets(value: CosmeticRuntimePackage): Array<{asset: CosmeticAssetReference; role: 'model' | 'texture' | 'preview'}> {
  return [
    {asset: value.assets.model, role: 'model'},
    ...value.assets.textures.map((asset) => ({asset, role: 'texture' as const})),
    ...(value.assets.preview ? [{asset: value.assets.preview, role: 'preview' as const}] : []),
  ];
}

async function validatePublishedAssetReferences(
  tx: SqlExecutor,
  cosmeticId: string,
  value: CosmeticRuntimePackage,
  r2Client: Pick<R2StorageClient, 'configured' | 'headObject'>,
): Promise<{ok: true} | {ok: false; error: string}> {
  if (!r2Client.configured) return {ok: false, error: 'Runtime asset storage is unavailable.'};
  for (const {asset, role} of packageAssets(value)) {
    const record = await tx.queryOne<{
      storage_key: string;
      object_role: string;
      sha256: string | null;
      byte_length: number | null;
      content_type: string | null;
      status: string;
    }>(
      `SELECT storage_key, object_role, sha256, byte_length, content_type, status
       FROM cosmetic_r2_objects WHERE id = $1 AND cosmetic_id = $2`,
      [asset.id, cosmeticId],
    );
    const expectedRoles = role === 'texture' ? ['texture', 'sprite'] : [role];
    if (!record || !['active', 'superseded'].includes(record.status) || !expectedRoles.includes(record.object_role)) {
      return {ok: false, error: `Asset ${asset.id} is not an active published ${role} asset for this cosmetic.`};
    }
    if (
      record.sha256?.toLowerCase() !== asset.sha256 ||
      Number(record.byte_length) !== asset.byteLength ||
      record.content_type?.split(';')[0]?.trim().toLowerCase() !== asset.contentType.toLowerCase()
    ) {
      return {ok: false, error: `Asset ${asset.id} metadata does not match the immutable package reference.`};
    }
    const head = await r2Client.headObject(record.storage_key);
    if (!head.ok || !head.exists || head.contentLength !== asset.byteLength || head.contentType?.split(';')[0]?.trim().toLowerCase() !== asset.contentType.toLowerCase()) {
      return {ok: false, error: `Asset ${asset.id} is missing from R2 or its stored metadata does not match.`};
    }
    if (role === 'model' && asset.contentType.toLowerCase() !== 'application/vnd.maple.model+json') {
      return {ok: false, error: `Asset ${asset.id} is not a compiled maple-model-v1 runtime model.`};
    }
    if (role !== 'model' && !asset.contentType.toLowerCase().startsWith('image/')) {
      return {ok: false, error: `Asset ${asset.id} must be an image asset.`};
    }
  }
  return {ok: true};
}

function preparePackage(raw: unknown, cosmeticId: string): {ok: true; value: CosmeticRuntimePackage; packageJson: string; packageSha256: string} | {ok: false; error: string} {
  const initial = validateCosmeticRuntimePackageForMapleUiV1(raw);
  if (!initial.ok) return {ok: false, error: initial.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')};
  if (initial.value.cosmeticId !== cosmeticId) return {ok: false, error: 'Package cosmeticId must match the catalog record.'};

  // The server, not the caller, owns the immutable revision identifier. Excluding the version
  // field from its input avoids a self-referential digest and makes identical drafts idempotent.
  const revisionInput = {...initial.value, packageVersion: 'pending'};
  const packageVersion = `sha256:${sha256(canonicalJson(revisionInput))}`;
  const versioned = {...initial.value, packageVersion};
  const checked = validateCosmeticRuntimePackageForMapleUiV1(versioned);
  if (!checked.ok) return {ok: false, error: checked.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')};
  const packageJson = canonicalJson(checked.value);
  return {ok: true, value: checked.value, packageJson, packageSha256: sha256(packageJson)};
}

async function compileRuntimeDraft(
  db: MapleDatabase,
  cosmeticId: string,
  rawDraft: unknown,
  r2Client: Pick<R2StorageClient, 'configured' | 'getObject'>,
  compilerPath?: string,
): Promise<
  | {ok: true; package: CosmeticRuntimePackage; config: CosmeticRuntimeDraftConfig; compiled: MapleCompiledModel; modelSha256: string; textureSha256: string; compilerVersion: number}
  | {ok: false; status: number; code: string; error: string}
> {
  if (!r2Client.configured) return {ok: false, status: 503, code: 'RUNTIME_STORAGE_UNAVAILABLE', error: 'Runtime asset storage is unavailable.'};
  const cosmetic = await db.queryOne<{category: string; is_archived: number | boolean | null}>(
    `SELECT category, is_archived FROM store_cosmetic_catalog WHERE id = $1`,
    [cosmeticId],
  );
  if (!cosmetic || cosmetic.is_archived === true || cosmetic.is_archived === 1) {
    return {ok: false, status: 404, code: 'COSMETIC_NOT_FOUND', error: 'Cosmetic is missing or archived.'};
  }
  const checkedDraft = validateCosmeticRuntimeDraftConfig(rawDraft, cosmetic.category);
  if (!checkedDraft.ok) return {ok: false, status: 400, code: 'INVALID_RUNTIME_DRAFT', error: checkedDraft.error};
  const sourceRecord = await db.queryOne<{
    storage_key: string; sha256: string | null; byte_length: number | null; content_type: string | null; status: string;
  }>(
    `SELECT storage_key, sha256, byte_length, content_type, status FROM cosmetic_r2_objects
     WHERE id = $1 AND cosmetic_id = $2 AND object_role = 'model'`,
    [checkedDraft.value.sourceAssetId, cosmeticId],
  );
  if (!sourceRecord || !['active', 'superseded'].includes(sourceRecord.status)) {
    return {ok: false, status: 404, code: 'SOURCE_ASSET_NOT_FOUND', error: 'The selected Blockbench source is not an active asset for this cosmetic.'};
  }
  if (sourceRecord.content_type?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return {ok: false, status: 415, code: 'SOURCE_ASSET_TYPE_INVALID', error: 'Choose an application/json Blockbench source. Compiled runtime models cannot be used as compiler input.'};
  }
  const sourceObject = await r2Client.getObject(sourceRecord.storage_key);
  if (!sourceObject.ok) return {ok: false, status: sourceObject.notFound ? 404 : 502, code: 'SOURCE_ASSET_UNAVAILABLE', error: 'The Blockbench source could not be retrieved from R2.'};
  const sourceSha256 = crypto.createHash('sha256').update(sourceObject.body).digest('hex');
  if (
    !sourceRecord.sha256 || sourceRecord.sha256.toLowerCase() !== sourceSha256 ||
    Number(sourceRecord.byte_length) !== sourceObject.body.length || sourceObject.body.length > 8 * 1024 * 1024
  ) {
    return {ok: false, status: 422, code: 'SOURCE_ASSET_INTEGRITY_FAILED', error: 'The Blockbench source failed its stored hash or size check.'};
  }

  let compiled;
  try {
    compiled = await compileBlockbenchWithMapleUi(sourceObject.body, checkedDraft.mapping.compilerKind, compilerPath);
  } catch (error) {
    return {ok: false, status: 422, code: 'MODEL_COMPILATION_FAILED', error: error instanceof Error ? error.message : 'Blockbench compilation failed.'};
  }
  const modelKey = `cosmetics/${cosmeticId}/runtime/${compiled.modelSha256}.maple-model-v1.json`;
  const textureKey = `cosmetics/${cosmeticId}/runtime/${compiled.textureSha256}.png`;
  const modelAssetId = cosmeticR2ObjectId(modelKey);
  const textureAssetId = cosmeticR2ObjectId(textureKey);
  const config = checkedDraft.value;
  const mapping = checkedDraft.mapping;
  const packageDraft: CosmeticRuntimePackage = {
    schema: 'maple.cosmetic-package',
    schemaVersion: COSMETIC_PACKAGE_SCHEMA_VERSION,
    packageVersion: 'draft',
    cosmeticId,
    category: mapping.packageCategory,
    subcategory: mapping.subcategory,
    assets: {
      model: {
        id: modelAssetId,
        format: 'maple-model-v1',
        sha256: compiled.modelSha256,
        byteLength: compiled.modelJson.length,
        contentType: 'application/vnd.maple.model+json',
      },
      textures: [{
        id: textureAssetId,
        sha256: compiled.textureSha256,
        byteLength: compiled.texturePng.length,
        contentType: 'image/png',
      }],
    },
    parts: [{
      id: 'main',
      modelAssetId,
      textureAssetIds: [textureAssetId],
      anchor: mapping.anchor,
      transform: {
        units: 'model_pixel',
        coordinateSpace: 'anchor_local',
        pivot: [0, 0, 0],
        position: config.position,
        rotationDegrees: config.rotationDegrees,
        scale: config.scale,
      },
      render: {
        layer: config.renderLayer,
        firstPerson: false,
        thirdPerson: true,
        multiplayer: true,
        armorPolicy: config.armorPolicy,
        priority: 0,
      },
      behavior: {type: 'static_attachment'},
    }],
    variants: {supportedPlayerModels: ['classic', 'slim']},
    compatibility: {
      supportedMinecraftVersions: ['1.21.11'],
      requiredCapabilities: [`anchor.${mapping.anchor}`, 'behavior.static_attachment'],
    },
    validation: {compilerVersion: compiled.compilerVersion, sourceSha256: compiled.sourceSha256},
  };
  const validated = validateCosmeticRuntimePackageForMapleUiV1(packageDraft);
  if (!validated.ok) {
    return {ok: false, status: 400, code: 'INVALID_RUNTIME_PACKAGE', error: validated.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')};
  }
  return {
    ok: true,
    package: validated.value,
    config,
    compiled,
    modelSha256: compiled.modelSha256,
    textureSha256: compiled.textureSha256,
    compilerVersion: compiled.compilerVersion,
  };
}

export async function saveCosmeticRuntimePackageDraft(
  db: MapleDatabase,
  cosmeticId: string,
  rawDraft: unknown,
  updatedByUserId: string | null,
): Promise<{ok: true; draft: CosmeticRuntimeDraftConfig; updatedAtIso: string} | {ok: false; status: number; code: string; error: string}> {
  const cosmetic = await db.queryOne<{category: string; is_archived: number | boolean | null}>(
    `SELECT category, is_archived FROM store_cosmetic_catalog WHERE id = $1`, [cosmeticId],
  );
  if (!cosmetic || cosmetic.is_archived === true || cosmetic.is_archived === 1) {
    return {ok: false, status: 404, code: 'COSMETIC_NOT_FOUND', error: 'Cosmetic is missing or archived.'};
  }
  const checked = validateCosmeticRuntimeDraftConfig(rawDraft, cosmetic.category);
  if (!checked.ok) return {ok: false, status: 400, code: 'INVALID_RUNTIME_DRAFT', error: checked.error};
  const source = await db.queryOne<{content_type: string | null; status: string}>(
    `SELECT content_type, status FROM cosmetic_r2_objects
     WHERE id = $1 AND cosmetic_id = $2 AND object_role = 'model'`,
    [checked.value.sourceAssetId, cosmeticId],
  );
  if (!source || !['active', 'superseded'].includes(source.status) || source.content_type?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return {ok: false, status: 409, code: 'SOURCE_ASSET_NOT_AVAILABLE', error: 'Draft source must be a tracked active Blockbench JSON object for this cosmetic.'};
  }
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO store_cosmetic_runtime_package_drafts
     (cosmetic_id, source_asset_id, draft_json, updated_by_user_id, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (cosmetic_id) DO UPDATE SET source_asset_id = excluded.source_asset_id,
       draft_json = excluded.draft_json, updated_by_user_id = excluded.updated_by_user_id, updated_at = excluded.updated_at`,
    [cosmeticId, checked.value.sourceAssetId, JSON.stringify(checked.value), updatedByUserId, now],
  );
  return {ok: true, draft: checked.value, updatedAtIso: now};
}

export async function getCosmeticRuntimePackageDraft(
  db: MapleDatabase,
  cosmeticId: string,
): Promise<{draft: CosmeticRuntimeDraftConfig; updatedAtIso: string; updatedByUserId: string | null; updatedByHandle: string | null} | null> {
  const row = await db.queryOne<{category: string; draft_json: string; updated_at: string; updated_by_user_id: string | null; handle: string | null}>(
    `SELECT c.category, d.draft_json, d.updated_at, d.updated_by_user_id, u.handle
     FROM store_cosmetic_runtime_package_drafts d
     JOIN store_cosmetic_catalog c ON c.id = d.cosmetic_id
     LEFT JOIN maple_users u ON u.id = d.updated_by_user_id
     WHERE d.cosmetic_id = $1`, [cosmeticId],
  );
  if (!row) return null;
  try {
    const checked = validateCosmeticRuntimeDraftConfig(JSON.parse(row.draft_json) as unknown, row.category);
    if (!checked.ok) return null;
    return {draft: checked.value, updatedAtIso: row.updated_at, updatedByUserId: row.updated_by_user_id, updatedByHandle: row.handle};
  } catch {
    return null;
  }
}

export async function listCosmeticRuntimeSourceAssets(
  db: MapleDatabase,
  cosmeticId: string,
): Promise<CosmeticRuntimeSourceAssetDto[]> {
  const rows = await db.queryAll<{id: string; storage_key: string; sha256: string | null; byte_length: number | null; content_type: string | null; status: string; created_at: string}>(
    `SELECT id, storage_key, sha256, byte_length, content_type, status, created_at
     FROM cosmetic_r2_objects
     WHERE cosmetic_id = $1 AND object_role = 'model' AND status IN ('active', 'superseded')
       AND lower(COALESCE(content_type, '')) = 'application/json'
     ORDER BY created_at DESC, storage_key`, [cosmeticId],
  );
  return rows.filter((row) => row.sha256 && row.byte_length).map((row) => ({
    id: row.id,
    filename: row.storage_key.split('/').at(-1) ?? row.storage_key,
    sha256: row.sha256!.toLowerCase(),
    byteLength: Number(row.byte_length),
    createdAtIso: row.created_at,
  }));
}

export async function previewCosmeticRuntimePackageDraft(
  db: MapleDatabase,
  cosmeticId: string,
  rawDraft: unknown,
  r2Client: Pick<R2StorageClient, 'configured' | 'getObject'>,
  compilerPath?: string,
): Promise<
  | {ok: true; package: CosmeticRuntimePackage; modelSha256: string; textureSha256: string; compilerVersion: number; assetUploadPerformed: false; visualPreview: 'approximation'}
  | {ok: false; status: number; code: string; error: string}
> {
  const result = await compileRuntimeDraft(db, cosmeticId, rawDraft, r2Client, compilerPath);
  if (!result.ok) return result;
  return {
    ok: true,
    package: result.package,
    modelSha256: result.modelSha256,
    textureSha256: result.textureSha256,
    compilerVersion: result.compilerVersion,
    assetUploadPerformed: false,
    visualPreview: 'approximation',
  };
}

/** Compiles a saved draft, uploads immutable content-addressed assets, and creates a new package version. */
export async function publishCosmeticRuntimePackageDraft(
  db: MapleDatabase,
  cosmeticId: string,
  rawDraft: unknown,
  createdByUserId: string | null,
  r2Client: R2StorageClient,
  compilerPath?: string,
): Promise<{ok: true; version: CosmeticRuntimePackageVersionDto; modelSha256: string; textureSha256: string} | {ok: false; status: number; code: string; error: string}> {
  const result = await compileRuntimeDraft(db, cosmeticId, rawDraft, r2Client, compilerPath);
  if (!result.ok) return result;
  const modelKey = `cosmetics/${cosmeticId}/runtime/${result.modelSha256}.maple-model-v1.json`;
  const textureKey = `cosmetics/${cosmeticId}/runtime/${result.textureSha256}.png`;
  const modelType = 'application/vnd.maple.model+json';
  const textureType = 'image/png';
  const uploaded: Array<{key: string; role: 'model' | 'texture'; sha256: string; byteLength: number; contentType: string}> = [];
  try {
    const modelUpload = await r2Client.putObject({
      key: modelKey, body: result.compiled.modelJson, contentType: modelType,
      cacheControl: 'public, max-age=31536000, immutable', sha256Hex: result.modelSha256,
    });
    if (!modelUpload.ok) return {ok: false, status: 502, code: 'RUNTIME_UPLOAD_FAILED', error: 'Compiled model upload failed.'};
    uploaded.push({key: modelKey, role: 'model', sha256: result.modelSha256, byteLength: result.compiled.modelJson.length, contentType: modelType});
    const textureUpload = await r2Client.putObject({
      key: textureKey, body: result.compiled.texturePng, contentType: textureType,
      cacheControl: 'public, max-age=31536000, immutable', sha256Hex: result.textureSha256,
    });
    if (!textureUpload.ok) {
      await cleanupCompiledAssets(db, r2Client, cosmeticId, uploaded);
      return {ok: false, status: 502, code: 'RUNTIME_UPLOAD_FAILED', error: 'Compiled texture upload failed; the new model asset was removed.'};
    }
    uploaded.push({key: textureKey, role: 'texture', sha256: result.textureSha256, byteLength: result.compiled.texturePng.length, contentType: textureType});
    await recordR2Objects(db, [
      {cosmeticId, storageKey: modelKey, objectRole: 'model', publicUrl: r2Client.getPublicUrl(modelKey), sha256: result.modelSha256, byteLength: result.compiled.modelJson.length, contentType: modelType, bucketName: r2Client.bucketName},
      {cosmeticId, storageKey: textureKey, objectRole: 'texture', publicUrl: r2Client.getPublicUrl(textureKey), sha256: result.textureSha256, byteLength: result.compiled.texturePng.length, contentType: textureType, bucketName: r2Client.bucketName},
    ]);
    const published = await publishCosmeticRuntimePackage(db, cosmeticId, result.package, createdByUserId, r2Client);
    if (!published.ok) {
      await cleanupCompiledAssets(db, r2Client, cosmeticId, uploaded);
      return published;
    }
    return {ok: true, version: published.version, modelSha256: result.modelSha256, textureSha256: result.textureSha256};
  } catch (error) {
    await cleanupCompiledAssets(db, r2Client, cosmeticId, uploaded);
    return {ok: false, status: 500, code: 'RUNTIME_PUBLISH_FAILED', error: error instanceof Error ? error.message : 'Runtime package publication failed.'};
  }
}

export async function publishCosmeticRuntimePackage(
  db: MapleDatabase,
  cosmeticId: string,
  rawPackage: unknown,
  createdByUserId: string | null,
  r2Client: Pick<R2StorageClient, 'configured' | 'headObject'>,
): Promise<{ok: true; version: CosmeticRuntimePackageVersionDto} | {ok: false; status: number; code: string; error: string}> {
  const prepared = preparePackage(rawPackage, cosmeticId);
  if (!prepared.ok) return {ok: false, status: 400, code: 'INVALID_RUNTIME_PACKAGE', error: prepared.error};

  const now = new Date().toISOString();
  const result = await db.transaction(async (tx) => {
    const cosmetic = await tx.queryOne<{id: string; is_archived: number | boolean | null; runtime_package_version: string | null}>(
      `SELECT id, is_archived, runtime_package_version FROM store_cosmetic_catalog WHERE id = $1`,
      [cosmeticId],
    );
    if (!cosmetic || cosmetic.is_archived === true || cosmetic.is_archived === 1) {
      return {ok: false as const, status: 404, code: 'COSMETIC_NOT_FOUND', error: 'Cosmetic is missing or archived.'};
    }

    const assets = await validatePublishedAssetReferences(tx, cosmeticId, prepared.value, r2Client);
    if (!assets.ok) {
      return {
        ok: false as const,
        status: assets.error === 'Runtime asset storage is unavailable.' ? 503 : 409,
        code: assets.error === 'Runtime asset storage is unavailable.' ? 'ASSET_STORAGE_UNAVAILABLE' : 'RUNTIME_ASSET_NOT_PUBLISHED',
        error: assets.error,
      };
    }

    const existing = await tx.queryOne<{package_sha256: string; created_at: string}>(
      `SELECT package_sha256, created_at FROM store_cosmetic_runtime_packages
       WHERE cosmetic_id = $1 AND package_version = $2`,
      [cosmeticId, prepared.value.packageVersion],
    );
    if (existing && existing.package_sha256 !== prepared.packageSha256) {
      return {ok: false as const, status: 409, code: 'PACKAGE_VERSION_COLLISION', error: 'Package version already exists with different content.'};
    }
    if (!existing) {
      const inserted = await tx.execute(
        `INSERT INTO store_cosmetic_runtime_packages
         (cosmetic_id, package_version, schema_version, package_json, package_sha256, source_sha256, created_by_user_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (cosmetic_id, package_version) DO NOTHING`,
        [
          cosmeticId,
          prepared.value.packageVersion,
          COSMETIC_PACKAGE_SCHEMA_VERSION,
          prepared.packageJson,
          prepared.packageSha256,
          prepared.value.validation.sourceSha256,
          createdByUserId,
          now,
        ],
      );
      if (inserted.rowCount > 0) {
        await tx.execute(
          `INSERT INTO store_cosmetic_runtime_package_events
           (id, cosmetic_id, event_type, package_version, previous_package_version, actor_user_id, created_at, details_json)
           VALUES ($1, $2, 'published', $3, $4, $5, $6, $7)`,
          [crypto.randomUUID(), cosmeticId, prepared.value.packageVersion, cosmetic.runtime_package_version, createdByUserId, now, JSON.stringify({packageSha256: prepared.packageSha256})],
        );
      }
    }
    const persisted = await tx.queryOne<{package_sha256: string; created_at: string; created_by_user_id: string | null; created_by_handle: string | null}>(
      `SELECT p.package_sha256, p.created_at, p.created_by_user_id, u.handle AS created_by_handle
       FROM store_cosmetic_runtime_packages p
       LEFT JOIN maple_users u ON u.id = p.created_by_user_id
       WHERE p.cosmetic_id = $1 AND p.package_version = $2`,
      [cosmeticId, prepared.value.packageVersion],
    );
    if (!persisted || persisted.package_sha256 !== prepared.packageSha256) {
      return {ok: false as const, status: 409, code: 'PACKAGE_VERSION_COLLISION', error: 'Package version already exists with different content.'};
    }
    await tx.execute(
      `UPDATE store_cosmetic_catalog SET runtime_package_version = $1, updated_at = $2 WHERE id = $3`,
      [prepared.value.packageVersion, now, cosmeticId],
    );
    if (cosmetic.runtime_package_version !== prepared.value.packageVersion) {
      await bumpCosmeticCatalogCacheVersion(tx, now);
    }
    return {
      ok: true as const,
      version: {
        cosmeticId,
        packageVersion: prepared.value.packageVersion,
        schemaVersion: COSMETIC_PACKAGE_SCHEMA_VERSION,
        packageSha256: prepared.packageSha256,
        sourceSha256: prepared.value.validation.sourceSha256,
        createdAtIso: persisted.created_at,
        active: true,
        createdByUserId: persisted.created_by_user_id,
        createdByHandle: persisted.created_by_handle,
      },
    };
  });
  return result;
}

/** Compiles an owned Blockbench source object, stores immutable runtime assets, then publishes one package revision. */
export async function compileAndPublishCosmeticRuntimePackage(
  db: MapleDatabase,
  cosmeticId: string,
  sourceAssetId: string,
  rawPackage: unknown,
  createdByUserId: string | null,
  r2Client: R2StorageClient,
  compilerPath?: string,
): Promise<{ok: true; version: CosmeticRuntimePackageVersionDto; modelSha256: string; textureSha256: string} | {ok: false; status: number; code: string; error: string}> {
  if (!/^[A-Za-z0-9_.:-]{1,96}$/.test(sourceAssetId)) {
    return {ok: false, status: 400, code: 'INVALID_SOURCE_ASSET', error: 'Invalid Blockbench source asset identifier.'};
  }
  if (!r2Client.configured) return {ok: false, status: 503, code: 'RUNTIME_STORAGE_UNAVAILABLE', error: 'Runtime asset storage is unavailable.'};
  const sourceRecord = await db.queryOne<{
    storage_key: string; sha256: string | null; byte_length: number | null; content_type: string | null; status: string;
  }>(
    `SELECT storage_key, sha256, byte_length, content_type, status FROM cosmetic_r2_objects
     WHERE id = $1 AND cosmetic_id = $2 AND object_role = 'model'`,
    [sourceAssetId, cosmeticId],
  );
  if (!sourceRecord || !['active', 'superseded'].includes(sourceRecord.status)) {
    return {ok: false, status: 404, code: 'SOURCE_ASSET_NOT_FOUND', error: 'The Blockbench source is not an active asset for this cosmetic.'};
  }
  if (!sourceRecord.content_type?.split(';')[0]?.trim().toLowerCase().includes('json')) {
    return {ok: false, status: 415, code: 'SOURCE_ASSET_TYPE_INVALID', error: 'The source asset is not a Blockbench JSON document.'};
  }
  const sourceObject = await r2Client.getObject(sourceRecord.storage_key);
  if (!sourceObject.ok) return {ok: false, status: sourceObject.notFound ? 404 : 502, code: 'SOURCE_ASSET_UNAVAILABLE', error: 'The Blockbench source could not be retrieved from R2.'};
  const sourceSha256 = crypto.createHash('sha256').update(sourceObject.body).digest('hex');
  if (
    !sourceRecord.sha256 || sourceRecord.sha256.toLowerCase() !== sourceSha256 ||
    Number(sourceRecord.byte_length) !== sourceObject.body.length || sourceObject.body.length > 8 * 1024 * 1024
  ) {
    return {ok: false, status: 422, code: 'SOURCE_ASSET_INTEGRITY_FAILED', error: 'The Blockbench source failed its stored hash or size check.'};
  }

  const draft = rawPackage && typeof rawPackage === 'object' && !Array.isArray(rawPackage)
    ? structuredClone(rawPackage) as Record<string, unknown>
    : null;
  if (!draft || !Array.isArray(draft.parts) || draft.parts.length !== 1 || !draft.parts[0] || typeof draft.parts[0] !== 'object') {
    return {ok: false, status: 400, code: 'INVALID_RUNTIME_PACKAGE', error: 'The static compiler milestone requires exactly one configured package part.'};
  }
  const kind = compilerKind(draft.category);
  if (!kind) return {ok: false, status: 400, code: 'INVALID_RUNTIME_PACKAGE', error: 'The package category cannot be compiled as a static model.'};
  let compiled;
  try {
    compiled = await compileBlockbenchWithMapleUi(sourceObject.body, kind, compilerPath);
  } catch (error) {
    return {ok: false, status: 422, code: 'MODEL_COMPILATION_FAILED', error: error instanceof Error ? error.message : 'Blockbench compilation failed.'};
  }

  const modelKey = `cosmetics/${cosmeticId}/runtime/${compiled.modelSha256}.maple-model-v1.json`;
  const textureKey = `cosmetics/${cosmeticId}/runtime/${compiled.textureSha256}.png`;
  const modelAssetId = cosmeticR2ObjectId(modelKey);
  const textureAssetId = cosmeticR2ObjectId(textureKey);
  const modelReference = {
    id: modelAssetId, format: 'maple-model-v1' as const, sha256: compiled.modelSha256,
    byteLength: compiled.modelJson.length, contentType: 'application/vnd.maple.model+json',
  };
  const textureReference = {
    id: textureAssetId, sha256: compiled.textureSha256, byteLength: compiled.texturePng.length,
    contentType: 'image/png',
  };
  draft.packageVersion = 'draft';
  const currentAssets = draft.assets && typeof draft.assets === 'object' && !Array.isArray(draft.assets)
    ? draft.assets as Record<string, unknown>
    : {};
  draft.assets = {...currentAssets, model: modelReference, textures: [textureReference]};
  const part = draft.parts[0] as Record<string, unknown>;
  part.modelAssetId = modelAssetId;
  part.textureAssetIds = [textureAssetId];
  const packageValidation = validateCosmeticRuntimePackage({...draft, validation: {compilerVersion: compiled.compilerVersion, sourceSha256: compiled.sourceSha256}});
  if (!packageValidation.ok) {
    return {ok: false, status: 400, code: 'INVALID_RUNTIME_PACKAGE', error: packageValidation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')};
  }

  const uploaded: string[] = [];
  try {
    const modelUpload = await r2Client.putObject({
      key: modelKey, body: compiled.modelJson, contentType: modelReference.contentType,
      cacheControl: 'public, max-age=31536000, immutable', sha256Hex: compiled.modelSha256,
    });
    if (!modelUpload.ok) return {ok: false, status: 502, code: 'RUNTIME_UPLOAD_FAILED', error: 'Compiled model upload failed.'};
    uploaded.push(modelKey);
    const textureUpload = await r2Client.putObject({
      key: textureKey, body: compiled.texturePng, contentType: textureReference.contentType,
      cacheControl: 'public, max-age=31536000, immutable', sha256Hex: compiled.textureSha256,
    });
    if (!textureUpload.ok) {
      await cleanupCompiledAssets(db, r2Client, cosmeticId, [{
        key: modelKey, role: 'model', sha256: compiled.modelSha256, byteLength: compiled.modelJson.length,
        contentType: modelReference.contentType,
      }]);
      uploaded.pop();
      return {ok: false, status: 502, code: 'RUNTIME_UPLOAD_FAILED', error: 'Compiled texture upload failed; the model upload was removed.'};
    }
    uploaded.push(textureKey);
    const publicModelUrl = r2Client.getPublicUrl(modelKey);
    const publicTextureUrl = r2Client.getPublicUrl(textureKey);
    await recordR2Objects(db, [
      {cosmeticId, storageKey: modelKey, objectRole: 'model', publicUrl: publicModelUrl, sha256: compiled.modelSha256, byteLength: compiled.modelJson.length, contentType: modelReference.contentType, bucketName: r2Client.bucketName},
      {cosmeticId, storageKey: textureKey, objectRole: 'texture', publicUrl: publicTextureUrl, sha256: compiled.textureSha256, byteLength: compiled.texturePng.length, contentType: textureReference.contentType, bucketName: r2Client.bucketName},
    ]);
    const published = await publishCosmeticRuntimePackage(db, cosmeticId, packageValidation.value, createdByUserId, r2Client);
    if (!published.ok) {
      await cleanupCompiledAssets(db, r2Client, cosmeticId, [
        {key: modelKey, role: 'model', sha256: compiled.modelSha256, byteLength: compiled.modelJson.length, contentType: modelReference.contentType},
        {key: textureKey, role: 'texture', sha256: compiled.textureSha256, byteLength: compiled.texturePng.length, contentType: textureReference.contentType},
      ]);
      return published;
    }
    return {ok: true, version: published.version, modelSha256: compiled.modelSha256, textureSha256: compiled.textureSha256};
  } catch (error) {
    const generatedAssets: Array<{key: string; role: 'model' | 'texture'; sha256: string; byteLength: number; contentType: string}> = [
      {key: modelKey, role: 'model', sha256: compiled.modelSha256, byteLength: compiled.modelJson.length, contentType: modelReference.contentType},
      {key: textureKey, role: 'texture', sha256: compiled.textureSha256, byteLength: compiled.texturePng.length, contentType: textureReference.contentType},
    ];
    await cleanupCompiledAssets(db, r2Client, cosmeticId, generatedAssets.filter((asset) => uploaded.includes(asset.key)));
    return {ok: false, status: 500, code: 'RUNTIME_PUBLISH_FAILED', error: error instanceof Error ? error.message : 'Runtime package publication failed.'};
  }
}

async function cleanupCompiledAssets(
  db: MapleDatabase,
  r2Client: R2StorageClient,
  cosmeticId: string,
  assets: Array<{key: string; role: 'model' | 'texture'; sha256: string; byteLength: number; contentType: string}>,
): Promise<void> {
  const records = await Promise.all(assets.map(async (asset) => {
    // A content-addressed object can already belong to an earlier immutable
    // package revision. Never remove an asset that any published package uses.
    const referenced = await isR2KeyReferencedByCatalog(db, asset.key).catch(() => true);
    const deleted = referenced
      ? false
      : (await r2Client.deleteObject(asset.key).catch(() => ({ok: false as const, error: 'cleanup failed'}))).ok;
    return {...asset, referenced, deleted};
  }));
  await recordR2Objects(db, records.filter((asset) => !asset.referenced).map((asset) => ({
    cosmeticId,
    storageKey: asset.key,
    objectRole: asset.role,
    sha256: asset.sha256,
    byteLength: asset.byteLength,
    contentType: asset.contentType,
    bucketName: r2Client.bucketName,
    status: asset.deleted ? 'deleted' as const : 'pending_cleanup' as const,
    cleanupReason: 'tx_rollback' as const,
  })));
}

function compilerKind(category: unknown): string | null {
  switch (category) {
    case 'headwear': case 'facewear': return 'hats';
    case 'back': return 'back_items';
    case 'shoulder': case 'pet': return 'pets';
    case 'bodywear': case 'arm_wrist': case 'waist': case 'leg_foot': case 'aura_effect': case 'animated_special': return 'other';
    default: return null;
  }
}

export async function getPublishedCosmeticRuntimePackage(
  db: MapleDatabase,
  cosmeticId: string,
): Promise<StoredCosmeticRuntimePackage | null> {
  const row = await db.queryOne<{package_json: string; package_sha256: string; created_at: string}>(
    `SELECT p.package_json, p.package_sha256, p.created_at
     FROM store_cosmetic_catalog c
     JOIN store_cosmetic_runtime_packages p
       ON p.cosmetic_id = c.id AND p.package_version = c.runtime_package_version
     WHERE (c.id = $1 OR c.slug = $1) AND c.is_published = 1 AND COALESCE(c.is_archived, 0) = 0`,
    [cosmeticId],
  );
  if (!row) return null;
  try {
    const raw = JSON.parse(row.package_json) as unknown;
    const parsed = validateCosmeticRuntimePackage(raw);
    if (!parsed.ok || sha256(canonicalJson(parsed.value)) !== row.package_sha256) return null;
    return {package: parsed.value, packageSha256: row.package_sha256, createdAtIso: row.created_at};
  } catch {
    return null;
  }
}

export interface PublishedCosmeticRuntimeAsset {
  cosmeticId: string;
  packageVersion: string;
  assetId: string;
  storageKey: string;
  sha256: string;
  byteLength: number;
  contentType: string;
}

/** Resolve one immutable package asset to its tracked R2 object after verifying the package digest. */
export async function getPublishedCosmeticRuntimeAsset(
  db: MapleDatabase,
  cosmeticId: string,
  packageVersion: string,
  assetId: string,
): Promise<PublishedCosmeticRuntimeAsset | null> {
  const row = await db.queryOne<{
    cosmetic_id: string;
    package_version: string;
    package_json: string;
    package_sha256: string;
    storage_key: string;
    object_role: string;
    sha256: string | null;
    byte_length: number | null;
    content_type: string | null;
    status: string;
  }>(
    `SELECT p.cosmetic_id, p.package_version, p.package_json, p.package_sha256,
            o.storage_key, o.object_role, o.sha256, o.byte_length, o.content_type, o.status
     FROM store_cosmetic_catalog c
     JOIN store_cosmetic_runtime_packages p ON p.cosmetic_id = c.id
     JOIN cosmetic_r2_objects o ON o.cosmetic_id = c.id AND o.id = $3
     WHERE (c.id = $1 OR c.slug = $1) AND p.package_version = $2
       AND c.is_published = 1 AND COALESCE(c.is_archived, 0) = 0
       AND o.status IN ('active', 'superseded')`,
    [cosmeticId, packageVersion, assetId],
  );
  if (!row || !row.sha256 || !row.content_type || !row.byte_length) return null;
  try {
    const parsed = validateCosmeticRuntimePackage(JSON.parse(row.package_json) as unknown);
    if (!parsed.ok || sha256(canonicalJson(parsed.value)) !== row.package_sha256) return null;
    const packageAsset = packageAssets(parsed.value).find(({asset}) => asset.id === assetId);
    const reference = packageAsset?.asset;
    const roleMatches = packageAsset?.role === 'texture'
      ? row.object_role === 'texture' || row.object_role === 'sprite'
      : row.object_role === packageAsset?.role;
    if (
      !reference || !roleMatches || reference.sha256 !== row.sha256.toLowerCase() || reference.byteLength !== Number(row.byte_length) ||
      reference.contentType.toLowerCase() !== row.content_type.split(';')[0]?.trim().toLowerCase()
    ) return null;
    return {
      cosmeticId: row.cosmetic_id,
      packageVersion: row.package_version,
      assetId,
      storageKey: row.storage_key,
      sha256: row.sha256.toLowerCase(),
      byteLength: Number(row.byte_length),
      contentType: row.content_type.split(';')[0]?.trim().toLowerCase() ?? 'application/octet-stream',
    };
  } catch {
    return null;
  }
}

export async function listCosmeticRuntimePackageVersions(
  db: MapleDatabase,
  cosmeticId: string,
): Promise<CosmeticRuntimePackageVersionDto[]> {
  const rows = await db.queryAll<{
    package_version: string;
    schema_version: number;
    package_sha256: string;
    source_sha256: string;
    created_at: string;
    runtime_package_version: string | null;
    created_by_user_id: string | null;
    created_by_handle: string | null;
  }>(
    `SELECT p.package_version, p.schema_version, p.package_sha256, p.source_sha256, p.created_at,
            p.created_by_user_id, u.handle AS created_by_handle, c.runtime_package_version
     FROM store_cosmetic_runtime_packages p
     JOIN store_cosmetic_catalog c ON c.id = p.cosmetic_id
     LEFT JOIN maple_users u ON u.id = p.created_by_user_id
     WHERE p.cosmetic_id = $1
     ORDER BY p.created_at DESC, p.package_version DESC`,
    [cosmeticId],
  );
  return rows.map((row) => ({
    cosmeticId,
    packageVersion: row.package_version,
    schemaVersion: row.schema_version,
    packageSha256: row.package_sha256,
    sourceSha256: row.source_sha256,
    createdAtIso: row.created_at,
    active: row.runtime_package_version === row.package_version,
    createdByUserId: row.created_by_user_id,
    createdByHandle: row.created_by_handle,
  }));
}

export async function listCosmeticRuntimePackageEvents(
  db: MapleDatabase,
  cosmeticId: string,
): Promise<CosmeticRuntimePackageEventDto[]> {
  const rows = await db.queryAll<{
    id: string; event_type: 'published' | 'rollback'; package_version: string;
    previous_package_version: string | null; actor_user_id: string | null; actor_handle: string | null; created_at: string;
  }>(
    `SELECT e.id, e.event_type, e.package_version, e.previous_package_version, e.actor_user_id,
            u.handle AS actor_handle, e.created_at
     FROM store_cosmetic_runtime_package_events e
     LEFT JOIN maple_users u ON u.id = e.actor_user_id
     WHERE e.cosmetic_id = $1
     ORDER BY e.created_at DESC, e.id DESC`,
    [cosmeticId],
  );
  return rows.map((row) => ({
    id: row.id,
    eventType: row.event_type,
    packageVersion: row.package_version,
    previousPackageVersion: row.previous_package_version,
    actorUserId: row.actor_user_id,
    actorHandle: row.actor_handle,
    createdAtIso: row.created_at,
  }));
}

export async function getCosmeticRuntimePackageVersionDetails(
  db: MapleDatabase,
  cosmeticId: string,
  packageVersion: string,
  r2Client: Pick<R2StorageClient, 'configured' | 'headObject'>,
): Promise<CosmeticRuntimePackageVersionDetailsDto | null> {
  const row = await db.queryOne<{
    package_json: string; package_sha256: string; created_at: string; created_by_user_id: string | null; created_by_handle: string | null;
  }>(
    `SELECT p.package_json, p.package_sha256, p.created_at, p.created_by_user_id, u.handle AS created_by_handle
     FROM store_cosmetic_runtime_packages p
     LEFT JOIN maple_users u ON u.id = p.created_by_user_id
     WHERE p.cosmetic_id = $1 AND p.package_version = $2`,
    [cosmeticId, packageVersion],
  );
  if (!row) return null;
  let parsed: CosmeticRuntimePackage | null = null;
  let validationIssues: string[] = [];
  try {
    const raw = JSON.parse(row.package_json) as unknown;
    const checked = validateCosmeticRuntimePackageForMapleUiV1(raw);
    if (checked.ok && sha256(canonicalJson(checked.value)) === row.package_sha256) parsed = checked.value;
    else validationIssues = checked.ok
      ? ['Stored package digest does not match its immutable contents.']
      : checked.issues.map((issue) => `${issue.path}: ${issue.message}`);
  } catch {
    validationIssues = ['Stored package JSON could not be parsed.'];
  }
  if (!parsed) {
    const generic = (() => {
      try { return validateCosmeticRuntimePackage(JSON.parse(row.package_json) as unknown); } catch { return null; }
    })();
    if (!generic?.ok) return null;
    parsed = generic.value;
  }
  const assets = packageAssets(parsed).map(({asset, role}) => ({asset, role}));
  const details: CosmeticRuntimePackageVersionDetailsDto['assets'] = [];
  for (const {asset, role} of assets) {
    const object = await db.queryOne<{storage_key: string; object_role: string; sha256: string | null; byte_length: number | null; content_type: string | null; status: string}>(
      `SELECT storage_key, object_role, sha256, byte_length, content_type, status
       FROM cosmetic_r2_objects WHERE id = $1 AND cosmetic_id = $2`,
      [asset.id, cosmeticId],
    );
    const expectedRole = role === 'texture' ? ['texture', 'sprite'].includes(object?.object_role ?? '') : object?.object_role === role;
    let availability: 'available' | 'missing' | 'unverified' = 'missing';
    if (object && ['active', 'superseded'].includes(object.status) && expectedRole &&
      object.sha256?.toLowerCase() === asset.sha256 && Number(object.byte_length) === asset.byteLength &&
      object.content_type?.split(';')[0]?.trim().toLowerCase() === asset.contentType.toLowerCase()) {
      if (!r2Client.configured) availability = 'unverified';
      else {
        const head = await r2Client.headObject(object.storage_key);
        availability = head.ok && head.exists && head.contentLength === asset.byteLength &&
          head.contentType?.split(';')[0]?.trim().toLowerCase() === asset.contentType.toLowerCase()
          ? 'available'
          : 'missing';
      }
    }
    details.push({id: asset.id, role, contentType: asset.contentType, byteLength: asset.byteLength, sha256: asset.sha256, availability});
  }
  return {
    package: parsed,
    packageSha256: row.package_sha256,
    createdAtIso: row.created_at,
    createdByUserId: row.created_by_user_id,
    createdByHandle: row.created_by_handle,
    validationStatus: validationIssues.length === 0 ? 'valid' : 'invalid',
    validationIssues,
    assets: details,
  };
}

export async function listActiveCosmeticRuntimePackageStatuses(
  db: MapleDatabase,
  r2Client: Pick<R2StorageClient, 'configured' | 'headObject'>,
): Promise<Array<{cosmeticId: string; activePackageVersion: string | null; activePublishedAtIso: string | null; validationStatus: 'not_published' | 'valid' | 'invalid'; assetAvailability: 'not_applicable' | 'available' | 'missing' | 'unverified'}>> {
  const rows = await db.queryAll<{cosmetic_id: string; runtime_package_version: string | null; package_json: string | null; package_sha256: string | null}>(
    `SELECT c.id AS cosmetic_id, c.runtime_package_version, p.package_json, p.package_sha256
     FROM store_cosmetic_catalog c
     LEFT JOIN store_cosmetic_runtime_packages p
       ON p.cosmetic_id = c.id AND p.package_version = c.runtime_package_version`,
  );
  const results = [];
  for (const row of rows) {
    if (!row.runtime_package_version || !row.package_json || !row.package_sha256) {
      results.push({cosmeticId: row.cosmetic_id, activePackageVersion: row.runtime_package_version, activePublishedAtIso: null, validationStatus: 'not_published' as const, assetAvailability: 'not_applicable' as const});
      continue;
    }
    const details = await getCosmeticRuntimePackageVersionDetails(db, row.cosmetic_id, row.runtime_package_version, r2Client);
    if (!details) {
      results.push({cosmeticId: row.cosmetic_id, activePackageVersion: row.runtime_package_version, activePublishedAtIso: null, validationStatus: 'invalid' as const, assetAvailability: 'missing' as const});
      continue;
    }
    const assetAvailability = details.assets.every((asset) => asset.availability === 'available')
      ? 'available' as const
      : details.assets.some((asset) => asset.availability === 'missing')
        ? 'missing' as const
        : 'unverified' as const;
    results.push({cosmeticId: row.cosmetic_id, activePackageVersion: row.runtime_package_version, activePublishedAtIso: details.createdAtIso, validationStatus: details.validationStatus, assetAvailability});
  }
  return results;
}

export async function rollbackCosmeticRuntimePackage(
  db: MapleDatabase,
  cosmeticId: string,
  packageVersion: string,
  actorUserId: string | null,
  r2Client: Pick<R2StorageClient, 'configured' | 'headObject'>,
): Promise<{ok: true} | {ok: false; status: number; code: string; error: string}> {
  const result = await db.transaction(async (tx) => {
    const packageRow = await tx.queryOne<{package_version: string; package_json: string; package_sha256: string}>(
      `SELECT package_version, package_json, package_sha256 FROM store_cosmetic_runtime_packages
       WHERE cosmetic_id = $1 AND package_version = $2`,
      [cosmeticId, packageVersion],
    );
    if (!packageRow) return {ok: false as const, status: 404, code: 'PACKAGE_VERSION_NOT_FOUND', error: 'Package version not found.'};
    try {
      const parsed = validateCosmeticRuntimePackageForMapleUiV1(JSON.parse(packageRow.package_json) as unknown);
      if (!parsed.ok || sha256(canonicalJson(parsed.value)) !== packageRow.package_sha256) {
        return {ok: false as const, status: 409, code: 'PACKAGE_VERSION_INVALID', error: 'Stored package failed integrity validation.'};
      }
      const assets = await validatePublishedAssetReferences(tx, cosmeticId, parsed.value, r2Client);
      if (!assets.ok) {
        return {ok: false as const, status: assets.error === 'Runtime asset storage is unavailable.' ? 503 : 409,
          code: assets.error === 'Runtime asset storage is unavailable.' ? 'ASSET_STORAGE_UNAVAILABLE' : 'RUNTIME_ASSET_NOT_AVAILABLE', error: assets.error};
      }
    } catch {
      return {ok: false as const, status: 409, code: 'PACKAGE_VERSION_INVALID', error: 'Stored package failed integrity validation.'};
    }
    const current = await tx.queryOne<{runtime_package_version: string | null; is_archived: number | boolean | null}>(
      `SELECT runtime_package_version, is_archived FROM store_cosmetic_catalog WHERE id = $1`,
      [cosmeticId],
    );
    if (!current || current.is_archived === true || current.is_archived === 1) {
      return {ok: false as const, status: 404, code: 'COSMETIC_NOT_FOUND', error: 'Cosmetic is missing or archived.'};
    }
    const updated = await tx.execute(
      `UPDATE store_cosmetic_catalog SET runtime_package_version = $1, updated_at = $2 WHERE id = $3 AND COALESCE(is_archived, 0) = 0`,
      [packageVersion, new Date().toISOString(), cosmeticId],
    );
    if (updated.rowCount === 0) return {ok: false as const, status: 404, code: 'COSMETIC_NOT_FOUND', error: 'Cosmetic is missing or archived.'};
    if (current.runtime_package_version !== packageVersion) {
      await tx.execute(
        `INSERT INTO store_cosmetic_runtime_package_events
         (id, cosmetic_id, event_type, package_version, previous_package_version, actor_user_id, created_at, details_json)
         VALUES ($1, $2, 'rollback', $3, $4, $5, $6, '{}')`,
        [crypto.randomUUID(), cosmeticId, packageVersion, current.runtime_package_version, actorUserId, new Date().toISOString()],
      );
      await bumpCosmeticCatalogCacheVersion(tx);
    }
    return {ok: true as const};
  });
  return result;
}
