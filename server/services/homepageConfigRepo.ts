import {
  DEFAULT_HOMEPAGE_CONFIG,
  HOMEPAGE_IMAGE_MAX_BYTES,
  detectAllowedImageMimeFromBytes,
  parseHomepageConfigFromJson,
  sanitizeHomepageConfigPatch,
  type HomepageAssetsDto,
  type HomepageAssetSlot,
  type HomepageConfigDto,
} from '../../shared/homepageConfig.ts';
import type {MapleDatabase} from '../db/client.ts';

const CONFIG_ROW_ID = 'default';

interface ConfigRow extends Record<string, unknown> {
  id: string;
  config_json: string;
  updated_by_user_id: string | null;
  updated_by_handle: string | null;
  updated_at: string;
}

interface AssetMetaRow extends Record<string, unknown> {
  slot: string;
  updated_at: string;
}

interface AssetBlobRow extends Record<string, unknown> {
  slot: string;
  mime_type: string;
  data_base64: string;
  size_bytes: number;
  updated_by_handle: string | null;
  updated_at: string;
}

function buildAssetUrl(slot: HomepageAssetSlot, updatedAtIso: string): string {
  return `/api/v1/public/homepage-config/assets/${slot}?v=${encodeURIComponent(updatedAtIso)}`;
}

const CACHE_TTL_MS = 15_000;
const cacheByDb = new WeakMap<object, {expiresAt: number; dto: HomepageConfigDto}>();

export function invalidateHomepageConfigCache(db?: object): void {
  if (db) cacheByDb.delete(db);
}

async function loadAssetUrls(db: MapleDatabase): Promise<HomepageAssetsDto> {
  const rows = await db.queryAll<AssetMetaRow>(
    `SELECT slot, updated_at FROM site_homepage_assets`,
  );
  const assets: HomepageAssetsDto = {
    heroBackdropImageUrl: null,
    heroImageUrl: null,
    showcaseImageUrl: null,
    launcherImageUrl: null,
  };
  for (const row of rows) {
    if (row.slot === 'heroBackdrop') {
      assets.heroBackdropImageUrl = buildAssetUrl('heroBackdrop', row.updated_at);
    } else if (row.slot === 'hero') {
      assets.heroImageUrl = buildAssetUrl('hero', row.updated_at);
    } else if (row.slot === 'showcase') {
      assets.showcaseImageUrl = buildAssetUrl('showcase', row.updated_at);
    } else if (row.slot === 'launcher') {
      assets.launcherImageUrl = buildAssetUrl('launcher', row.updated_at);
    }
  }
  return assets;
}

export async function getHomepageConfig(
  db: MapleDatabase,
  options: {bypassCache?: boolean} = {},
): Promise<HomepageConfigDto> {
  if (!options.bypassCache) {
    const cached = cacheByDb.get(db);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.dto;
    }
  }
  const [configRow, assets] = await Promise.all([
    db.queryOne<ConfigRow>(
      `SELECT id, config_json, updated_by_user_id, updated_by_handle, updated_at
       FROM site_homepage_config
       WHERE id = $1
       LIMIT 1`,
      [CONFIG_ROW_ID],
    ),
    loadAssetUrls(db),
  ]);

  const dto = configRow
    ? parseHomepageConfigFromJson(configRow.config_json, assets, {
        updatedAtIso: configRow.updated_at,
        updatedByHandle: configRow.updated_by_handle ?? null,
      })
    : {
        ...DEFAULT_HOMEPAGE_CONFIG,
        visibility: {...DEFAULT_HOMEPAGE_CONFIG.visibility},
        copy: {...DEFAULT_HOMEPAGE_CONFIG.copy},
        fpsCompetitors: [],
        fpsRigBenchmarks: [],
        reviews: [],
        assets,
        updatedAtIso: null,
        updatedByHandle: null,
      };

  cacheByDb.set(db, {expiresAt: Date.now() + CACHE_TTL_MS, dto});
  return dto;
}

export async function updateHomepageConfig(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  patch: unknown,
): Promise<{ok: true; config: HomepageConfigDto} | {ok: false; status: number; error: string}> {
  const current = await getHomepageConfig(db, {bypassCache: true});
  const sanitized = sanitizeHomepageConfigPatch(current, patch);
  if (!sanitized.ok) {
    return {ok: false, status: 400, error: sanitized.error};
  }
  const nowIso = new Date().toISOString();
  const payload = JSON.stringify(sanitized.next);

  await db.execute(
    `INSERT INTO site_homepage_config (id, config_json, updated_by_user_id, updated_by_handle, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET
       config_json = EXCLUDED.config_json,
       updated_by_user_id = EXCLUDED.updated_by_user_id,
       updated_by_handle = EXCLUDED.updated_by_handle,
       updated_at = EXCLUDED.updated_at`,
    [CONFIG_ROW_ID, payload, actor.userId, actor.handle, nowIso],
  );

  invalidateHomepageConfigCache(db);
  const next = await getHomepageConfig(db, {bypassCache: true});
  return {ok: true, config: next};
}

export async function getHomepageAssetBlob(
  db: MapleDatabase,
  slot: HomepageAssetSlot,
): Promise<{mimeType: string; buffer: Buffer; updatedAtIso: string} | null> {
  const row = await db.queryOne<AssetBlobRow>(
    `SELECT slot, mime_type, data_base64, size_bytes, updated_by_handle, updated_at
     FROM site_homepage_assets
     WHERE slot = $1
     LIMIT 1`,
    [slot],
  );
  if (!row || !row.data_base64) return null;
  const buffer = Buffer.from(row.data_base64, 'base64');
  if (buffer.length === 0) return null;
  const detectedMime = detectAllowedImageMimeFromBytes(buffer);
  if (!detectedMime) return null;
  return {
    mimeType: detectedMime,
    buffer,
    updatedAtIso: row.updated_at,
  };
}

export async function saveHomepageAsset(
  db: MapleDatabase,
  actor: {handle: string},
  slot: HomepageAssetSlot,
  rawDataUrlOrBase64: string,
): Promise<{ok: true; imageUrl: string; config: HomepageConfigDto} | {ok: false; status: number; error: string}> {
  const trimmed = (rawDataUrlOrBase64 ?? '').trim();
  if (!trimmed) {
    return {ok: false, status: 400, error: 'Image data is required.'};
  }
  const commaIdx = trimmed.startsWith('data:') ? trimmed.indexOf(',') : -1;
  const base64Body = commaIdx >= 0 ? trimmed.slice(commaIdx + 1) : trimmed;
  const compactBase64 = base64Body.replace(/\s+/g, '');
  if (!compactBase64 || !/^[A-Za-z0-9+/=]+$/.test(compactBase64)) {
    return {ok: false, status: 400, error: 'Invalid base64 image encoding.'};
  }
  const buffer = Buffer.from(compactBase64, 'base64');
  if (buffer.length < 12) {
    return {ok: false, status: 400, error: 'Uploaded file is empty or corrupted.'};
  }
  if (buffer.length > HOMEPAGE_IMAGE_MAX_BYTES) {
    return {ok: false, status: 413, error: 'Image must be 5 MB or smaller.'};
  }
  const mimeType = detectAllowedImageMimeFromBytes(buffer);
  if (!mimeType) {
    return {ok: false, status: 400, error: 'Only PNG, JPEG, or WebP images are allowed.'};
  }

  const nowIso = new Date().toISOString();
  const normalizedBase64 = buffer.toString('base64');
  await db.execute(
    `INSERT INTO site_homepage_assets (slot, mime_type, data_base64, size_bytes, updated_by_handle, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (slot) DO UPDATE SET
       mime_type = EXCLUDED.mime_type,
       data_base64 = EXCLUDED.data_base64,
       size_bytes = EXCLUDED.size_bytes,
       updated_by_handle = EXCLUDED.updated_by_handle,
       updated_at = EXCLUDED.updated_at`,
    [slot, mimeType, normalizedBase64, buffer.length, actor.handle, nowIso],
  );

  invalidateHomepageConfigCache(db);
  const config = await getHomepageConfig(db, {bypassCache: true});
  return {
    ok: true,
    imageUrl: buildAssetUrl(slot, nowIso),
    config,
  };
}

export async function deleteHomepageAsset(
  db: MapleDatabase,
  slot: HomepageAssetSlot,
): Promise<{ok: true; config: HomepageConfigDto}> {
  await db.execute(`DELETE FROM site_homepage_assets WHERE slot = $1`, [slot]);
  invalidateHomepageConfigCache(db);
  const config = await getHomepageConfig(db, {bypassCache: true});
  return {ok: true, config};
}
