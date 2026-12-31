import crypto from 'node:crypto';
import type {MapleDatabase, SqlParam} from '../db/client.ts';
import {
  ensureMinecraftEntitlementRow,
  equipCosmeticForMinecraftUuid,
  isMaplePlusActive,
  logIdentityOwnershipAudit,
  normalizeMaplePlusPlanId,
  type MaplePlusPlanId,
  type MapleUserRole,
} from './accountRepo.ts';
import {normalizeMinecraftUuid, verifyMinecraftAccessTokenWithMojang} from './minecraftOAuth.ts';
import {listPunishmentsByMinecraftUuid, type PunishmentRecordDto} from './punishmentsRepo.ts';
import {resolveBadgesForMinecraftUuid, type PlayerBadgeDto} from './badgesRepo.ts';
import {
  resolveIdentityPresentationsBatch,
  resolvePlayerIdentityPresentation,
  type IdentityRoleDto,
  type MapleIconPresentationDto,
  type PlayerSecondaryRoleDto,
} from './rolesRepo.ts';
import {
  resolveCatalogCosmeticAssetMap,
  resolveOwnedCosmeticTextureUrl,
} from './cosmeticAssets.ts';
import type {StaffPaymentRecord} from './staffRepo.ts';
import {recordLauncherStreakOpen} from './dashboardOverviewRepo.ts';
import {generateRandomToken, sha256Hex} from '../utils/crypto.ts';

export const LAUNCHER_ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const MOD_ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const LAUNCHER_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const PKCE_CODE_TTL_MS = 5 * 60 * 1000;

export type ClientTokenScope = 'launcher' | 'mod';
export const LAUNCHER_SCOPES = ['launcher:read', 'launcher:write', 'mod:read'] as const;
export const MOD_SCOPES = ['mod:read'] as const;

export interface LauncherAuthContext {
  sessionId: string;
  familyId: string;
  minecraftUuid: string;
  minecraftUsername: string;
  linkedUserId: string | null;
  linkedAccountCompleted: boolean;
  tokenScope: ClientTokenScope;
  scopes: string[];
}

export interface LauncherSyncedSettings {
  reduceMotion: boolean | null;
  performancePackChoice: string | null;
  updatedAt: string | null;
}

export interface LauncherCosmeticItem {
  id: string;
  cosmeticId: string;
  kind: string;
  name: string;
  cosmeticName: string;
  equipped: boolean;
  textureUrl: string | null;
  previewUrl?: string | null;
  thumbnailUrl?: string | null;
  modelFormat?: 'bbmodel';
  assetVersion?: string;
  modelUrl?: string;
  modelSha256?: string;
  textureSha256?: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationSpriteSha256?: string | null;
  animationMetadata?: {
    frameWidth: number;
    frameHeight: number;
    frameCount: number;
    frameTimeMs: number;
    frameDelaysMs?: number[];
    loop?: boolean;
  } | null;
  storageBackend?: 'database' | 'hybrid' | 'r2';
  grantedAtIso: string;
}

export interface LauncherSnapshotDto {
  signedIn: true;
  websiteUrl: string;
  minecraftUuid: string;
  minecraftUsername: string;
  username: string;
  skinUrl: string;
  skinVariant: 'classic' | 'slim';
  minecraftVerified: true;
  verifiedBadge: true;
  accountId: string | null;
  rank: string;
  role: string;
  adminPanelRole: MapleUserRole | null;
  discord: {
    linked: boolean;
    discordId: string | null;
    username: string | null;
    linkedAt: string | null;
  };
  entitlement: {
    maplePlus: boolean;
    tier: 'maple_plus' | 'free';
    planId: MaplePlusPlanId | null;
    expiresAt: string | null;
    badge: 'maple_plus' | 'none';
  };
  maplePlus: boolean;
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  maplePlusExpiresAtIso: string | null;
  betaAccess: boolean;
  shardsBalance: number;
  pendingShardsBalance: number;
  cosmetics: LauncherCosmeticItem[];
  primaryRole: IdentityRoleDto;
  secondaryRoles: PlayerSecondaryRoleDto[];
  mapleIcon: MapleIconPresentationDto;
  equippedBadgeId: string | null;
  equippedBadge: PlayerBadgeDto | null;
  badges: PlayerBadgeDto[];
  syncedSettings: LauncherSyncedSettings | null;
  optionalMapleAccount: {
    linked: boolean;
    userId: string | null;
    handle: string | null;
    mapleAccountCompleted: boolean;
    discordLinked: boolean;
    discordUsername: string | null;
    pendingLegacyClaimsCount: number;
  };
  syncedAt: string;
  message: string | null;
}

export interface LauncherTransactionDto {
  id: string;
  amount: number;
  reason: string;
  createdAt: string;
  entryType: string;
  balanceAfter: number;
  referenceId: string;
}

export interface ModVerifiedPlayerInfo {
  minecraftUuid: string;
  username: string | null;
  mapleVerified: boolean;
  rank: string;
  role: string;
  primaryRole: IdentityRoleDto;
  secondaryRoles: PlayerSecondaryRoleDto[];
  mapleIcon: MapleIconPresentationDto;
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  equippedBadgeId: string | null;
  equippedBadge: PlayerBadgeDto | null;
  badges: PlayerBadgeDto[];
  equippedCosmetics: {
    id: string;
    kind: string;
    name: string;
    textureUrl: string | null;
    previewUrl?: string | null;
    thumbnailUrl?: string | null;
    modelFormat?: 'bbmodel';
    assetVersion?: string;
    modelUrl?: string;
    modelSha256?: string;
    textureSha256?: string | null;
    isAnimated?: boolean;
    animationSpriteUrl?: string | null;
    animationSpriteSha256?: string | null;
    animationMetadata?: {
      frameWidth: number;
      frameHeight: number;
      frameCount: number;
      frameTimeMs: number;
      frameDelaysMs?: number[];
      loop?: boolean;
    } | null;
    storageBackend?: 'database' | 'hybrid' | 'r2';
  }[];
}

export interface ClientSessionInfoDto {
  id: string;
  familyId: string;
  tokenScope: ClientTokenScope;
  deviceLabel: string;
  createdAtIso: string;
  lastSeenAtIso: string;
  accessExpiresAtIso: string;
  refreshExpiresAtIso: string;
  current: boolean;
}

interface LauncherSessionRow extends Record<string, unknown> {
  id: string;
  family_id: string;
  minecraft_uuid: string;
  minecraft_username: string;
  user_id: string | null;
  access_token_hash: string;
  refresh_token_hash: string;
  access_expires_at: string;
  refresh_expires_at: string;
  rotated_from_id: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  device_label: string | null;
  ip_address: string | null;
  token_scope?: string | null;
  parent_session_id?: string | null;
  created_at: string;
  last_seen_at: string;
}

interface EntitlementRow extends Record<string, unknown> {
  minecraft_uuid: string;
  current_username: string | null;
  skin_url: string | null;
  skin_variant: string | null;
  beta_access: number | boolean;
  maple_plus: number | boolean;
  maple_plus_plan_id: string | null;
  maple_plus_expires_at: string | null;
  shards_balance: number;
  pending_shards_balance: number;
  synced_settings_json: string | null;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function createLauncherAccessToken(): string {
  return `mpl_la_${generateRandomToken(32)}`;
}

function createModAccessToken(): string {
  return `mpl_md_${generateRandomToken(32)}`;
}

function createLauncherRefreshToken(): string {
  return `mpl_lr_${generateRandomToken(36)}`;
}

function parseSyncedSettings(raw: string | null | undefined): LauncherSyncedSettings | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return {
      reduceMotion: typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : null,
      performancePackChoice:
        typeof parsed.performancePackChoice === 'string'
          ? parsed.performancePackChoice.slice(0, 64)
          : null,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return null;
  }
}

async function resolveLinkedActiveMapleUserForUuid(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<
  | {
      ok: true;
      userId: string | null;
      mapleAccountCompleted: boolean;
      handle: string | null;
      role: MapleUserRole | null;
    }
  | {ok: false; status: number; error: string}
> {
  const rawRow = await db.queryOne<{
    user_id: string;
    handle: string;
    role: MapleUserRole;
    account_status: string;
    maple_account_completed: number | boolean;
    ownership_verified: number | boolean;
  }>(
    `SELECT lmi.user_id, u.handle, u.role, u.account_status, u.maple_account_completed, lmi.ownership_verified
     FROM linked_minecraft_identities lmi
     JOIN maple_users u ON u.id = lmi.user_id
     WHERE lmi.minecraft_uuid = $1
     LIMIT 1`,
    [minecraftUuid],
  );
  const row = rawRow && toBool(rawRow.ownership_verified) ? rawRow : null;

  if (!row) {
    return {
      ok: true,
      userId: null,
      mapleAccountCompleted: false,
      handle: null,
      role: null,
    };
  }

  if (row.account_status === 'banned' || row.account_status === 'suspended') {
    return {
      ok: false,
      status: 403,
      error: `Linked Maple account is ${row.account_status} and cannot sign into the launcher.`,
    };
  }

  return {
    ok: true,
    userId: row.user_id,
    mapleAccountCompleted: toBool(row.maple_account_completed),
    handle: row.handle,
    role: row.role,
  };
}

export async function getLauncherSnapshot(
  db: MapleDatabase,
  minecraftUuid: string,
  websiteUrl: string,
  message: string | null = null,
  assetBaseUrl: string = websiteUrl,
): Promise<LauncherSnapshotDto | null> {
  const normalizedUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normalizedUuid)) {
    return null;
  }

  const ent = await db.queryOne<EntitlementRow>(
    `SELECT minecraft_uuid, current_username, skin_url, skin_variant,
            beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at,
            shards_balance, pending_shards_balance, synced_settings_json
     FROM minecraft_entitlements
     WHERE minecraft_uuid = $1`,
    [normalizedUuid],
  );
  if (!ent) {
    return null;
  }

  const [cosmeticRows, linkedRowRaw, cosmeticAssetMap] = await Promise.all([
    db.queryAll<{
      cosmetic_id: string;
      cosmetic_name: string;
      kind: string | null;
      equipped: number | boolean;
      texture_url: string | null;
      granted_at: string;
    }>(
      `SELECT cosmetic_id, cosmetic_name, kind, equipped, texture_url, granted_at
       FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1 AND status = 'active'
         AND (expires_at IS NULL OR expires_at > $2)
       ORDER BY granted_at DESC`,
      [normalizedUuid, new Date().toISOString()],
    ),
    db.queryOne<{
      user_id: string;
      current_username: string;
      skin_url: string | null;
      skin_variant: string | null;
      ownership_verified: number | boolean;
      handle: string;
      role: MapleUserRole;
      maple_account_completed: number | boolean;
      discord_user_id: string | null;
      discord_username: string | null;
      discord_linked_at: string | null;
    }>(
      `SELECT lmi.user_id, lmi.current_username, lmi.skin_url, lmi.skin_variant,
              lmi.ownership_verified, u.handle, u.role, u.maple_account_completed,
              d.discord_user_id, d.username AS discord_username, d.linked_at AS discord_linked_at
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       LEFT JOIN linked_discord_identities d ON d.user_id = lmi.user_id
       WHERE lmi.minecraft_uuid = $1
       LIMIT 1`,
      [normalizedUuid],
    ),
    resolveCatalogCosmeticAssetMap(db, assetBaseUrl),
  ]);
  const linkedRow =
    linkedRowRaw && toBool(linkedRowRaw.ownership_verified) ? linkedRowRaw : null;

  let pendingLegacyClaimsCount = 0;
  if (linkedRow?.user_id) {
    const claimsRow = await db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt
       FROM legacy_pending_entitlement_claims
       WHERE source_user_id = $1 AND status = 'pending_claim'`,
      [linkedRow.user_id],
    );
    pendingLegacyClaimsCount = Number(claimsRow?.cnt ?? 0);
  }

  const maplePlusActive = isMaplePlusActive(ent.maple_plus_expires_at, ent.maple_plus);
  const maplePlusPlanId = maplePlusActive ? normalizeMaplePlusPlanId(ent.maple_plus_plan_id) : null;
  const maplePlusExpiresAtIso = maplePlusActive ? ent.maple_plus_expires_at ?? null : null;
  const [badges, identityPresentation] = await Promise.all([
    resolveBadgesForMinecraftUuid(db, normalizedUuid, {
      linkedRole: linkedRow?.role ?? null,
      maplePlusActive,
      assetBaseUrl,
    }),
    resolvePlayerIdentityPresentation(db, normalizedUuid, {
      linkedAdminRole: linkedRow?.role ?? null,
      maplePlusActive,
    }),
  ]);
  const equippedBadge = badges.find((b) => b.equipped) ?? null;
  const username = ent.current_username || linkedRow?.current_username || normalizedUuid;
  const skinUrl =
    ent.skin_url ||
    linkedRow?.skin_url ||
    `https://mc-heads.net/avatar/${encodeURIComponent(normalizedUuid)}/96`;
  const skinVariant: 'classic' | 'slim' =
    (ent.skin_variant ?? linkedRow?.skin_variant) === 'slim' ? 'slim' : 'classic';

  return {
    signedIn: true,
    websiteUrl,
    minecraftUuid: normalizedUuid,
    minecraftUsername: username,
    username,
    skinUrl,
    skinVariant,
    minecraftVerified: true,
    verifiedBadge: true,
    accountId: linkedRow?.user_id ?? null,
    rank: identityPresentation.primaryRole.id,
    role: identityPresentation.primaryRole.id,
    adminPanelRole: linkedRow?.role ?? null,
    discord: {
      linked: Boolean(linkedRow?.discord_user_id),
      discordId: linkedRow?.discord_user_id ?? null,
      username: linkedRow?.discord_username ?? null,
      linkedAt: linkedRow?.discord_linked_at ?? null,
    },
    entitlement: {
      maplePlus: maplePlusActive,
      tier: maplePlusActive ? 'maple_plus' : 'free',
      planId: maplePlusPlanId,
      expiresAt: maplePlusExpiresAtIso,
      badge: maplePlusActive ? 'maple_plus' : 'none',
    },
    maplePlus: maplePlusActive,
    maplePlusActive,
    maplePlusPlanId,
    maplePlusExpiresAtIso,
    betaAccess: toBool(ent.beta_access),
    shardsBalance: Number(ent.shards_balance ?? 0),
    pendingShardsBalance: Number(ent.pending_shards_balance ?? 0),
    cosmetics: cosmeticRows.map((c) => {
      const assetMeta = cosmeticAssetMap.get(c.cosmetic_id);
      return {
        id: c.cosmetic_id,
        cosmeticId: c.cosmetic_id,
        kind: c.kind || 'cosmetic',
        name: c.cosmetic_name,
        cosmeticName: c.cosmetic_name,
        equipped: toBool(c.equipped),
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
        grantedAtIso: c.granted_at,
      };
    }),
    primaryRole: identityPresentation.primaryRole,
    secondaryRoles: identityPresentation.secondaryRoles,
    mapleIcon: identityPresentation.mapleIcon,
    equippedBadgeId: equippedBadge?.id ?? null,
    equippedBadge,
    badges,
    syncedSettings: parseSyncedSettings(ent.synced_settings_json),
    optionalMapleAccount: {
      linked: Boolean(linkedRow?.user_id),
      userId: linkedRow?.user_id ?? null,
      handle: linkedRow?.handle ?? null,
      mapleAccountCompleted: Boolean(linkedRow && toBool(linkedRow.maple_account_completed)),
      discordLinked: Boolean(linkedRow?.discord_user_id),
      discordUsername: linkedRow?.discord_username ?? null,
      pendingLegacyClaimsCount,
    },
    syncedAt: new Date().toISOString(),
    message,
  };
}

export async function exchangeMinecraftSession(
  db: MapleDatabase,
  params: {
    minecraftAccessToken: string;
    deviceLabel?: string;
    ipAddress?: string | null;
    websiteUrl: string;
    assetBaseUrl?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<
  | {
      ok: true;
      accessToken: string;
      refreshToken: string;
      accessExpiresAtIso: string;
      refreshExpiresAtIso: string;
      tokenType: 'Bearer';
      snapshot: LauncherSnapshotDto;
    }
  | {ok: false; status: number; error: string}
> {
  const verification = await verifyMinecraftAccessTokenWithMojang(
    params.minecraftAccessToken,
    params.fetchImpl,
  );
  if (!verification.ok) {
    const reason = verification.reason;
    const status = reason.toLowerCase().includes('does not own minecraft')
      ? 403
      : reason.toLowerCase().includes('invalid or expired')
        ? 401
        : 400;
    return {ok: false, status, error: reason};
  }

  const profile = verification.profile;
  const linkedCheck = await resolveLinkedActiveMapleUserForUuid(db, profile.minecraftUuid);
  if (!linkedCheck.ok) {
    return linkedCheck;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const accessExpiresAtIso = new Date(nowMs + LAUNCHER_ACCESS_TOKEN_TTL_MS).toISOString();
  const refreshExpiresAtIso = new Date(nowMs + LAUNCHER_REFRESH_TOKEN_TTL_MS).toISOString();

  const accessToken = createLauncherAccessToken();
  const refreshToken = createLauncherRefreshToken();
  const sessionId = `lch_${crypto.randomUUID().replace(/-/g, '')}`;
  const familyId = `lfam_${crypto.randomUUID().replace(/-/g, '')}`;
  const cleanDevice = params.deviceLabel?.trim().slice(0, 80) || 'Maple Launcher';

  await db.transaction(async (tx) => {
    await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: profile.minecraftUuid,
      username: profile.username,
      skinUrl: profile.skinUrl,
      skinVariant: profile.skinVariant,
    });

    if (linkedCheck.userId) {
      await tx.execute(
        `UPDATE linked_minecraft_identities
         SET current_username = $1, skin_url = $2, skin_variant = $3, updated_at = $4
         WHERE user_id = $5 AND minecraft_uuid = $6`,
        [
          profile.username,
          profile.skinUrl,
          profile.skinVariant,
          nowIso,
          linkedCheck.userId,
          profile.minecraftUuid,
        ],
      );
    }

    await tx.execute(
      `INSERT INTO launcher_sessions (
        id, family_id, minecraft_uuid, minecraft_username, user_id,
        access_token_hash, refresh_token_hash,
        access_expires_at, refresh_expires_at, rotated_from_id,
        revoked_at, revoke_reason, device_label, ip_address,
        created_at, last_seen_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7,
        $8, $9, NULL,
        NULL, NULL, $10, $11,
        $12, $12
      )`,
      [
        sessionId,
        familyId,
        profile.minecraftUuid,
        profile.username,
        linkedCheck.userId,
        sha256Hex(accessToken),
        sha256Hex(refreshToken),
        accessExpiresAtIso,
        refreshExpiresAtIso,
        cleanDevice,
        params.ipAddress ?? null,
        nowIso,
      ],
    );

    await logIdentityOwnershipAudit(tx, {
      eventType: 'launcher_session_exchanged',
      userId: linkedCheck.userId,
      minecraftUuid: profile.minecraftUuid,
      username: profile.username,
      details: {
        sessionId,
        familyId,
        deviceLabel: cleanDevice,
      },
    });
  });

  await recordLauncherStreakOpen(db, {
    minecraftUuid: profile.minecraftUuid,
    userId: linkedCheck.userId,
    now: new Date(nowMs),
  }).catch(() => null);

  const snapshot = await getLauncherSnapshot(
    db,
    profile.minecraftUuid,
    params.websiteUrl,
    null,
    params.assetBaseUrl ?? params.websiteUrl,
  );
  if (!snapshot) {
    return {ok: false, status: 500, error: 'Failed to load launcher entitlement snapshot.'};
  }

  return {
    ok: true,
    accessToken,
    refreshToken,
    accessExpiresAtIso,
    refreshExpiresAtIso,
    tokenType: 'Bearer',
    snapshot,
  };
}

export async function refreshLauncherSession(
  db: MapleDatabase,
  params: {
    refreshToken: string;
    ipAddress?: string | null;
    websiteUrl: string;
    assetBaseUrl?: string;
  },
): Promise<
  | {
      ok: true;
      accessToken: string;
      refreshToken: string;
      accessExpiresAtIso: string;
      refreshExpiresAtIso: string;
      tokenType: 'Bearer';
      snapshot: LauncherSnapshotDto;
    }
  | {ok: false; status: number; error: string; code?: string}
> {
  const token = params.refreshToken.trim();
  if (!token.startsWith('mpl_lr_')) {
    return {ok: false, status: 401, error: 'Invalid launcher refresh token.'};
  }

  const refreshHash = sha256Hex(token);
  const existing = await db.queryOne<LauncherSessionRow>(
    `SELECT * FROM launcher_sessions WHERE refresh_token_hash = $1 LIMIT 1`,
    [refreshHash],
  );
  if (!existing) {
    return {ok: false, status: 401, error: 'Launcher refresh token not recognized.'};
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (existing.revoked_at) {
    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE launcher_sessions
         SET revoked_at = COALESCE(revoked_at, $1),
             revoke_reason = CASE
               WHEN revoked_at IS NULL THEN 'refresh_token_reuse_detected'
               ELSE revoke_reason
             END
         WHERE family_id = $2`,
        [nowIso, existing.family_id],
      );
      await logIdentityOwnershipAudit(tx, {
        eventType: 'launcher_refresh_reuse_detected',
        userId: existing.user_id,
        minecraftUuid: existing.minecraft_uuid,
        username: existing.minecraft_username,
        details: {
          familyId: existing.family_id,
          reusedSessionId: existing.id,
        },
      });
    });
    return {
      ok: false,
      status: 401,
      code: 'REFRESH_TOKEN_REUSE_DETECTED',
      error: 'Launcher refresh token reuse detected. Session family has been revoked.',
    };
  }

  if (Date.parse(existing.refresh_expires_at) <= nowMs) {
    await db.execute(
      `UPDATE launcher_sessions
       SET revoked_at = $1, revoke_reason = 'expired'
       WHERE id = $2 AND revoked_at IS NULL`,
      [nowIso, existing.id],
    );
    return {ok: false, status: 401, error: 'Launcher refresh token has expired.'};
  }

  const linkedCheck = await resolveLinkedActiveMapleUserForUuid(db, existing.minecraft_uuid);
  if (!linkedCheck.ok) {
    await db.execute(
      `UPDATE launcher_sessions
       SET revoked_at = COALESCE(revoked_at, $1),
           revoke_reason = COALESCE(revoke_reason, 'linked_user_restricted')
       WHERE family_id = $2`,
      [nowIso, existing.family_id],
    );
    return linkedCheck;
  }

  const nextAccessToken = createLauncherAccessToken();
  const nextRefreshToken = createLauncherRefreshToken();
  const nextSessionId = `lch_${crypto.randomUUID().replace(/-/g, '')}`;
  const accessExpiresAtIso = new Date(nowMs + LAUNCHER_ACCESS_TOKEN_TTL_MS).toISOString();
  const refreshExpiresAtIso = new Date(nowMs + LAUNCHER_REFRESH_TOKEN_TTL_MS).toISOString();

  let reuseRaceDetected = false;
  await db.transaction(async (tx) => {
    const rotated = await tx.execute(
      `UPDATE launcher_sessions
       SET revoked_at = $1, revoke_reason = 'rotated'
       WHERE id = $2 AND revoked_at IS NULL`,
      [nowIso, existing.id],
    );
    if (rotated.rowCount === 0) {
      reuseRaceDetected = true;
      await tx.execute(
        `UPDATE launcher_sessions
         SET revoked_at = COALESCE(revoked_at, $1),
             revoke_reason = CASE
               WHEN revoked_at IS NULL THEN 'refresh_token_reuse_detected'
               ELSE revoke_reason
             END
         WHERE family_id = $2`,
        [nowIso, existing.family_id],
      );
      return;
    }

    await tx.execute(
      `INSERT INTO launcher_sessions (
        id, family_id, minecraft_uuid, minecraft_username, user_id,
        access_token_hash, refresh_token_hash,
        access_expires_at, refresh_expires_at, rotated_from_id,
        revoked_at, revoke_reason, device_label, ip_address,
        created_at, last_seen_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7,
        $8, $9, $10,
        NULL, NULL, $11, $12,
        $13, $13
      )`,
      [
        nextSessionId,
        existing.family_id,
        existing.minecraft_uuid,
        existing.minecraft_username,
        linkedCheck.userId,
        sha256Hex(nextAccessToken),
        sha256Hex(nextRefreshToken),
        accessExpiresAtIso,
        refreshExpiresAtIso,
        existing.id,
        existing.device_label ?? 'Maple Launcher',
        params.ipAddress ?? existing.ip_address ?? null,
        nowIso,
      ],
    );
  });

  if (reuseRaceDetected) {
    return {
      ok: false,
      status: 401,
      code: 'REFRESH_TOKEN_REUSE_DETECTED',
      error: 'Launcher refresh token reuse detected. Session family has been revoked.',
    };
  }

  await recordLauncherStreakOpen(db, {
    minecraftUuid: existing.minecraft_uuid,
    userId: linkedCheck.userId,
    now: new Date(nowMs),
  }).catch(() => null);

  const snapshot = await getLauncherSnapshot(
    db,
    existing.minecraft_uuid,
    params.websiteUrl,
    null,
    params.assetBaseUrl ?? params.websiteUrl,
  );
  if (!snapshot) {
    return {ok: false, status: 500, error: 'Failed to load launcher entitlement snapshot.'};
  }

  return {
    ok: true,
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken,
    accessExpiresAtIso,
    refreshExpiresAtIso,
    tokenType: 'Bearer',
    snapshot,
  };
}

export async function revokeLauncherSession(
  db: MapleDatabase,
  params: {
    accessToken?: string | null;
    refreshToken?: string | null;
    revokeAllForUuid?: boolean;
  },
): Promise<{revokedCount: number}> {
  const nowIso = new Date().toISOString();
  let revokedCount = 0;

  if (params.accessToken) {
    const trimmedAccess = params.accessToken.trim();
    if (trimmedAccess.startsWith('mpl_la_') || trimmedAccess.startsWith('mpl_md_')) {
      const accessHash = sha256Hex(trimmedAccess);
      const row = await db.queryOne<{id: string; family_id: string; minecraft_uuid: string; token_scope?: string | null}>(
        `SELECT id, family_id, minecraft_uuid, token_scope FROM launcher_sessions WHERE access_token_hash = $1 LIMIT 1`,
        [accessHash],
      );
      if (row) {
        // The game's token is read-only and may be seen by other mods, so it can end only itself.
        const isModToken = row.token_scope === 'mod' || trimmedAccess.startsWith('mpl_md_');
        if (params.revokeAllForUuid && !isModToken) {
          const res = await db.execute(
            `UPDATE launcher_sessions
             SET revoked_at = $1, revoke_reason = 'user_revoked_all'
             WHERE minecraft_uuid = $2 AND revoked_at IS NULL`,
            [nowIso, row.minecraft_uuid],
          );
          revokedCount += res.rowCount;
        } else if (isModToken) {
          const res = await db.execute(
            `UPDATE launcher_sessions
             SET revoked_at = $1, revoke_reason = 'user_revoked'
             WHERE id = $2 AND revoked_at IS NULL`,
            [nowIso, row.id],
          );
          revokedCount += res.rowCount;
        } else {
          const res = await db.execute(
            `UPDATE launcher_sessions
             SET revoked_at = $1, revoke_reason = 'user_revoked'
             WHERE (family_id = $2 OR parent_session_id = $3) AND revoked_at IS NULL`,
            [nowIso, row.family_id, row.id],
          );
          revokedCount += res.rowCount;
        }
      }
    }
  }

  if (params.refreshToken && params.refreshToken.trim().startsWith('mpl_lr_')) {
    const refreshHash = sha256Hex(params.refreshToken.trim());
    const row = await db.queryOne<{id: string; family_id: string; minecraft_uuid: string}>(
      `SELECT id, family_id, minecraft_uuid FROM launcher_sessions WHERE refresh_token_hash = $1 LIMIT 1`,
      [refreshHash],
    );
    if (row) {
      if (params.revokeAllForUuid) {
        const res = await db.execute(
          `UPDATE launcher_sessions
           SET revoked_at = $1, revoke_reason = 'user_revoked_all'
           WHERE minecraft_uuid = $2 AND revoked_at IS NULL`,
          [nowIso, row.minecraft_uuid],
        );
        revokedCount += res.rowCount;
      } else {
        const res = await db.execute(
          `UPDATE launcher_sessions
           SET revoked_at = $1, revoke_reason = 'user_revoked'
           WHERE family_id = $2 AND revoked_at IS NULL`,
          [nowIso, row.family_id],
        );
        revokedCount += res.rowCount;
      }
    }
  }

  return {revokedCount};
}

export async function mintModTokenFromLauncherSession(
  db: MapleDatabase,
  params: {
    launcherAuth: LauncherAuthContext;
    deviceLabel?: string;
    ipAddress?: string | null;
  },
): Promise<
  | {
      ok: true;
      accessToken: string;
      tokenType: 'Bearer';
      scope: 'mod';
      scopes: string[];
      accessExpiresAtIso: string;
      minecraftUuid: string;
      minecraftUsername: string;
    }
  | {ok: false; status: number; code: string; error: string}
> {
  if (params.launcherAuth.tokenScope !== 'launcher') {
    return {
      ok: false,
      status: 403,
      code: 'INSUFFICIENT_SCOPE',
      error: 'Only a Launcher session token can mint a scoped Mod token.',
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + MOD_ACCESS_TOKEN_TTL_MS).toISOString();
  const modToken = createModAccessToken();
  const modSessionId = `lmd_${crypto.randomUUID().replace(/-/g, '')}`;
  const cleanDevice = params.deviceLabel?.trim().slice(0, 80) || 'Maple Fabric Mod';

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO launcher_sessions (
        id, family_id, minecraft_uuid, minecraft_username, user_id,
        access_token_hash, refresh_token_hash,
        access_expires_at, refresh_expires_at, rotated_from_id,
        revoked_at, revoke_reason, device_label, ip_address,
        token_scope, parent_session_id, created_at, last_seen_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7,
        $8, $8, NULL,
        NULL, NULL, $9, $10,
        'mod', $11, $12, $12
      )`,
      [
        modSessionId,
        params.launcherAuth.familyId,
        params.launcherAuth.minecraftUuid,
        params.launcherAuth.minecraftUsername,
        params.launcherAuth.linkedUserId,
        sha256Hex(modToken),
        sha256Hex(`mod_no_refresh_${modSessionId}`),
        expiresIso,
        cleanDevice,
        params.ipAddress ?? null,
        params.launcherAuth.sessionId,
        nowIso,
      ],
    );

    await logIdentityOwnershipAudit(tx, {
      eventType: 'mod_token_minted',
      userId: params.launcherAuth.linkedUserId,
      minecraftUuid: params.launcherAuth.minecraftUuid,
      username: params.launcherAuth.minecraftUsername,
      details: {
        modSessionId,
        parentSessionId: params.launcherAuth.sessionId,
        scope: 'mod',
      },
    });
  });

  return {
    ok: true,
    accessToken: modToken,
    tokenType: 'Bearer',
    scope: 'mod',
    scopes: [...MOD_SCOPES],
    accessExpiresAtIso: expiresIso,
    minecraftUuid: params.launcherAuth.minecraftUuid,
    minecraftUsername: params.launcherAuth.minecraftUsername,
  };
}

export async function listLauncherSessions(
  db: MapleDatabase,
  minecraftUuid: string,
  currentSessionId?: string,
): Promise<ClientSessionInfoDto[]> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const nowIso = new Date().toISOString();
  const rows = await db.queryAll<LauncherSessionRow>(
    `SELECT id, family_id, token_scope, device_label, created_at, last_seen_at,
            access_expires_at, refresh_expires_at
     FROM launcher_sessions
     WHERE minecraft_uuid = $1 AND revoked_at IS NULL AND refresh_expires_at > $2
     ORDER BY last_seen_at DESC`,
    [normUuid, nowIso],
  );

  return rows.map((r) => ({
    id: r.id,
    familyId: r.family_id,
    tokenScope: r.token_scope === 'mod' ? 'mod' : 'launcher',
    deviceLabel: r.device_label || 'Maple Launcher',
    createdAtIso: r.created_at,
    lastSeenAtIso: r.last_seen_at,
    accessExpiresAtIso: r.access_expires_at,
    refreshExpiresAtIso: r.refresh_expires_at,
    current: Boolean(currentSessionId && r.id === currentSessionId),
  }));
}

export async function revokeLauncherSessionById(
  db: MapleDatabase,
  minecraftUuid: string,
  sessionId: string,
): Promise<{ok: true; revokedCount: number} | {ok: false; status: number; code: string; error: string}> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const target = await db.queryOne<{id: string; family_id: string; token_scope?: string | null}>(
    `SELECT id, family_id, token_scope FROM launcher_sessions WHERE id = $1 AND minecraft_uuid = $2 LIMIT 1`,
    [sessionId.trim(), normUuid],
  );
  if (!target) {
    return {ok: false, status: 404, code: 'SESSION_NOT_FOUND', error: 'Client session not found.'};
  }
  const nowIso = new Date().toISOString();
  const res =
    target.token_scope === 'mod'
      ? await db.execute(
          `UPDATE launcher_sessions SET revoked_at = $1, revoke_reason = 'user_revoked_session' WHERE id = $2 AND revoked_at IS NULL`,
          [nowIso, target.id],
        )
      : await db.execute(
          `UPDATE launcher_sessions SET revoked_at = $1, revoke_reason = 'user_revoked_session' WHERE (family_id = $2 OR parent_session_id = $3) AND revoked_at IS NULL`,
          [nowIso, target.family_id, target.id],
        );
  return {ok: true, revokedCount: res.rowCount};
}

export function isSafeLauncherRedirectUri(rawUri: string): boolean {
  try {
    const trimmed = rawUri.trim();
    if (!trimmed || /[\r\n\0]/.test(trimmed)) return false;
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return false;
    }
    if (
      parsed.protocol === 'maple:' ||
      parsed.protocol === 'mapleclient:' ||
      parsed.protocol === 'maplelauncher:'
    ) {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function createPkceAuthorizationCode(
  db: MapleDatabase,
  params: {
    userId: string;
    codeChallenge: string;
    codeChallengeMethod: string;
    redirectUri: string;
    deviceLabel?: string;
  },
): Promise<
  | {
      ok: true;
      code: string;
      expiresAtIso: string;
      redirectUri: string;
      minecraftUuid: string;
      username: string;
    }
  | {ok: false; status: number; code: string; error: string}
> {
  if (params.codeChallengeMethod !== 'S256') {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PKCE_METHOD',
      error: 'Only S256 PKCE codeChallengeMethod is supported.',
    };
  }
  const challenge = params.codeChallenge.trim();
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PKCE_CHALLENGE',
      error: 'Invalid PKCE codeChallenge format (expected base64url SHA-256 digest).',
    };
  }
  if (!isSafeLauncherRedirectUri(params.redirectUri)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_REDIRECT_URI',
      error:
        'redirectUri must use localhost/127.0.0.1 loopback or maple:// / mapleclient:// / maplelauncher:// custom scheme.',
    };
  }

  const mcRowRaw = await db.queryOne<{
    minecraft_uuid: string;
    current_username: string;
    ownership_verified: number | boolean;
    account_status: string;
  }>(
    `SELECT lmi.minecraft_uuid, lmi.current_username, lmi.ownership_verified, u.account_status
     FROM linked_minecraft_identities lmi
     JOIN maple_users u ON u.id = lmi.user_id
     WHERE lmi.user_id = $1
     LIMIT 1`,
    [params.userId],
  );
  const mcRow = mcRowRaw && toBool(mcRowRaw.ownership_verified) ? mcRowRaw : null;
  if (!mcRow) {
    return {
      ok: false,
      status: 403,
      code: 'MINECRAFT_VERIFICATION_REQUIRED',
      error: 'Link and verify your Minecraft: Java Edition account via Microsoft before authorizing the Launcher.',
    };
  }
  if (mcRow.account_status !== 'active') {
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_RESTRICTED',
      error: `Your Maple Account is ${mcRow.account_status}.`,
    };
  }

  const code = `mpl_pk_${generateRandomToken(24)}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + PKCE_CODE_TTL_MS).toISOString();
  const normUuid = normalizeMinecraftUuid(mcRow.minecraft_uuid);

  await db.execute(
    `INSERT INTO client_pkce_codes (
       code_hash, user_id, minecraft_uuid, code_challenge, code_challenge_method,
       redirect_uri, device_label, expires_at, consumed_at, created_at
     ) VALUES ($1, $2, $3, $4, 'S256', $5, $6, $7, NULL, $8)`,
    [
      sha256Hex(code),
      params.userId,
      normUuid,
      challenge,
      params.redirectUri.trim(),
      params.deviceLabel?.trim().slice(0, 80) || 'Maple Launcher',
      expiresAtIso,
      nowIso,
    ],
  );

  return {
    ok: true,
    code,
    expiresAtIso,
    redirectUri: params.redirectUri.trim(),
    minecraftUuid: normUuid,
    username: mcRow.current_username,
  };
}

export async function exchangePkceAuthorizationCode(
  db: MapleDatabase,
  params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    deviceLabel?: string;
    ipAddress?: string | null;
    websiteUrl: string;
    assetBaseUrl?: string;
  },
): Promise<
  | {
      ok: true;
      accessToken: string;
      refreshToken: string;
      accessExpiresAtIso: string;
      refreshExpiresAtIso: string;
      tokenType: 'Bearer';
      snapshot: LauncherSnapshotDto;
    }
  | {ok: false; status: number; code: string; error: string}
> {
  const rawCode = params.code.trim();
  const verifier = params.codeVerifier.trim();
  if (!rawCode.startsWith('mpl_pk_') || verifier.length < 43 || verifier.length > 128) {
    return {ok: false, status: 400, code: 'INVALID_PKCE_REQUEST', error: 'Invalid authorization code or codeVerifier.'};
  }

  const codeHash = sha256Hex(rawCode);
  const row = await db.queryOne<{
    code_hash: string;
    user_id: string | null;
    minecraft_uuid: string;
    code_challenge: string;
    redirect_uri: string;
    device_label: string | null;
    expires_at: string;
    consumed_at: string | null;
  }>(`SELECT * FROM client_pkce_codes WHERE code_hash = $1`, [codeHash]);

  if (!row) {
    return {ok: false, status: 401, code: 'INVALID_PKCE_CODE', error: 'Authorization code not recognized.'};
  }
  if (row.consumed_at) {
    return {ok: false, status: 401, code: 'PKCE_CODE_ALREADY_USED', error: 'Authorization code has already been used.'};
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return {ok: false, status: 401, code: 'PKCE_CODE_EXPIRED', error: 'Authorization code has expired.'};
  }
  if (row.redirect_uri !== params.redirectUri.trim()) {
    return {ok: false, status: 401, code: 'PKCE_REDIRECT_MISMATCH', error: 'redirectUri does not match authorization request.'};
  }

  const derivedChallenge = crypto.createHash('sha256').update(verifier, 'utf8').digest('base64url');
  const bufExpected = Buffer.from(row.code_challenge, 'utf8');
  const bufActual = Buffer.from(derivedChallenge, 'utf8');
  if (bufExpected.length !== bufActual.length || !crypto.timingSafeEqual(bufExpected, bufActual)) {
    return {ok: false, status: 401, code: 'PKCE_VERIFIER_MISMATCH', error: 'PKCE codeVerifier check failed.'};
  }

  const mcUuid = normalizeMinecraftUuid(row.minecraft_uuid);
  const linkedCheck = await resolveLinkedActiveMapleUserForUuid(db, mcUuid);
  if (!linkedCheck.ok) {
    return {ok: false, status: linkedCheck.status, code: 'ACCOUNT_RESTRICTED', error: linkedCheck.error};
  }

  const entRow = await db.queryOne<{current_username: string | null}>(
    `SELECT current_username FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
    [mcUuid],
  );
  const username = entRow?.current_username || linkedCheck.handle || mcUuid.slice(0, 12);

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const accessExpiresAtIso = new Date(nowMs + LAUNCHER_ACCESS_TOKEN_TTL_MS).toISOString();
  const refreshExpiresAtIso = new Date(nowMs + LAUNCHER_REFRESH_TOKEN_TTL_MS).toISOString();
  const accessToken = createLauncherAccessToken();
  const refreshToken = createLauncherRefreshToken();
  const sessionId = `lch_${crypto.randomUUID().replace(/-/g, '')}`;
  const familyId = `lfam_${crypto.randomUUID().replace(/-/g, '')}`;
  const cleanDevice = params.deviceLabel?.trim().slice(0, 80) || row.device_label || 'Maple Launcher';

  let raceLost = false;
  await db.transaction(async (tx) => {
    const upd = await tx.execute(
      `UPDATE client_pkce_codes SET consumed_at = $1 WHERE code_hash = $2 AND consumed_at IS NULL`,
      [nowIso, codeHash],
    );
    if (upd.rowCount !== 1) {
      raceLost = true;
      return;
    }

    await ensureMinecraftEntitlementRow(tx, {minecraftUuid: mcUuid});
    await tx.execute(
      `INSERT INTO launcher_sessions (
        id, family_id, minecraft_uuid, minecraft_username, user_id,
        access_token_hash, refresh_token_hash,
        access_expires_at, refresh_expires_at, rotated_from_id,
        revoked_at, revoke_reason, device_label, ip_address,
        token_scope, created_at, last_seen_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7,
        $8, $9, NULL,
        NULL, NULL, $10, $11,
        'launcher', $12, $12
      )`,
      [
        sessionId,
        familyId,
        mcUuid,
        username,
        linkedCheck.userId,
        sha256Hex(accessToken),
        sha256Hex(refreshToken),
        accessExpiresAtIso,
        refreshExpiresAtIso,
        cleanDevice,
        params.ipAddress ?? null,
        nowIso,
      ],
    );

    await logIdentityOwnershipAudit(tx, {
      eventType: 'launcher_pkce_exchanged',
      userId: linkedCheck.userId,
      minecraftUuid: mcUuid,
      username,
      details: {sessionId, familyId, deviceLabel: cleanDevice},
    });
  });

  if (raceLost) {
    return {ok: false, status: 401, code: 'PKCE_CODE_ALREADY_USED', error: 'Authorization code has already been used.'};
  }

  await recordLauncherStreakOpen(db, {
    minecraftUuid: mcUuid,
    userId: linkedCheck.userId,
    now: new Date(nowMs),
  }).catch(() => null);

  const snapshot = await getLauncherSnapshot(
    db,
    mcUuid,
    params.websiteUrl,
    null,
    params.assetBaseUrl ?? params.websiteUrl,
  );
  if (!snapshot) {
    return {ok: false, status: 500, code: 'INTERNAL_ERROR', error: 'Failed to load launcher entitlement snapshot.'};
  }

  return {
    ok: true,
    accessToken,
    refreshToken,
    accessExpiresAtIso,
    refreshExpiresAtIso,
    tokenType: 'Bearer',
    snapshot,
  };
}

export async function resolveLauncherAccessToken(
  db: MapleDatabase,
  authHeader: string | undefined,
): Promise<LauncherAuthContext | null> {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const rawToken = match?.[1]?.trim() ?? '';
  if (!rawToken.startsWith('mpl_la_') && !rawToken.startsWith('mpl_md_')) {
    return null;
  }

  const row = await db.queryOne<LauncherSessionRow>(
    `SELECT * FROM launcher_sessions WHERE access_token_hash = $1 LIMIT 1`,
    [sha256Hex(rawToken)],
  );
  if (!row || row.revoked_at) {
    return null;
  }
  const expiresMs = Date.parse(row.access_expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    return null;
  }

  const tokenScope: ClientTokenScope =
    row.token_scope === 'mod' || rawToken.startsWith('mpl_md_') ? 'mod' : 'launcher';
  if (tokenScope === 'mod' && row.parent_session_id) {
    const parent = await db.queryOne<{revoked_at: string | null}>(
      `SELECT revoked_at FROM launcher_sessions WHERE id = $1 LIMIT 1`,
      [row.parent_session_id],
    );
    if (parent?.revoked_at) {
      return null;
    }
  }

  const linkedCheck = await resolveLinkedActiveMapleUserForUuid(db, row.minecraft_uuid);
  if (!linkedCheck.ok) {
    return null;
  }

  const nowIso = new Date().toISOString();
  await db
    .execute(`UPDATE launcher_sessions SET last_seen_at = $1 WHERE id = $2`, [nowIso, row.id])
    .catch(() => null);

  return {
    sessionId: row.id,
    familyId: row.family_id,
    minecraftUuid: row.minecraft_uuid,
    minecraftUsername: row.minecraft_username,
    linkedUserId: linkedCheck.userId,
    linkedAccountCompleted: linkedCheck.mapleAccountCompleted,
    tokenScope,
    scopes: tokenScope === 'mod' ? [...MOD_SCOPES] : [...LAUNCHER_SCOPES],
  };
}

export async function listLauncherTransactions(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<{
  transactions: LauncherTransactionDto[];
  payments: StaffPaymentRecord[];
}> {
  const normalizedUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normalizedUuid)) {
    return {transactions: [], payments: []};
  }

  const [ledgerRows, paymentRows] = await Promise.all([
    db.queryAll<{
      id: string;
      entry_type: string;
      delta_shards: number;
      balance_after: number;
      reference_id: string;
      description: string;
      created_at: string;
    }>(
      `SELECT id, entry_type, delta_shards, balance_after, reference_id, description, created_at
       FROM minecraft_shards_ledger
       WHERE minecraft_uuid = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [normalizedUuid],
    ),
    db.queryAll<{
      id: string;
      user_id: string | null;
      initiated_by_user_id: string | null;
      minecraft_uuid: string | null;
      player_handle: string;
      player_email: string | null;
      bundle_id: string;
      bundle_name: string;
      shards_amount: number;
      amount_cents: number;
      currency: string;
      provider: string;
      provider_tx_id: string | null;
      payer_email: string | null;
      payment_method: string | null;
      status: string;
      shards_credited: number | boolean;
      verification_source: string | null;
      delivery_status: string | null;
      tebex_basket_ident: string | null;
      tebex_package_id: string | null;
      tebex_recurring_reference: string | null;
      notes: string | null;
      reviewed_by_user_id: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, user_id, initiated_by_user_id, minecraft_uuid,
              player_handle, player_email, bundle_id, bundle_name,
              shards_amount, amount_cents, currency, provider,
              provider_tx_id, payer_email, payment_method, status,
              shards_credited, verification_source, delivery_status,
              tebex_basket_ident, tebex_package_id, tebex_recurring_reference,
              notes, reviewed_by_user_id, created_at, updated_at
       FROM payment_records
       WHERE minecraft_uuid = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [normalizedUuid],
    ),
  ]);

  return {
    transactions: ledgerRows.map((r) => ({
      id: r.id,
      amount: Number(r.delta_shards),
      reason: r.description,
      createdAt: r.created_at,
      entryType: r.entry_type,
      balanceAfter: Number(r.balance_after),
      referenceId: r.reference_id,
    })),
    payments: paymentRows.map((r) => {
      const credited = r.shards_credited === true || r.shards_credited === 1;
      return {
        id: r.id,
        userId: r.user_id,
        minecraftUuid: r.minecraft_uuid ?? null,
        initiatedByUserId: r.initiated_by_user_id ?? r.user_id,
        playerHandle: r.player_handle,
        playerEmail: null,
        bundleId: r.bundle_id,
        bundleName: r.bundle_name,
        shardsAmount: Number(r.shards_amount ?? 0),
        amountCents: Number(r.amount_cents ?? 0),
        currency: r.currency,
        provider: r.provider,
        providerTxId: r.provider_tx_id ?? null,
        payerEmail: null,
        paymentMethod: r.payment_method ?? null,
        status:
          r.status === 'pending' ||
          r.status === 'refunded' ||
          r.status === 'disputed' ||
          r.status === 'failed'
            ? r.status
            : 'completed',
        shardsCredited: credited,
        verificationSource: r.verification_source ?? 'tebex_webhook',
        deliveryStatus: r.delivery_status ?? (credited ? 'delivered' : 'pending'),
        tebexBasketIdent: r.tebex_basket_ident ?? null,
        tebexPackageId: r.tebex_package_id ?? null,
        tebexRecurringReference: r.tebex_recurring_reference ?? null,
        notes: r.notes ?? null,
        reviewedByUserId: r.reviewed_by_user_id ?? null,
        createdAtIso: r.created_at,
        updatedAtIso: r.updated_at,
      };
    }),
  };
}

export async function getLauncherSyncedSettings(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<LauncherSyncedSettings | null> {
  const normalizedUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normalizedUuid)) {
    return null;
  }
  const row = await db.queryOne<{synced_settings_json: string | null}>(
    `SELECT synced_settings_json FROM minecraft_entitlements WHERE minecraft_uuid = $1 LIMIT 1`,
    [normalizedUuid],
  );
  return parseSyncedSettings(row?.synced_settings_json) ?? {
    reduceMotion: null,
    performancePackChoice: null,
    updatedAt: null,
  };
}

export async function updateLauncherSyncedSettings(
  db: MapleDatabase,
  minecraftUuid: string,
  input: {
    reduceMotion?: unknown;
    performancePackChoice?: unknown;
  },
): Promise<{ok: true; settings: LauncherSyncedSettings} | {ok: false; status: number; error: string}> {
  const normalizedUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normalizedUuid)) {
    return {ok: false, status: 400, error: 'Invalid Minecraft UUID.'};
  }

  const nowIso = new Date().toISOString();
  const nextSettings: LauncherSyncedSettings = {
    reduceMotion: typeof input.reduceMotion === 'boolean' ? input.reduceMotion : null,
    performancePackChoice:
      typeof input.performancePackChoice === 'string'
        ? input.performancePackChoice.trim().slice(0, 64) || null
        : null,
    updatedAt: nowIso,
  };

  await db.execute(
    `UPDATE minecraft_entitlements
     SET synced_settings_json = $1, updated_at = $2
     WHERE minecraft_uuid = $3`,
    [JSON.stringify(nextSettings), nowIso, normalizedUuid],
  );

  return {ok: true, settings: nextSettings};
}

export async function equipCosmeticFromLauncher(
  db: MapleDatabase,
  minecraftUuid: string,
  cosmeticId: string,
  equipped: boolean,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  return equipCosmeticForMinecraftUuid(db, minecraftUuid, cosmeticId, equipped);
}

export async function setEquippedCosmeticsBatch(
  db: MapleDatabase,
  minecraftUuid: string,
  cosmeticIds: string[],
): Promise<{ok: true; equippedIds: string[]} | {ok: false; status: number; code: string; error: string}> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const requested = Array.from(new Set(cosmeticIds.map((c) => c.trim()).filter(Boolean)));
  const ownedRows = await db.queryAll<{id: string; cosmetic_id: string; kind: string | null}>(
    `SELECT id, cosmetic_id, kind FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND status = 'active'`,
    [normUuid],
  );
  const ownedMap = new Map(ownedRows.map((r) => [r.cosmetic_id, r]));

  for (const cid of requested) {
    if (!ownedMap.has(cid)) {
      return {
        ok: false,
        status: 403,
        code: 'COSMETIC_NOT_OWNED',
        error: `Cosmetic ${cid} is not owned by the verified Minecraft account.`,
      };
    }
  }

  const chosenByKind = new Map<string, string>();
  const finalIds: string[] = [];
  for (const cid of requested) {
    const row = ownedMap.get(cid)!;
    const kindKey = (row.kind || 'cosmetic').toLowerCase();
    chosenByKind.set(kindKey, row.cosmetic_id);
  }
  for (const cid of chosenByKind.values()) {
    finalIds.push(cid);
  }

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE minecraft_owned_cosmetics SET equipped = 0 WHERE minecraft_uuid = $1 AND status = 'active'`,
      [normUuid],
    );
    for (const cid of finalIds) {
      await tx.execute(
        `UPDATE minecraft_owned_cosmetics SET equipped = 1 WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active'`,
        [normUuid, cid],
      );
    }
  });

  return {ok: true, equippedIds: finalIds};
}

export async function listLauncherPunishments(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<PunishmentRecordDto[]> {
  return listPunishmentsByMinecraftUuid(db, minecraftUuid);
}

export async function lookupVerifiedPlayersForMod(
  db: MapleDatabase,
  rawUuids: unknown[],
  assetBaseUrl = '',
): Promise<{
  verifiedUuids: string[];
  players: Record<string, ModVerifiedPlayerInfo>;
}> {
  const normalizedUuids = Array.from(
    new Set(
      rawUuids
        .filter((u): u is string => typeof u === 'string')
        .map((u) => normalizeMinecraftUuid(u))
        .filter((u) => /^[0-9a-f]{32}$/.test(u)),
    ),
  ).slice(0, 50);

  if (normalizedUuids.length === 0) {
    return {verifiedUuids: [], players: {}};
  }

  const placeholders = normalizedUuids.map((_, i) => `$${i + 1}`).join(', ');
  const params: SqlParam[] = [...normalizedUuids];

  const [entitlements, linkedRows, cosmeticsRows, cosmeticAssetMap] = await Promise.all([
    db.queryAll<{
      minecraft_uuid: string;
      current_username: string | null;
      maple_plus: number | boolean;
      maple_plus_plan_id: string | null;
      maple_plus_expires_at: string | null;
    }>(
      `SELECT minecraft_uuid, current_username, maple_plus, maple_plus_plan_id, maple_plus_expires_at
       FROM minecraft_entitlements
       WHERE minecraft_uuid IN (${placeholders})`,
      params,
    ),
    db.queryAll<{
      minecraft_uuid: string;
      current_username: string;
      ownership_verified: number | boolean;
      role: MapleUserRole;
    }>(
      `SELECT lmi.minecraft_uuid, lmi.current_username, lmi.ownership_verified, u.role
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE lmi.minecraft_uuid IN (${placeholders})`,
      params,
    ),
    db.queryAll<{
      minecraft_uuid: string;
      cosmetic_id: string;
      cosmetic_name: string;
      kind: string | null;
      equipped: number | boolean;
      texture_url: string | null;
    }>(
      `SELECT minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped, texture_url
       FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid IN (${placeholders}) AND status = 'active'
         AND (expires_at IS NULL OR expires_at > $${params.length + 1})`,
      [...params, new Date().toISOString()],
    ),
    resolveCatalogCosmeticAssetMap(db, assetBaseUrl),
  ]);

  const entMap = new Map(entitlements.map((e) => [e.minecraft_uuid, e]));
  const linkMap = new Map(
    linkedRows
      .filter((l) => toBool(l.ownership_verified))
      .map((l) => [l.minecraft_uuid, l]),
  );
  const cosmeticsByUuid = new Map<string, ModVerifiedPlayerInfo['equippedCosmetics']>();

  for (const c of cosmeticsRows) {
    if (!toBool(c.equipped)) continue;
    const assetMeta = cosmeticAssetMap.get(c.cosmetic_id);
    const arr = cosmeticsByUuid.get(c.minecraft_uuid) ?? [];
    arr.push({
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
    });
    cosmeticsByUuid.set(c.minecraft_uuid, arr);
  }

  const presentationItems = normalizedUuids
    .filter((uuid) => entMap.has(uuid) || linkMap.has(uuid))
    .map((uuid) => {
      const ent = entMap.get(uuid);
      const link = linkMap.get(uuid);
      return {
        minecraftUuid: uuid,
        linkedAdminRole: link?.role ?? null,
        maplePlusActive: ent ? isMaplePlusActive(ent.maple_plus_expires_at, ent.maple_plus) : false,
      };
    });
  const presentationsByUuid = await resolveIdentityPresentationsBatch(db, presentationItems);

  const verifiedUuids: string[] = [];
  const players: Record<string, ModVerifiedPlayerInfo> = {};

  for (const uuid of normalizedUuids) {
    const ent = entMap.get(uuid);
    const link = linkMap.get(uuid);
    if (!ent && !link) {
      continue;
    }

    const maplePlusActive = ent
      ? isMaplePlusActive(ent.maple_plus_expires_at, ent.maple_plus)
      : false;
    const maplePlusPlanId =
      maplePlusActive && ent ? normalizeMaplePlusPlanId(ent.maple_plus_plan_id) : null;
    const [badges, identityPresentation] = await Promise.all([
      resolveBadgesForMinecraftUuid(db, uuid, {
        linkedRole: link?.role ?? null,
        maplePlusActive,
        assetBaseUrl,
      }),
      presentationsByUuid.get(uuid)
        ? Promise.resolve(presentationsByUuid.get(uuid)!)
        : resolvePlayerIdentityPresentation(db, uuid, {
            linkedAdminRole: link?.role ?? null,
            maplePlusActive,
          }),
    ]);
    const equippedBadge = badges.find((b) => b.equipped) ?? null;

    verifiedUuids.push(uuid);
    players[uuid] = {
      minecraftUuid: uuid,
      username: ent?.current_username ?? link?.current_username ?? null,
      mapleVerified: true,
      rank: identityPresentation.primaryRole.id,
      role: identityPresentation.primaryRole.id,
      primaryRole: identityPresentation.primaryRole,
      secondaryRoles: identityPresentation.secondaryRoles,
      mapleIcon: identityPresentation.mapleIcon,
      maplePlusActive,
      maplePlusPlanId,
      equippedBadgeId: equippedBadge?.id ?? null,
      equippedBadge,
      badges: equippedBadge ? [equippedBadge] : [],
      equippedCosmetics: cosmeticsByUuid.get(uuid) ?? [],
    };
  }

  return {verifiedUuids, players};
}
