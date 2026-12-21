import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {
  isMaplePlusActive,
  type MapleUserRole,
} from './accountRepo.ts';
import {
  grantEntitlement,
  recordBadgeOwnershipHistory,
  revokeAdminGrantsForMinecraftUuid,
  type BadgeHistoryActionType,
  type EntitlementSource,
} from './entitlementsRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  resolveCatalogCosmeticAssetMap,
  resolveOwnedCosmeticTextureUrl,
} from './cosmeticAssets.ts';
import {
  resolvePlayerIdentityPresentation,
  type IdentityRoleDto,
  type MapleIconPresentationDto,
  type PlayerSecondaryRoleDto,
} from './rolesRepo.ts';
import {
  BADGE_ALLOWED_CATEGORIES,
  isLegacyForbiddenBadgeAssetUrl,
  LEGACY_SYNTHETIC_ROLE_BADGE_IDS,
  validateBadgeAssociationInput,
  validateBadgeCampaignDeadline,
  validateUploadedBadgeImageDataUri,
  type MapleBadgeAssociationType,
} from '../../shared/mapleIcons.ts';

export type BadgeCategory =
  | 'staff'
  | 'partner'
  | 'subscription'
  | 'purchasable'
  | 'earned'
  | 'event'
  | 'special'
  | 'creator'
  | 'community';

export const VALID_BADGE_CATEGORIES: readonly BadgeCategory[] = BADGE_ALLOWED_CATEGORIES;

export interface BadgeCatalogDto {
  id: string;
  name: string;
  category: BadgeCategory;
  colorHex: string;
  colorToken: string;
  iconKey: string;
  iconAssetUrl: string | null;
  iconUrl?: string | null;
  previewImageUrl: string | null;
  previewUrl?: string | null;
  hasUploadedImage: boolean;
  imageMimeType: string | null;
  imageSha256: string | null;
  description: string;
  acquisitionSource: string;
  availabilityCondition: string | null;
  associationType: MapleBadgeAssociationType;
  associatedPartnerId: string | null;
  partnerId?: string | null;
  associatedPartnerName?: string | null;
  eventName: string | null;
  campaignDeadlineIso: string | null;
  tebexPackageId: string | null;
  priceShards: number;
  priceUsdCents: number;
  isPurchasable: boolean;
  isPublic: boolean;
  isPublished: boolean;
  publishedAtIso: string | null;
  isArchived: boolean;
  archivedAtIso: string | null;
  priority: number;
  isActive: boolean;
}

export interface PlayerBadgeDto {
  id: string;
  name: string;
  category: BadgeCategory;
  colorHex: string;
  colorToken: string;
  iconKey: string;
  iconAssetUrl: string | null;
  iconUrl?: string | null;
  previewImageUrl: string | null;
  previewUrl?: string | null;
  associationType?: MapleBadgeAssociationType;
  eventName?: string | null;
  associatedPartnerId?: string | null;
  partnerId?: string | null;
  priority: number;
  source: EntitlementSource;
  equipped: boolean;
  expiresAtIso: string | null;
}

export interface BadgeOwnershipHistoryDto {
  id: string;
  minecraftUuid: string;
  minecraftUsername: string | null;
  badgeId: string;
  badgeName: string | null;
  actionType: BadgeHistoryActionType;
  source: string | null;
  actorUserId: string | null;
  actorHandle: string | null;
  partnerServerId: string | null;
  reason: string | null;
  createdAtIso: string;
}

export interface PublicPlayerProfileDto {
  minecraftUuid: string;
  username: string;
  skinUrl: string;
  skinVariant: 'classic' | 'slim';
  mapleVerified: true;
  rank?: string;
  primaryRole: IdentityRoleDto;
  secondaryRoles: PlayerSecondaryRoleDto[];
  mapleIcon: MapleIconPresentationDto;
  maplePlus: {
    active: boolean;
    indicator: '+Maple' | null;
    colorHex: '#EAB308' | null;
  };
  equippedBadgeId?: string | null;
  equippedBadge: PlayerBadgeDto | null;
  badges: PlayerBadgeDto[];
  equippedCosmetics: {
    id: string;
    kind: string;
    name: string;
    textureUrl: string | null;
    modelFormat?: 'bbmodel';
    assetVersion?: string;
    modelUrl?: string;
    modelSha256?: string;
    textureSha256?: string | null;
  }[];
  updatedAtIso: string;
}

interface RawBadgeCatalogRow extends Record<string, unknown> {
  id: string;
  name: string;
  category: BadgeCategory;
  color_hex: string;
  color_token: string;
  icon_key: string;
  icon_asset_url?: string | null;
  preview_image_url?: string | null;
  image_data_uri?: string | null;
  image_mime_type?: string | null;
  image_sha256?: string | null;
  description: string;
  acquisition_source?: string | null;
  availability_condition?: string | null;
  association_type?: string | null;
  associated_partner_id?: string | null;
  associated_partner_name?: string | null;
  event_name?: string | null;
  campaign_deadline_at?: string | null;
  tebex_package_id: string | null;
  price_shards: number;
  price_usd_cents: number;
  is_purchasable: number | boolean;
  is_public: number | boolean;
  is_published?: number | boolean;
  published_at?: string | null;
  is_archived?: number | boolean;
  archived_at?: string | null;
  priority: number;
  is_active: number | boolean;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function sanitizeAssetUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || isLegacyForbiddenBadgeAssetUrl(trimmed)) return null;
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? null : trimmed.slice(0, 500);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed.slice(0, 500);
    }
    return null;
  } catch {
    return null;
  }
}

function toAbsoluteAssetUrl(url: string | null, assetBaseUrl = ''): string | null {
  if (!url) return null;
  const cleanBase = assetBaseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase) return url;
  if (url.startsWith('/')) {
    return `${cleanBase}${url}`;
  }
  return url;
}

function mapBadgeCatalogRow(row: RawBadgeCatalogRow, assetBaseUrl = ''): BadgeCatalogDto {
  const hasUploadedImage = Boolean(row.image_data_uri && row.image_data_uri.trim().length > 0);
  const sha = row.image_sha256 ?? null;
  const versionSuffix = sha ? `?v=${sha.slice(0, 12)}` : '';
  const encodedId = encodeURIComponent(row.id);
  const servedImageUrl = hasUploadedImage
    ? `/api/v1/badges/${encodedId}/image${versionSuffix}`
    : null;
  const servedClientImageUrl = hasUploadedImage
    ? `/api/v1/client/badges/${encodedId}/image${versionSuffix}`
    : null;
  const safeExternalUrl = sanitizeAssetUrl(row.icon_asset_url);
  const safePreviewUrl = sanitizeAssetUrl(row.preview_image_url);
  const resolvedImageUrl = servedImageUrl ?? safeExternalUrl;
  const resolvedClientIconUrl =
    toAbsoluteAssetUrl(servedClientImageUrl, assetBaseUrl) ??
    toAbsoluteAssetUrl(safeExternalUrl, assetBaseUrl);
  const resolvedPreviewImageUrl = servedImageUrl ?? safePreviewUrl ?? resolvedImageUrl;
  const resolvedClientPreviewUrl =
    resolvedClientIconUrl ?? toAbsoluteAssetUrl(safePreviewUrl, assetBaseUrl);
  const assocType: MapleBadgeAssociationType =
    row.association_type === 'partner_server' ||
    (row.associated_partner_id && row.associated_partner_id.trim().length > 0)
      ? 'partner_server'
      : 'event';

  return {
    id: row.id,
    name: row.name,
    category: row.category,
    colorHex: row.color_hex,
    colorToken: row.color_token,
    iconKey: row.icon_key,
    iconAssetUrl: resolvedImageUrl,
    iconUrl: resolvedClientIconUrl,
    previewImageUrl: resolvedPreviewImageUrl,
    previewUrl: resolvedClientPreviewUrl,
    hasUploadedImage,
    imageMimeType: row.image_mime_type ?? null,
    imageSha256: sha,
    description: row.description,
    acquisitionSource: row.acquisition_source || 'staff_grant',
    availabilityCondition: row.availability_condition ?? null,
    associationType: assocType,
    associatedPartnerId: row.associated_partner_id ?? null,
    partnerId: row.associated_partner_id ?? null,
    ...(row.associated_partner_name !== undefined
      ? {associatedPartnerName: row.associated_partner_name ?? null}
      : {}),
    eventName: row.event_name ?? null,
    campaignDeadlineIso: row.campaign_deadline_at ?? null,
    tebexPackageId: row.tebex_package_id ?? null,
    priceShards: Number(row.price_shards ?? 0),
    priceUsdCents: Number(row.price_usd_cents ?? 0),
    isPurchasable: toBool(row.is_purchasable),
    isPublic: toBool(row.is_public),
    isPublished: row.is_published === undefined ? false : toBool(row.is_published),
    publishedAtIso: row.published_at ?? null,
    isArchived: row.is_archived === undefined ? false : toBool(row.is_archived),
    archivedAtIso: row.archived_at ?? null,
    priority: Number(row.priority ?? 100),
    isActive: toBool(row.is_active),
  };
}

const BADGE_CATALOG_CACHE_TTL_MS = 30_000;
const badgeCatalogCacheByDb = new WeakMap<
  object,
  Map<string, {expiresAt: number; items: BadgeCatalogDto[]}>
>();

export function invalidateBadgeCatalogCache(db?: object): void {
  if (db) badgeCatalogCacheByDb.delete(db);
}

export async function listBadgeCatalog(
  db: SqlExecutor,
  options: {
    includeInactive?: boolean;
    includeArchived?: boolean;
    includeUnpublished?: boolean;
    assetBaseUrl?: string;
  } = {},
): Promise<BadgeCatalogDto[]> {
  const isPublicCacheable =
    !options.includeInactive && !options.includeArchived && !options.includeUnpublished;
  const cacheKey = (options.assetBaseUrl ?? '').trim().replace(/\/+$/, '');
  let dbMap: Map<string, {expiresAt: number; items: BadgeCatalogDto[]}> | undefined;
  if (isPublicCacheable) {
    dbMap = badgeCatalogCacheByDb.get(db);
    if (!dbMap) {
      dbMap = new Map();
      badgeCatalogCacheByDb.set(db, dbMap);
    }
    const cached = dbMap.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.items;
    }
  }
  const rows = await db.queryAll<RawBadgeCatalogRow>(
    `SELECT bc.*, ps.name AS associated_partner_name
     FROM maple_badge_catalog bc
     LEFT JOIN partner_servers ps ON ps.id = bc.associated_partner_id
     ORDER BY bc.priority ASC, bc.name ASC`,
  );
  const mapped = rows.map((row) => mapBadgeCatalogRow(row, cacheKey));
  const filtered = mapped.filter((b) => {
    if (!options.includeArchived && b.isArchived) return false;
    if (!options.includeInactive && !b.isActive) return false;
    if (!options.includeUnpublished && !b.isPublished) return false;
    return true;
  });
  if (isPublicCacheable && dbMap) {
    dbMap.set(cacheKey, {
      expiresAt: Date.now() + BADGE_CATALOG_CACHE_TTL_MS,
      items: filtered,
    });
  }
  return filtered;
}

export async function getBadgeById(
  db: MapleDatabase,
  badgeId: string,
  options: {assetBaseUrl?: string} = {},
): Promise<BadgeCatalogDto | null> {
  const row = await db.queryOne<RawBadgeCatalogRow>(
    `SELECT bc.*, ps.name AS associated_partner_name
     FROM maple_badge_catalog bc
     LEFT JOIN partner_servers ps ON ps.id = bc.associated_partner_id
     WHERE bc.id = $1`,
    [badgeId.trim()],
  );
  return row ? mapBadgeCatalogRow(row, options.assetBaseUrl ?? '') : null;
}

export async function getBadgeImageAsset(
  db: SqlExecutor,
  badgeId: string,
): Promise<{
  badgeId: string;
  isPublished: boolean;
  isActive: boolean;
  isArchived: boolean;
  mimeType: string;
  bytes: Buffer;
  sha256: string;
} | null> {
  const row = await db.queryOne<{
    id: string;
    is_published: number | boolean;
    is_active: number | boolean;
    is_archived: number | boolean;
    image_data_uri: string | null;
    image_mime_type: string | null;
    image_sha256: string | null;
  }>(
    `SELECT id, is_published, is_active, is_archived, image_data_uri, image_mime_type, image_sha256
     FROM maple_badge_catalog WHERE id = $1`,
    [badgeId.trim()],
  );
  if (!row || !row.image_data_uri) return null;
  const validated = validateUploadedBadgeImageDataUri(row.image_data_uri);
  if (!validated.ok) return null;
  const b64 = validated.normalizedDataUri.split(',')[1] ?? '';
  const bytes = Buffer.from(b64, 'base64');
  const sha256 = row.image_sha256 || crypto.createHash('sha256').update(bytes).digest('hex');
  return {
    badgeId: row.id,
    isPublished: toBool(row.is_published),
    isActive: toBool(row.is_active),
    isArchived: toBool(row.is_archived),
    mimeType: row.image_mime_type || validated.mimeType,
    bytes,
    sha256,
  };
}

export async function upsertBadgeCatalogItem(
  db: MapleDatabase,
  input: {
    id: string;
    name: string;
    category: BadgeCategory;
    colorHex: string;
    colorToken: string;
    iconKey?: string;
    imageDataUri?: string | null;
    iconAssetUrl?: string | null;
    previewImageUrl?: string | null;
    description?: string;
    acquisitionSource?: string;
    availabilityCondition?: string | null;
    associationType?: MapleBadgeAssociationType;
    associatedPartnerId?: string | null;
    eventName?: string | null;
    campaignDeadlineIso?: string | null;
    tebexPackageId?: string | null;
    priceShards?: number;
    priceUsdCents?: number;
    isPurchasable?: boolean;
    isPublic?: boolean;
    isPublished?: boolean;
    isArchived?: boolean;
    priority?: number;
    isActive?: boolean;
  },
): Promise<{ok: true; badge: BadgeCatalogDto} | {ok: false; status: number; error: string}> {
  const id = input.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 48);
  const name = input.name.trim().slice(0, 60);
  if (id.length < 2 || name.length < 2) {
    return {ok: false, status: 400, error: 'Badge id and name must be at least 2 characters.'};
  }
  if ((LEGACY_SYNTHETIC_ROLE_BADGE_IDS as readonly string[]).includes(id)) {
    return {
      ok: false,
      status: 400,
      error: `Badge ID "${id}" is reserved for Official Maple Icons and cannot be created as a Player Badge.`,
    };
  }
  if (!BADGE_ALLOWED_CATEGORIES.includes(input.category as (typeof BADGE_ALLOWED_CATEGORIES)[number])) {
    return {
      ok: false,
      status: 400,
      error: `Invalid badge category. Staff roles and +Maple are Maple Icons, not Badges. Allowed categories: ${BADGE_ALLOWED_CATEGORIES.join(', ')}`,
    };
  }

  const description = (input.description ?? '').trim().slice(0, 300);
  if (description.length < 4) {
    return {
      ok: false,
      status: 400,
      error: 'Provide a clear badge description (at least 4 characters).',
    };
  }

  const availabilityCondition = input.availabilityCondition?.trim().slice(0, 300) || '';
  if (availabilityCondition.length < 4) {
    return {
      ok: false,
      status: 400,
      error: 'Step 5 requires earning requirements / unlock criteria (at least 4 characters).',
    };
  }

  const assocCheck = validateBadgeAssociationInput({
    associationType: input.associationType,
    associatedPartnerId: input.associatedPartnerId,
    eventName: input.eventName,
  });
  if (!assocCheck.ok) {
    return {ok: false, status: 400, error: assocCheck.error};
  }

  if (assocCheck.associationType === 'partner_server' && assocCheck.associatedPartnerId) {
    const partnerRow = await db.queryOne<{id: string; status: string}>(
      `SELECT id, status FROM partner_servers WHERE id = $1 OR slug = $2 LIMIT 1`,
      [assocCheck.associatedPartnerId, assocCheck.associatedPartnerId.toLowerCase()],
    );
    if (!partnerRow || partnerRow.status === 'archived') {
      return {
        ok: false,
        status: 404,
        error: 'Selected Partner Server was not found or is archived.',
      };
    }
    assocCheck.associatedPartnerId = partnerRow.id;
  }

  const deadlineCheck = validateBadgeCampaignDeadline(input.campaignDeadlineIso);
  if (!deadlineCheck.ok) {
    return {ok: false, status: 400, error: deadlineCheck.error};
  }

  const existingRaw = await db.queryOne<RawBadgeCatalogRow>(
    `SELECT * FROM maple_badge_catalog WHERE id = $1`,
    [id],
  );

  let imageDataUri: string | null = existingRaw?.image_data_uri ?? null;
  let imageMimeType: string | null = existingRaw?.image_mime_type ?? null;
  let imageSha256: string | null = existingRaw?.image_sha256 ?? null;

  if (input.imageDataUri && input.imageDataUri.trim().length > 0) {
    const imgCheck = validateUploadedBadgeImageDataUri(input.imageDataUri);
    if (!imgCheck.ok) {
      return {ok: false, status: 400, error: imgCheck.error};
    }
    const rawB64 = imgCheck.normalizedDataUri.split(',')[1] ?? '';
    const buf = Buffer.from(rawB64, 'base64');
    imageDataUri = imgCheck.normalizedDataUri;
    imageMimeType = imgCheck.mimeType;
    imageSha256 = crypto.createHash('sha256').update(buf).digest('hex');
  }

  if (input.iconAssetUrl && input.iconAssetUrl.trim()) {
    if (isLegacyForbiddenBadgeAssetUrl(input.iconAssetUrl)) {
      return {
        ok: false,
        status: 400,
        error: 'Official Maple Icon PNGs and SVGs cannot be used as custom Badge images.',
      };
    }
    if (!sanitizeAssetUrl(input.iconAssetUrl)) {
      return {ok: false, status: 400, error: 'Invalid iconAssetUrl.'};
    }
  }
  if (input.previewImageUrl && input.previewImageUrl.trim()) {
    if (isLegacyForbiddenBadgeAssetUrl(input.previewImageUrl)) {
      return {
        ok: false,
        status: 400,
        error: 'Official Maple Icon PNGs and SVGs cannot be used as custom Badge preview images.',
      };
    }
    if (!sanitizeAssetUrl(input.previewImageUrl)) {
      return {ok: false, status: 400, error: 'Invalid previewImageUrl.'};
    }
  }

  const fallbackAssetUrl = sanitizeAssetUrl(input.iconAssetUrl) ?? sanitizeAssetUrl(existingRaw?.icon_asset_url);
  if (!imageDataUri && !fallbackAssetUrl) {
    return {
      ok: false,
      status: 400,
      error: 'Step 2 requires uploading a custom badge image file (PNG, WEBP, JPEG, or GIF).',
    };
  }

  const colorHex = /^#[0-9a-fA-F]{6}$/.test(input.colorHex.trim())
    ? input.colorHex.trim().toUpperCase()
    : '#E25303';
  const colorToken = input.colorToken.trim().toLowerCase().slice(0, 24) || 'orange';

  const nowIso = new Date().toISOString();
  const isArchived = Boolean(input.isArchived);
  const nextPublished = isArchived
    ? false
    : input.isPublished !== undefined
      ? Boolean(input.isPublished)
      : existingRaw
        ? toBool(existingRaw.is_published)
        : false;
  const isActive = isArchived ? false : input.isActive !== false;
  const publishedAtIso = nextPublished
    ? existingRaw?.published_at ?? nowIso
    : existingRaw?.published_at ?? null;

  const computedIconAssetUrl = imageDataUri
    ? `/api/v1/badges/${encodeURIComponent(id)}/image?v=${(imageSha256 ?? '').slice(0, 12)}`
    : fallbackAssetUrl;
  const computedPreviewUrl = imageDataUri
    ? computedIconAssetUrl
    : sanitizeAssetUrl(input.previewImageUrl) ?? computedIconAssetUrl;

  await db.execute(
    `INSERT INTO maple_badge_catalog (
       id, name, category, color_hex, color_token, icon_key, icon_asset_url, preview_image_url,
       image_data_uri, image_mime_type, image_sha256,
       description, acquisition_source, availability_condition, association_type,
       associated_partner_id, event_name, campaign_deadline_at,
       tebex_package_id, price_shards, price_usd_cents, is_purchasable,
       is_public, is_published, published_at, is_archived, archived_at, priority, is_active, created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8,
       $9, $10, $11,
       $12, $13, $14, $15,
       $16, $17, $18,
       $19, $20, $21, $22,
       $23, $24, $25, $26, $27, $28, $29, $30, $30
     )
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       category = EXCLUDED.category,
       color_hex = EXCLUDED.color_hex,
       color_token = EXCLUDED.color_token,
       icon_key = EXCLUDED.icon_key,
       icon_asset_url = EXCLUDED.icon_asset_url,
       preview_image_url = EXCLUDED.preview_image_url,
       image_data_uri = EXCLUDED.image_data_uri,
       image_mime_type = EXCLUDED.image_mime_type,
       image_sha256 = EXCLUDED.image_sha256,
       description = EXCLUDED.description,
       acquisition_source = EXCLUDED.acquisition_source,
       availability_condition = EXCLUDED.availability_condition,
       association_type = EXCLUDED.association_type,
       associated_partner_id = EXCLUDED.associated_partner_id,
       event_name = EXCLUDED.event_name,
       campaign_deadline_at = EXCLUDED.campaign_deadline_at,
       tebex_package_id = EXCLUDED.tebex_package_id,
       price_shards = EXCLUDED.price_shards,
       price_usd_cents = EXCLUDED.price_usd_cents,
       is_purchasable = EXCLUDED.is_purchasable,
       is_public = EXCLUDED.is_public,
       is_published = EXCLUDED.is_published,
       published_at = EXCLUDED.published_at,
       is_archived = EXCLUDED.is_archived,
       archived_at = EXCLUDED.archived_at,
       priority = EXCLUDED.priority,
       is_active = EXCLUDED.is_active,
       updated_at = EXCLUDED.updated_at`,
    [
      id,
      name,
      input.category,
      colorHex,
      colorToken,
      input.iconKey?.trim().slice(0, 40) || 'custom_upload',
      computedIconAssetUrl,
      computedPreviewUrl,
      imageDataUri,
      imageMimeType,
      imageSha256,
      description,
      (input.acquisitionSource ?? (assocCheck.associationType === 'partner_server' ? 'partner_plugin' : 'event_reward'))
        .trim()
        .slice(0, 80) || 'staff_grant',
      availabilityCondition,
      assocCheck.associationType,
      assocCheck.associatedPartnerId,
      assocCheck.eventName,
      deadlineCheck.deadlineIso,
      input.tebexPackageId?.trim() || null,
      Math.max(0, Math.round(Number(input.priceShards ?? 0))),
      Math.max(0, Math.round(Number(input.priceUsdCents ?? 0))),
      input.isPurchasable ? 1 : 0,
      input.isPublic !== false ? 1 : 0,
      nextPublished ? 1 : 0,
      publishedAtIso,
      isArchived ? 1 : 0,
      isArchived ? nowIso : null,
      Math.max(1, Math.min(9999, Math.round(Number(input.priority ?? 100)))),
      isActive ? 1 : 0,
      nowIso,
    ],
  );

  invalidateBadgeCatalogCache(db);
  const saved = await getBadgeById(db, id);
  return {ok: true, badge: saved!};
}

export async function setBadgePublishedState(
  db: MapleDatabase,
  badgeId: string,
  publish: boolean,
): Promise<{ok: true; badge: BadgeCatalogDto} | {ok: false; status: number; error: string}> {
  const existing = await getBadgeById(db, badgeId);
  if (!existing) {
    return {ok: false, status: 404, error: 'Badge not found.'};
  }
  if (publish) {
    if (existing.isArchived) {
      return {ok: false, status: 400, error: 'Restore this archived badge before publishing it.'};
    }
    if (!existing.hasUploadedImage && !existing.iconAssetUrl) {
      return {
        ok: false,
        status: 400,
        error: 'Upload a custom badge image before publishing.',
      };
    }
    if (!existing.availabilityCondition || existing.availabilityCondition.trim().length < 4) {
      return {
        ok: false,
        status: 400,
        error: 'Specify earning requirements before publishing.',
      };
    }
    if (existing.associationType === 'partner_server' && !existing.associatedPartnerId) {
      return {ok: false, status: 400, error: 'Select a Partner Server before publishing.'};
    }
    if (existing.associationType === 'event' && (!existing.eventName || existing.eventName.trim().length < 2)) {
      return {ok: false, status: 400, error: 'Specify an Event Name before publishing.'};
    }
  }
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE maple_badge_catalog
     SET is_published = $1,
         is_active = CASE WHEN $1 = 1 THEN 1 ELSE is_active END,
         published_at = CASE WHEN $1 = 1 THEN COALESCE(published_at, $2) ELSE published_at END,
         updated_at = $2
     WHERE id = $3`,
    [publish ? 1 : 0, nowIso, existing.id],
  );
  invalidateBadgeCatalogCache(db);
  const updated = await getBadgeById(db, existing.id);
  return {ok: true, badge: updated!};
}

export async function archiveBadgeCatalogItem(
  db: MapleDatabase,
  badgeId: string,
  archive: boolean,
): Promise<{ok: true; badge: BadgeCatalogDto} | {ok: false; status: number; error: string}> {
  const existing = await getBadgeById(db, badgeId);
  if (!existing) {
    return {ok: false, status: 404, error: 'Badge not found.'};
  }
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE maple_badge_catalog
     SET is_archived = $1,
         archived_at = $2,
         is_published = CASE WHEN $1 = 1 THEN 0 ELSE is_published END,
         is_active = CASE WHEN $1 = 1 THEN 0 ELSE 1 END,
         updated_at = $3
     WHERE id = $4`,
    [archive ? 1 : 0, archive ? nowIso : null, nowIso, existing.id],
  );
  invalidateBadgeCatalogCache(db);
  const updated = await getBadgeById(db, existing.id);
  return {ok: true, badge: updated!};
}

export async function grantBadgeToPlayer(
  db: MapleDatabase,
  params: {
    minecraftUuid: string;
    badgeId: string;
    source: EntitlementSource;
    grantedByUserId: string | null;
    expiresAtIso?: string | null;
    reason?: string | null;
    partnerServerId?: string | null;
  },
): Promise<{ok: true; badge: BadgeCatalogDto} | {ok: false; status: number; error: string}> {
  const badge = await getBadgeById(db, params.badgeId);
  if (!badge || !badge.isActive || badge.isArchived) {
    return {ok: false, status: 404, error: 'Badge not found or inactive.'};
  }
  if (!badge.isPublished) {
    return {
      ok: false,
      status: 400,
      error: 'Publish this badge before granting it to players.',
    };
  }
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    return {ok: false, status: 400, error: 'Invalid Minecraft UUID.'};
  }

  await db.transaction(async (tx) => {
    await grantEntitlement(tx, {
      minecraftUuid: normUuid,
      entitlementType: 'badge',
      itemKey: badge.id,
      source: params.source,
      grantedByUserId: params.grantedByUserId,
      expiresAtIso: params.expiresAtIso ?? null,
      metadata: {
        badgeName: badge.name,
        reason: params.reason ?? null,
        partnerServerId: params.partnerServerId ?? badge.associatedPartnerId ?? null,
      },
    });
  });

  return {ok: true, badge};
}

export async function revokeAdminBadgeFromPlayer(
  db: MapleDatabase,
  params: {
    minecraftUuid: string;
    badgeId: string;
    revokedByUserId: string | null;
    reason?: string | null;
  },
): Promise<{revokedCount: number; preservedPaidCount: number}> {
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  return db.transaction(async (tx) => {
    return revokeAdminGrantsForMinecraftUuid(tx, {
      minecraftUuid: normUuid,
      entitlementType: 'badge',
      itemKey: params.badgeId.trim(),
      revokedByUserId: params.revokedByUserId,
      reason: params.reason,
    });
  });
}

/**
 * Resolves a player's actually owned badges (WITHOUT auto-synthesizing Primary Roles
 * or +Maple as equipped badges — those render via the permanent Maple Icon before the username).
 * Strictly enforces at most 1 equipped badge at a time.
 */
export async function resolveBadgesForMinecraftUuid(
  db: SqlExecutor,
  minecraftUuid: string,
  options: {
    linkedRole?: MapleUserRole | null;
    maplePlusActive?: boolean;
    assetBaseUrl?: string;
  } = {},
): Promise<PlayerBadgeDto[]> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) return [];

  const [ownedRows, catalog] = await Promise.all([
    db.queryAll<{
      badge_id: string;
      source: EntitlementSource;
      status: string;
      equipped: number | boolean;
      expires_at: string | null;
    }>(
      `SELECT badge_id, source, status, equipped, expires_at
       FROM minecraft_owned_badges
       WHERE minecraft_uuid = $1 AND status = 'active'
       ORDER BY equipped DESC, granted_at DESC`,
      [normUuid],
    ),
    listBadgeCatalog(db, {
      includeInactive: false,
      includeArchived: false,
      assetBaseUrl: options.assetBaseUrl ?? '',
    }),
  ]);

  const catalogMap = new Map(catalog.map((b) => [b.id, b]));
  const nowMs = Date.now();
  const resolved = new Map<string, PlayerBadgeDto>();
  let equippedAssigned = false;

  for (const row of ownedRows) {
    if (row.expires_at && Date.parse(row.expires_at) <= nowMs) continue;
    const cat = catalogMap.get(row.badge_id);
    if (!cat) continue;
    const existing = resolved.get(cat.id);
    const wantsEquipped = toBool(row.equipped) && !equippedAssigned;
    if (wantsEquipped) {
      equippedAssigned = true;
    }
    if (!existing) {
      resolved.set(cat.id, {
        id: cat.id,
        name: cat.name,
        category: cat.category,
        colorHex: cat.colorHex,
        colorToken: cat.colorToken,
        iconKey: cat.iconKey,
        iconAssetUrl: cat.iconAssetUrl,
        iconUrl: cat.iconUrl ?? cat.iconAssetUrl,
        previewImageUrl: cat.previewImageUrl,
        previewUrl: cat.previewUrl ?? cat.previewImageUrl,
        associationType: cat.associationType,
        eventName: cat.eventName,
        associatedPartnerId: cat.associatedPartnerId,
        partnerId: cat.associatedPartnerId,
        priority: cat.priority,
        source: row.source,
        equipped: wantsEquipped,
        expiresAtIso: row.expires_at ?? null,
      });
    } else if (row.source === 'tebex' || wantsEquipped) {
      resolved.set(cat.id, {
        ...existing,
        source: row.source === 'tebex' ? 'tebex' : existing.source,
        equipped: existing.equipped || wantsEquipped,
        expiresAtIso: row.expires_at ?? existing.expiresAtIso,
      });
    }
  }

  return Array.from(resolved.values()).sort(
    (a, b) => a.priority - b.priority || a.name.localeCompare(b.name),
  );
}

/**
 * Atomically equips a single owned badge for a verified Minecraft UUID.
 * Clears any previously equipped badge inside the same transaction so strictly <= 1 is equipped.
 */
export async function equipBadgeForMinecraftUuid(
  db: MapleDatabase,
  params: {
    minecraftUuid: string;
    badgeId: string;
    actorUserId?: string | null;
    actorHandle?: string | null;
    assetBaseUrl?: string;
  },
): Promise<
  | {ok: true; equippedBadge: PlayerBadgeDto; badges: PlayerBadgeDto[]}
  | {ok: false; status: number; code: string; error: string}
> {
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  const badgeId = params.badgeId.trim();
  if (!/^[0-9a-f]{32}$/.test(normUuid) || !badgeId) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'Invalid Minecraft UUID or badgeId.'};
  }

  const badge = await getBadgeById(db, badgeId);
  if (!badge || !badge.isActive || badge.isArchived || !badge.isPublished) {
    return {ok: false, status: 404, code: 'BADGE_NOT_FOUND', error: 'Badge not found or inactive.'};
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  const txResult = await db.transaction(async (tx) => {
    const ownedRows = await tx.queryAll<{
      id: string;
      badge_id: string;
      source: EntitlementSource;
      equipped: number | boolean;
      expires_at: string | null;
    }>(
      `SELECT id, badge_id, source, equipped, expires_at
       FROM minecraft_owned_badges
       WHERE minecraft_uuid = $1 AND status = 'active'
       ORDER BY CASE WHEN source = 'tebex' THEN 0 ELSE 1 END, granted_at DESC`,
      [normUuid],
    );

    const eligibleTarget = ownedRows.find(
      (r) => r.badge_id === badgeId && (!r.expires_at || Date.parse(r.expires_at) > nowMs),
    );
    if (!eligibleTarget) {
      return {
        ok: false as const,
        status: 403,
        code: 'BADGE_NOT_OWNED',
        error: 'You must own an active copy of this badge before equipping it.',
      };
    }

    const previouslyEquipped = ownedRows.filter(
      (r) => toBool(r.equipped) && r.id !== eligibleTarget.id,
    );

    await tx.execute(
      `UPDATE minecraft_owned_badges
       SET equipped = 0
       WHERE minecraft_uuid = $1 AND equipped = 1`,
      [normUuid],
    );

    await tx.execute(
      `UPDATE minecraft_owned_badges
       SET equipped = 1
       WHERE id = $1`,
      [eligibleTarget.id],
    );

    for (const prev of previouslyEquipped) {
      if (prev.badge_id !== badgeId) {
        await recordBadgeOwnershipHistory(tx, {
          minecraftUuid: normUuid,
          badgeId: prev.badge_id,
          actionType: 'unequipped',
          source: prev.source,
          actorUserId: params.actorUserId ?? null,
          actorHandle: params.actorHandle ?? null,
          reason: `Replaced by equipping ${badgeId}`,
          nowIso,
        });
      }
    }

    await recordBadgeOwnershipHistory(tx, {
      minecraftUuid: normUuid,
      badgeId,
      actionType: 'equipped',
      source: eligibleTarget.source,
      actorUserId: params.actorUserId ?? null,
      actorHandle: params.actorHandle ?? null,
      reason: 'Equipped active badge',
      nowIso,
    });

    return {ok: true as const};
  });

  if (!txResult.ok) {
    return txResult;
  }

  const badges = await resolveBadgesForMinecraftUuid(db, normUuid, {
    assetBaseUrl: params.assetBaseUrl ?? '',
  });
  const equippedBadge = badges.find((b) => b.id === badgeId && b.equipped) ?? badges[0];
  return {
    ok: true,
    equippedBadge: equippedBadge!,
    badges,
  };
}

export async function unequipBadgeForMinecraftUuid(
  db: MapleDatabase,
  params: {
    minecraftUuid: string;
    actorUserId?: string | null;
    actorHandle?: string | null;
    assetBaseUrl?: string;
  },
): Promise<{ok: true; equippedBadge: null; badges: PlayerBadgeDto[]} | {ok: false; status: number; error: string}> {
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    return {ok: false, status: 400, error: 'Invalid Minecraft UUID.'};
  }
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    const equippedRows = await tx.queryAll<{badge_id: string; source: string}>(
      `SELECT badge_id, source FROM minecraft_owned_badges
       WHERE minecraft_uuid = $1 AND status = 'active' AND equipped = 1`,
      [normUuid],
    );
    await tx.execute(
      `UPDATE minecraft_owned_badges SET equipped = 0 WHERE minecraft_uuid = $1 AND equipped = 1`,
      [normUuid],
    );
    for (const row of equippedRows) {
      await recordBadgeOwnershipHistory(tx, {
        minecraftUuid: normUuid,
        badgeId: row.badge_id,
        actionType: 'unequipped',
        source: row.source,
        actorUserId: params.actorUserId ?? null,
        actorHandle: params.actorHandle ?? null,
        reason: 'Player unequipped badge',
        nowIso,
      });
    }
  });

  const badges = await resolveBadgesForMinecraftUuid(db, normUuid, {
    assetBaseUrl: params.assetBaseUrl ?? '',
  });
  return {ok: true, equippedBadge: null, badges};
}

export async function listBadgeOwnershipHistory(
  db: MapleDatabase,
  options: {badgeId?: string; minecraftUuid?: string; limit?: number} = {},
): Promise<BadgeOwnershipHistoryDto[]> {
  const limit = Math.max(1, Math.min(200, Number(options.limit ?? 80)));
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (options.badgeId && options.badgeId.trim()) {
    params.push(options.badgeId.trim());
    clauses.push(`h.badge_id = $${params.length}`);
  }
  if (options.minecraftUuid && options.minecraftUuid.trim()) {
    params.push(normalizeMinecraftUuid(options.minecraftUuid));
    clauses.push(`h.minecraft_uuid = $${params.length}`);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(limit);

  const rows = await db.queryAll<{
    id: string;
    minecraft_uuid: string;
    minecraft_username: string | null;
    badge_id: string;
    badge_name: string | null;
    action_type: BadgeHistoryActionType;
    source: string | null;
    actor_user_id: string | null;
    actor_handle: string | null;
    partner_server_id: string | null;
    reason: string | null;
    created_at: string;
  }>(
    `SELECT h.id, h.minecraft_uuid, me.current_username AS minecraft_username,
            h.badge_id, c.name AS badge_name, h.action_type, h.source,
            h.actor_user_id, h.actor_handle, h.partner_server_id, h.reason, h.created_at
     FROM badge_ownership_history h
     LEFT JOIN minecraft_entitlements me ON me.minecraft_uuid = h.minecraft_uuid
     LEFT JOIN maple_badge_catalog c ON c.id = h.badge_id
     ${whereSql}
     ORDER BY h.created_at DESC
     LIMIT $${params.length}`,
    params,
  );

  return rows.map((r) => ({
    id: r.id,
    minecraftUuid: r.minecraft_uuid,
    minecraftUsername: r.minecraft_username ?? null,
    badgeId: r.badge_id,
    badgeName: r.badge_name ?? null,
    actionType: r.action_type,
    source: r.source ?? null,
    actorUserId: r.actor_user_id ?? null,
    actorHandle: r.actor_handle ?? null,
    partnerServerId: r.partner_server_id ?? null,
    reason: r.reason ?? null,
    createdAtIso: r.created_at,
  }));
}

export async function getPublicPlayerProfile(
  db: MapleDatabase,
  uuidOrUsername: string,
  assetBaseUrl = '',
): Promise<PublicPlayerProfileDto | null> {
  const clean = uuidOrUsername.trim();
  if (!clean) return null;
  const candidateUuid = normalizeMinecraftUuid(clean);

  let targetUuid: string | null = null;
  let username: string | null = null;
  let skinUrl: string | null = null;
  let skinVariant: 'classic' | 'slim' = 'classic';
  let linkedRole: MapleUserRole | null = null;
  let maplePlusActive = false;
  let updatedAtIso = new Date().toISOString();

  if (/^[0-9a-f]{32}$/.test(candidateUuid)) {
    const ent = await db.queryOne<{
      minecraft_uuid: string;
      current_username: string | null;
      skin_url: string | null;
      skin_variant: string | null;
      maple_plus: number | boolean;
      maple_plus_expires_at: string | null;
      updated_at: string;
    }>(
      `SELECT minecraft_uuid, current_username, skin_url, skin_variant,
              maple_plus, maple_plus_expires_at, updated_at
       FROM minecraft_entitlements
       WHERE minecraft_uuid = $1`,
      [candidateUuid],
    );
    const linkRow = await db.queryOne<{
      minecraft_uuid: string;
      current_username: string;
      skin_url: string;
      skin_variant: string;
      ownership_verified: number | boolean;
      role: MapleUserRole;
      updated_at: string;
    }>(
      `SELECT lmi.minecraft_uuid, lmi.current_username, lmi.skin_url, lmi.skin_variant,
              lmi.ownership_verified, u.role, lmi.updated_at
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE lmi.minecraft_uuid = $1
       LIMIT 1`,
      [candidateUuid],
    );
    const link = linkRow && toBool(linkRow.ownership_verified) ? linkRow : null;

    if (!ent && !link) return null;
    targetUuid = candidateUuid;
    username = ent?.current_username ?? link?.current_username ?? candidateUuid;
    skinUrl =
      ent?.skin_url ??
      link?.skin_url ??
      `https://mc-heads.net/avatar/${encodeURIComponent(candidateUuid)}/96`;
    skinVariant = (ent?.skin_variant ?? link?.skin_variant) === 'slim' ? 'slim' : 'classic';
    linkedRole = link?.role ?? null;
    maplePlusActive = ent ? isMaplePlusActive(ent.maple_plus_expires_at, ent.maple_plus) : false;
    updatedAtIso = ent?.updated_at ?? link?.updated_at ?? updatedAtIso;
  } else {
    const lowerName = clean.toLowerCase();
    const candidateLinks = await db.queryAll<{
      minecraft_uuid: string;
      current_username: string;
      skin_url: string;
      skin_variant: string;
      ownership_verified: number | boolean;
      role: MapleUserRole;
      updated_at: string;
    }>(
      `SELECT lmi.minecraft_uuid, lmi.current_username, lmi.skin_url, lmi.skin_variant,
              lmi.ownership_verified, u.role, lmi.updated_at
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE LOWER(lmi.current_username) = $1`,
      [lowerName],
    );
    const link = candidateLinks.find((l) => toBool(l.ownership_verified)) ?? null;
    const ent = await db.queryOne<{
      minecraft_uuid: string;
      current_username: string | null;
      skin_url: string | null;
      skin_variant: string | null;
      maple_plus: number | boolean;
      maple_plus_expires_at: string | null;
      updated_at: string;
    }>(
      link
        ? `SELECT minecraft_uuid, current_username, skin_url, skin_variant, maple_plus, maple_plus_expires_at, updated_at
           FROM minecraft_entitlements WHERE minecraft_uuid = $1`
        : `SELECT minecraft_uuid, current_username, skin_url, skin_variant, maple_plus, maple_plus_expires_at, updated_at
           FROM minecraft_entitlements WHERE LOWER(current_username) = $1 LIMIT 1`,
      [link ? normalizeMinecraftUuid(link.minecraft_uuid) : lowerName],
    );

    if (!ent && !link) return null;
    targetUuid = normalizeMinecraftUuid(link?.minecraft_uuid ?? ent!.minecraft_uuid);
    username = ent?.current_username ?? link?.current_username ?? targetUuid;
    skinUrl =
      ent?.skin_url ??
      link?.skin_url ??
      `https://mc-heads.net/avatar/${encodeURIComponent(targetUuid)}/96`;
    skinVariant = (ent?.skin_variant ?? link?.skin_variant) === 'slim' ? 'slim' : 'classic';
    linkedRole = link?.role ?? null;
    maplePlusActive = ent ? isMaplePlusActive(ent.maple_plus_expires_at, ent.maple_plus) : false;
    updatedAtIso = ent?.updated_at ?? link?.updated_at ?? updatedAtIso;
  }

  const [identity, badges, ownedCosmeticRows, cosmeticAssetMap] = await Promise.all([
    resolvePlayerIdentityPresentation(db, targetUuid, {
      linkedAdminRole: linkedRole,
      maplePlusActive,
    }),
    resolveBadgesForMinecraftUuid(db, targetUuid, {assetBaseUrl}),
    db.queryAll<{
      cosmetic_id: string;
      cosmetic_name: string;
      kind: string | null;
      equipped: number | boolean;
      texture_url: string | null;
    }>(
      `SELECT cosmetic_id, cosmetic_name, kind, equipped, texture_url
       FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1 AND status = 'active'`,
      [targetUuid],
    ),
    resolveCatalogCosmeticAssetMap(db, assetBaseUrl),
  ]);
  const equippedRows = ownedCosmeticRows.filter((c) => toBool(c.equipped));
  const equippedBadge = badges.find((b) => b.equipped) ?? null;

  return {
    minecraftUuid: targetUuid,
    username,
    skinUrl,
    skinVariant,
    mapleVerified: true,
    rank: identity.primaryRole.id,
    primaryRole: identity.primaryRole,
    secondaryRoles: identity.secondaryRoles,
    mapleIcon: identity.mapleIcon,
    maplePlus: {
      active: maplePlusActive,
      indicator: identity.maplePlus.indicator,
      colorHex: identity.maplePlus.colorHex,
    },
    equippedBadgeId: equippedBadge?.id ?? null,
    equippedBadge,
    badges: equippedBadge ? [equippedBadge] : [],
    equippedCosmetics: equippedRows.map((c) => {
      const assetMeta = cosmeticAssetMap.get(c.cosmetic_id);
      return {
        id: c.cosmetic_id,
        kind: c.kind || 'cosmetic',
        name: c.cosmetic_name,
        textureUrl: resolveOwnedCosmeticTextureUrl(c.texture_url, assetMeta),
        ...(assetMeta
          ? {
              previewUrl: assetMeta.previewUrl,
              thumbnailUrl: assetMeta.thumbnailUrl,
              modelFormat: assetMeta.modelFormat,
              assetVersion: assetMeta.assetVersion,
              modelUrl: assetMeta.modelUrl,
              modelSha256: assetMeta.modelSha256,
              textureSha256: assetMeta.textureSha256,
              isAnimated: assetMeta.isAnimated,
              animationSpriteUrl: assetMeta.animationSpriteUrl,
              animationSpriteSha256: assetMeta.animationSpriteSha256,
              animationMetadata: assetMeta.animationMetadata,
              storageBackend: assetMeta.storageBackend,
            }
          : {}),
      };
    }),
    updatedAtIso,
  };
}

export async function generateBadgeAuditId(): Promise<string> {
  return `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}
