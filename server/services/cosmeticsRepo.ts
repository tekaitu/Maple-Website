import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import type {CosmeticChangeDiffEntry} from '../../shared/cosmeticManagement.ts';
import {
  computeCosmeticDiscountPercent,
  inspectBbmodelCompatibilityWarnings,
  normalizeCosmeticCategory,
  parseAndValidateBbmodel,
  type BbmodelCompatibilityWarning,
  type CosmeticCategory,
  type NormalizedBbmodel,
  type StoreCosmeticDto,
} from '../../shared/bbmodel.ts';
import {
  ensureMinecraftEntitlementRow,
  type AccountView,
} from './accountRepo.ts';
import {getCosmeticBundleById, grantEntitlement} from './entitlementsRepo.ts';
import {
  buildCosmeticAssetMetadata,
  buildCosmeticAssetMetadataFromStoredRow,
  cleanupUploadedR2Keys,
  invalidateCosmeticAssetCache,
  MAX_COSMETIC_MODEL_BYTES,
  MAX_COSMETIC_PREVIEW_BYTES,
  MAX_COSMETIC_TEXTURE_BYTES,
  MAX_COSMETIC_THUMBNAIL_BYTES,
  PREVIEW_ALLOWED_MIME_TYPES,
  prepareCapeUploadDataUri,
  TEXTURE_ALLOWED_MIME_TYPES,
  THUMBNAIL_ALLOWED_MIME_TYPES,
  uploadCosmeticAssetsToR2,
  validateDecodedImageUpload,
  type ExistingR2AssetEntry,
  type StoredAssetMetadataRow,
  type UploadedCosmeticR2Result,
} from './cosmeticAssets.ts';
import type {R2StorageClient} from './r2Storage.ts';
import {invalidateTebexPackageMappingsCache} from './tebexService.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import type {CosmeticAnimationMetadataDto} from '../../shared/bbmodel.ts';
import {
  buildCanonicalCapeBbmodel,
  GIF_UNSUPPORTED_CAPE_REASON,
  isGifDataUri,
} from '../../shared/cape.ts';

interface StoreCosmeticRow extends StoredAssetMetadataRow, Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  category: string;
  description: string;
  price_shards: number;
  original_price_shards?: number | null;
  price_usd_cents: number | null;
  original_price_usd_cents?: number | null;
  bbmodel_json: string;
  bbmodel_filename: string;
  cube_count: number;
  texture_count: number;
  compatibility: string;
  compatibility_warnings_json?: string | null;
  tebex_package_id: string | null;
  is_published: number | boolean;
  is_archived?: number | boolean;
  archived_at?: string | null;
  preview_image_data?: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

const PUBLIC_LIST_CACHE_TTL_MS = 30_000;
const publicListCacheByDb = new WeakMap<
  object,
  Map<string, {expiresAt: number; items: StoreCosmeticDto[]}>
>();
const publicSummaryCacheByDb = new WeakMap<
  object,
  Map<string, {expiresAt: number; items: StoreCosmeticSummaryItem[]}>
>();

function getDbListCache(db: object): Map<string, {expiresAt: number; items: StoreCosmeticDto[]}> {
  let map = publicListCacheByDb.get(db);
  if (!map) {
    map = new Map();
    publicListCacheByDb.set(db, map);
  }
  return map;
}

function getDbSummaryCache(
  db: object,
): Map<string, {expiresAt: number; items: StoreCosmeticSummaryItem[]}> {
  let map = publicSummaryCacheByDb.get(db);
  if (!map) {
    map = new Map();
    publicSummaryCacheByDb.set(db, map);
  }
  return map;
}

export function invalidateStoreCosmeticCache(db?: object): void {
  if (db) {
    publicListCacheByDb.delete(db);
    publicSummaryCacheByDb.delete(db);
  }
  invalidateCosmeticAssetCache(db);
  invalidateTebexPackageMappingsCache(db);
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function slugifyCosmeticName(raw: string): string {
  const base = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'maple-cosmetic';
}

function parseWarningsJson(
  rawJson: string | null | undefined,
  parsedModel: NormalizedBbmodel,
): BbmodelCompatibilityWarning[] {
  if (rawJson && rawJson.trim()) {
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      if (Array.isArray(parsed)) {
        return parsed as BbmodelCompatibilityWarning[];
      }
    } catch {
      // fall through
    }
  }
  return inspectBbmodelCompatibilityWarnings(undefined, parsedModel);
}

function mapCosmeticRow(row: StoreCosmeticRow, assetBaseUrl = ''): StoreCosmeticDto | null {
  try {
    const parsed = parseAndValidateBbmodel(row.bbmodel_json);
    if (!parsed.ok) return null;
    const isPublished = toBool(row.is_published);
    const assetMeta = buildCosmeticAssetMetadata(
      {
        id: row.id,
        category: row.category,
        isPublished,
        bbmodel: parsed.model,
        previewImageData: row.preview_image_data,
        storedMeta: row,
      },
      assetBaseUrl,
    );
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: normalizeCosmeticCategory(row.category),
      description: row.description,
      priceShards: Math.max(0, Math.round(Number(row.price_shards ?? 0))),
      originalPriceShards:
        row.original_price_shards === null || row.original_price_shards === undefined
          ? null
          : Math.max(0, Math.round(Number(row.original_price_shards))),
      priceUsdCents:
        row.price_usd_cents === null || row.price_usd_cents === undefined
          ? null
          : Math.max(0, Math.round(Number(row.price_usd_cents))),
      originalPriceUsdCents:
        row.original_price_usd_cents === null || row.original_price_usd_cents === undefined
          ? null
          : Math.max(0, Math.round(Number(row.original_price_usd_cents))),
      discountPercent: computeCosmeticDiscountPercent({
        priceUsdCents:
          row.price_usd_cents === null || row.price_usd_cents === undefined
            ? null
            : Math.max(0, Math.round(Number(row.price_usd_cents))),
        originalPriceUsdCents:
          row.original_price_usd_cents === null || row.original_price_usd_cents === undefined
            ? null
            : Math.max(0, Math.round(Number(row.original_price_usd_cents))),
        priceShards: Math.max(0, Math.round(Number(row.price_shards ?? 0))),
        originalPriceShards:
          row.original_price_shards === null || row.original_price_shards === undefined
            ? null
            : Math.max(0, Math.round(Number(row.original_price_shards))),
      }),
      bbmodel: parsed.model,
      bbmodelFilename: row.bbmodel_filename,
      cubeCount: Number(row.cube_count ?? parsed.summary.cubeCount),
      textureCount: Number(row.texture_count ?? parsed.summary.textureCount),
      compatibility: row.compatibility || '1.8.9 – 1.21.4+',
      compatibilityWarnings: parseWarningsJson(row.compatibility_warnings_json, parsed.model),
      tebexPackageId: row.tebex_package_id ?? null,
      isPublished,
      isArchived: toBool(row.is_archived),
      archivedAtIso: row.archived_at ?? null,
      sortOrder: Number(row.sort_order ?? 50),
      ...assetMeta,
      createdAtIso: row.created_at,
      updatedAtIso: row.updated_at,
    };
  } catch (error) {
    console.warn(`[Maple Cosmetics] Skipping malformed cosmetic row "${row.id}":`, error);
    return null;
  }
}

export async function listStoreCosmetics(
  db: MapleDatabase,
  options: {
    includeUnpublished?: boolean;
    includeArchived?: boolean;
    assetBaseUrl?: string;
    bypassCache?: boolean;
  } = {},
): Promise<StoreCosmeticDto[]> {
  const isPublicCacheable = !options.includeUnpublished && !options.includeArchived && !options.bypassCache;
  const cacheKey = (options.assetBaseUrl ?? '').trim().replace(/\/+$/, '');
  const listCache = getDbListCache(db);
  if (isPublicCacheable) {
    const cached = listCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.items;
    }
  }

  const rows = await db.queryAll<StoreCosmeticRow>(
    `SELECT *
     FROM store_cosmetic_catalog
     ORDER BY is_archived ASC, sort_order ASC, created_at DESC`,
  );

  const items: StoreCosmeticDto[] = [];
  for (const row of rows) {
    const archived = toBool(row.is_archived);
    if (archived && !options.includeArchived) {
      continue;
    }
    if (!options.includeUnpublished && (!toBool(row.is_published) || archived)) {
      continue;
    }
    const mapped = mapCosmeticRow(row, cacheKey);
    if (mapped) items.push(mapped);
  }

  if (isPublicCacheable) {
    listCache.set(cacheKey, {
      expiresAt: Date.now() + PUBLIC_LIST_CACHE_TTL_MS,
      items,
    });
  }
  return items;
}

export interface StoreCosmeticSummaryItem extends Omit<StoreCosmeticDto, 'bbmodel'> {
  bbmodel?: undefined;
}

export async function listStoreCosmeticSummaries(
  db: MapleDatabase,
  options: {assetBaseUrl?: string} = {},
): Promise<StoreCosmeticSummaryItem[]> {
  const cacheKey = (options.assetBaseUrl ?? '').trim().replace(/\/+$/, '');
  const summaryCache = getDbSummaryCache(db);
  const cachedSummary = summaryCache.get(cacheKey);
  if (cachedSummary && cachedSummary.expiresAt > Date.now()) {
    return cachedSummary.items;
  }
  type LightSummaryRow = StoredAssetMetadataRow &
    Record<string, unknown> & {
      id: string;
      slug: string;
      name: string;
      category: string;
      description: string;
      price_shards: number;
      original_price_shards?: number | null;
      price_usd_cents: number | null;
      original_price_usd_cents?: number | null;
      bbmodel_filename: string;
      cube_count: number;
      texture_count: number;
      compatibility: string;
      compatibility_warnings_json?: string | null;
      tebex_package_id: string | null;
      is_published: number | boolean;
      is_archived?: number | boolean;
      archived_at?: string | null;
      sort_order: number;
      created_at: string;
      updated_at: string;
    };
  let lightRows: LightSummaryRow[] = [];

  try {
    lightRows = await db.queryAll<LightSummaryRow>(
      `SELECT id, slug, name, category, description, price_shards, original_price_shards,
              price_usd_cents, original_price_usd_cents,
              bbmodel_filename, cube_count, texture_count, compatibility,
              compatibility_warnings_json, tebex_package_id, is_published, is_archived,
              archived_at, sort_order, created_at, updated_at,
              storage_backend, model_storage_key, model_url, model_sha256, model_byte_length,
              asset_version, primary_texture_storage_key, primary_texture_url,
              primary_texture_sha256, textures_manifest_json, preview_storage_key,
              preview_url, preview_sha256, thumbnail_storage_key, thumbnail_url,
              thumbnail_sha256, is_animated, animation_sprite_storage_key,
              animation_sprite_url, animation_sprite_sha256, animation_metadata_json,
              r2_synced_at
       FROM store_cosmetic_catalog
       WHERE is_published = 1 AND (is_archived IS NULL OR is_archived = 0)
       ORDER BY sort_order ASC, created_at DESC`,
    );
  } catch {
    const full = await listStoreCosmetics(db, {includeUnpublished: false, assetBaseUrl: cacheKey});
    return full.map(({bbmodel: _unused, ...rest}) => rest);
  }

  const results: StoreCosmeticSummaryItem[] = [];
  const legacyIds: string[] = [];
  for (const row of lightRows) {
    const meta = buildCosmeticAssetMetadataFromStoredRow(row, cacheKey);
    if (!meta) {
      legacyIds.push(row.id);
      continue;
    }
    let warnings: BbmodelCompatibilityWarning[] = [];
    if (row.compatibility_warnings_json) {
      try {
        const parsed = JSON.parse(row.compatibility_warnings_json) as unknown;
        if (Array.isArray(parsed)) warnings = parsed as BbmodelCompatibilityWarning[];
      } catch {
        warnings = [];
      }
    }
    results.push({
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: normalizeCosmeticCategory(row.category),
      description: row.description,
      priceShards: Math.max(0, Math.round(Number(row.price_shards ?? 0))),
      originalPriceShards:
        row.original_price_shards === null || row.original_price_shards === undefined
          ? null
          : Math.max(0, Math.round(Number(row.original_price_shards))),
      priceUsdCents:
        row.price_usd_cents === null || row.price_usd_cents === undefined
          ? null
          : Math.max(0, Math.round(Number(row.price_usd_cents))),
      originalPriceUsdCents:
        row.original_price_usd_cents === null || row.original_price_usd_cents === undefined
          ? null
          : Math.max(0, Math.round(Number(row.original_price_usd_cents))),
      discountPercent: computeCosmeticDiscountPercent({
        priceUsdCents:
          row.price_usd_cents === null || row.price_usd_cents === undefined
            ? null
            : Math.max(0, Math.round(Number(row.price_usd_cents))),
        originalPriceUsdCents:
          row.original_price_usd_cents === null || row.original_price_usd_cents === undefined
            ? null
            : Math.max(0, Math.round(Number(row.original_price_usd_cents))),
        priceShards: Math.max(0, Math.round(Number(row.price_shards ?? 0))),
        originalPriceShards:
          row.original_price_shards === null || row.original_price_shards === undefined
            ? null
            : Math.max(0, Math.round(Number(row.original_price_shards))),
      }),
      bbmodelFilename: row.bbmodel_filename,
      cubeCount: Number(row.cube_count ?? 0),
      textureCount: Number(row.texture_count ?? 0),
      compatibility: row.compatibility || '1.8.9 – 1.21.4+',
      compatibilityWarnings: warnings,
      tebexPackageId: row.tebex_package_id ?? null,
      isPublished: true,
      isArchived: false,
      archivedAtIso: null,
      sortOrder: Number(row.sort_order ?? 50),
      ...meta,
      createdAtIso: row.created_at,
      updatedAtIso: row.updated_at,
    });
  }

  if (legacyIds.length > 0) {
    const placeholders = legacyIds.map((_, i) => `$${i + 1}`).join(', ');
    const legacyRows = await db.queryAll<StoreCosmeticRow>(
      `SELECT * FROM store_cosmetic_catalog WHERE id IN (${placeholders})`,
      legacyIds,
    );
    for (const lr of legacyRows) {
      const mapped = mapCosmeticRow(lr, cacheKey);
      if (!mapped) continue;
      const {bbmodel: _unused, ...rest} = mapped;
      results.push(rest);
    }
    results.sort((a, b) => a.sortOrder - b.sortOrder || b.createdAtIso.localeCompare(a.createdAtIso));
  }

  summaryCache.set(cacheKey, {
    expiresAt: Date.now() + PUBLIC_LIST_CACHE_TTL_MS,
    items: results,
  });
  return results;
}

export async function getStoreCosmeticById(
  db: MapleDatabase,
  idOrSlug: string,
  options: {includeUnpublished?: boolean; includeArchived?: boolean; assetBaseUrl?: string} = {},
): Promise<StoreCosmeticDto | null> {
  const key = idOrSlug.trim();
  if (!key) return null;
  const row = await db.queryOne<StoreCosmeticRow>(
    `SELECT *
     FROM store_cosmetic_catalog
     WHERE id = $1 OR slug = $1
     LIMIT 1`,
    [key],
  );
  if (!row) return null;
  const archived = toBool(row.is_archived);
  if (archived && !options.includeArchived && !options.includeUnpublished) return null;
  if (!options.includeUnpublished && (!toBool(row.is_published) || archived)) return null;
  return mapCosmeticRow(row, options.assetBaseUrl ?? '');
}

export async function getStoreCosmeticSummaryByIdOrSlug(
  db: MapleDatabase,
  idOrSlug: string,
  options: {assetBaseUrl?: string} = {},
): Promise<StoreCosmeticSummaryItem | null> {
  const key = idOrSlug.trim();
  if (!key) return null;
  const summaries = await listStoreCosmeticSummaries(db, options);
  const hit = summaries.find((item) => item.id === key || item.slug === key);
  return hit ?? null;
}

export async function getStoreCosmeticR2Pointers(
  db: MapleDatabase,
  idOrSlug: string,
): Promise<{
  id: string;
  slug: string;
  isPublished: boolean;
  isArchived: boolean;
  storageBackend: string;
  modelStorageKey: string | null;
  modelUrl: string | null;
  modelSha256: string | null;
  assetVersion: string | null;
  previewStorageKey: string | null;
  previewUrl: string | null;
  previewSha256: string | null;
  thumbnailStorageKey: string | null;
  thumbnailUrl: string | null;
  thumbnailSha256: string | null;
  isAnimated: boolean;
  animationSpriteStorageKey: string | null;
  animationSpriteUrl: string | null;
  animationSpriteSha256: string | null;
  texturesManifestJson: string | null;
} | null> {
  const key = idOrSlug.trim();
  if (!key) return null;
  try {
    const row = await db.queryOne<
      StoredAssetMetadataRow &
        Record<string, unknown> & {
          id: string;
          slug: string;
          is_published: number | boolean;
          is_archived?: number | boolean;
        }
    >(
      `SELECT id, slug, is_published, is_archived, storage_backend, model_storage_key, model_url, model_sha256,
              asset_version, preview_storage_key, preview_url, preview_sha256,
              thumbnail_storage_key, thumbnail_url, thumbnail_sha256,
              is_animated, animation_sprite_storage_key, animation_sprite_url,
              animation_sprite_sha256, textures_manifest_json
       FROM store_cosmetic_catalog
       WHERE id = $1 OR slug = $1
       LIMIT 1`,
      [key],
    );
    if (!row) return null;
    return {
      id: row.id,
      slug: row.slug,
      isPublished: toBool(row.is_published),
      isArchived: toBool(row.is_archived),
      storageBackend: row.storage_backend || 'database',
      modelStorageKey: row.model_storage_key ?? null,
      modelUrl: row.model_url ?? null,
      modelSha256: row.model_sha256 ?? null,
      assetVersion: row.asset_version ?? null,
      previewStorageKey: row.preview_storage_key ?? null,
      previewUrl: row.preview_url ?? null,
      previewSha256: row.preview_sha256 ?? null,
      thumbnailStorageKey: row.thumbnail_storage_key ?? null,
      thumbnailUrl: row.thumbnail_url ?? null,
      thumbnailSha256: row.thumbnail_sha256 ?? null,
      isAnimated: toBool(row.is_animated),
      animationSpriteStorageKey: row.animation_sprite_storage_key ?? null,
      animationSpriteUrl: row.animation_sprite_url ?? null,
      animationSpriteSha256: row.animation_sprite_sha256 ?? null,
      texturesManifestJson: row.textures_manifest_json ?? null,
    };
  } catch {
    return null;
  }
}

export async function getStoreCosmeticStorageStats(db: MapleDatabase): Promise<{
  total: number;
  published: number;
  database: number;
  hybrid: number;
  r2: number;
  animated: number;
}> {
  try {
    const rows = await db.queryAll<{
      storage_backend: string | null;
      is_published: number | boolean | null;
      is_animated: number | boolean | null;
    }>(`SELECT storage_backend, is_published, is_animated FROM store_cosmetic_catalog`);
    let published = 0;
    let database = 0;
    let hybrid = 0;
    let r2 = 0;
    let animated = 0;
    for (const row of rows) {
      if (toBool(row.is_published)) published += 1;
      if (toBool(row.is_animated)) animated += 1;
      if (row.storage_backend === 'r2') r2 += 1;
      else if (row.storage_backend === 'hybrid') hybrid += 1;
      else database += 1;
    }
    return {total: rows.length, published, database, hybrid, r2, animated};
  } catch {
    const rows = await db.queryAll<{is_published: number | boolean | null}>(
      `SELECT is_published FROM store_cosmetic_catalog`,
    );
    const published = rows.filter((r) => toBool(r.is_published)).length;
    return {total: rows.length, published, database: rows.length, hybrid: 0, r2: 0, animated: 0};
  }
}

export async function getStoreCosmeticPreviewImage(
  db: MapleDatabase,
  idOrSlug: string,
): Promise<{cosmetic: StoreCosmeticDto; dataUri: string} | null> {
  const key = idOrSlug.trim();
  if (!key) return null;
  const row = await db.queryOne<StoreCosmeticRow>(
    `SELECT *
     FROM store_cosmetic_catalog
     WHERE id = $1 OR slug = $1
     LIMIT 1`,
    [key],
  );
  if (!row || !row.preview_image_data) return null;
  const cosmetic = mapCosmeticRow(row, '');
  if (!cosmetic) return null;
  return {cosmetic, dataUri: row.preview_image_data};
}

function isMissingR2ColumnError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /no such column/i.test(message);
}

function collectExistingR2Assets(row: StoredAssetMetadataRow): {
  keys: Set<string>;
  assets: Map<string, ExistingR2AssetEntry>;
} {
  const keys = new Set<string>();
  const assets = new Map<string, ExistingR2AssetEntry>();
  const register = (key: string | null | undefined, url: string | null | undefined, sha256?: string | null) => {
    if (!key) return;
    keys.add(key);
    assets.set(key, {
      url: url && /^https?:\/\//i.test(url) ? url : null,
      sha256: sha256 ?? null,
    });
  };
  register(row.model_storage_key, row.model_url, row.model_sha256);
  register(row.preview_storage_key, row.preview_url, row.preview_sha256);
  register(row.thumbnail_storage_key, row.thumbnail_url, row.thumbnail_sha256);
  register(row.animation_sprite_storage_key, row.animation_sprite_url, row.animation_sprite_sha256);
  if (row.textures_manifest_json) {
    try {
      const parsed = JSON.parse(row.textures_manifest_json) as Array<{
        storageKey?: string | null;
        url?: string | null;
        sha256?: string | null;
      }>;
      if (Array.isArray(parsed)) {
        for (const t of parsed) {
          register(t?.storageKey, t?.url, t?.sha256);
        }
      }
    } catch {
      // ignore malformed manifest
    }
  }
  return {keys, assets};
}

function validateEmbeddedModelTextures(
  model: NormalizedBbmodel,
  category?: CosmeticCategory,
): {ok: true} | {ok: false; error: string} {
  const serializedBytes = Buffer.byteLength(JSON.stringify(model), 'utf8');
  if (serializedBytes > MAX_COSMETIC_MODEL_BYTES) {
    return {
      ok: false,
      error: `Cosmetic .bbmodel file exceeds the maximum size of ${Math.round(MAX_COSMETIC_MODEL_BYTES / (1024 * 1024))} MB.`,
    };
  }
  for (let i = 0; i < model.textures.length; i += 1) {
    const src = model.textures[i]?.source;
    if (!src || typeof src !== 'string' || !src.trim()) continue;
    if (!src.trim().toLowerCase().startsWith('data:')) continue;
    if (category === 'cloaks' && isGifDataUri(src)) {
      return {ok: false, error: GIF_UNSUPPORTED_CAPE_REASON};
    }
    const check = validateDecodedImageUpload(src, {
      allowedMimeTypes: TEXTURE_ALLOWED_MIME_TYPES,
      maxBytes: MAX_COSMETIC_TEXTURE_BYTES,
      maxChars: 4_500_000,
      label: `Texture #${i}`,
    });
    if (!check.ok) {
      return {ok: false, error: check.error};
    }
  }
  return {ok: true};
}

async function persistR2MetadataColumns(
  exec: Pick<MapleDatabase, 'execute'>,
  cosmeticId: string,
  meta: UploadedCosmeticR2Result,
): Promise<{persisted: boolean}> {
  try {
    await exec.execute(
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
           thumbnail_storage_key = $16,
           thumbnail_url = $17,
           thumbnail_sha256 = $18,
           is_animated = $19,
           animation_sprite_storage_key = $20,
           animation_sprite_url = $21,
           animation_sprite_sha256 = $22,
           animation_metadata_json = $23,
           r2_synced_at = $24
       WHERE id = $25`,
      [
        meta.storageBackend,
        meta.modelStorageKey,
        meta.modelUrl,
        meta.modelSha256,
        meta.modelByteLength,
        meta.assetVersion,
        meta.primaryTextureStorageKey,
        meta.primaryTextureUrl,
        meta.primaryTextureSha256,
        meta.primaryTextureContentType,
        meta.primaryTextureByteLength,
        meta.texturesManifestJson,
        meta.previewStorageKey,
        meta.previewUrl,
        meta.previewSha256,
        meta.thumbnailStorageKey,
        meta.thumbnailUrl,
        meta.thumbnailSha256,
        meta.isAnimated ? 1 : 0,
        meta.animationSpriteStorageKey,
        meta.animationSpriteUrl,
        meta.animationSpriteSha256,
        meta.animationMetadataJson,
        meta.r2SyncedAt,
        cosmeticId,
      ],
    );
    return {persisted: true};
  } catch (err) {
    // Only tolerate missing-column errors on legacy unmigrated SQLite fixtures when no R2 objects were uploaded.
    if (isMissingR2ColumnError(err) && meta.uploadedKeys.length === 0) {
      console.warn('[Maple Cosmetics] R2 metadata columns missing on legacy schema; saved without R2 metadata.');
      return {persisted: false};
    }
    throw err;
  }
}

export async function createStoreCosmetic(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  input: {
    name: string;
    category: unknown;
    description: string;
    priceShards: number;
    originalPriceShards?: number | null;
    priceUsdCents: number | null;
    originalPriceUsdCents?: number | null;
    bbmodel?: unknown;
    bbmodelFilename?: string;
    capeImageData?: string | null;
    capeFilename?: string;
    capeMode?: 'auto' | 'static' | 'animated';
    previewImageData?: string | null;
    thumbnailImageData?: string | null;
    animationMetadata?: CosmeticAnimationMetadataDto | null;
    compatibility?: string;
    tebexPackageId?: string | null;
    isPublished?: boolean;
    sortOrder?: number;
    assetBaseUrl?: string;
    r2Client?: R2StorageClient | null;
  },
): Promise<{ok: true; cosmetic: StoreCosmeticDto; assetWarnings?: string[]} | {ok: false; status: number; error: string}> {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) {
    return {ok: false, status: 400, error: 'Cosmetic name must be between 2 and 80 characters.'};
  }
  const description = input.description.trim();
  if (description.length < 4 || description.length > 600) {
    return {
      ok: false,
      status: 400,
      error: 'Cosmetic description must be between 4 and 600 characters.',
    };
  }
  if (!Number.isFinite(input.priceShards) || input.priceShards < 0 || input.priceShards > 10_000_000) {
    return {ok: false, status: 400, error: "Price in Maple Shards must be a valid non-negative integer."};
  }
  const priceShards = Math.round(input.priceShards);
  let priceUsdCents: number | null = null;
  if (input.priceUsdCents !== null && input.priceUsdCents !== undefined) {
    if (!Number.isFinite(input.priceUsdCents) || input.priceUsdCents < 0 || input.priceUsdCents > 10_000_000) {
      return {ok: false, status: 400, error: 'Optional USD price in cents must be valid and non-negative.'};
    }
    priceUsdCents = Math.round(input.priceUsdCents);
  }
  let originalPriceShards: number | null = null;
  if (input.originalPriceShards !== null && input.originalPriceShards !== undefined) {
    if (
      !Number.isFinite(input.originalPriceShards) ||
      input.originalPriceShards < 0 ||
      input.originalPriceShards > 10_000_000
    ) {
      return {ok: false, status: 400, error: "Original Maple Shards price must be non-negative."};
    }
    originalPriceShards = Math.round(input.originalPriceShards);
  }
  let originalPriceUsdCents: number | null = null;
  if (input.originalPriceUsdCents !== null && input.originalPriceUsdCents !== undefined) {
    if (
      !Number.isFinite(input.originalPriceUsdCents) ||
      input.originalPriceUsdCents < 0 ||
      input.originalPriceUsdCents > 10_000_000
    ) {
      return {ok: false, status: 400, error: 'Original USD price in cents must be non-negative.'};
    }
    originalPriceUsdCents = Math.round(input.originalPriceUsdCents);
  }

  const category: CosmeticCategory = normalizeCosmeticCategory(input.category);
  let effectiveModelInput = input.bbmodel;
  let effectiveAnimationMeta: CosmeticAnimationMetadataDto | null = input.animationMetadata ?? null;
  let derivedBbmodelFilename: string | null = null;
  const capeWarnings: string[] = [];

  if (typeof input.capeImageData === 'string' && input.capeImageData.trim()) {
    if (category !== 'cloaks') {
      return {
        ok: false,
        status: 400,
        error: 'Direct PNG cape uploads are only allowed for the Cloaks / Capes category.',
      };
    }
    const capeCheck = prepareCapeUploadDataUri(input.capeImageData, {
      filename: input.capeFilename ?? null,
      mode: input.capeMode ?? 'auto',
      animationMetadata: input.animationMetadata ?? null,
      label: 'Cape image',
    });
    if (!capeCheck.ok) {
      return {ok: false, status: 400, error: capeCheck.error};
    }
    const safeTexName =
      capeCheck.textureFilename.trim().slice(0, 120) || `${slugifyCosmeticName(name)}.png`;
    effectiveModelInput = buildCanonicalCapeBbmodel({
      name,
      pngDataUri: capeCheck.pngDataUri,
      frameWidth: capeCheck.cape.frameWidth,
      frameHeight: capeCheck.cape.frameHeight,
      animated: capeCheck.cape.isAnimated,
      textureName: safeTexName,
    });
    effectiveAnimationMeta = capeCheck.cape.animationMetadata;
    derivedBbmodelFilename = `${slugifyCosmeticName(name)}-cape.bbmodel`;
    capeWarnings.push(...capeCheck.warnings);
  }

  const parsedModel = parseAndValidateBbmodel(effectiveModelInput);
  if (!parsedModel.ok) {
    return {ok: false, status: 400, error: parsedModel.error};
  }
  const textureCheck = validateEmbeddedModelTextures(parsedModel.model, category);
  if (!textureCheck.ok) {
    return {ok: false, status: 400, error: textureCheck.error};
  }
  const warnings = inspectBbmodelCompatibilityWarnings(effectiveModelInput, parsedModel.model);

  let cleanPreviewData: string | null = null;
  if (typeof input.previewImageData === 'string' && input.previewImageData.trim()) {
    const trimmed = input.previewImageData.trim();
    const previewCheck = validateDecodedImageUpload(trimmed, {
      allowedMimeTypes: PREVIEW_ALLOWED_MIME_TYPES,
      maxBytes: MAX_COSMETIC_PREVIEW_BYTES,
      maxChars: 4_000_000,
      label: 'Preview image',
    });
    if (!previewCheck.ok) {
      return {ok: false, status: 400, error: previewCheck.error};
    }
    cleanPreviewData = trimmed;
  }

  let cleanThumbnailData: string | null = null;
  if (typeof input.thumbnailImageData === 'string' && input.thumbnailImageData.trim()) {
    const trimmed = input.thumbnailImageData.trim();
    const thumbCheck = validateDecodedImageUpload(trimmed, {
      allowedMimeTypes: THUMBNAIL_ALLOWED_MIME_TYPES,
      maxBytes: MAX_COSMETIC_THUMBNAIL_BYTES,
      maxChars: 1_500_000,
      label: 'Thumbnail image',
    });
    if (!thumbCheck.ok) {
      return {ok: false, status: 400, error: thumbCheck.error};
    }
    cleanThumbnailData = trimmed;
  }

  const compatibility =
    (input.compatibility ?? '').trim().slice(0, 80) || '1.8.9 – 1.21.4+';
  const bbmodelFilename =
    derivedBbmodelFilename ||
    (input.bbmodelFilename ?? '').trim().slice(0, 120) ||
    `${slugifyCosmeticName(name)}.bbmodel`;
  const tebexPackageId =
    input.tebexPackageId && input.tebexPackageId.trim()
      ? input.tebexPackageId.trim().slice(0, 80)
      : null;
  const sortOrder =
    typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
      ? Math.max(0, Math.min(9999, Math.round(input.sortOrder)))
      : 50;
  const isPublished = input.isPublished !== false;

  const id = `cos_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const baseSlug = slugifyCosmeticName(name);
  const slugConflict = await db.queryOne<{id: string}>(
    `SELECT id FROM store_cosmetic_catalog WHERE slug = $1`,
    [baseSlug],
  );
  const slug = slugConflict
    ? `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`
    : baseSlug;

  const nowIso = new Date().toISOString();

  // Upload published cosmetic artifacts to R2 outside DB transaction so network latency never holds DB locks.
  const uploadedAssets = await uploadCosmeticAssetsToR2(input.r2Client, {
    cosmeticId: id,
    category,
    isPublished,
    bbmodel: parsedModel.model,
    previewImageData: cleanPreviewData,
    thumbnailImageData: cleanThumbnailData,
    animationMetadata: effectiveAnimationMeta,
    assetBaseUrl: input.assetBaseUrl ?? '',
  });
  if (capeWarnings.length > 0) {
    uploadedAssets.warnings.push(...capeWarnings);
  }

  try {
    await db.transaction(async (tx) => {
      await tx.execute(
        `INSERT INTO store_cosmetic_catalog (
           id, slug, name, category, description, price_shards, price_usd_cents,
           bbmodel_json, bbmodel_filename, cube_count, texture_count,
           compatibility, compatibility_warnings_json, tebex_package_id,
           is_published, is_archived, archived_at, preview_image_data, sort_order,
           created_by_user_id, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 0, NULL, $16, $17, $18, $19, $19)`,
        [
          id,
          slug,
          name,
          category,
          description,
          priceShards,
          priceUsdCents,
          JSON.stringify(parsedModel.model),
          bbmodelFilename,
          parsedModel.summary.cubeCount,
          parsedModel.summary.textureCount,
          compatibility,
          JSON.stringify(warnings),
          tebexPackageId,
          isPublished ? 1 : 0,
          cleanPreviewData,
          sortOrder,
          actor.userId,
          nowIso,
        ],
      );

      if (originalPriceShards !== null || originalPriceUsdCents !== null) {
        await tx.execute(
          `UPDATE store_cosmetic_catalog
           SET original_price_shards = $1, original_price_usd_cents = $2
           WHERE id = $3`,
          [originalPriceShards, originalPriceUsdCents, id],
        );
      }

      await persistR2MetadataColumns(tx, id, uploadedAssets);

      await tx.execute(
        `INSERT INTO admin_audit_logs (
           id, actor_user_id, actor_handle, target_user_id, target_handle,
           action_type, previous_balance, amount_removed, new_balance, reason, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7, $8, $9)`,
        [
          `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
          actor.userId,
          actor.handle,
          id,
          name,
          'create_cosmetic',
          priceShards,
          `Uploaded .bbmodel (${bbmodelFilename}, ${parsedModel.summary.cubeCount} cubes, storage=${uploadedAssets.storageBackend})`,
          nowIso,
        ],
      );
    });
  } catch (err) {
    // Prevent orphaned R2 objects when database metadata persistence fails.
    if (uploadedAssets.uploadedKeys.length > 0) {
      await cleanupUploadedR2Keys(input.r2Client, uploadedAssets.uploadedKeys);
    }
    throw err;
  }

  invalidateStoreCosmeticCache(db);

  const created = await getStoreCosmeticById(db, id, {
    includeUnpublished: true,
    includeArchived: true,
    assetBaseUrl: input.assetBaseUrl ?? '',
  });
  if (!created) {
    return {ok: false, status: 500, error: 'Cosmetic created but failed to reload.'};
  }
  return {
    ok: true,
    cosmetic: created,
    ...(uploadedAssets.warnings.length > 0 ? {assetWarnings: uploadedAssets.warnings} : {}),
  };
}

export async function updateStoreCosmetic(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  patch: {
    name?: string;
    category?: unknown;
    description?: string;
    priceShards?: number;
    originalPriceShards?: number | null;
    priceUsdCents?: number | null;
    originalPriceUsdCents?: number | null;
    bbmodel?: unknown;
    bbmodelFilename?: string;
    capeImageData?: string | null;
    capeFilename?: string;
    capeMode?: 'auto' | 'static' | 'animated';
    previewImageData?: string | null;
    thumbnailImageData?: string | null;
    animationMetadata?: CosmeticAnimationMetadataDto | null;
    compatibility?: string;
    tebexPackageId?: string | null;
    isPublished?: boolean;
    isArchived?: boolean;
    sortOrder?: number;
    assetBaseUrl?: string;
    r2Client?: R2StorageClient | null;
  },
): Promise<{ok: true; cosmetic: StoreCosmeticDto; assetWarnings?: string[]} | {ok: false; status: number; error: string}> {
  const existingRow = await db.queryOne<StoreCosmeticRow>(
    `SELECT * FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
    [idOrSlug.trim()],
  );
  if (!existingRow) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }
  const existing = mapCosmeticRow(existingRow);
  if (!existing) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (nextName.length < 2 || nextName.length > 80) {
    return {ok: false, status: 400, error: 'Cosmetic name must be between 2 and 80 characters.'};
  }
  const nextDescription =
    patch.description !== undefined ? patch.description.trim() : existing.description;
  if (nextDescription.length < 4 || nextDescription.length > 600) {
    return {
      ok: false,
      status: 400,
      error: 'Cosmetic description must be between 4 and 600 characters.',
    };
  }

  let nextPriceShards = existing.priceShards;
  if (patch.priceShards !== undefined) {
    if (!Number.isFinite(patch.priceShards) || patch.priceShards < 0 || patch.priceShards > 10_000_000) {
      return {ok: false, status: 400, error: "Price in Maple Shards must be a non-negative integer."};
    }
    nextPriceShards = Math.round(patch.priceShards);
  }

  let nextPriceUsdCents = existing.priceUsdCents;
  if (patch.priceUsdCents !== undefined) {
    if (patch.priceUsdCents === null) {
      nextPriceUsdCents = null;
    } else if (
      !Number.isFinite(patch.priceUsdCents) ||
      patch.priceUsdCents < 0 ||
      patch.priceUsdCents > 10_000_000
    ) {
      return {ok: false, status: 400, error: 'Optional USD price must be non-negative.'};
    } else {
      nextPriceUsdCents = Math.round(patch.priceUsdCents);
    }
  }

  let nextOriginalPriceShards: number | null = existing.originalPriceShards ?? null;
  if (patch.originalPriceShards !== undefined) {
    if (patch.originalPriceShards === null) {
      nextOriginalPriceShards = null;
    } else if (
      !Number.isFinite(patch.originalPriceShards) ||
      patch.originalPriceShards < 0 ||
      patch.originalPriceShards > 10_000_000
    ) {
      return {ok: false, status: 400, error: "Original Maple Shards price must be non-negative."};
    } else {
      nextOriginalPriceShards = Math.round(patch.originalPriceShards);
    }
  }

  let nextOriginalPriceUsdCents: number | null = existing.originalPriceUsdCents ?? null;
  if (patch.originalPriceUsdCents !== undefined) {
    if (patch.originalPriceUsdCents === null) {
      nextOriginalPriceUsdCents = null;
    } else if (
      !Number.isFinite(patch.originalPriceUsdCents) ||
      patch.originalPriceUsdCents < 0 ||
      patch.originalPriceUsdCents > 10_000_000
    ) {
      return {ok: false, status: 400, error: 'Original USD price must be non-negative.'};
    } else {
      nextOriginalPriceUsdCents = Math.round(patch.originalPriceUsdCents);
    }
  }

  const resolvedCategoryForCheck: CosmeticCategory =
    patch.category !== undefined ? normalizeCosmeticCategory(patch.category) : existing.category;

  let nextModel: NormalizedBbmodel = existing.bbmodel;
  let nextCubeCount = existing.cubeCount;
  let nextTextureCount = existing.textureCount;
  let nextWarnings = existing.compatibilityWarnings ?? [];
  let effectivePatchAnimationMeta: CosmeticAnimationMetadataDto | null | undefined =
    patch.animationMetadata;
  let derivedPatchFilename: string | null = null;
  let replacedCapeImage = false;

  if (typeof patch.capeImageData === 'string' && patch.capeImageData.trim()) {
    if (resolvedCategoryForCheck !== 'cloaks') {
      return {
        ok: false,
        status: 400,
        error: 'Direct PNG cape uploads are only allowed for the Cloaks / Capes category.',
      };
    }
    const capeCheck = prepareCapeUploadDataUri(patch.capeImageData, {
      filename: patch.capeFilename ?? null,
      mode: patch.capeMode ?? 'auto',
      animationMetadata: patch.animationMetadata ?? null,
      label: 'Cape image',
    });
    if (!capeCheck.ok) {
      return {ok: false, status: 400, error: capeCheck.error};
    }
    const canonical = buildCanonicalCapeBbmodel({
      name: nextName,
      pngDataUri: capeCheck.pngDataUri,
      frameWidth: capeCheck.cape.frameWidth,
      frameHeight: capeCheck.cape.frameHeight,
      animated: capeCheck.cape.isAnimated,
      textureName: capeCheck.textureFilename.trim().slice(0, 120) || `${existing.slug}.png`,
    });
    const parsed = parseAndValidateBbmodel(canonical);
    if (!parsed.ok) return {ok: false, status: 400, error: parsed.error};
    nextModel = parsed.model;
    nextCubeCount = parsed.summary.cubeCount;
    nextTextureCount = parsed.summary.textureCount;
    nextWarnings = inspectBbmodelCompatibilityWarnings(canonical, parsed.model);
    effectivePatchAnimationMeta = capeCheck.cape.animationMetadata;
    derivedPatchFilename = `${existing.slug}-cape.bbmodel`;
    replacedCapeImage = true;
  } else if (patch.bbmodel !== undefined) {
    const parsed = parseAndValidateBbmodel(patch.bbmodel);
    if (!parsed.ok) return {ok: false, status: 400, error: parsed.error};
    const textureCheck = validateEmbeddedModelTextures(parsed.model, resolvedCategoryForCheck);
    if (!textureCheck.ok) return {ok: false, status: 400, error: textureCheck.error};
    nextModel = parsed.model;
    nextCubeCount = parsed.summary.cubeCount;
    nextTextureCount = parsed.summary.textureCount;
    nextWarnings = inspectBbmodelCompatibilityWarnings(patch.bbmodel, parsed.model);
  }

  let nextPreviewData = existingRow.preview_image_data ?? null;
  if (patch.previewImageData !== undefined) {
    if (patch.previewImageData === null || patch.previewImageData === '') {
      nextPreviewData = null;
    } else {
      const trimmed = patch.previewImageData.trim();
      const previewCheck = validateDecodedImageUpload(trimmed, {
        allowedMimeTypes: PREVIEW_ALLOWED_MIME_TYPES,
        maxBytes: MAX_COSMETIC_PREVIEW_BYTES,
        maxChars: 4_000_000,
        label: 'Preview image',
      });
      if (!previewCheck.ok) {
        return {ok: false, status: 400, error: previewCheck.error};
      }
      nextPreviewData = trimmed;
    }
  }

  let cleanThumbnailData: string | null = null;
  if (patch.thumbnailImageData !== undefined && patch.thumbnailImageData !== null && patch.thumbnailImageData !== '') {
    const trimmed = patch.thumbnailImageData.trim();
    const thumbCheck = validateDecodedImageUpload(trimmed, {
      allowedMimeTypes: THUMBNAIL_ALLOWED_MIME_TYPES,
      maxBytes: MAX_COSMETIC_THUMBNAIL_BYTES,
      maxChars: 1_500_000,
      label: 'Thumbnail image',
    });
    if (!thumbCheck.ok) {
      return {ok: false, status: 400, error: thumbCheck.error};
    }
    cleanThumbnailData = trimmed;
  }

  const nextCategory = resolvedCategoryForCheck;
  const nextFilename =
    derivedPatchFilename ||
    (patch.bbmodelFilename !== undefined
      ? patch.bbmodelFilename.trim().slice(0, 120) || existing.bbmodelFilename
      : existing.bbmodelFilename);
  const nextCompatibility =
    patch.compatibility !== undefined
      ? patch.compatibility.trim().slice(0, 80) || existing.compatibility
      : existing.compatibility;
  const nextTebexId =
    patch.tebexPackageId !== undefined
      ? patch.tebexPackageId && patch.tebexPackageId.trim()
        ? patch.tebexPackageId.trim().slice(0, 80)
        : null
      : existing.tebexPackageId;
  const nowIso = new Date().toISOString();
  const nextArchived = patch.isArchived !== undefined ? patch.isArchived : Boolean(existing.isArchived);
  const nextPublished = nextArchived
    ? false
    : patch.isPublished !== undefined
      ? patch.isPublished
      : existing.isPublished;
  const nextArchivedAt = nextArchived ? (existing.archivedAtIso ?? nowIso) : null;
  const nextSortOrder =
    patch.sortOrder !== undefined && Number.isFinite(patch.sortOrder)
      ? Math.max(0, Math.min(9999, Math.round(patch.sortOrder)))
      : existing.sortOrder;

  const shouldRefreshAssets =
    replacedCapeImage ||
    patch.bbmodel !== undefined ||
    patch.previewImageData !== undefined ||
    patch.thumbnailImageData !== undefined ||
    patch.animationMetadata !== undefined ||
    patch.isPublished !== undefined ||
    patch.isArchived !== undefined ||
    !existingRow.model_sha256 ||
    (nextPublished && existingRow.storage_backend !== 'r2' && Boolean(patch.r2Client?.configured));

  const existingR2 = collectExistingR2Assets(existingRow);

  const resolvedPatchAnimMeta =
    effectivePatchAnimationMeta !== undefined
      ? effectivePatchAnimationMeta
      : existing.animationMetadata ?? null;

  const uploadedAssets = shouldRefreshAssets
    ? await uploadCosmeticAssetsToR2(patch.r2Client, {
        cosmeticId: existing.id,
        category: nextCategory,
        isPublished: nextPublished,
        bbmodel: nextModel,
        previewImageData: nextPreviewData,
        thumbnailImageData: cleanThumbnailData,
        animationMetadata: resolvedPatchAnimMeta,
        assetBaseUrl: patch.assetBaseUrl ?? '',
        existingAssets: existingR2.assets,
      })
    : null;

  try {
    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE store_cosmetic_catalog
         SET name = $1,
             category = $2,
             description = $3,
             price_shards = $4,
             price_usd_cents = $5,
             bbmodel_json = $6,
             bbmodel_filename = $7,
             cube_count = $8,
             texture_count = $9,
             compatibility = $10,
             compatibility_warnings_json = $11,
             tebex_package_id = $12,
             is_published = $13,
             is_archived = $14,
             archived_at = $15,
             preview_image_data = $16,
             sort_order = $17,
             updated_at = $18
         WHERE id = $19`,
        [
          nextName,
          nextCategory,
          nextDescription,
          nextPriceShards,
          nextPriceUsdCents,
          JSON.stringify(nextModel),
          nextFilename,
          nextCubeCount,
          nextTextureCount,
          nextCompatibility,
          JSON.stringify(nextWarnings),
          nextTebexId,
          nextPublished ? 1 : 0,
          nextArchived ? 1 : 0,
          nextArchivedAt,
          nextPreviewData,
          nextSortOrder,
          nowIso,
          existing.id,
        ],
      );

      if (uploadedAssets) {
        await persistR2MetadataColumns(tx, existing.id, uploadedAssets);
      }

      if (patch.originalPriceShards !== undefined || patch.originalPriceUsdCents !== undefined) {
        await tx.execute(
          `UPDATE store_cosmetic_catalog
           SET original_price_shards = $1, original_price_usd_cents = $2
           WHERE id = $3`,
          [nextOriginalPriceShards, nextOriginalPriceUsdCents, existing.id],
        );
      }

      await tx.execute(
        `INSERT INTO admin_audit_logs (
           id, actor_user_id, actor_handle, target_user_id, target_handle,
           action_type, previous_balance, amount_removed, new_balance, reason, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10)`,
        [
          `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
          actor.userId,
          actor.handle,
          existing.id,
          nextName,
          'update_cosmetic',
          existing.priceShards,
          nextPriceShards,
          `Updated cosmetic (published=${nextPublished ? 'true' : 'false'}, archived=${nextArchived ? 'true' : 'false'}${uploadedAssets ? `, storage=${uploadedAssets.storageBackend}` : ''})`,
          nowIso,
        ],
      );
    });
  } catch (err) {
    // Delete ONLY newly uploaded R2 objects; never remove pre-existing live objects.
    if (uploadedAssets && uploadedAssets.uploadedKeys.length > 0) {
      await cleanupUploadedR2Keys(patch.r2Client, uploadedAssets.uploadedKeys, existingR2.keys);
    }
    throw err;
  }

  invalidateStoreCosmeticCache(db);

  const updated = await getStoreCosmeticById(db, existing.id, {
    includeUnpublished: true,
    includeArchived: true,
    assetBaseUrl: patch.assetBaseUrl ?? '',
  });
  if (!updated) {
    return {ok: false, status: 500, error: 'Cosmetic updated but failed to reload.'};
  }
  return {
    ok: true,
    cosmetic: updated,
    ...(uploadedAssets && uploadedAssets.warnings.length > 0
      ? {assetWarnings: uploadedAssets.warnings}
      : {}),
  };
}

export async function archiveStoreCosmetic(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  archived: boolean,
  assetBaseUrl = '',
  r2Client?: R2StorageClient | null,
): Promise<{ok: true; cosmetic: StoreCosmeticDto; assetWarnings?: string[]} | {ok: false; status: number; error: string}> {
  return updateStoreCosmetic(db, actor, idOrSlug, {
    isArchived: archived,
    ...(archived ? {isPublished: false} : {}),
    assetBaseUrl,
    r2Client,
  });
}

export async function updateStoreCosmeticTexture(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  input: {
    textureIndex?: number;
    name?: string;
    dataUri: string;
    capeMode?: 'auto' | 'static' | 'animated';
    animationMetadata?: CosmeticAnimationMetadataDto | null;
    assetBaseUrl?: string;
    r2Client?: R2StorageClient | null;
  },
): Promise<{ok: true; cosmetic: StoreCosmeticDto; assetWarnings?: string[]} | {ok: false; status: number; error: string}> {
  const existing = await getStoreCosmeticById(db, idOrSlug, {
    includeUnpublished: true,
    includeArchived: true,
  });
  if (!existing) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }
  const cleanUri = input.dataUri.trim();
  let effectiveUri = cleanUri;
  let effectiveName = input.name?.trim().slice(0, 120) || `texture_${typeof input.textureIndex === 'number' ? input.textureIndex : 0}.png`;
  let resolvedAnimMeta: CosmeticAnimationMetadataDto | null | undefined = input.animationMetadata;

  if (existing.category === 'cloaks') {
    const capeCheck = prepareCapeUploadDataUri(cleanUri, {
      filename: input.name ?? null,
      mode: input.capeMode ?? 'auto',
      animationMetadata: input.animationMetadata ?? null,
      label: 'Cape image',
    });
    if (!capeCheck.ok) {
      return {ok: false, status: 400, error: capeCheck.error};
    }
    effectiveUri = capeCheck.pngDataUri;
    effectiveName = capeCheck.textureFilename.trim().slice(0, 120) || effectiveName;
    resolvedAnimMeta = capeCheck.cape.animationMetadata;
  } else {
    const textureCheck = validateDecodedImageUpload(cleanUri, {
      allowedMimeTypes: TEXTURE_ALLOWED_MIME_TYPES,
      maxBytes: MAX_COSMETIC_TEXTURE_BYTES,
      maxChars: 4_500_000,
      label: 'Texture',
    });
    if (!textureCheck.ok) {
      return {ok: false, status: 400, error: textureCheck.error};
    }
  }

  const nextModel: NormalizedBbmodel = {
    ...existing.bbmodel,
    textures: existing.bbmodel.textures.map((t) => ({...t})),
  };
  const idx =
    typeof input.textureIndex === 'number' && Number.isInteger(input.textureIndex) && input.textureIndex >= 0
      ? input.textureIndex
      : 0;

  if (idx < nextModel.textures.length) {
    nextModel.textures[idx] = {
      ...nextModel.textures[idx],
      name: input.name?.trim() ? effectiveName : nextModel.textures[idx].name || effectiveName,
      source: effectiveUri.replace(/\s+/g, ''),
    };
  } else {
    nextModel.textures.push({
      id: String(nextModel.textures.length),
      name: effectiveName,
      source: effectiveUri.replace(/\s+/g, ''),
      visible: true,
    });
  }

  return updateStoreCosmetic(db, actor, existing.id, {
    bbmodel: nextModel,
    animationMetadata: resolvedAnimMeta,
    assetBaseUrl: input.assetBaseUrl,
    r2Client: input.r2Client,
  });
}

export async function updateStoreCosmeticPreviewImage(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  input: {
    dataUri: string | null;
    thumbnailDataUri?: string | null;
    assetBaseUrl?: string;
    r2Client?: R2StorageClient | null;
  },
): Promise<{ok: true; cosmetic: StoreCosmeticDto; assetWarnings?: string[]} | {ok: false; status: number; error: string}> {
  return updateStoreCosmetic(db, actor, idOrSlug, {
    previewImageData: input.dataUri,
    thumbnailImageData: input.thumbnailDataUri,
    assetBaseUrl: input.assetBaseUrl,
    r2Client: input.r2Client,
  });
}

export async function deleteStoreCosmetic(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  r2Client?: R2StorageClient | null,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const existing = await getStoreCosmeticById(db, idOrSlug, {
    includeUnpublished: true,
    includeArchived: true,
  });
  if (!existing) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }

  const r2Pointers = r2Client?.configured ? await getStoreCosmeticR2Pointers(db, existing.id) : null;

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM store_cosmetic_catalog WHERE id = $1`, [existing.id]);
    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 0, $8, $9)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        existing.id,
        existing.name,
        'delete_cosmetic',
        existing.priceShards,
        `Deleted cosmetic ${existing.slug}`,
        nowIso,
      ],
    );
  });

  invalidateStoreCosmeticCache(db);

  // Best-effort cleanup of R2 objects after DB delete succeeds.
  if (r2Client?.configured && r2Pointers) {
    const keysToDelete = new Set<string>();
    if (r2Pointers.modelStorageKey) keysToDelete.add(r2Pointers.modelStorageKey);
    if (r2Pointers.previewStorageKey) keysToDelete.add(r2Pointers.previewStorageKey);
    if (r2Pointers.thumbnailStorageKey) keysToDelete.add(r2Pointers.thumbnailStorageKey);
    if (r2Pointers.animationSpriteStorageKey) keysToDelete.add(r2Pointers.animationSpriteStorageKey);
    if (r2Pointers.texturesManifestJson) {
      try {
        const parsed = JSON.parse(r2Pointers.texturesManifestJson) as Array<{storageKey?: string | null}>;
        for (const t of parsed) {
          if (t?.storageKey) keysToDelete.add(t.storageKey);
        }
      } catch {
        // ignore malformed manifest
      }
    }
    for (const key of keysToDelete) {
      await r2Client.deleteObject(key).catch(() => {});
    }
  }

  return {ok: true};
}

export async function purchaseStoreCosmeticWithShards(
  db: MapleDatabase,
  account: AccountView,
  idOrSlug: string,
  assetBaseUrl = '',
): Promise<
  | {ok: true; cosmeticId: string; newBalance: number; message: string}
  | {ok: false; status: number; error: string}
> {
  if (
    !account.linkedMinecraft?.minecraftUuid ||
    !account.linkedMinecraft.ownershipVerifiedViaMicrosoft
  ) {
    return {
      ok: false,
      status: 403,
      error:
        'Link and verify your Minecraft: Java Edition account via Microsoft before unlocking store cosmetics.',
    };
  }

  const cosmetic = await getStoreCosmeticById(db, idOrSlug, {includeUnpublished: false, assetBaseUrl});
  if (!cosmetic) {
    return {ok: false, status: 404, error: 'Cosmetic not found or unavailable.'};
  }
  if (!Number.isFinite(cosmetic.priceShards) || cosmetic.priceShards <= 0) {
    return {
      ok: false,
      status: 400,
      error: "This cosmetic is not available for Maple Shards purchase.",
    };
  }

  const normalizedUuid = normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid);
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  const outcome = await db.transaction(async (tx) => {
    const mcUuid = await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: normalizedUuid,
      username: account.linkedMinecraft?.currentUsername,
      skinUrl: account.linkedMinecraft?.skinPreviewUrl,
      skinVariant: account.linkedMinecraft?.skinVariant,
    });

    const owned = await tx.queryOne<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1
         AND (cosmetic_id = $2 OR cosmetic_id = $3)
         AND status = 'active'`,
      [mcUuid, cosmetic.id, cosmetic.slug],
    );
    if (owned) {
      return {
        ok: false as const,
        status: 409,
        error: `You already own ${cosmetic.name}.`,
      };
    }

    const ent = await tx.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
      [mcUuid],
    );
    const currentBalance = Math.max(0, Number(ent?.shards_balance ?? 0));
    if (currentBalance < cosmetic.priceShards) {
      return {
        ok: false as const,
        status: 400,
        error: `You need ${cosmetic.priceShards.toLocaleString()} Maple Shards to unlock ${cosmetic.name} (current balance: ${currentBalance.toLocaleString()}).`,
      };
    }

    const newBalance = currentBalance - cosmetic.priceShards;
    const nowIso = new Date().toISOString();

    await tx.execute(
      `UPDATE minecraft_entitlements
       SET shards_balance = $1, updated_at = $2
       WHERE minecraft_uuid = $3`,
      [newBalance, nowIso, mcUuid],
    );

    await tx.execute(
      `UPDATE maple_users
       SET shards_balance = $1, updated_at = $2
       WHERE id = $3`,
      [newBalance, nowIso, account.id],
    );

    const ledgerId = `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    await tx.execute(
      `INSERT INTO minecraft_shards_ledger (
         id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
         delta_shards, balance_after, reference_id, description, created_at
       ) VALUES ($1, $2, $3, NULL, 'cosmetic_purchase', $4, $5, $6, $7, $8)`,
      [
        ledgerId,
        mcUuid,
        account.id,
        -cosmetic.priceShards,
        newBalance,
        cosmetic.id,
        `Unlocked ${cosmetic.name} (Store cosmetic)`,
        nowIso,
      ],
    );

    const httpTextureUrl =
      cosmetic.textureUrl ??
      buildCosmeticAssetMetadata({id: cosmetic.id, bbmodel: cosmetic.bbmodel}, assetBaseUrl).textureUrl;
    const ownedRowId = `mcos_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    await tx.execute(
      `INSERT INTO minecraft_owned_cosmetics (
         id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
         texture_url, source_payment_id, tebex_transaction_id, status,
         granted_at, revoked_at
       ) VALUES ($1, $2, $3, $4, $5, 0, $6, NULL, NULL, 'active', $7, NULL)
       ON CONFLICT (minecraft_uuid, cosmetic_id) DO UPDATE SET
         cosmetic_name = EXCLUDED.cosmetic_name,
         kind = EXCLUDED.kind,
         texture_url = COALESCE(EXCLUDED.texture_url, minecraft_owned_cosmetics.texture_url),
         status = 'active',
         revoked_at = NULL`,
      [
        ownedRowId,
        mcUuid,
        cosmetic.id,
        cosmetic.name,
        cosmetic.category,
        httpTextureUrl,
        nowIso,
      ],
    );

    await grantEntitlement(tx, {
      id: `ent_shards_${mcUuid}_${cosmetic.id}`,
      minecraftUuid: mcUuid,
      entitlementType: 'cosmetic',
      itemKey: cosmetic.id,
      source: 'shards_purchase',
      grantedByUserId: account.id,
      metadata: {
        priceShards: cosmetic.priceShards,
        ledgerId,
      },
      nowIso,
    });

    if (httpTextureUrl) {
      await tx.execute(
        `UPDATE minecraft_owned_cosmetics
         SET texture_url = $1
         WHERE minecraft_uuid = $2 AND cosmetic_id = $3`,
        [httpTextureUrl, mcUuid, cosmetic.id],
      );
    }

    return {
      ok: true as const,
      cosmeticId: cosmetic.id,
      newBalance,
      message: `${cosmetic.name} unlocked and synced to ${account.linkedMinecraft?.currentUsername ?? 'your Minecraft UUID'}!`,
    };
  });

  return outcome;
}

export async function purchaseCosmeticBundleWithShards(
  db: MapleDatabase,
  account: AccountView,
  bundleId: string,
): Promise<
  | {ok: true; bundleId: string; cosmeticIds: string[]; newBalance: number; message: string}
  | {ok: false; status: number; error: string}
> {
  if (
    !account.linkedMinecraft?.minecraftUuid ||
    !account.linkedMinecraft.ownershipVerifiedViaMicrosoft
  ) {
    return {
      ok: false,
      status: 403,
      error:
        'Link and verify your Minecraft: Java Edition account via Microsoft before unlocking store bundles.',
    };
  }

  const bundle = await getCosmeticBundleById(db, bundleId);
  if (!bundle || !bundle.isActive || bundle.priceShards <= 0) {
    return {ok: false, status: 404, error: 'Cosmetic bundle not found or unavailable for Maple Shards purchase.'};
  }

  const normalizedUuid = normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid);
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  return db.transaction(async (tx) => {
    const mcUuid = await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: normalizedUuid,
      username: account.linkedMinecraft?.currentUsername,
      skinUrl: account.linkedMinecraft?.skinPreviewUrl,
      skinVariant: account.linkedMinecraft?.skinVariant,
    });

    const existingGrant = await tx.queryOne<{id: string}>(
      `SELECT id FROM minecraft_entitlement_grants
       WHERE minecraft_uuid = $1 AND entitlement_type = 'cosmetic_bundle' AND item_key = $2 AND status = 'active'
       LIMIT 1`,
      [mcUuid, bundle.id],
    );
    if (existingGrant) {
      return {ok: false as const, status: 409, error: `You already own ${bundle.name}.`};
    }

    const ent = await tx.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
      [mcUuid],
    );
    const currentBalance = Math.max(0, Number(ent?.shards_balance ?? 0));
    if (currentBalance < bundle.priceShards) {
      return {
        ok: false as const,
        status: 400,
        error: `You need ${bundle.priceShards.toLocaleString()} Maple Shards to unlock ${bundle.name} (current balance: ${currentBalance.toLocaleString()}).`,
      };
    }

    const newBalance = currentBalance - bundle.priceShards;
    const nowIso = new Date().toISOString();

    await tx.execute(
      `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
      [newBalance, nowIso, mcUuid],
    );
    await tx.execute(
      `UPDATE maple_users SET shards_balance = $1, updated_at = $2 WHERE id = $3`,
      [newBalance, nowIso, account.id],
    );

    const ledgerId = `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    await tx.execute(
      `INSERT INTO minecraft_shards_ledger (
         id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
         delta_shards, balance_after, reference_id, description, created_at
       ) VALUES ($1, $2, $3, NULL, 'cosmetic_bundle_purchase', $4, $5, $6, $7, $8)`,
      [
        ledgerId,
        mcUuid,
        account.id,
        -bundle.priceShards,
        newBalance,
        bundle.id,
        `Unlocked ${bundle.name} (Cosmetic bundle)`,
        nowIso,
      ],
    );

    await grantEntitlement(tx, {
      id: `ent_shards_${mcUuid}_${bundle.id}`,
      minecraftUuid: mcUuid,
      entitlementType: 'cosmetic_bundle',
      itemKey: bundle.id,
      source: 'shards_purchase',
      grantedByUserId: account.id,
      metadata: {
        priceShards: bundle.priceShards,
        ledgerId,
        cosmeticIds: bundle.cosmeticIds,
      },
      nowIso,
    });

    return {
      ok: true as const,
      bundleId: bundle.id,
      cosmeticIds: bundle.cosmeticIds,
      newBalance,
      message: `${bundle.name} (${bundle.cosmeticIds.length} cosmetics) unlocked and synced!`,
    };
  });
}

export interface GiftRecipientLookupResult {
  minecraftUuid: string;
  username: string;
  mapleHandle: string | null;
  skinUrl: string;
  alreadyOwnsCosmetic: boolean;
  isSelf: boolean;
}

export interface CosmeticGiftRecordDto {
  giftId: string;
  direction: 'sent' | 'received';
  cosmeticId: string;
  cosmeticName: string;
  priceShards: number;
  counterpartyUsername: string;
  counterpartyUuid: string;
  message: string | null;
  status: 'delivered' | 'failed' | 'refunded';
  createdAtIso: string;
}

export async function lookupGiftRecipient(
  db: MapleDatabase,
  params: {
    query: string;
    senderUserId: string;
    senderMinecraftUuid?: string | null;
    cosmeticId?: string | null;
  },
): Promise<{ok: true; recipient: GiftRecipientLookupResult} | {ok: false; status: number; error: string}> {
  const raw = params.query.trim();
  if (raw.length < 2 || raw.length > 64) {
    return {ok: false, status: 400, error: 'Enter a valid Minecraft username, UUID, or Maple handle.'};
  }
  const cleanLower = raw.toLowerCase();
  const compactUuid = normalizeMinecraftUuid(raw);
  const isUuid = /^[0-9a-f]{32}$/.test(compactUuid);

  const row = await db.queryOne<{
    minecraft_uuid: string;
    current_username: string | null;
    skin_url: string | null;
    user_id: string | null;
    handle: string | null;
  }>(
    isUuid
      ? `SELECT lmi.minecraft_uuid, lmi.current_username, lmi.skin_url, u.id AS user_id, u.handle
         FROM linked_minecraft_identities lmi
         JOIN maple_users u ON u.id = lmi.user_id
         WHERE lmi.minecraft_uuid = $1 AND lmi.ownership_verified = 1 AND u.account_status = 'active'
         LIMIT 1`
      : `SELECT lmi.minecraft_uuid, lmi.current_username, lmi.skin_url, u.id AS user_id, u.handle
         FROM linked_minecraft_identities lmi
         JOIN maple_users u ON u.id = lmi.user_id
         WHERE (LOWER(lmi.current_username) = $1 OR LOWER(u.handle) = $1)
           AND lmi.ownership_verified = 1
           AND u.account_status = 'active'
         LIMIT 1`,
    [isUuid ? compactUuid : cleanLower],
  );

  // Also support verified players recorded in minecraft_entitlements (e.g., launcher-only users)
  let targetUuid = row?.minecraft_uuid ? normalizeMinecraftUuid(row.minecraft_uuid) : '';
  let targetUsername = row?.current_username || row?.handle || '';
  let targetSkinUrl = row?.skin_url || null;
  let targetUserId: string | null = row?.user_id ?? null;
  let targetHandle: string | null = row?.handle ?? null;

  if (!targetUuid) {
    const entRow = await db.queryOne<{
      minecraft_uuid: string;
      current_username: string | null;
      skin_url: string | null;
    }>(
      isUuid
        ? `SELECT minecraft_uuid, current_username, skin_url FROM minecraft_entitlements WHERE minecraft_uuid = $1 LIMIT 1`
        : `SELECT minecraft_uuid, current_username, skin_url FROM minecraft_entitlements WHERE LOWER(current_username) = $1 LIMIT 1`,
      [isUuid ? compactUuid : cleanLower],
    );
    if (!entRow) {
      return {
        ok: false,
        status: 404,
        error: 'No verified Maple player found for that Minecraft username, UUID, or handle.',
      };
    }
    targetUuid = normalizeMinecraftUuid(entRow.minecraft_uuid);
    targetUsername = entRow.current_username || targetUuid.slice(0, 12);
    targetSkinUrl = entRow.skin_url ?? null;
  }

  const senderUuidNorm = params.senderMinecraftUuid ? normalizeMinecraftUuid(params.senderMinecraftUuid) : '';
  const isSelf =
    (targetUserId !== null && targetUserId === params.senderUserId) ||
    Boolean(senderUuidNorm && targetUuid === senderUuidNorm);

  let alreadyOwnsCosmetic = false;
  if (params.cosmeticId?.trim()) {
    const key = params.cosmeticId.trim();
    const cat = await db.queryOne<{id: string; slug: string}>(
      `SELECT id, slug FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
      [key],
    );
    const owned = await db.queryOne<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1
         AND (cosmetic_id = $2 OR cosmetic_id = $3)
         AND status = 'active'
       LIMIT 1`,
      [targetUuid, cat?.id ?? key, cat?.slug ?? key],
    );
    alreadyOwnsCosmetic = Boolean(owned);
  }

  return {
    ok: true,
    recipient: {
      minecraftUuid: targetUuid,
      username: targetUsername || targetUuid.slice(0, 12),
      mapleHandle: targetHandle,
      skinUrl: targetSkinUrl || `https://mc-heads.net/avatar/${encodeURIComponent(targetUuid)}/64`,
      alreadyOwnsCosmetic,
      isSelf,
    },
  };
}

export async function giftStoreCosmeticWithShards(
  db: MapleDatabase,
  sender: AccountView,
  params: {
    cosmeticIdOrSlug: string;
    recipientQuery: string;
    message?: string | null;
    idempotencyKey?: string | null;
    assetBaseUrl?: string;
  },
): Promise<
  | {
      ok: true;
      gift: CosmeticGiftRecordDto;
      duplicate?: boolean;
      newSenderBalance: number;
      message: string;
    }
  | {ok: false; status: number; code: string; error: string}
> {
  if (
    !sender.linkedMinecraft?.minecraftUuid ||
    !sender.linkedMinecraft.ownershipVerifiedViaMicrosoft
  ) {
    return {
      ok: false,
      status: 403,
      code: 'MINECRAFT_LINK_REQUIRED',
      error: "Link and verify your Minecraft: Java Edition account via Microsoft before gifting cosmetics.",
    };
  }

  const cosmetic = await getStoreCosmeticById(db, params.cosmeticIdOrSlug, {
    includeUnpublished: false,
    includeArchived: false,
    assetBaseUrl: params.assetBaseUrl ?? '',
  });
  if (!cosmetic) {
    return {ok: false, status: 404, code: 'COSMETIC_NOT_FOUND', error: 'Cosmetic not found or unavailable.'};
  }
  if (!Number.isFinite(cosmetic.priceShards) || cosmetic.priceShards <= 0) {
    return {
      ok: false,
      status: 400,
      code: 'NOT_GIFTABLE_WITH_SHARDS',
      error: "This cosmetic cannot be gifted with Maple Shards.",
    };
  }

  const cleanIdemKey =
    typeof params.idempotencyKey === 'string' && params.idempotencyKey.trim().length >= 8
      ? params.idempotencyKey.trim().slice(0, 96)
      : null;

  const senderMcUuid = normalizeMinecraftUuid(sender.linkedMinecraft.minecraftUuid);
  const senderUsername = sender.linkedMinecraft.currentUsername || sender.handle;
  const cleanMessage = (params.message ?? '').trim().slice(0, 200) || null;
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  const lookup = await lookupGiftRecipient(db, {
    query: params.recipientQuery,
    senderUserId: sender.id,
    senderMinecraftUuid: senderMcUuid,
    cosmeticId: cosmetic.id,
  });
  if (!lookup.ok) {
    return {ok: false, status: lookup.status, code: 'RECIPIENT_NOT_FOUND', error: lookup.error};
  }
  if (lookup.recipient.isSelf) {
    return {
      ok: false,
      status: 400,
      code: 'SELF_GIFT_NOT_ALLOWED',
      error: 'You cannot gift a cosmetic to your own account. Use Unlock instead.',
    };
  }

  const recipientUuid = lookup.recipient.minecraftUuid;
  const recipientUsername = lookup.recipient.username;

  // Lookup optional linked Maple user ID for recipient history display
  const recipientLink = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM linked_minecraft_identities WHERE minecraft_uuid = $1 AND ownership_verified = 1 LIMIT 1`,
    [recipientUuid],
  );
  const recipientUserId = recipientLink?.user_id ?? null;

  return db.transaction(async (tx) => {
    if (cleanIdemKey) {
      const existingGift = await tx.queryOne<{
        id: string;
        cosmetic_id: string;
        cosmetic_name: string;
        price_shards: number;
        recipient_username: string;
        recipient_minecraft_uuid: string;
        message: string | null;
        status: 'delivered' | 'failed' | 'refunded';
        created_at: string;
      }>(
        `SELECT id, cosmetic_id, cosmetic_name, price_shards, recipient_username,
                recipient_minecraft_uuid, message, status, created_at
         FROM cosmetic_gift_records
         WHERE sender_user_id = $1 AND idempotency_key = $2
         LIMIT 1`,
        [sender.id, cleanIdemKey],
      );
      if (existingGift) {
        const balRow = await tx.queryOne<{shards_balance: number}>(
          `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
          [senderMcUuid],
        );
        return {
          ok: true as const,
          duplicate: true,
          newSenderBalance: Math.max(0, Number(balRow?.shards_balance ?? 0)),
          gift: {
            giftId: existingGift.id,
            direction: 'sent',
            cosmeticId: existingGift.cosmetic_id,
            cosmeticName: existingGift.cosmetic_name,
            priceShards: Number(existingGift.price_shards),
            counterpartyUsername: existingGift.recipient_username,
            counterpartyUuid: existingGift.recipient_minecraft_uuid,
            message: existingGift.message,
            status: existingGift.status,
            createdAtIso: existingGift.created_at,
          },
          message: `Gift already delivered to ${existingGift.recipient_username}.`,
        };
      }
    }

    await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: senderMcUuid,
      username: senderUsername,
      skinUrl: sender.linkedMinecraft?.skinPreviewUrl,
      skinVariant: sender.linkedMinecraft?.skinVariant,
    });
    await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: recipientUuid,
      username: recipientUsername,
    });

    const recipientOwned = await tx.queryOne<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1
         AND (cosmetic_id = $2 OR cosmetic_id = $3)
         AND status = 'active'
       LIMIT 1`,
      [recipientUuid, cosmetic.id, cosmetic.slug],
    );
    if (recipientOwned) {
      return {
        ok: false as const,
        status: 409,
        code: 'RECIPIENT_ALREADY_OWNS',
        error: `${recipientUsername} already owns ${cosmetic.name}.`,
      };
    }

    const senderEnt = await tx.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
      [senderMcUuid],
    );
    const currentBalance = Math.max(0, Number(senderEnt?.shards_balance ?? 0));
    if (currentBalance < cosmetic.priceShards) {
      return {
        ok: false as const,
        status: 400,
        code: 'INSUFFICIENT_BALANCE',
        error: `You need ${cosmetic.priceShards.toLocaleString()} Maple Shards to gift ${cosmetic.name} (current balance: ${currentBalance.toLocaleString()}).`,
      };
    }

    const newSenderBalance = currentBalance - cosmetic.priceShards;
    const nowIso = new Date().toISOString();
    const giftId = `gift_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    const ledgerId = `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    const grantId = `ent_gift_${giftId}`;

    await tx.execute(
      `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
      [newSenderBalance, nowIso, senderMcUuid],
    );
    await tx.execute(
      `UPDATE maple_users SET shards_balance = $1, updated_at = $2 WHERE id = $3`,
      [newSenderBalance, nowIso, sender.id],
    );

    await tx.execute(
      `INSERT INTO minecraft_shards_ledger (
         id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
         delta_shards, balance_after, reference_id, description, created_at
       ) VALUES ($1, $2, $3, NULL, 'cosmetic_gift_sent', $4, $5, $6, $7, $8)`,
      [
        ledgerId,
        senderMcUuid,
        sender.id,
        -cosmetic.priceShards,
        newSenderBalance,
        giftId,
        `Gifted ${cosmetic.name} to ${recipientUsername}`,
        nowIso,
      ],
    );

    await grantEntitlement(tx, {
      id: grantId,
      minecraftUuid: recipientUuid,
      entitlementType: 'cosmetic',
      itemKey: cosmetic.id,
      source: 'gift',
      grantedByUserId: sender.id,
      metadata: {
        giftId,
        senderUserId: sender.id,
        senderMinecraftUuid: senderMcUuid,
        senderUsername,
        priceShards: cosmetic.priceShards,
        message: cleanMessage,
      },
      nowIso,
    });

    await tx.execute(
      `INSERT INTO cosmetic_gift_records (
         id, idempotency_key, sender_user_id, sender_minecraft_uuid, sender_username,
         recipient_user_id, recipient_minecraft_uuid, recipient_username,
         cosmetic_id, cosmetic_name, price_shards, message, ledger_id, entitlement_grant_id,
         status, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'delivered', $15)`,
      [
        giftId,
        cleanIdemKey,
        sender.id,
        senderMcUuid,
        senderUsername,
        recipientUserId,
        recipientUuid,
        recipientUsername,
        cosmetic.id,
        cosmetic.name,
        cosmetic.priceShards,
        cleanMessage,
        ledgerId,
        grantId,
        nowIso,
      ],
    );

    return {
      ok: true as const,
      newSenderBalance,
      gift: {
        giftId,
        direction: 'sent',
        cosmeticId: cosmetic.id,
        cosmeticName: cosmetic.name,
        priceShards: cosmetic.priceShards,
        counterpartyUsername: recipientUsername,
        counterpartyUuid: recipientUuid,
        message: cleanMessage,
        status: 'delivered',
        createdAtIso: nowIso,
      },
      message: `${cosmetic.name} gifted to ${recipientUsername}!`,
    };
  });
}

export async function listAccountCosmeticGifts(
  db: MapleDatabase,
  userId: string,
  minecraftUuid?: string | null,
): Promise<CosmeticGiftRecordDto[]> {
  const normUuid = minecraftUuid ? normalizeMinecraftUuid(minecraftUuid) : null;
  const rows = await db
    .queryAll<{
      id: string;
      sender_user_id: string;
      sender_minecraft_uuid: string;
      sender_username: string;
      recipient_user_id: string | null;
      recipient_minecraft_uuid: string;
      recipient_username: string;
      cosmetic_id: string;
      cosmetic_name: string;
      price_shards: number;
      message: string | null;
      status: 'delivered' | 'failed' | 'refunded';
      created_at: string;
    }>(
      normUuid
        ? `SELECT * FROM cosmetic_gift_records
           WHERE sender_user_id = $1 OR recipient_user_id = $1 OR recipient_minecraft_uuid = $2
           ORDER BY created_at DESC LIMIT 50`
        : `SELECT * FROM cosmetic_gift_records
           WHERE sender_user_id = $1 OR recipient_user_id = $1
           ORDER BY created_at DESC LIMIT 50`,
      normUuid ? [userId, normUuid] : [userId],
    )
    .catch(() => []);

  return rows.map((r) => {
    const isSent = r.sender_user_id === userId;
    return {
      giftId: r.id,
      direction: isSent ? 'sent' : 'received',
      cosmeticId: r.cosmetic_id,
      cosmeticName: r.cosmetic_name,
      priceShards: Number(r.price_shards),
      counterpartyUsername: isSent ? r.recipient_username : r.sender_username,
      counterpartyUuid: isSent ? r.recipient_minecraft_uuid : r.sender_minecraft_uuid,
      message: r.message,
      status: r.status,
      createdAtIso: r.created_at,
    };
  });
}

export async function recordCosmeticChangeHistory(
  tx: SqlExecutor,
  entry: {
    cosmeticId?: string | null;
    campaignId?: string | null;
    actorUserId?: string | null;
    actorHandle: string;
    actionType: string;
    summary: string;
    changes?: CosmeticChangeDiffEntry[];
    nowIso?: string;
  },
): Promise<void> {
  const id = `cch_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
  const createdAt = entry.nowIso ?? new Date().toISOString();
  await tx.execute(
    `INSERT INTO cosmetic_change_history (
       id, cosmetic_id, campaign_id, actor_user_id, actor_handle,
       action_type, summary, changes_json, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      entry.cosmeticId ?? null,
      entry.campaignId ?? null,
      entry.actorUserId ?? null,
      entry.actorHandle,
      entry.actionType,
      entry.summary,
      JSON.stringify(entry.changes ?? []),
      createdAt,
    ],
  );
}
