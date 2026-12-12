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

export const VALID_BADGE_CATEGORIES: readonly BadgeCategory[] = [
  'partner',
  'event',
  'special',
  'creator',
  'community',
  'purchasable',
  'earned',
  'subscription',
  'staff',
] as const;

export interface BadgeCatalogDto {
  id: string;
  name: string;
  category: BadgeCategory;
  colorHex: string;
  colorToken: string;
  iconKey: string;
  iconAssetUrl: string | null;
  previewImageUrl: string | null;
  description: string;
  acquisitionSource: string;
  availabilityCondition: string | null;
  associatedPartnerId: string | null;
  tebexPackageId: string | null;
  priceShards: number;
  priceUsdCents: number;
  isPurchasable: boolean;
  isPublic: boolean;
  isPublished: boolean;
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
  previewImageUrl: string | null;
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
  primaryRole: IdentityRoleDto;
  secondaryRoles: PlayerSecondaryRoleDto[];
  mapleIcon: MapleIconPresentationDto;
  maplePlus: {
    active: boolean;
    indicator: '+Maple' | null;
    colorHex: '#EAB308' | null;
  };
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
  description: string;
  acquisition_source?: string | null;
  availability_condition?: string | null;
  associated_partner_id?: string | null;
  tebex_package_id: string | null;
  price_shards: number;
  price_usd_cents: number;
  is_purchasable: number | boolean;
  is_public: number | boolean;
  is_published?: number | boolean;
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
  if (!trimmed) return null;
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

function mapBadgeCatalogRow(row: RawBadgeCatalogRow): BadgeCatalogDto {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    colorHex: row.color_hex,
    colorToken: row.color_token,
    iconKey: row.icon_key,
    iconAssetUrl: row.icon_asset_url ?? null,
    previewImageUrl: row.preview_image_url ?? null,
    description: row.description,
    acquisitionSource: row.acquisition_source || 'staff_grant',
    availabilityCondition: row.availability_condition ?? null,
    associatedPartnerId: row.associated_partner_id ?? null,
    tebexPackageId: row.tebex_package_id ?? null,
    priceShards: Number(row.price_shards ?? 0),
    priceUsdCents: Number(row.price_usd_cents ?? 0),
    isPurchasable: toBool(row.is_purchasable),
    isPublic: toBool(row.is_public),
    isPublished: row.is_published === undefined ? true : toBool(row.is_published),
    isArchived: row.is_archived === undefined ? false : toBool(row.is_archived),
    archivedAtIso: row.archived_at ?? null,
    priority: Number(row.priority ?? 100),
    isActive: toBool(row.is_active),
  };
}

export async function listBadgeCatalog(
  db: SqlExecutor,
  options: {includeInactive?: boolean; includeArchived?: boolean} = {},
): Promise<BadgeCatalogDto[]> {
  const rows = await db.queryAll<RawBadgeCatalogRow>(
    `SELECT * FROM maple_badge_catalog ORDER BY priority ASC, name ASC`,
  );
  const mapped = rows.map(mapBadgeCatalogRow);
  return mapped.filter((b) => {
    if (!options.includeArchived && b.isArchived) return false;
    if (!options.includeInactive && !b.isActive) return false;
    return true;
  });
}

export async function getBadgeById(
  db: MapleDatabase,
  badgeId: string,
): Promise<BadgeCatalogDto | null> {
  const row = await db.queryOne<RawBadgeCatalogRow>(
    `SELECT * FROM maple_badge_catalog WHERE id = $1`,
    [badgeId.trim()],
  );
  return row ? mapBadgeCatalogRow(row) : null;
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
    iconAssetUrl?: string | null;
    previewImageUrl?: string | null;
    description?: string;
    acquisitionSource?: string;
    availabilityCondition?: string | null;
    associatedPartnerId?: string | null;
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
  if (!VALID_BADGE_CATEGORIES.includes(input.category)) {
    return {
      ok: false,
      status: 400,
      error: `Invalid badge category. Allowed: ${VALID_BADGE_CATEGORIES.join(', ')}`,
    };
  }
  const colorHex = /^#[0-9a-fA-F]{6}$/.test(input.colorHex.trim())
    ? input.colorHex.trim().toUpperCase()
    : '#22C55E';
  const colorToken = input.colorToken.trim().toLowerCase().slice(0, 24) || 'green';

  if (input.iconAssetUrl && input.iconAssetUrl.trim() && !sanitizeAssetUrl(input.iconAssetUrl)) {
    return {ok: false, status: 400, error: 'Invalid iconAssetUrl.'};
  }
  if (
    input.previewImageUrl &&
    input.previewImageUrl.trim() &&
    !sanitizeAssetUrl(input.previewImageUrl)
  ) {
    return {ok: false, status: 400, error: 'Invalid previewImageUrl.'};
  }

  const nowIso = new Date().toISOString();
  const isArchived = Boolean(input.isArchived);
  const isPublished = isArchived ? false : input.isPublished !== false;
  const isActive = isArchived ? false : input.isActive !== false;

  await db.execute(
    `INSERT INTO maple_badge_catalog (
       id, name, category, color_hex, color_token, icon_key, icon_asset_url, preview_image_url,
       description, acquisition_source, availability_condition, associated_partner_id,
       tebex_package_id, price_shards, price_usd_cents, is_purchasable,
       is_public, is_published, is_archived, archived_at, priority, is_active, created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8,
       $9, $10, $11, $12,
       $13, $14, $15, $16,
       $17, $18, $19, $20, $21, $22, $23, $23
     )
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       category = EXCLUDED.category,
       color_hex = EXCLUDED.color_hex,
       color_token = EXCLUDED.color_token,
       icon_key = EXCLUDED.icon_key,
       icon_asset_url = EXCLUDED.icon_asset_url,
       preview_image_url = EXCLUDED.preview_image_url,
       description = EXCLUDED.description,
       acquisition_source = EXCLUDED.acquisition_source,
       availability_condition = EXCLUDED.availability_condition,
       associated_partner_id = EXCLUDED.associated_partner_id,
       tebex_package_id = EXCLUDED.tebex_package_id,
       price_shards = EXCLUDED.price_shards,
       price_usd_cents = EXCLUDED.price_usd_cents,
       is_purchasable = EXCLUDED.is_purchasable,
       is_public = EXCLUDED.is_public,
       is_published = EXCLUDED.is_published,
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
      input.iconKey?.trim().slice(0, 40) || 'badge',
      sanitizeAssetUrl(input.iconAssetUrl),
      sanitizeAssetUrl(input.previewImageUrl),
      (input.description ?? '').trim().slice(0, 300),
      (input.acquisitionSource ?? 'staff_grant').trim().slice(0, 80) || 'staff_grant',
      input.availabilityCondition?.trim().slice(0, 300) || null,
      input.associatedPartnerId?.trim().slice(0, 80) || null,
      input.tebexPackageId?.trim() || null,
      Math.max(0, Math.round(Number(input.priceShards ?? 0))),
      Math.max(0, Math.round(Number(input.priceUsdCents ?? 0))),
      input.isPurchasable ? 1 : 0,
      input.isPublic !== false ? 1 : 0,
      isPublished ? 1 : 0,
      isArchived ? 1 : 0,
      isArchived ? nowIso : null,
      Math.max(1, Math.min(9999, Math.round(Number(input.priority ?? 100)))),
      isActive ? 1 : 0,
      nowIso,
    ],
  );

  const saved = await getBadgeById(db, id);
  return {ok: true, badge: saved!};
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
        partnerServerId: params.partnerServerId ?? null,
      },
    });
    if (badge.id === 'creator_partner') {
      await grantEntitlement(tx, {
        id: `ent_creator_${normUuid}`,
        minecraftUuid: normUuid,
        entitlementType: 'creator_perk',
        itemKey: 'creator_partner',
        source: params.source,
        grantedByUserId: params.grantedByUserId,
        expiresAtIso: params.expiresAtIso ?? null,
      });
    } else if (badge.id === 'server_partner') {
      await grantEntitlement(tx, {
        id: `ent_partner_${normUuid}`,
        minecraftUuid: normUuid,
        entitlementType: 'partner_perk',
        itemKey: 'server_partner',
        source: params.source,
        grantedByUserId: params.grantedByUserId,
        expiresAtIso: params.expiresAtIso ?? null,
      });
    }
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
    const res = await revokeAdminGrantsForMinecraftUuid(tx, {
      minecraftUuid: normUuid,
      entitlementType: 'badge',
      itemKey: params.badgeId.trim(),
      revokedByUserId: params.revokedByUserId,
      reason: params.reason,
    });
    if (params.badgeId.trim() === 'creator_partner') {
      await revokeAdminGrantsForMinecraftUuid(tx, {
        minecraftUuid: normUuid,
        entitlementType: 'creator_perk',
        itemKey: 'creator_partner',
        revokedByUserId: params.revokedByUserId,
        reason: params.reason,
      });
    } else if (params.badgeId.trim() === 'server_partner') {
      await revokeAdminGrantsForMinecraftUuid(tx, {
        minecraftUuid: normUuid,
        entitlementType: 'partner_perk',
        itemKey: 'server_partner',
        revokedByUserId: params.revokedByUserId,
        reason: params.reason,
      });
    }
    return res;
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
  _options: {
    linkedRole?: MapleUserRole | null;
    maplePlusActive?: boolean;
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
    listBadgeCatalog(db, {includeInactive: false, includeArchived: false}),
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
        previewImageUrl: cat.previewImageUrl,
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
  if (!badge || !badge.isActive || badge.isArchived) {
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

  const badges = await resolveBadgesForMinecraftUuid(db, normUuid);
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

  const badges = await resolveBadgesForMinecraftUuid(db, normUuid);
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
    resolveBadgesForMinecraftUuid(db, targetUuid),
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
    primaryRole: identity.primaryRole,
    secondaryRoles: identity.secondaryRoles,
    mapleIcon: identity.mapleIcon,
    maplePlus: {
      active: maplePlusActive,
      indicator: identity.maplePlus.indicator,
      colorHex: identity.maplePlus.colorHex,
    },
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
              modelFormat: assetMeta.modelFormat,
              assetVersion: assetMeta.assetVersion,
              modelUrl: assetMeta.modelUrl,
              modelSha256: assetMeta.modelSha256,
              textureSha256: assetMeta.textureSha256,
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
