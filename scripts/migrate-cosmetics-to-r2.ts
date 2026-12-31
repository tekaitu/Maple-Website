import 'dotenv/config';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadServerConfig, looksLikeProductionBucketName, type ServerConfig} from '../server/config/env.ts';
import {createDatabase, type MapleDatabase} from '../server/db/client.ts';
import {parseAndValidateBbmodel} from '../shared/bbmodel.ts';
import {
  invalidateCosmeticAssetCache,
  serializeBbmodelAsset,
  uploadCosmeticAssetsToR2,
  type UploadedCosmeticR2Result,
} from '../server/services/cosmeticAssets.ts';
import {invalidateStoreCosmeticCache} from '../server/services/cosmeticsRepo.ts';
import {
  bumpCosmeticCatalogCacheVersion,
  recordR2Objects,
  type R2ObjectRecordInput,
} from '../server/services/r2ObjectLifecycle.ts';
import {
  getSharedR2Client,
  R2_IMMUTABLE_CACHE_CONTROL,
  type R2StorageClient,
} from '../server/services/r2Storage.ts';

export interface MigrateCosmeticsOptions {
  execute?: boolean;
  verify?: boolean;
  deepVerify?: boolean;
  measureOnly?: boolean;
  limit?: number | null;
  assetBaseUrl?: string;
  /** Optional test hook invoked right after R2 upload and right before conditional DB update to simulate concurrent edits. */
  beforeCommitHook?: (cosmeticId: string) => Promise<void>;
}

export interface CosmeticStorageMetrics {
  dialect: 'postgres' | 'sqlite';
  totalRows: number;
  publishedRows: number;
  databaseBackendRows: number;
  hybridBackendRows: number;
  r2BackendRows: number;
  bbmodelJsonBytes: number;
  previewImageDataBytes: number;
  metadataColumnsBytes: number;
  postgresTotalRelationBytes: number | null;
  postgresHeapBytes: number | null;
  postgresToastBytes: number | null;
}

export interface DatabaseIdentityInfo {
  database: string;
  user: string | null;
  host: string | null;
  neonProjectId: string | null;
  neonBranchId: string | null;
  neonEndpointId: string | null;
}

export interface MigrateCosmeticsReport {
  mode: 'dry-run' | 'execute' | 'verify' | 'measure';
  environment: string;
  bucketName: string | null;
  databaseIdentity?: DatabaseIdentityInfo;
  storageBefore: CosmeticStorageMetrics;
  storageAfter: CosmeticStorageMetrics | null;
  scanned: number;
  skippedUnpublished: number;
  skippedAlreadySynced: number;
  skippedMalformed: number;
  skippedConflict: number;
  migrated: number;
  verifiedOk: number;
  verifyFailed: number;
  failed: number;
  details: Array<{
    id: string;
    slug: string;
    status:
      | 'would_migrate'
      | 'migrated'
      | 'skipped_unpublished'
      | 'skipped_synced'
      | 'skipped_malformed'
      | 'skipped_conflict'
      | 'verified'
      | 'verify_failed'
      | 'failed';
    storageBackend?: string;
    uploadedCount?: number;
    preservedDedicatedThumbnail?: boolean;
    preservedAnimationMetadata?: boolean;
    message?: string;
  }>;
}

interface CatalogMigrationRow extends Record<string, unknown> {
  id: string;
  slug: string;
  category: string;
  is_published: number | boolean;
  is_archived: number | boolean | null;
  updated_at: string;
  bbmodel_json: string;
  preview_image_data: string | null;
  storage_backend: string | null;
  model_storage_key: string | null;
  model_url: string | null;
  model_sha256: string | null;
  model_byte_length: number | null;
  asset_version: string | null;
  primary_texture_storage_key: string | null;
  primary_texture_url: string | null;
  primary_texture_sha256: string | null;
  primary_texture_content_type: string | null;
  primary_texture_byte_length: number | null;
  preview_storage_key: string | null;
  preview_url: string | null;
  preview_sha256: string | null;
  preview_byte_length: number | null;
  thumbnail_storage_key: string | null;
  thumbnail_url: string | null;
  thumbnail_sha256: string | null;
  thumbnail_byte_length: number | null;
  is_animated: number | boolean | null;
  animation_sprite_storage_key: string | null;
  animation_sprite_url: string | null;
  animation_sprite_sha256: string | null;
  animation_sprite_byte_length: number | null;
  animation_metadata_json: string | null;
  textures_manifest_json: string | null;
}

interface TextureManifestEntry {
  index?: number;
  storageKey?: string | null;
  url?: string | null;
  sha256?: string | null;
  byteLength?: number | null;
  contentType?: string | null;
  animated?: boolean;
}

function runtimeObjectRecords(
  row: CatalogMigrationRow,
  uploaded: UploadedCosmeticR2Result,
  bucketName: string,
  newlyUploadedOnly = false,
): R2ObjectRecordInput[] {
  const newKeys = new Set(uploaded.uploadedKeys);
  const records = new Map<string, R2ObjectRecordInput>();
  const add = (
    storageKey: string | null | undefined,
    objectRole: R2ObjectRecordInput['objectRole'],
    publicUrl: string | null | undefined,
    sha256: string | null | undefined,
    byteLength: number | null | undefined,
    contentType: string | null | undefined,
  ) => {
    if (!storageKey || (newlyUploadedOnly && !newKeys.has(storageKey))) return;
    records.set(storageKey, {
      cosmeticId: row.id,
      storageKey,
      objectRole,
      publicUrl: publicUrl ?? null,
      sha256: sha256 ?? null,
      byteLength: byteLength ?? null,
      contentType: contentType ?? null,
      bucketName,
    });
  };

  add(uploaded.modelStorageKey, 'model', uploaded.modelUrl, uploaded.modelSha256, uploaded.modelByteLength, 'application/json');
  try {
    const textures = JSON.parse(uploaded.texturesManifestJson) as TextureManifestEntry[];
    if (Array.isArray(textures)) {
      for (const texture of textures) {
        add(
          texture.storageKey,
          texture.animated ? 'sprite' : 'texture',
          texture.url,
          texture.sha256,
          texture.byteLength,
          texture.contentType,
        );
      }
    }
  } catch {
    // uploadCosmeticAssetsToR2 always emits JSON, but an invalid manifest is not tracked.
  }
  const imageContentType = (data: string | null | undefined) => data?.match(/^data:([^;,]+)/i)?.[1] ?? null;
  add(uploaded.previewStorageKey, 'preview', uploaded.previewUrl, uploaded.previewSha256, row.preview_byte_length, imageContentType(row.preview_image_data));
  add(uploaded.thumbnailStorageKey, 'thumbnail', uploaded.thumbnailUrl, uploaded.thumbnailSha256, row.thumbnail_byte_length, imageContentType(row.preview_image_data));
  add(uploaded.animationSpriteStorageKey, 'sprite', uploaded.animationSpriteUrl, uploaded.animationSpriteSha256, row.animation_sprite_byte_length, null);
  return [...records.values()];
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function parseAnimationMetadataJson(
  raw: string | null | undefined,
): {frameWidth: number; frameHeight: number; frameCount: number; frameTimeMs: number; loop?: boolean} | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as {
      frameWidth?: unknown;
      frameHeight?: unknown;
      frameCount?: unknown;
      frameTimeMs?: unknown;
      loop?: unknown;
    };
    if (
      typeof parsed.frameWidth === 'number' &&
      typeof parsed.frameHeight === 'number' &&
      typeof parsed.frameCount === 'number' &&
      parsed.frameCount >= 2
    ) {
      return {
        frameWidth: parsed.frameWidth,
        frameHeight: parsed.frameHeight,
        frameCount: parsed.frameCount,
        frameTimeMs:
          typeof parsed.frameTimeMs === 'number' && parsed.frameTimeMs >= 16
            ? parsed.frameTimeMs
            : 100,
        loop: parsed.loop !== false,
      };
    }
  } catch {
    // ignore malformed json
  }
  return null;
}

function extractConnectionHost(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    return new URL(rawUrl.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export async function inspectDatabaseIdentity(
  db: MapleDatabase,
  options: {sqlitePath?: string | null; databaseUrl?: string | null} = {},
): Promise<DatabaseIdentityInfo> {
  if (db.dialect === 'postgres') {
    const row = await db.queryOne<{
      db_name: string;
      db_user: string | null;
      neon_project_id: string | null;
      neon_branch_id: string | null;
      neon_endpoint_id: string | null;
    }>(
      `SELECT current_database() AS db_name,
              current_user AS db_user,
              current_setting('neon.project_id', true) AS neon_project_id,
              current_setting('neon.branch_id', true) AS neon_branch_id,
              current_setting('neon.endpoint_id', true) AS neon_endpoint_id`,
    );
    return {
      database: (row?.db_name ?? '').trim(),
      user: row?.db_user ? row.db_user.trim() : null,
      host: extractConnectionHost(options.databaseUrl),
      neonProjectId: row?.neon_project_id?.trim() || null,
      neonBranchId: row?.neon_branch_id?.trim() || null,
      neonEndpointId: row?.neon_endpoint_id?.trim() || null,
    };
  }
  return {
    database: options.sqlitePath ? path.basename(options.sqlitePath) : 'sqlite',
    user: null,
    host: null,
    neonProjectId: null,
    neonBranchId: null,
    neonEndpointId: null,
  };
}

export async function verifyDatabaseIdentity(
  db: MapleDatabase,
  expectedDb: string | null | undefined,
  sqlitePath?: string | null,
  options: {
    databaseUrl?: string | null;
    expectedHost?: string | null;
    expectedNeonBranch?: string | null;
    expectedNeonProject?: string | null;
  } = {},
): Promise<
  | {ok: true; actualDb: string; identity: DatabaseIdentityInfo}
  | {ok: false; actualDb: string; identity: DatabaseIdentityInfo; error: string}
> {
  const identity = await inspectDatabaseIdentity(db, {
    sqlitePath,
    databaseUrl: options.databaseUrl,
  });
  const actualDb = identity.database;

  const expected = expectedDb?.trim() ?? '';
  if (!expected) {
    return {
      ok: false,
      actualDb,
      identity,
      error: `Missing required --expected-db=<database_name> verification flag (connected database: "${actualDb}").`,
    };
  }
  if (actualDb.toLowerCase() !== expected.toLowerCase()) {
    return {
      ok: false,
      actualDb,
      identity,
      error: `Database identity mismatch: expected "${expected}", but connected to "${actualDb}". Aborting.`,
    };
  }

  const expectedHost = options.expectedHost?.trim().toLowerCase() ?? '';
  if (expectedHost) {
    if (!identity.host || identity.host !== expectedHost) {
      return {
        ok: false,
        actualDb,
        identity,
        error: `Database host mismatch: expected "${expectedHost}", but connected to "${identity.host ?? 'unknown'}". Aborting.`,
      };
    }
  }

  const expectedBranch = options.expectedNeonBranch?.trim() ?? '';
  if (expectedBranch) {
    if (!identity.neonBranchId || identity.neonBranchId !== expectedBranch) {
      return {
        ok: false,
        actualDb,
        identity,
        error: `Neon branch mismatch: expected "${expectedBranch}", but server reported "${identity.neonBranchId ?? 'unavailable'}". Aborting.`,
      };
    }
  }

  const expectedProject = options.expectedNeonProject?.trim() ?? '';
  if (expectedProject) {
    if (!identity.neonProjectId || identity.neonProjectId !== expectedProject) {
      return {
        ok: false,
        actualDb,
        identity,
        error: `Neon project mismatch: expected "${expectedProject}", but server reported "${identity.neonProjectId ?? 'unavailable'}". Aborting.`,
      };
    }
  }

  return {ok: true, actualDb, identity};
}

export function assertMigrationEnvironmentSafe(params: {
  targetEnv: string | null;
  execute: boolean;
  confirmProduction: boolean;
  config: ServerConfig;
  databaseUrl?: string | null;
  productionDatabaseUrl?: string | null;
}): void {
  const {targetEnv, execute, confirmProduction, config} = params;

  if (config.r2?.configError) {
    throw new Error(`Refusing to run R2 migration: ${config.r2.configError}`);
  }

  const bucket = config.r2?.bucketName ?? '';
  const isProdBucket = looksLikeProductionBucketName(bucket);
  const isProdEnv = config.vercelEnv === 'production' || targetEnv === 'production';

  if (targetEnv === 'preview') {
    if (isProdBucket) {
      throw new Error(
        'Target environment is preview, but configured R2 bucket looks like a production bucket. Aborting to prevent cross-environment writes.',
      );
    }
    if (
      params.databaseUrl &&
      params.productionDatabaseUrl &&
      params.databaseUrl.trim() === params.productionDatabaseUrl.trim()
    ) {
      throw new Error(
        'Target environment is preview, but DATABASE_URL matches PRODUCTION_DATABASE_URL. Aborting.',
      );
    }
  }

  if (execute && (isProdEnv || isProdBucket) && !confirmProduction) {
    throw new Error(
      'Refusing to execute migration against a Production environment/bucket without --confirm-production.',
    );
  }
}

/**
 * Measures logical and (when running on PostgreSQL) physical table/TOAST storage bytes
 * for store_cosmetic_catalog so before/after migration storage usage can be compared objectively.
 */
export async function measureCosmeticDatabaseStorage(
  db: MapleDatabase,
): Promise<CosmeticStorageMetrics> {
  const rows = await db.queryAll<{
    is_published: number | boolean;
    storage_backend: string | null;
    bbmodel_bytes: number | string | null;
    preview_bytes: number | string | null;
    meta_bytes: number | string | null;
  }>(
    db.dialect === 'postgres'
      ? `SELECT is_published,
                storage_backend,
                COALESCE(octet_length(bbmodel_json), 0) AS bbmodel_bytes,
                COALESCE(octet_length(preview_image_data), 0) AS preview_bytes,
                COALESCE(octet_length(textures_manifest_json), 0)
                  + COALESCE(octet_length(animation_metadata_json), 0)
                  + COALESCE(octet_length(model_url), 0)
                  + COALESCE(octet_length(model_storage_key), 0) AS meta_bytes
         FROM store_cosmetic_catalog`
      : `SELECT is_published,
                storage_backend,
                COALESCE(length(CAST(bbmodel_json AS BLOB)), 0) AS bbmodel_bytes,
                COALESCE(length(CAST(preview_image_data AS BLOB)), 0) AS preview_bytes,
                COALESCE(length(CAST(textures_manifest_json AS BLOB)), 0)
                  + COALESCE(length(CAST(animation_metadata_json AS BLOB)), 0)
                  + COALESCE(length(CAST(model_url AS BLOB)), 0)
                  + COALESCE(length(CAST(model_storage_key AS BLOB)), 0) AS meta_bytes
         FROM store_cosmetic_catalog`,
  );

  let publishedRows = 0;
  let databaseBackendRows = 0;
  let hybridBackendRows = 0;
  let r2BackendRows = 0;
  let bbmodelJsonBytes = 0;
  let previewImageDataBytes = 0;
  let metadataColumnsBytes = 0;

  for (const r of rows) {
    if (toBool(r.is_published)) publishedRows += 1;
    if (r.storage_backend === 'r2') r2BackendRows += 1;
    else if (r.storage_backend === 'hybrid') hybridBackendRows += 1;
    else databaseBackendRows += 1;
    bbmodelJsonBytes += Number(r.bbmodel_bytes ?? 0);
    previewImageDataBytes += Number(r.preview_bytes ?? 0);
    metadataColumnsBytes += Number(r.meta_bytes ?? 0);
  }

  let postgresTotalRelationBytes: number | null = null;
  let postgresHeapBytes: number | null = null;
  let postgresToastBytes: number | null = null;
  if (db.dialect === 'postgres') {
    try {
      const pgSizes = await db.queryOne<{
        total_bytes: string | number | null;
        heap_bytes: string | number | null;
        toast_bytes: string | number | null;
      }>(
        `SELECT pg_total_relation_size('store_cosmetic_catalog') AS total_bytes,
                pg_relation_size('store_cosmetic_catalog') AS heap_bytes,
                COALESCE(pg_total_relation_size((
                  SELECT reltoastrelid FROM pg_class WHERE relname = 'store_cosmetic_catalog' LIMIT 1
                )), 0) AS toast_bytes`,
      );
      if (pgSizes) {
        postgresTotalRelationBytes = Number(pgSizes.total_bytes ?? 0);
        postgresHeapBytes = Number(pgSizes.heap_bytes ?? 0);
        postgresToastBytes = Number(pgSizes.toast_bytes ?? 0);
      }
    } catch {
      // ignore if restricted PG role lacks catalog inspection privileges
    }
  }

  return {
    dialect: db.dialect,
    totalRows: rows.length,
    publishedRows,
    databaseBackendRows,
    hybridBackendRows,
    r2BackendRows,
    bbmodelJsonBytes,
    previewImageDataBytes,
    metadataColumnsBytes,
    postgresTotalRelationBytes,
    postgresHeapBytes,
    postgresToastBytes,
  };
}

/**
 * Safely migrates published cosmetic assets from Neon/SQLite columns into Cloudflare R2.
 * Never deletes or modifies bbmodel_json, preview_image_data, dedicated thumbnail pointers,
 * or explicit animation metadata so instant rollback and Neon fallback remain intact.
 * Uses optimistic concurrency control on updated_at + publication state and tracks
 * all uploaded objects (and any conflict orphans) in cosmetic_r2_objects.
 */
export async function migrateCosmeticsToR2(
  db: MapleDatabase,
  r2Client: R2StorageClient,
  options: MigrateCosmeticsOptions = {},
): Promise<MigrateCosmeticsReport> {
  const mode: MigrateCosmeticsReport['mode'] = options.measureOnly
    ? 'measure'
    : options.verify
      ? 'verify'
      : options.execute
        ? 'execute'
        : 'dry-run';

  const storageBefore = await measureCosmeticDatabaseStorage(db);

  const report: MigrateCosmeticsReport = {
    mode,
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
    bucketName: r2Client.bucketName,
    storageBefore,
    storageAfter: null,
    scanned: 0,
    skippedUnpublished: 0,
    skippedAlreadySynced: 0,
    skippedMalformed: 0,
    skippedConflict: 0,
    migrated: 0,
    verifiedOk: 0,
    verifyFailed: 0,
    failed: 0,
    details: [],
  };

  if (mode === 'measure') {
    return report;
  }

  if ((mode === 'execute' || mode === 'verify') && !r2Client.configured) {
    throw new Error(
      'Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL before running --execute or --verify.',
    );
  }

  const rows = await db.queryAll<CatalogMigrationRow>(
    `SELECT id, slug, category, is_published, is_archived, updated_at, bbmodel_json, preview_image_data,
            storage_backend, model_storage_key, model_url, model_sha256, model_byte_length,
            asset_version,
            primary_texture_storage_key, primary_texture_url, primary_texture_sha256,
            primary_texture_content_type, primary_texture_byte_length,
            preview_storage_key, preview_url, preview_sha256, preview_byte_length,
            thumbnail_storage_key, thumbnail_url, thumbnail_sha256, thumbnail_byte_length,
            is_animated,
            animation_sprite_storage_key, animation_sprite_url, animation_sprite_sha256, animation_sprite_byte_length,
            animation_metadata_json, textures_manifest_json
     FROM store_cosmetic_catalog
     ORDER BY sort_order ASC, created_at ASC`,
  );

  const limitedRows =
    typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? rows.slice(0, Math.floor(options.limit))
      : rows;

  for (const row of limitedRows) {
    report.scanned += 1;
    const isPublished = toBool(row.is_published) && !toBool(row.is_archived);
    if (!isPublished) {
      report.skippedUnpublished += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'skipped_unpublished',
        message: 'Unpublished/archived cosmetics are kept private and never uploaded to public R2.',
      });
      continue;
    }

    if (mode === 'verify') {
      const verifyError = await verifyCatalogRowInR2(r2Client, row, Boolean(options.deepVerify));
      if (verifyError) {
        report.verifyFailed += 1;
        report.details.push({
          id: row.id,
          slug: row.slug,
          status: 'verify_failed',
          storageBackend: row.storage_backend ?? 'database',
          message: verifyError.message,
        });
      } else {
        report.verifiedOk += 1;
        report.details.push({
          id: row.id,
          slug: row.slug,
          status: 'verified',
          storageBackend: row.storage_backend ?? 'database',
          message: `Verified R2 objects, metadata consistency, sizes${options.deepVerify ? ', and SHA-256 checksums' : ''}.`,
        });
      }
      continue;
    }

    if (row.storage_backend === 'r2' && row.model_storage_key) {
      report.skippedAlreadySynced += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'skipped_synced',
        storageBackend: row.storage_backend,
      });
      continue;
    }

    const parsed = parseAndValidateBbmodel(row.bbmodel_json);
    if (!parsed.ok) {
      report.skippedMalformed += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'skipped_malformed',
        message: parsed.error,
      });
      continue;
    }

    if (mode === 'dry-run') {
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'would_migrate',
        storageBackend: row.storage_backend || 'database',
        message: `Would upload model + ${parsed.model.textures.length} texture(s)${row.preview_image_data ? ' + preview' : ''}.`,
      });
      continue;
    }

    // Re-check latest publication/archive/updated_at state right before uploading to public R2.
    const latest = await db.queryOne<{
      is_published: number | boolean;
      is_archived: number | boolean | null;
      updated_at: string;
    }>(
      `SELECT is_published, is_archived, updated_at
       FROM store_cosmetic_catalog WHERE id = $1 LIMIT 1`,
      [row.id],
    );
    if (
      !latest ||
      !toBool(latest.is_published) ||
      toBool(latest.is_archived) ||
      latest.updated_at !== row.updated_at
    ) {
      report.skippedConflict += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'skipped_conflict',
        message: 'Cosmetic changed or was unpublished before upload started; skipped cleanly.',
      });
      continue;
    }

    const existingAnimMeta = parseAnimationMetadataJson(row.animation_metadata_json);
    const hasDedicatedThumbnail = Boolean(
      row.thumbnail_storage_key &&
        row.thumbnail_storage_key !== row.preview_storage_key,
    );

    const uploaded = await uploadCosmeticAssetsToR2(r2Client, {
      cosmeticId: row.id,
      category: row.category,
      isPublished: true,
      bbmodel: parsed.model,
      previewImageData: row.preview_image_data,
      animationMetadata: existingAnimMeta,
      assetBaseUrl: options.assetBaseUrl ?? '',
    });

    if (options.beforeCommitHook) {
      await options.beforeCommitHook(row.id);
    }

    if (uploaded.failedKeys.length > 0 && uploaded.uploadedCount === 0) {
      report.failed += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'failed',
        storageBackend: uploaded.storageBackend,
        message: uploaded.warnings[0] ?? 'R2 upload failed.',
      });
      continue;
    }

    // Preserve valid existing asset pointers if a retry fails on an individual asset with the same SHA-256.
    const preserveModel =
      !uploaded.modelStorageKey &&
      Boolean(row.model_storage_key) &&
      row.model_sha256 === uploaded.modelSha256;
    const nextModelKey = preserveModel ? row.model_storage_key : uploaded.modelStorageKey;
    const nextModelUrl = preserveModel ? row.model_url : uploaded.modelUrl;
    const nextModelBytes = preserveModel ? row.model_byte_length : uploaded.modelByteLength;

    const preservePreview =
      !uploaded.previewStorageKey &&
      Boolean(row.preview_storage_key) &&
      row.preview_sha256 === uploaded.previewSha256;
    const nextPreviewKey = preservePreview ? row.preview_storage_key : uploaded.previewStorageKey;
    const nextPreviewUrl = preservePreview ? row.preview_url : uploaded.previewUrl;
    const nextPreviewBytes = preservePreview ? row.preview_byte_length : uploaded.previewByteLength;

    const nextThumbKey = hasDedicatedThumbnail
      ? row.thumbnail_storage_key
      : uploaded.thumbnailStorageKey ?? (preservePreview ? row.preview_storage_key : null);
    const nextThumbUrl = hasDedicatedThumbnail
      ? row.thumbnail_url
      : uploaded.thumbnailUrl ?? (preservePreview ? row.preview_url : null);
    const nextThumbSha = hasDedicatedThumbnail
      ? row.thumbnail_sha256
      : uploaded.thumbnailSha256 ?? (preservePreview ? row.preview_sha256 : null);
    const nextThumbBytes = hasDedicatedThumbnail
      ? row.thumbnail_byte_length
      : uploaded.thumbnailByteLength ?? (preservePreview ? row.preview_byte_length : null);

    const preserveSprite =
      !uploaded.animationSpriteStorageKey &&
      Boolean(row.animation_sprite_storage_key) &&
      row.animation_sprite_sha256 === uploaded.animationSpriteSha256;
    const nextSpriteKey = preserveSprite
      ? row.animation_sprite_storage_key
      : uploaded.animationSpriteStorageKey;
    const nextSpriteUrl = preserveSprite ? row.animation_sprite_url : uploaded.animationSpriteUrl;
    const nextSpriteBytes = preserveSprite
      ? row.animation_sprite_byte_length
      : uploaded.animationSpriteByteLength;

    const nextAnimMetaJson = uploaded.animationMetadataJson ?? row.animation_metadata_json ?? null;

    // Reconcile textures manifest entries so a partial retry preserves valid previous texture pointers.
    let nextPrimaryTexKey = uploaded.primaryTextureStorageKey;
    let nextPrimaryTexUrl = uploaded.primaryTextureUrl;
    let nextPrimaryTexSha = uploaded.primaryTextureSha256;
    let nextPrimaryTexType = uploaded.primaryTextureContentType;
    let nextPrimaryTexBytes = uploaded.primaryTextureByteLength;
    let nextTexturesManifestJson = uploaded.texturesManifestJson;
    if (row.textures_manifest_json) {
      try {
        const oldManifest = JSON.parse(row.textures_manifest_json) as TextureManifestEntry[];
        const newManifest = JSON.parse(uploaded.texturesManifestJson) as Array<
          Record<string, unknown> & TextureManifestEntry
        >;
        const merged = newManifest.map((entry) => {
          if (entry.storageKey) return entry;
          const match = oldManifest.find(
            (old) => old.index === entry.index && old.sha256 === entry.sha256 && old.storageKey,
          );
          if (match) {
            return {
              ...entry,
              storageKey: match.storageKey,
              url: match.url ?? entry.url,
              byteLength: match.byteLength ?? entry.byteLength,
            };
          }
          return entry;
        });
        nextTexturesManifestJson = JSON.stringify(merged);
        const primary = merged[0];
        if (primary?.storageKey) {
          nextPrimaryTexKey = primary.storageKey;
          nextPrimaryTexUrl = primary.url ?? nextPrimaryTexUrl;
          nextPrimaryTexSha = primary.sha256 ?? nextPrimaryTexSha;
          nextPrimaryTexBytes = primary.byteLength ?? nextPrimaryTexBytes;
        }
      } catch {
        // use newly generated manifest
      }
    }

    const updatedConflict = await db.transaction(async (tx) => {
      const updateRes = await tx.execute(
        `UPDATE store_cosmetic_catalog
         SET storage_backend = $1,
             model_storage_key = $2,
             model_url = $3,
             model_sha256 = $4,
             model_byte_length = $5,
             asset_version = $6,
             primary_texture_storage_key = $7,
             primary_texture_url = $8,
             primary_texture_sha256 = $9,
             primary_texture_content_type = $10,
             primary_texture_byte_length = $11,
             textures_manifest_json = $12,
             preview_storage_key = $13,
             preview_url = $14,
             preview_sha256 = $15,
             preview_byte_length = $16,
             thumbnail_storage_key = $17,
             thumbnail_url = $18,
             thumbnail_sha256 = $19,
             thumbnail_byte_length = $20,
             is_animated = $21,
             animation_sprite_storage_key = $22,
             animation_sprite_url = $23,
             animation_sprite_sha256 = $24,
             animation_sprite_byte_length = $25,
             animation_metadata_json = $26,
             r2_synced_at = $27
         WHERE id = $28
           AND updated_at = $29
           AND is_published = 1
           AND (is_archived IS NULL OR is_archived = 0)`,
        [
          uploaded.storageBackend,
          nextModelKey,
          nextModelUrl,
          uploaded.modelSha256,
          nextModelBytes ?? null,
          uploaded.assetVersion,
          nextPrimaryTexKey,
          nextPrimaryTexUrl,
          nextPrimaryTexSha,
          nextPrimaryTexType,
          nextPrimaryTexBytes ?? null,
          nextTexturesManifestJson,
          nextPreviewKey,
          nextPreviewUrl,
          uploaded.previewSha256,
          nextPreviewBytes ?? null,
          nextThumbKey,
          nextThumbUrl,
          nextThumbSha,
          nextThumbBytes ?? null,
          uploaded.isAnimated ? 1 : 0,
          nextSpriteKey,
          nextSpriteUrl,
          uploaded.animationSpriteSha256,
          nextSpriteBytes ?? null,
          nextAnimMetaJson,
          uploaded.r2SyncedAt,
          row.id,
          row.updated_at,
        ],
      );

      if (updateRes.rowCount === 0) {
        // Record any newly uploaded keys as orphans so they are tracked for later cleanup.
        const orphans = runtimeObjectRecords(row, uploaded, r2Client.bucketName, true).map((rec) => ({
          ...rec,
          status: 'rollback_orphan',
          cleanupReason: 'migration_conflict',
        }));
        await recordR2Objects(tx, orphans);
        return true;
      }

      await recordR2Objects(tx, runtimeObjectRecords(row, uploaded, r2Client.bucketName));
      await bumpCosmeticCatalogCacheVersion(tx);
      return false;
    });

    if (updatedConflict) {
      report.skippedConflict += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'skipped_conflict',
        message: 'Concurrent staff edit/unpublish/archive detected; aborted row update and tracked uploaded keys as rollback_orphan.',
      });
      continue;
    }

    report.migrated += 1;
    report.details.push({
      id: row.id,
      slug: row.slug,
      status: 'migrated',
      storageBackend: uploaded.storageBackend,
      uploadedCount: uploaded.uploadedCount,
      preservedDedicatedThumbnail: hasDedicatedThumbnail,
      preservedAnimationMetadata: Boolean(existingAnimMeta),
      message: uploaded.warnings.length > 0 ? uploaded.warnings.join('; ') : undefined,
    });
  }

  if (mode === 'execute') {
    report.storageAfter = await measureCosmeticDatabaseStorage(db);
    if (report.migrated > 0) {
      invalidateStoreCosmeticCache();
      invalidateCosmeticAssetCache();
    }
  }

  return report;
}

async function verifyCatalogRowInR2(
  r2Client: R2StorageClient,
  row: CatalogMigrationRow,
  deepVerify: boolean,
): Promise<{message: string} | null> {
  if (row.storage_backend !== 'r2') {
    return {message: `Expected storage_backend='r2', found '${row.storage_backend ?? 'database'}'.`};
  }

  const parsedModel = parseAndValidateBbmodel(row.bbmodel_json);
  if (parsedModel.ok) {
    const current = serializeBbmodelAsset(parsedModel.model);
    if (!row.model_sha256 || row.model_sha256.toLowerCase() !== current.sha256.toLowerCase()) {
      return {
        message: `Stale model_sha256 (DB has ${row.model_sha256 ?? 'null'}, bbmodel_json hashes to ${current.sha256}).`,
      };
    }
  }

  if (row.preview_image_data && !row.preview_storage_key) {
    return {message: 'preview_image_data exists in DB, but preview_storage_key is null.'};
  }

  if (toBool(row.is_animated) && !row.animation_sprite_storage_key) {
    return {message: 'Cosmetic is marked animated, but animation_sprite_storage_key is null.'};
  }

  const checkUrlMatches = (
    label: string,
    key: string | null | undefined,
    storedUrl: string | null | undefined,
  ): string | null => {
    if (!key) return null;
    const expectedUrl = r2Client.getPublicUrl(key);
    if (expectedUrl && storedUrl && storedUrl !== expectedUrl) {
      return `${label}_url mismatch (expected "${expectedUrl}", got "${storedUrl}").`;
    }
    return null;
  };

  for (const [label, key, url] of [
    ['model', row.model_storage_key, row.model_url],
    ['preview', row.preview_storage_key, row.preview_url],
    ['thumbnail', row.thumbnail_storage_key, row.thumbnail_url],
    ['animation_sprite', row.animation_sprite_storage_key, row.animation_sprite_url],
    ['primary_texture', row.primary_texture_storage_key, row.primary_texture_url],
  ] as const) {
    const err = checkUrlMatches(label, key, url);
    if (err) return {message: err};
  }

  const keysToCheck: Array<{
    role: string;
    key: string;
    expectedSha?: string | null;
    expectedBytes?: number | null;
  }> = [];

  if (!row.model_storage_key) {
    return {message: 'Missing model_storage_key.'};
  }
  keysToCheck.push({
    role: 'model',
    key: row.model_storage_key,
    expectedSha: row.model_sha256,
    expectedBytes: row.model_byte_length,
  });

  if (row.preview_storage_key) {
    keysToCheck.push({
      role: 'preview',
      key: row.preview_storage_key,
      expectedSha: row.preview_sha256,
      expectedBytes: row.preview_byte_length,
    });
  }

  if (row.thumbnail_storage_key && row.thumbnail_storage_key !== row.preview_storage_key) {
    keysToCheck.push({
      role: 'thumbnail',
      key: row.thumbnail_storage_key,
      expectedSha: row.thumbnail_sha256,
      expectedBytes: row.thumbnail_byte_length,
    });
  }

  if (row.animation_sprite_storage_key) {
    keysToCheck.push({
      role: 'sprite',
      key: row.animation_sprite_storage_key,
      expectedSha: row.animation_sprite_sha256,
      expectedBytes: row.animation_sprite_byte_length,
    });
  }

  if (row.textures_manifest_json) {
    let manifest: TextureManifestEntry[];
    try {
      const parsed = JSON.parse(row.textures_manifest_json) as unknown;
      if (!Array.isArray(parsed)) {
        return {message: 'Corrupted textures_manifest_json (expected JSON array).'};
      }
      manifest = parsed as TextureManifestEntry[];
    } catch {
      return {message: 'Malformed textures_manifest_json (invalid JSON).'};
    }
    if (
      manifest.length > 0 &&
      manifest[0]?.storageKey &&
      row.primary_texture_storage_key &&
      manifest[0].storageKey !== row.primary_texture_storage_key
    ) {
      return {message: 'primary_texture_storage_key does not match textures_manifest_json[0].storageKey.'};
    }
    for (const entry of manifest) {
      if (!entry?.storageKey) {
        return {message: `Texture manifest entry ${entry?.index ?? '?'} is missing storageKey.`};
      }
      const urlErr = checkUrlMatches(`texture[${entry.index ?? '?'}]`, entry.storageKey, entry.url);
      if (urlErr) return {message: urlErr};
      if (!keysToCheck.some((k) => k.key === entry.storageKey)) {
        keysToCheck.push({
          role: 'texture',
          key: entry.storageKey,
          expectedSha: entry.sha256,
          expectedBytes: entry.byteLength,
        });
      }
    }
  }

  for (const item of keysToCheck) {
    const head = await r2Client.headObject(item.key);
    if (!head.ok) {
      return {message: `Unreadable ${item.role} object (${head.error}): ${item.key}`};
    }
    if (!head.exists) {
      return {message: `Missing ${item.role} object (404) in R2: ${item.key}`};
    }
    if (typeof item.expectedBytes === 'number' && item.expectedBytes > 0) {
      if (typeof head.contentLength !== 'number') {
        return {message: `Missing Content-Length header for ${item.role} object: ${item.key}`};
      }
      if (head.contentLength !== item.expectedBytes) {
        return {
          message: `Byte-length mismatch for ${item.role} ${item.key} (expected ${item.expectedBytes}, got ${head.contentLength})`,
        };
      }
    }
    if (head.cacheControl && head.cacheControl !== R2_IMMUTABLE_CACHE_CONTROL) {
      return {
        message: `Unexpected Cache-Control for ${item.role} ${item.key} (expected "${R2_IMMUTABLE_CACHE_CONTROL}", got "${head.cacheControl}")`,
      };
    }
    if (deepVerify && item.expectedSha) {
      const fetched = await r2Client.getObject(item.key);
      if (!fetched.ok) {
        return {message: `Failed deep SHA-256 read for ${item.role} ${item.key}: ${fetched.error}`};
      }
      const actualSha = createHash('sha256').update(fetched.body).digest('hex');
      if (actualSha !== item.expectedSha.toLowerCase()) {
        return {message: `SHA-256 mismatch for ${item.role} ${item.key}`};
      }
    }
  }

  return null;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const verify = args.includes('--verify');
  const deepVerify = args.includes('--deep-verify');
  const measureOnly = args.includes('--measure');
  const confirmProduction = args.includes('--confirm-production');
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number.parseInt(limitArg.slice('--limit='.length), 10) : null;
  const envArg = args.find((a) => a.startsWith('--env='));
  const targetEnv = envArg ? envArg.slice('--env='.length).trim().toLowerCase() : null;
  const expectedDbArg = args.find((a) => a.startsWith('--expected-db='));
  const expectedDb = expectedDbArg ? expectedDbArg.slice('--expected-db='.length).trim() : null;
  const expectedHostArg = args.find((a) => a.startsWith('--expected-host='));
  const expectedHost = expectedHostArg ? expectedHostArg.slice('--expected-host='.length).trim() : null;
  const expectedBranchArg = args.find((a) => a.startsWith('--expected-neon-branch='));
  const expectedNeonBranch = expectedBranchArg ? expectedBranchArg.slice('--expected-neon-branch='.length).trim() : null;
  const expectedProjectArg = args.find((a) => a.startsWith('--expected-neon-project='));
  const expectedNeonProject = expectedProjectArg ? expectedProjectArg.slice('--expected-neon-project='.length).trim() : null;

  if (targetEnv === 'preview') {
    process.env.VERCEL_ENV = 'preview';
    if (!process.env.DATABASE_URL && process.env.PREVIEW_DATABASE_URL) {
      process.env.DATABASE_URL = process.env.PREVIEW_DATABASE_URL;
    }
  } else if (targetEnv === 'production') {
    process.env.VERCEL_ENV = 'production';
    if (!process.env.DATABASE_URL && process.env.PRODUCTION_DATABASE_URL) {
      process.env.DATABASE_URL = process.env.PRODUCTION_DATABASE_URL;
    }
  }

  const config = loadServerConfig();

  assertMigrationEnvironmentSafe({
    targetEnv,
    execute,
    confirmProduction,
    config,
    databaseUrl: process.env.DATABASE_URL,
    productionDatabaseUrl: process.env.PRODUCTION_DATABASE_URL,
  });

  const db = createDatabase(config);
  const r2Client = getSharedR2Client(config);

  try {
    const databaseIdentity = await inspectDatabaseIdentity(db, {
      sqlitePath: config.sqlitePath,
      databaseUrl: config.databaseUrl,
    });
    const shouldVerifyIdentity =
      (execute && (targetEnv === 'preview' || targetEnv === 'production' || Boolean(config.databaseUrl))) ||
      Boolean(expectedDb || expectedHost || expectedNeonBranch || expectedNeonProject);
    if (shouldVerifyIdentity) {
      const idCheck = await verifyDatabaseIdentity(db, expectedDb, config.sqlitePath, {
        databaseUrl: config.databaseUrl,
        expectedHost,
        expectedNeonBranch,
        expectedNeonProject,
      });
      if (!idCheck.ok) {
        throw new Error(idCheck.error);
      }
    }

    const report = await migrateCosmeticsToR2(db, r2Client, {
      execute,
      verify,
      deepVerify,
      measureOnly,
      limit: Number.isFinite(limit) && limit && limit > 0 ? limit : null,
      assetBaseUrl: config.assetCdnUrl || config.appUrl,
    });

    console.log(JSON.stringify({...report, databaseIdentity}, null, 2));
    if (report.failed > 0 || report.verifyFailed > 0 || report.skippedConflict > 0) {
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error('[R2 Migration] Failed:', err instanceof Error ? err.message : 'Unknown error');
    process.exit(1);
  });
}
