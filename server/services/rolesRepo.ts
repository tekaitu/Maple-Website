import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import type {MapleUserRole} from './accountRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  getOfficialMapleIconPathForRole,
  OFFICIAL_MAPLE_ICON_ASSETS,
  resolveOfficialMapleIcon,
} from '../../shared/mapleIcons.ts';

export type CanonicalRoleId =
  | 'owner'
  | 'manager'
  | 'admin'
  | 'development'
  | 'head'
  | 'moderation'
  | 'production'
  | 'creator'
  | 'partner'
  | 'booster'
  | 'player';

export interface IdentityRoleDto {
  id: string;
  slug: string;
  name: string;
  iconColorHex: string;
  iconColorName: string;
  iconAssetPath: string;
  iconAssetUrl: string;
  displayOrder: number;
  isStaffRole: boolean;
  staffPanelRole: MapleUserRole | null;
  description: string;
}

export interface PlayerSecondaryRoleDto {
  id: string;
  roleId: string;
  slug: string;
  name: string;
  iconColorHex: string;
  iconColorName: string;
  iconAssetPath: string;
  assignedByHandle: string | null;
  reason: string | null;
  assignedAtIso: string;
  expiresAtIso: string | null;
}

export interface MapleIconPresentationDto {
  permanent: true;
  unequippable: true;
  colorHex: string;
  colorName: string;
  iconAssetPath: string;
  iconAssetUrl: string;
  source: 'primary_role' | 'maple_plus' | 'default';
  roleId: string;
  roleName: string;
}

export interface PlayerIdentityPresentationDto {
  minecraftUuid: string;
  primaryRole: IdentityRoleDto;
  secondaryRoles: PlayerSecondaryRoleDto[];
  mapleIcon: MapleIconPresentationDto;
  maplePlus: {
    active: boolean;
    indicator: '+Maple' | null;
    colorHex: '#EAB308' | null;
    colorName: 'Gold' | null;
    grantsAdminPermissions: false;
  };
}

export interface RoleManagementPlayerDto {
  minecraftUuid: string;
  minecraftUsername: string | null;
  ownershipVerified: boolean;
  mapleAccountId: string | null;
  mapleHandle: string | null;
  adminPermissionRole: MapleUserRole | null;
  maplePlusActive: boolean;
  primaryRole: IdentityRoleDto;
  primaryAssignedAtIso: string | null;
  primaryAssignedByHandle: string | null;
  primaryReason: string | null;
  secondaryRoles: PlayerSecondaryRoleDto[];
  mapleIcon: MapleIconPresentationDto;
}

export interface RoleAuditLogDto {
  id: string;
  minecraftUuid: string;
  targetUserId: string | null;
  targetUsername: string | null;
  actorUserId: string;
  actorHandle: string;
  actionType:
    | 'assign_primary'
    | 'change_primary'
    | 'clear_primary'
    | 'assign_secondary'
    | 'revoke_secondary'
    | 'expire_secondary';
  roleId: string;
  previousRoleId: string | null;
  reason: string | null;
  expiresAtIso: string | null;
  createdAtIso: string;
}

interface RawIdentityRoleRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  icon_color_hex: string;
  icon_color_name: string;
  icon_asset_path?: string | null;
  display_order: number;
  is_staff_role: number | boolean;
  staff_panel_role: MapleUserRole | null;
  description: string;
}

const ROLE_PRIVILEGE_RANK: Record<string, number> = {
  owner: 100,
  manager: 90,
  admin: 80,
  development: 60,
  head: 60,
  production: 50,
  moderation: 40,
  creator: 20,
  partner: 20,
  booster: 15,
  player: 10,
};

const FALLBACK_PLAYER_ROLE: IdentityRoleDto = {
  id: 'player',
  slug: 'player',
  name: 'Player',
  iconColorHex: '#F4F4F5',
  iconColorName: 'Silver',
  iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.regular_user,
  iconAssetUrl: OFFICIAL_MAPLE_ICON_ASSETS.regular_user,
  displayOrder: 999,
  isStaffRole: false,
  staffPanelRole: null,
  description: 'Verified Maple Client player identity.',
};

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function mapRoleRow(row: RawIdentityRoleRow): IdentityRoleDto {
  const iconAssetPath = row.icon_asset_path || getOfficialMapleIconPathForRole(row.id);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    iconColorHex: row.icon_color_hex,
    iconColorName: row.icon_color_name,
    iconAssetPath,
    iconAssetUrl: iconAssetPath,
    displayOrder: Number(row.display_order ?? 100),
    isStaffRole: toBool(row.is_staff_role),
    staffPanelRole: row.staff_panel_role ?? null,
    description: row.description ?? '',
  };
}

function getRoleRank(roleId: string | null | undefined): number {
  if (!roleId) return ROLE_PRIVILEGE_RANK.player;
  return ROLE_PRIVILEGE_RANK[roleId.trim().toLowerCase()] ?? 10;
}

function getActorMaxRank(
  actorPanelRole: MapleUserRole,
  actorPrimaryRoleId: string | null | undefined,
  isRootEmail: boolean,
): number {
  if (isRootEmail || actorPrimaryRoleId === 'owner') return ROLE_PRIVILEGE_RANK.owner;
  if (actorPrimaryRoleId && ROLE_PRIVILEGE_RANK[actorPrimaryRoleId] !== undefined) {
    const primaryRank = ROLE_PRIVILEGE_RANK[actorPrimaryRoleId];
    if (actorPanelRole === 'admin') return Math.max(primaryRank, ROLE_PRIVILEGE_RANK.admin);
    return primaryRank;
  }
  if (actorPanelRole === 'admin') return ROLE_PRIVILEGE_RANK.admin;
  if (actorPanelRole === 'staff') return ROLE_PRIVILEGE_RANK.production;
  if (actorPanelRole === 'moderator') return ROLE_PRIVILEGE_RANK.moderation;
  return ROLE_PRIVILEGE_RANK.player;
}

const IDENTITY_ROLES_CACHE_TTL_MS = 60_000;
const identityRolesCacheByDb = new WeakMap<
  object,
  {expiresAt: number; items: IdentityRoleDto[]}
>();

export function invalidateIdentityRolesCache(db?: object): void {
  if (db) identityRolesCacheByDb.delete(db);
}

export async function listIdentityRolesCatalog(db: SqlExecutor): Promise<IdentityRoleDto[]> {
  const cached = identityRolesCacheByDb.get(db);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items;
  }
  const rows = await db.queryAll<RawIdentityRoleRow>(
    `SELECT *
     FROM maple_identity_roles
     WHERE is_active = 1
     ORDER BY display_order ASC, name ASC`,
  );
  const items = rows.map(mapRoleRow);
  identityRolesCacheByDb.set(db, {
    expiresAt: Date.now() + IDENTITY_ROLES_CACHE_TTL_MS,
    items,
  });
  return items;
}

export function buildMapleIconPresentation(
  primaryRole: IdentityRoleDto,
  maplePlusActive: boolean,
): MapleIconPresentationDto {
  const resolved = resolveOfficialMapleIcon({
    primaryRoleId: primaryRole.id,
    colorHex: primaryRole.iconColorHex,
    isMaplePlus: maplePlusActive,
    iconAssetPath: primaryRole.iconAssetPath,
  });
  if (primaryRole.id !== 'player') {
    return {
      permanent: true,
      unequippable: true,
      colorHex: primaryRole.iconColorHex,
      colorName: primaryRole.iconColorName,
      iconAssetPath: resolved.assetPath,
      iconAssetUrl: resolved.assetPath,
      source: 'primary_role',
      roleId: primaryRole.id,
      roleName: primaryRole.name,
    };
  }
  if (maplePlusActive) {
    return {
      permanent: true,
      unequippable: true,
      colorHex: '#EAB308',
      colorName: 'Gold',
      iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.maple_plus,
      iconAssetUrl: OFFICIAL_MAPLE_ICON_ASSETS.maple_plus,
      source: 'maple_plus',
      roleId: 'player',
      roleName: 'Player',
    };
  }
  return {
    permanent: true,
    unequippable: true,
    colorHex: primaryRole.iconColorHex,
    colorName: primaryRole.iconColorName,
    iconAssetPath: resolved.assetPath,
    iconAssetUrl: resolved.assetPath,
    source: 'default',
    roleId: primaryRole.id,
    roleName: primaryRole.name,
  };
}

export async function expireStaleSecondaryRolesForUuid(
  exec: SqlExecutor,
  minecraftUuid: string,
  nowIso = new Date().toISOString(),
): Promise<void> {
  await exec.execute(
    `UPDATE minecraft_secondary_roles
     SET status = 'expired'
     WHERE minecraft_uuid = $1
       AND status = 'active'
       AND expires_at IS NOT NULL
       AND expires_at <= $2`,
    [minecraftUuid, nowIso],
  );
}

export async function resolvePlayerIdentityPresentation(
  db: SqlExecutor,
  minecraftUuid: string,
  options: {
    linkedAdminRole?: MapleUserRole | null;
    maplePlusActive?: boolean;
  } = {},
): Promise<PlayerIdentityPresentationDto> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const maplePlusActive = Boolean(options.maplePlusActive);

  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    return {
      minecraftUuid: normUuid,
      primaryRole: FALLBACK_PLAYER_ROLE,
      secondaryRoles: [],
      mapleIcon: buildMapleIconPresentation(FALLBACK_PLAYER_ROLE, maplePlusActive),
      maplePlus: {
        active: maplePlusActive,
        indicator: maplePlusActive ? '+Maple' : null,
        colorHex: maplePlusActive ? '#EAB308' : null,
        colorName: maplePlusActive ? 'Gold' : null,
        grantsAdminPermissions: false,
      },
    };
  }

  const nowIso = new Date().toISOString();

  const [rolesCatalog, primaryRow, secondaryRows] = await Promise.all([
    listIdentityRolesCatalog(db).catch(() => [FALLBACK_PLAYER_ROLE]),
    db
      .queryOne<{role_id: string}>(
        `SELECT role_id FROM minecraft_primary_roles WHERE minecraft_uuid = $1 LIMIT 1`,
        [normUuid],
      )
      .catch(() => null),
    db
      .queryAll<{
        id: string;
        role_id: string;
        assigned_by_handle: string | null;
        reason: string | null;
        assigned_at: string;
        expires_at: string | null;
      }>(
        `SELECT id, role_id, assigned_by_handle, reason, assigned_at, expires_at
         FROM minecraft_secondary_roles
         WHERE minecraft_uuid = $1
           AND status = 'active'
           AND (expires_at IS NULL OR expires_at > $2)
         ORDER BY assigned_at DESC`,
        [normUuid, nowIso],
      )
      .catch(() => []),
  ]);

  const roleMap = new Map(rolesCatalog.map((r) => [r.id, r]));
  let primaryRole: IdentityRoleDto | undefined = primaryRow?.role_id
    ? roleMap.get(primaryRow.role_id)
    : undefined;

  if (!primaryRole && options.linkedAdminRole) {
    if (options.linkedAdminRole === 'admin') {
      primaryRole = roleMap.get('admin');
    } else if (options.linkedAdminRole === 'moderator') {
      primaryRole = roleMap.get('moderation');
    }
  }
  const resolvedPrimary = primaryRole ?? roleMap.get('player') ?? FALLBACK_PLAYER_ROLE;

  const secondaryRoles: PlayerSecondaryRoleDto[] = [];
  for (const row of secondaryRows) {
    if (row.role_id === resolvedPrimary.id) continue;
    const roleDef = roleMap.get(row.role_id);
    if (!roleDef) continue;
    secondaryRoles.push({
      id: row.id,
      roleId: roleDef.id,
      slug: roleDef.slug,
      name: roleDef.name,
      iconColorHex: roleDef.iconColorHex,
      iconColorName: roleDef.iconColorName,
      iconAssetPath: roleDef.iconAssetPath,
      assignedByHandle: row.assigned_by_handle ?? null,
      reason: row.reason ?? null,
      assignedAtIso: row.assigned_at,
      expiresAtIso: row.expires_at ?? null,
    });
  }

  return {
    minecraftUuid: normUuid,
    primaryRole: resolvedPrimary,
    secondaryRoles,
    mapleIcon: buildMapleIconPresentation(resolvedPrimary, maplePlusActive),
    maplePlus: {
      active: maplePlusActive,
      indicator: maplePlusActive ? '+Maple' : null,
      colorHex: maplePlusActive ? '#EAB308' : null,
      colorName: maplePlusActive ? 'Gold' : null,
      grantsAdminPermissions: false,
    },
  };
}

export async function resolveIdentityPresentationsBatch(
  db: SqlExecutor,
  items: {
    minecraftUuid: string;
    linkedAdminRole?: MapleUserRole | null;
    maplePlusActive?: boolean;
  }[],
): Promise<Map<string, PlayerIdentityPresentationDto>> {
  const out = new Map<string, PlayerIdentityPresentationDto>();
  if (items.length === 0) return out;

  const uuids = Array.from(
    new Set(
      items
        .map((i) => normalizeMinecraftUuid(i.minecraftUuid))
        .filter((u) => /^[0-9a-f]{32}$/.test(u)),
    ),
  );
  if (uuids.length === 0) return out;

  const placeholders = uuids.map((_, i) => `$${i + 1}`).join(', ');
  const nowIso = new Date().toISOString();

  const [rolesCatalog, primaryRows, secondaryRows] = await Promise.all([
    listIdentityRolesCatalog(db).catch(() => [FALLBACK_PLAYER_ROLE]),
    db
      .queryAll<{minecraft_uuid: string; role_id: string}>(
        `SELECT minecraft_uuid, role_id FROM minecraft_primary_roles WHERE minecraft_uuid IN (${placeholders})`,
        uuids,
      )
      .catch(() => []),
    db
      .queryAll<{
        id: string;
        minecraft_uuid: string;
        role_id: string;
        assigned_by_handle: string | null;
        reason: string | null;
        assigned_at: string;
        expires_at: string | null;
      }>(
        `SELECT id, minecraft_uuid, role_id, assigned_by_handle, reason, assigned_at, expires_at
         FROM minecraft_secondary_roles
         WHERE minecraft_uuid IN (${placeholders})
           AND status = 'active'
           AND (expires_at IS NULL OR expires_at > $${uuids.length + 1})
         ORDER BY assigned_at DESC`,
        [...uuids, nowIso],
      )
      .catch(() => []),
  ]);

  const roleMap = new Map(rolesCatalog.map((r) => [r.id, r]));
  const primaryByUuid = new Map(primaryRows.map((p) => [p.minecraft_uuid, p.role_id]));
  const secondaryByUuid = new Map<string, typeof secondaryRows>();
  for (const s of secondaryRows) {
    const arr = secondaryByUuid.get(s.minecraft_uuid) ?? [];
    arr.push(s);
    secondaryByUuid.set(s.minecraft_uuid, arr);
  }

  for (const item of items) {
    const normUuid = normalizeMinecraftUuid(item.minecraftUuid);
    if (!/^[0-9a-f]{32}$/.test(normUuid)) continue;
    const explicitPrimaryId = primaryByUuid.get(normUuid);
    let primaryRole = explicitPrimaryId ? roleMap.get(explicitPrimaryId) : undefined;
    if (!primaryRole && item.linkedAdminRole) {
      if (item.linkedAdminRole === 'admin') primaryRole = roleMap.get('admin');
      else if (item.linkedAdminRole === 'moderator') primaryRole = roleMap.get('moderation');
    }
    const resolvedPrimary = primaryRole ?? roleMap.get('player') ?? FALLBACK_PLAYER_ROLE;
    const maplePlusActive = Boolean(item.maplePlusActive);

    const secList: PlayerSecondaryRoleDto[] = [];
    for (const s of secondaryByUuid.get(normUuid) ?? []) {
      if (s.role_id === resolvedPrimary.id) continue;
      const roleDef = roleMap.get(s.role_id);
      if (!roleDef) continue;
      secList.push({
        id: s.id,
        roleId: roleDef.id,
        slug: roleDef.slug,
        name: roleDef.name,
        iconColorHex: roleDef.iconColorHex,
        iconColorName: roleDef.iconColorName,
        iconAssetPath: roleDef.iconAssetPath,
        assignedByHandle: s.assigned_by_handle ?? null,
        reason: s.reason ?? null,
        assignedAtIso: s.assigned_at,
        expiresAtIso: s.expires_at ?? null,
      });
    }

    out.set(normUuid, {
      minecraftUuid: normUuid,
      primaryRole: resolvedPrimary,
      secondaryRoles: secList,
      mapleIcon: buildMapleIconPresentation(resolvedPrimary, maplePlusActive),
      maplePlus: {
        active: maplePlusActive,
        indicator: maplePlusActive ? '+Maple' : null,
        colorHex: maplePlusActive ? '#EAB308' : null,
        colorName: maplePlusActive ? 'Gold' : null,
        grantsAdminPermissions: false,
      },
    });
  }

  return out;
}

export async function searchPlayersForRoleManagement(
  db: MapleDatabase,
  options: {search?: string; roleId?: string; limit?: number} = {},
): Promise<RoleManagementPlayerDto[]> {
  const limit = Math.max(1, Math.min(100, Number(options.limit ?? 40)));
  const rawSearch = (options.search ?? '').trim();
  const normUuidSearch = normalizeMinecraftUuid(rawSearch);

  const whereClauses: string[] = [];
  const params: (string | number)[] = [];

  if (rawSearch) {
    const idxLike = params.length + 1;
    const likePattern = `%${rawSearch.toLowerCase()}%`;
    params.push(likePattern);

    if (/^[0-9a-f]{32}$/.test(normUuidSearch)) {
      const idxUuid = params.length + 1;
      params.push(normUuidSearch);
      whereClauses.push(
        `(me.minecraft_uuid = $${idxUuid} OR lmi.minecraft_uuid = $${idxUuid} OR LOWER(COALESCE(u.handle, '')) LIKE $${idxLike})`,
      );
    } else {
      whereClauses.push(
        `(LOWER(COALESCE(me.current_username, lmi.current_username, '')) LIKE $${idxLike}
          OR LOWER(me.minecraft_uuid) LIKE $${idxLike}
          OR LOWER(COALESCE(u.handle, '')) LIKE $${idxLike}
          OR LOWER(COALESCE(u.id, '')) = $${idxLike}
          OR LOWER(COALESCE(u.primary_email_lower, '')) LIKE $${idxLike})`,
      );
    }
  }

  if (options.roleId && options.roleId.trim() && options.roleId !== 'all') {
    const cleanRoleId = options.roleId.trim().toLowerCase();
    const idxRole = params.length + 1;
    params.push(cleanRoleId);
    if (cleanRoleId === 'player') {
      whereClauses.push(`(mpr.role_id = $${idxRole} OR mpr.role_id IS NULL)`);
    } else {
      whereClauses.push(
        `(mpr.role_id = $${idxRole} OR EXISTS (
           SELECT 1 FROM minecraft_secondary_roles msr
           WHERE msr.minecraft_uuid = me.minecraft_uuid AND msr.role_id = $${idxRole} AND msr.status = 'active'
         ))`,
      );
    }
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const limitParam = params.length + 1;
  params.push(limit);

  const rows = await db.queryAll<{
    minecraft_uuid: string;
    ent_username: string | null;
    maple_plus: number | boolean;
    maple_plus_expires_at: string | null;
    link_username: string | null;
    ownership_verified: number | boolean | null;
    user_id: string | null;
    handle: string | null;
    admin_role: MapleUserRole | null;
    primary_role_id: string | null;
    primary_assigned_at: string | null;
    primary_assigned_by_handle: string | null;
    primary_reason: string | null;
  }>(
    `SELECT me.minecraft_uuid,
            me.current_username AS ent_username,
            me.maple_plus,
            me.maple_plus_expires_at,
            lmi.current_username AS link_username,
            lmi.ownership_verified,
            u.id AS user_id,
            u.handle,
            u.role AS admin_role,
            mpr.role_id AS primary_role_id,
            mpr.assigned_at AS primary_assigned_at,
            mpr.assigned_by_handle AS primary_assigned_by_handle,
            mpr.reason AS primary_reason
     FROM minecraft_entitlements me
     LEFT JOIN linked_minecraft_identities lmi ON lmi.minecraft_uuid = me.minecraft_uuid
     LEFT JOIN maple_users u ON u.id = lmi.user_id
     LEFT JOIN minecraft_primary_roles mpr ON mpr.minecraft_uuid = me.minecraft_uuid
     ${whereSql}
     ORDER BY COALESCE(mpr.updated_at, me.updated_at) DESC
     LIMIT $${limitParam}`,
    params,
  );

  // Also include linked verified identities not yet in minecraft_entitlements if search matches
  const existingUuids = new Set(rows.map((r) => r.minecraft_uuid));
  if (rawSearch && rows.length < limit) {
    const fallbackRows = await db.queryAll<{
      minecraft_uuid: string;
      link_username: string;
      ownership_verified: number | boolean;
      user_id: string;
      handle: string;
      admin_role: MapleUserRole;
    }>(
      `SELECT lmi.minecraft_uuid, lmi.current_username AS link_username, lmi.ownership_verified,
              u.id AS user_id, u.handle, u.role AS admin_role
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE LOWER(lmi.current_username) LIKE $1
          OR LOWER(lmi.minecraft_uuid) LIKE $1
          OR LOWER(u.handle) LIKE $1
          OR LOWER(u.id) = $2
       LIMIT 20`,
      [`%${rawSearch.toLowerCase()}%`, rawSearch.toLowerCase()],
    );
    for (const fb of fallbackRows) {
      const norm = normalizeMinecraftUuid(fb.minecraft_uuid);
      if (existingUuids.has(norm)) continue;
      existingUuids.add(norm);
      rows.push({
        minecraft_uuid: norm,
        ent_username: fb.link_username,
        maple_plus: 0,
        maple_plus_expires_at: null,
        link_username: fb.link_username,
        ownership_verified: fb.ownership_verified,
        user_id: fb.user_id,
        handle: fb.handle,
        admin_role: fb.admin_role,
        primary_role_id: null,
        primary_assigned_at: null,
        primary_assigned_by_handle: null,
        primary_reason: null,
      });
    }
  }

  const nowMs = Date.now();
  const presentations = await resolveIdentityPresentationsBatch(
    db,
    rows.map((r) => ({
      minecraftUuid: r.minecraft_uuid,
      linkedAdminRole: toBool(r.ownership_verified) ? r.admin_role : null,
      maplePlusActive:
        toBool(r.maple_plus) &&
        (!r.maple_plus_expires_at || Date.parse(r.maple_plus_expires_at) > nowMs),
    })),
  );

  return rows.map((r) => {
    const pres = presentations.get(r.minecraft_uuid) ?? {
      minecraftUuid: r.minecraft_uuid,
      primaryRole: FALLBACK_PLAYER_ROLE,
      secondaryRoles: [],
      mapleIcon: buildMapleIconPresentation(FALLBACK_PLAYER_ROLE, false),
      maplePlus: {
        active: false,
        indicator: null,
        colorHex: null,
        colorName: null,
        grantsAdminPermissions: false as const,
      },
    };
    return {
      minecraftUuid: r.minecraft_uuid,
      minecraftUsername: r.ent_username ?? r.link_username ?? null,
      ownershipVerified: toBool(r.ownership_verified),
      mapleAccountId: r.user_id ?? null,
      mapleHandle: r.handle ?? null,
      adminPermissionRole: r.admin_role ?? null,
      maplePlusActive: pres.maplePlus.active,
      primaryRole: pres.primaryRole,
      primaryAssignedAtIso: r.primary_assigned_at ?? null,
      primaryAssignedByHandle: r.primary_assigned_by_handle ?? null,
      primaryReason: r.primary_reason ?? null,
      secondaryRoles: pres.secondaryRoles,
      mapleIcon: pres.mapleIcon,
    };
  });
}

export async function getRoleManagementPlayer(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<RoleManagementPlayerDto | null> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) return null;
  const results = await searchPlayersForRoleManagement(db, {search: normUuid, limit: 5});
  return results.find((p) => p.minecraftUuid === normUuid) ?? null;
}

async function resolveActorPrimaryRoleId(
  exec: SqlExecutor,
  actorUserId: string,
): Promise<string | null> {
  const link = await exec.queryOne<{minecraft_uuid: string; ownership_verified: number | boolean}>(
    `SELECT minecraft_uuid, ownership_verified FROM linked_minecraft_identities WHERE user_id = $1 LIMIT 1`,
    [actorUserId],
  );
  if (!link || !toBool(link.ownership_verified)) return null;
  const row = await exec.queryOne<{role_id: string}>(
    `SELECT role_id FROM minecraft_primary_roles WHERE minecraft_uuid = $1 LIMIT 1`,
    [normalizeMinecraftUuid(link.minecraft_uuid)],
  );
  return row?.role_id ?? null;
}

function validateRoleAssignmentAuthorization(params: {
  actorUserId: string;
  actorPanelRole: MapleUserRole;
  actorPrimaryRoleId: string | null;
  actorIsRootEmail: boolean;
  targetUserId: string | null;
  requestedRole: IdentityRoleDto;
  existingRoleId?: string | null;
}): {ok: true} | {ok: false; status: number; code: string; error: string} {
  if (params.actorPanelRole !== 'admin' && params.actorPanelRole !== 'staff') {
    return {
      ok: false,
      status: 403,
      code: 'ROLE_MANAGE_FORBIDDEN',
      error: 'Only Admin or Staff operators can manage ecosystem roles.',
    };
  }

  const actorMaxRank = getActorMaxRank(
    params.actorPanelRole,
    params.actorPrimaryRoleId,
    params.actorIsRootEmail,
  );
  const requestedRank = getRoleRank(params.requestedRole.id);
  const isSelf = params.targetUserId !== null && params.targetUserId === params.actorUserId;

  // Prevent self-escalation under all circumstances
  if (isSelf) {
    if (params.actorPanelRole !== 'admin') {
      return {
        ok: false,
        status: 403,
        code: 'SELF_ROLE_MODIFICATION_FORBIDDEN',
        error: 'You cannot modify your own roles.',
      };
    }
    if (requestedRank > actorMaxRank) {
      return {
        ok: false,
        status: 403,
        code: 'SELF_ESCALATION_FORBIDDEN',
        error: 'Self-escalation to a higher-privilege role is prohibited.',
      };
    }
  }

  // Non-admins cannot assign/revoke staff-tier roles
  if (params.actorPanelRole !== 'admin' && params.requestedRole.isStaffRole) {
    return {
      ok: false,
      status: 403,
      code: 'ADMIN_REQUIRED_FOR_STAFF_ROLE',
      error: 'Only Administrators can assign or modify Maple Team / Staff Primary Roles.',
    };
  }

  if (params.existingRoleId) {
    const existingRank = getRoleRank(params.existingRoleId);
    if (params.actorPanelRole !== 'admin' && existingRank >= ROLE_PRIVILEGE_RANK.moderation) {
      return {
        ok: false,
        status: 403,
        code: 'ADMIN_REQUIRED_FOR_STAFF_ROLE',
        error: 'Only Administrators can replace an existing Staff Primary Role.',
      };
    }
    if (!params.actorIsRootEmail && existingRank > actorMaxRank) {
      return {
        ok: false,
        status: 403,
        code: 'INSUFFICIENT_ROLE_RANK',
        error: `Cannot override higher-ranking role "${params.existingRoleId}".`,
      };
    }
  }

  if (!params.actorIsRootEmail && requestedRank > actorMaxRank) {
    return {
      ok: false,
      status: 403,
      code: 'INSUFFICIENT_ROLE_RANK',
      error: `Cannot assign role "${params.requestedRole.name}" because it exceeds your authority.`,
    };
  }

  return {ok: true};
}

export async function assignPrimaryRole(
  db: MapleDatabase,
  actor: {
    userId: string;
    handle: string;
    panelRole: MapleUserRole;
    isRootEmail?: boolean;
  },
  input: {
    minecraftUuid: string;
    roleId: string;
    reason?: string | null;
  },
): Promise<
  | {ok: true; presentation: PlayerIdentityPresentationDto}
  | {ok: false; status: number; code: string; error: string}
> {
  const normUuid = normalizeMinecraftUuid(input.minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid Minecraft UUID.'};
  }

  const cleanRoleId = input.roleId.trim().toLowerCase();
  if (cleanRoleId === 'maple_plus' || cleanRoleId === '+maple') {
    return {
      ok: false,
      status: 400,
      code: 'MAPLE_PLUS_NOT_A_ROLE',
      error: '+Maple is a paid entitlement, not a Primary Role.',
    };
  }

  const rolesCatalog = await listIdentityRolesCatalog(db);
  const requestedRole = rolesCatalog.find((r) => r.id === cleanRoleId || r.slug === cleanRoleId);
  if (!requestedRole) {
    return {ok: false, status: 404, code: 'ROLE_NOT_FOUND', error: 'Primary role not found.'};
  }

  const reason = (input.reason ?? '').trim().slice(0, 300) || null;
  if (!reason) {
    return {
      ok: false,
      status: 400,
      code: 'REASON_REQUIRED',
      error: 'Provide an audit reason when assigning or changing a Primary Role.',
    };
  }

  const [targetLink, targetEnt, existingPrimary, actorPrimaryRoleId] = await Promise.all([
    db.queryOne<{user_id: string; current_username: string; ownership_verified: number | boolean; role: MapleUserRole}>(
      `SELECT lmi.user_id, lmi.current_username, lmi.ownership_verified, u.role
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE lmi.minecraft_uuid = $1 LIMIT 1`,
      [normUuid],
    ),
    db.queryOne<{current_username: string | null; maple_plus: number | boolean; maple_plus_expires_at: string | null}>(
      `SELECT current_username, maple_plus, maple_plus_expires_at FROM minecraft_entitlements WHERE minecraft_uuid = $1 LIMIT 1`,
      [normUuid],
    ),
    db.queryOne<{role_id: string}>(
      `SELECT role_id FROM minecraft_primary_roles WHERE minecraft_uuid = $1 LIMIT 1`,
      [normUuid],
    ),
    resolveActorPrimaryRoleId(db, actor.userId),
  ]);

  if (!targetLink && !targetEnt) {
    return {
      ok: false,
      status: 404,
      code: 'PLAYER_NOT_FOUND',
      error: 'Verified Minecraft player record not found.',
    };
  }

  const targetUserId = targetLink && toBool(targetLink.ownership_verified) ? targetLink.user_id : null;
  const authCheck = validateRoleAssignmentAuthorization({
    actorUserId: actor.userId,
    actorPanelRole: actor.panelRole,
    actorPrimaryRoleId,
    actorIsRootEmail: Boolean(actor.isRootEmail),
    targetUserId,
    requestedRole,
    existingRoleId: existingPrimary?.role_id ?? null,
  });
  if (!authCheck.ok) {
    return authCheck;
  }

  const nowIso = new Date().toISOString();
  const targetUsername = targetEnt?.current_username ?? targetLink?.current_username ?? null;
  const prevRoleId = existingPrimary?.role_id ?? null;

  await db.transaction(async (tx) => {
    if (requestedRole.id === 'player') {
      await tx.execute(`DELETE FROM minecraft_primary_roles WHERE minecraft_uuid = $1`, [normUuid]);
    } else {
      await tx.execute(
        `INSERT INTO minecraft_primary_roles (
           minecraft_uuid, user_id, role_id, assigned_by_user_id, assigned_by_handle, reason, assigned_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         ON CONFLICT (minecraft_uuid) DO UPDATE SET
           user_id = COALESCE(EXCLUDED.user_id, minecraft_primary_roles.user_id),
           role_id = EXCLUDED.role_id,
           assigned_by_user_id = EXCLUDED.assigned_by_user_id,
           assigned_by_handle = EXCLUDED.assigned_by_handle,
           reason = EXCLUDED.reason,
           updated_at = EXCLUDED.updated_at`,
        [normUuid, targetUserId, requestedRole.id, actor.userId, actor.handle, reason, nowIso],
      );
      // If this role was previously active as a secondary role, revoke the redundant secondary row cleanly
      await tx.execute(
        `UPDATE minecraft_secondary_roles
         SET status = 'revoked', revoked_at = $1, revoked_by_user_id = $2, revoked_by_handle = $3,
             revoked_reason = 'Promoted to Primary Role'
         WHERE minecraft_uuid = $4 AND role_id = $5 AND status = 'active'`,
        [nowIso, actor.userId, actor.handle, normUuid, requestedRole.id],
      );
    }

    await tx.execute(
      `INSERT INTO role_assignment_audit_logs (
         id, minecraft_uuid, target_user_id, target_username, actor_user_id, actor_handle,
         action_type, role_id, previous_role_id, reason, expires_at, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, $11)`,
      [
        `raud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        normUuid,
        targetUserId,
        targetUsername,
        actor.userId,
        actor.handle,
        requestedRole.id === 'player'
          ? 'clear_primary'
          : prevRoleId
            ? 'change_primary'
            : 'assign_primary',
        requestedRole.id,
        prevRoleId,
        reason,
        nowIso,
      ],
    );
  });

  const maplePlusActive =
    Boolean(targetEnt && toBool(targetEnt.maple_plus)) &&
    (!targetEnt?.maple_plus_expires_at || Date.parse(targetEnt.maple_plus_expires_at) > Date.now());
  const presentation = await resolvePlayerIdentityPresentation(db, normUuid, {
    linkedAdminRole: targetLink?.role ?? null,
    maplePlusActive,
  });
  return {ok: true, presentation};
}

export async function assignSecondaryRole(
  db: MapleDatabase,
  actor: {
    userId: string;
    handle: string;
    panelRole: MapleUserRole;
    isRootEmail?: boolean;
  },
  input: {
    minecraftUuid: string;
    roleId: string;
    reason?: string | null;
    expiresAtIso?: string | null;
  },
): Promise<
  | {ok: true; presentation: PlayerIdentityPresentationDto}
  | {ok: false; status: number; code: string; error: string}
> {
  const normUuid = normalizeMinecraftUuid(input.minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid Minecraft UUID.'};
  }
  const cleanRoleId = input.roleId.trim().toLowerCase();
  if (cleanRoleId === 'maple_plus' || cleanRoleId === '+maple' || cleanRoleId === 'player') {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_SECONDARY_ROLE',
      error: 'Select a valid Secondary Role (excluding Player and +Maple).',
    };
  }

  let expiresAtIso: string | null = null;
  if (input.expiresAtIso && input.expiresAtIso.trim()) {
    const parsedMs = Date.parse(input.expiresAtIso.trim());
    if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_EXPIRATION',
        error: 'Optional expiration must be a valid future ISO timestamp.',
      };
    }
    expiresAtIso = new Date(parsedMs).toISOString();
  }

  const reason = (input.reason ?? '').trim().slice(0, 300) || null;
  if (!reason) {
    return {
      ok: false,
      status: 400,
      code: 'REASON_REQUIRED',
      error: 'Provide an audit reason when assigning a Secondary Role.',
    };
  }

  const rolesCatalog = await listIdentityRolesCatalog(db);
  const requestedRole = rolesCatalog.find((r) => r.id === cleanRoleId || r.slug === cleanRoleId);
  if (!requestedRole) {
    return {ok: false, status: 404, code: 'ROLE_NOT_FOUND', error: 'Secondary role not found.'};
  }

  const [targetLink, targetEnt, existingPrimary, actorPrimaryRoleId] = await Promise.all([
    db.queryOne<{user_id: string; current_username: string; ownership_verified: number | boolean; role: MapleUserRole}>(
      `SELECT lmi.user_id, lmi.current_username, lmi.ownership_verified, u.role
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE lmi.minecraft_uuid = $1 LIMIT 1`,
      [normUuid],
    ),
    db.queryOne<{current_username: string | null; maple_plus: number | boolean; maple_plus_expires_at: string | null}>(
      `SELECT current_username, maple_plus, maple_plus_expires_at FROM minecraft_entitlements WHERE minecraft_uuid = $1 LIMIT 1`,
      [normUuid],
    ),
    db.queryOne<{role_id: string}>(
      `SELECT role_id FROM minecraft_primary_roles WHERE minecraft_uuid = $1 LIMIT 1`,
      [normUuid],
    ),
    resolveActorPrimaryRoleId(db, actor.userId),
  ]);

  if (!targetLink && !targetEnt) {
    return {ok: false, status: 404, code: 'PLAYER_NOT_FOUND', error: 'Player record not found.'};
  }

  if (existingPrimary?.role_id === requestedRole.id) {
    return {
      ok: false,
      status: 409,
      code: 'ALREADY_PRIMARY_ROLE',
      error: `${requestedRole.name} is already this player's Primary Role.`,
    };
  }

  const targetUserId = targetLink && toBool(targetLink.ownership_verified) ? targetLink.user_id : null;
  const authCheck = validateRoleAssignmentAuthorization({
    actorUserId: actor.userId,
    actorPanelRole: actor.panelRole,
    actorPrimaryRoleId,
    actorIsRootEmail: Boolean(actor.isRootEmail),
    targetUserId,
    requestedRole,
  });
  if (!authCheck.ok) {
    return authCheck;
  }

  const nowIso = new Date().toISOString();
  const targetUsername = targetEnt?.current_username ?? targetLink?.current_username ?? null;

  await db.transaction(async (tx) => {
    await expireStaleSecondaryRolesForUuid(tx, normUuid, nowIso);
    const existingActive = await tx.queryOne<{id: string}>(
      `SELECT id FROM minecraft_secondary_roles
       WHERE minecraft_uuid = $1 AND role_id = $2 AND status = 'active' LIMIT 1`,
      [normUuid, requestedRole.id],
    );
    if (existingActive) {
      await tx.execute(
        `UPDATE minecraft_secondary_roles
         SET assigned_by_user_id = $1, assigned_by_handle = $2, reason = $3, expires_at = $4, assigned_at = $5
         WHERE id = $6`,
        [actor.userId, actor.handle, reason, expiresAtIso, nowIso, existingActive.id],
      );
    } else {
      await tx.execute(
        `INSERT INTO minecraft_secondary_roles (
           id, minecraft_uuid, user_id, role_id, assigned_by_user_id, assigned_by_handle,
           reason, status, assigned_at, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9)`,
        [
          `srol_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
          normUuid,
          targetUserId,
          requestedRole.id,
          actor.userId,
          actor.handle,
          reason,
          nowIso,
          expiresAtIso,
        ],
      );
    }

    await tx.execute(
      `INSERT INTO role_assignment_audit_logs (
         id, minecraft_uuid, target_user_id, target_username, actor_user_id, actor_handle,
         action_type, role_id, previous_role_id, reason, expires_at, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 'assign_secondary', $7, NULL, $8, $9, $10)`,
      [
        `raud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        normUuid,
        targetUserId,
        targetUsername,
        actor.userId,
        actor.handle,
        requestedRole.id,
        reason,
        expiresAtIso,
        nowIso,
      ],
    );
  });

  const maplePlusActive =
    Boolean(targetEnt && toBool(targetEnt.maple_plus)) &&
    (!targetEnt?.maple_plus_expires_at || Date.parse(targetEnt.maple_plus_expires_at) > Date.now());
  const presentation = await resolvePlayerIdentityPresentation(db, normUuid, {
    linkedAdminRole: targetLink?.role ?? null,
    maplePlusActive,
  });
  return {ok: true, presentation};
}

export async function revokeSecondaryRole(
  db: MapleDatabase,
  actor: {
    userId: string;
    handle: string;
    panelRole: MapleUserRole;
    isRootEmail?: boolean;
  },
  input: {
    minecraftUuid: string;
    roleId: string;
    reason?: string | null;
  },
): Promise<
  | {ok: true; presentation: PlayerIdentityPresentationDto}
  | {ok: false; status: number; code: string; error: string}
> {
  const normUuid = normalizeMinecraftUuid(input.minecraftUuid);
  const cleanRoleId = input.roleId.trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(normUuid) || !cleanRoleId) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'Invalid Minecraft UUID or roleId.'};
  }

  const rolesCatalog = await listIdentityRolesCatalog(db);
  const requestedRole = rolesCatalog.find((r) => r.id === cleanRoleId || r.slug === cleanRoleId);
  if (!requestedRole) {
    return {ok: false, status: 404, code: 'ROLE_NOT_FOUND', error: 'Role not found.'};
  }

  const [activeRow, targetLink, targetEnt, actorPrimaryRoleId] = await Promise.all([
    db.queryOne<{id: string; user_id: string | null}>(
      `SELECT id, user_id FROM minecraft_secondary_roles
       WHERE minecraft_uuid = $1 AND role_id = $2 AND status = 'active' LIMIT 1`,
      [normUuid, requestedRole.id],
    ),
    db.queryOne<{user_id: string; current_username: string; ownership_verified: number | boolean; role: MapleUserRole}>(
      `SELECT lmi.user_id, lmi.current_username, lmi.ownership_verified, u.role
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE lmi.minecraft_uuid = $1 LIMIT 1`,
      [normUuid],
    ),
    db.queryOne<{current_username: string | null; maple_plus: number | boolean; maple_plus_expires_at: string | null}>(
      `SELECT current_username, maple_plus, maple_plus_expires_at FROM minecraft_entitlements WHERE minecraft_uuid = $1 LIMIT 1`,
      [normUuid],
    ),
    resolveActorPrimaryRoleId(db, actor.userId),
  ]);

  if (!activeRow) {
    return {ok: false, status: 404, code: 'SECONDARY_ROLE_NOT_ACTIVE', error: 'Secondary role is not active for this player.'};
  }

  const targetUserId = targetLink && toBool(targetLink.ownership_verified) ? targetLink.user_id : activeRow.user_id;
  const authCheck = validateRoleAssignmentAuthorization({
    actorUserId: actor.userId,
    actorPanelRole: actor.panelRole,
    actorPrimaryRoleId,
    actorIsRootEmail: Boolean(actor.isRootEmail),
    targetUserId,
    requestedRole,
  });
  if (!authCheck.ok) {
    return authCheck;
  }

  const nowIso = new Date().toISOString();
  const reason = (input.reason ?? '').trim().slice(0, 300) || 'Revoked by staff';
  const targetUsername = targetEnt?.current_username ?? targetLink?.current_username ?? null;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE minecraft_secondary_roles
       SET status = 'revoked', revoked_at = $1, revoked_by_user_id = $2, revoked_by_handle = $3, revoked_reason = $4
       WHERE id = $5`,
      [nowIso, actor.userId, actor.handle, reason, activeRow.id],
    );
    await tx.execute(
      `INSERT INTO role_assignment_audit_logs (
         id, minecraft_uuid, target_user_id, target_username, actor_user_id, actor_handle,
         action_type, role_id, previous_role_id, reason, expires_at, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 'revoke_secondary', $7, $7, $8, NULL, $9)`,
      [
        `raud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        normUuid,
        targetUserId,
        targetUsername,
        actor.userId,
        actor.handle,
        requestedRole.id,
        reason,
        nowIso,
      ],
    );
  });

  const maplePlusActive =
    Boolean(targetEnt && toBool(targetEnt.maple_plus)) &&
    (!targetEnt?.maple_plus_expires_at || Date.parse(targetEnt.maple_plus_expires_at) > Date.now());
  const presentation = await resolvePlayerIdentityPresentation(db, normUuid, {
    linkedAdminRole: targetLink?.role ?? null,
    maplePlusActive,
  });
  return {ok: true, presentation};
}

export async function listRoleAssignmentAuditLogs(
  db: MapleDatabase,
  options: {minecraftUuid?: string; search?: string; limit?: number} = {},
): Promise<RoleAuditLogDto[]> {
  const limit = Math.max(1, Math.min(200, Number(options.limit ?? 80)));
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (options.minecraftUuid && options.minecraftUuid.trim()) {
    const norm = normalizeMinecraftUuid(options.minecraftUuid);
    params.push(norm);
    clauses.push(`minecraft_uuid = $${params.length}`);
  }
  if (options.search && options.search.trim()) {
    const q = `%${options.search.trim().toLowerCase()}%`;
    params.push(q);
    clauses.push(
      `(LOWER(COALESCE(target_username, '')) LIKE $${params.length}
        OR LOWER(actor_handle) LIKE $${params.length}
        OR LOWER(role_id) LIKE $${params.length}
        OR LOWER(minecraft_uuid) LIKE $${params.length}
        OR LOWER(COALESCE(reason, '')) LIKE $${params.length})`,
    );
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(limit);

  const rows = await db.queryAll<{
    id: string;
    minecraft_uuid: string;
    target_user_id: string | null;
    target_username: string | null;
    actor_user_id: string;
    actor_handle: string;
    action_type: RoleAuditLogDto['actionType'];
    role_id: string;
    previous_role_id: string | null;
    reason: string | null;
    expires_at: string | null;
    created_at: string;
  }>(
    `SELECT * FROM role_assignment_audit_logs
     ${whereSql}
     ORDER BY created_at DESC
     LIMIT $${params.length}`,
    params,
  );

  return rows.map((r) => ({
    id: r.id,
    minecraftUuid: r.minecraft_uuid,
    targetUserId: r.target_user_id ?? null,
    targetUsername: r.target_username ?? null,
    actorUserId: r.actor_user_id,
    actorHandle: r.actor_handle,
    actionType: r.action_type,
    roleId: r.role_id,
    previousRoleId: r.previous_role_id ?? null,
    reason: r.reason ?? null,
    expiresAtIso: r.expires_at ?? null,
    createdAtIso: r.created_at,
  }));
}
