import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import {
  isMaplePlusActive,
  type MapleUserRole,
} from './accountRepo.ts';
import {
  grantEntitlement,
  revokeAdminGrantsForMinecraftUuid,
  type EntitlementSource,
} from './entitlementsRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  resolveCatalogCosmeticAssetMap,
  resolveOwnedCosmeticTextureUrl,
} from './cosmeticAssets.ts';

export type BadgeCategory = 'staff' | 'partner' | 'subscription' | 'purchasable' | 'earned';

export interface BadgeCatalogDto {
  id: string;
  name: string;
  category: BadgeCategory;
  colorHex: string;
  colorToken: string;
  iconKey: string;
  description: string;
  tebexPackageId: string | null;
  priceShards: number;
  priceUsdCents: number;
  isPurchasable: boolean;
  isPublic: boolean;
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
  priority: number;
  source: EntitlementSource;
  equipped: boolean;
  expiresAtIso: string | null;
}

export interface PublicPlayerProfileDto {
  minecraftUuid: string;
  username: string;
  skinUrl: string;
  skinVariant: 'classic' | 'slim';
  mapleVerified: true;
  maplePlus: {
    active: boolean;
  };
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
  description: string;
  tebex_package_id: string | null;
  price_shards: number;
  price_usd_cents: number;
  is_purchasable: number | boolean;
  is_public: number | boolean;
  priority: number;
  is_active: number | boolean;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function mapBadgeCatalogRow(row: RawBadgeCatalogRow): BadgeCatalogDto {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    colorHex: row.color_hex,
    colorToken: row.color_token,
    iconKey: row.icon_key,
    description: row.description,
    tebexPackageId: row.tebex_package_id ?? null,
    priceShards: Number(row.price_shards ?? 0),
    priceUsdCents: Number(row.price_usd_cents ?? 0),
    isPurchasable: toBool(row.is_purchasable),
    isPublic: toBool(row.is_public),
    priority: Number(row.priority ?? 100),
    isActive: toBool(row.is_active),
  };
}

export async function listBadgeCatalog(
  db: MapleDatabase,
  options: {includeInactive?: boolean} = {},
): Promise<BadgeCatalogDto[]> {
  const rows = await db.queryAll<RawBadgeCatalogRow>(
    `SELECT * FROM maple_badge_catalog ORDER BY priority ASC, name ASC`,
  );
  const mapped = rows.map(mapBadgeCatalogRow);
  return options.includeInactive ? mapped : mapped.filter((b) => b.isActive);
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
    description?: string;
    tebexPackageId?: string | null;
    priceShards?: number;
    priceUsdCents?: number;
    isPurchasable?: boolean;
    isPublic?: boolean;
    priority?: number;
    isActive?: boolean;
  },
): Promise<{ok: true; badge: BadgeCatalogDto} | {ok: false; status: number; error: string}> {
  const id = input.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 48);
  const name = input.name.trim().slice(0, 60);
  if (id.length < 2 || name.length < 2) {
    return {ok: false, status: 400, error: 'Badge id and name must be at least 2 characters.'};
  }
  const colorHex = /^#[0-9a-fA-F]{6}$/.test(input.colorHex.trim())
    ? input.colorHex.trim().toUpperCase()
    : '#22C55E';
  const colorToken = input.colorToken.trim().toLowerCase().slice(0, 24) || 'green';
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO maple_badge_catalog (
       id, name, category, color_hex, color_token, icon_key, description,
       tebex_package_id, price_shards, price_usd_cents, is_purchasable,
       is_public, priority, is_active, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       category = EXCLUDED.category,
       color_hex = EXCLUDED.color_hex,
       color_token = EXCLUDED.color_token,
       icon_key = EXCLUDED.icon_key,
       description = EXCLUDED.description,
       tebex_package_id = EXCLUDED.tebex_package_id,
       price_shards = EXCLUDED.price_shards,
       price_usd_cents = EXCLUDED.price_usd_cents,
       is_purchasable = EXCLUDED.is_purchasable,
       is_public = EXCLUDED.is_public,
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
      (input.description ?? '').trim().slice(0, 300),
      input.tebexPackageId?.trim() || null,
      Math.max(0, Math.round(Number(input.priceShards ?? 0))),
      Math.max(0, Math.round(Number(input.priceUsdCents ?? 0))),
      input.isPurchasable ? 1 : 0,
      input.isPublic !== false ? 1 : 0,
      Math.max(1, Math.min(9999, Math.round(Number(input.priority ?? 100)))),
      input.isActive !== false ? 1 : 0,
      nowIso,
    ],
  );

  const saved = await getBadgeById(db, id);
  return {ok: true, badge: saved!};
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
  },
): Promise<{ok: true; badge: BadgeCatalogDto} | {ok: false; status: number; error: string}> {
  const badge = await getBadgeById(db, params.badgeId);
  if (!badge || !badge.isActive) {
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

function mapLinkedRoleToBadgeId(role: MapleUserRole | null | undefined): string | null {
  if (role === 'admin') return 'admin';
  if (role === 'staff' || role === 'moderator') return 'maple_team';
  return null;
}

export async function resolveBadgesForMinecraftUuid(
  db: MapleDatabase,
  minecraftUuid: string,
  options: {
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
       WHERE minecraft_uuid = $1 AND status = 'active'`,
      [normUuid],
    ),
    listBadgeCatalog(db, {includeInactive: false}),
  ]);

  const catalogMap = new Map(catalog.map((b) => [b.id, b]));
  const nowMs = Date.now();
  const resolved = new Map<string, PlayerBadgeDto>();

  for (const row of ownedRows) {
    if (row.expires_at && Date.parse(row.expires_at) <= nowMs) continue;
    const cat = catalogMap.get(row.badge_id);
    if (!cat) continue;
    const existing = resolved.get(cat.id);
    if (!existing || row.source === 'tebex') {
      resolved.set(cat.id, {
        id: cat.id,
        name: cat.name,
        category: cat.category,
        colorHex: cat.colorHex,
        colorToken: cat.colorToken,
        iconKey: cat.iconKey,
        priority: cat.priority,
        source: row.source,
        equipped: toBool(row.equipped),
        expiresAtIso: row.expires_at ?? null,
      });
    }
  }

  const roleBadgeId = mapLinkedRoleToBadgeId(options.linkedRole);
  if (roleBadgeId && !resolved.has(roleBadgeId)) {
    const cat = catalogMap.get(roleBadgeId);
    if (cat) {
      resolved.set(cat.id, {
        id: cat.id,
        name: cat.name,
        category: cat.category,
        colorHex: cat.colorHex,
        colorToken: cat.colorToken,
        iconKey: cat.iconKey,
        priority: cat.priority,
        source: 'system_role',
        equipped: true,
        expiresAtIso: null,
      });
    }
  }

  if (options.maplePlusActive && !resolved.has('maple_plus')) {
    const cat = catalogMap.get('maple_plus');
    if (cat) {
      resolved.set(cat.id, {
        id: cat.id,
        name: cat.name,
        category: cat.category,
        colorHex: cat.colorHex,
        colorToken: cat.colorToken,
        iconKey: cat.iconKey,
        priority: cat.priority,
        source: 'tebex',
        equipped: true,
        expiresAtIso: null,
      });
    }
  }

  return Array.from(resolved.values()).sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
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

  const [badges, ownedCosmeticRows, cosmeticAssetMap] = await Promise.all([
    resolveBadgesForMinecraftUuid(db, targetUuid, {linkedRole, maplePlusActive}),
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

  return {
    minecraftUuid: targetUuid,
    username,
    skinUrl,
    skinVariant,
    mapleVerified: true,
    maplePlus: {
      active: maplePlusActive,
    },
    badges: badges.filter((b) => b.equipped),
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
