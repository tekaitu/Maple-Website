import {deletePlaytime} from './playtimeRepo.ts';
import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  generateRandomToken,
  generateUserId,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../utils/crypto.ts';

import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  deriveFallbackMapleShortId,
  generateMapleShortId,
} from '../../shared/mapleShortId.ts';
import {
  resolveCatalogCosmeticAssetMap,
  resolveOwnedCosmeticTextureUrl,
} from './cosmeticAssets.ts';
import {
  resolveBadgesForMinecraftUuid,
  type PlayerBadgeDto,
} from './badgesRepo.ts';
import {
  resolvePlayerIdentityPresentation,
  type IdentityRoleDto,
  type MapleIconPresentationDto,
  type PlayerSecondaryRoleDto,
} from './rolesRepo.ts';
import {findLinkedTeamMemberRowForUser} from './teamRepo.ts';
import {getTeamRoleSpec} from '../../shared/teamRoster.ts';
import {getCustomStatusForUser, type CustomStatusDto} from './customStatusRepo.ts';

export type MapleUserRole = 'player' | 'moderator' | 'staff' | 'admin';
export type MapleAccountStatus = 'active' | 'suspended' | 'banned';
export type MaplePlusPlanId = '3m' | '6m' | '12m';

export const MAPLE_PLUS_PLAN_CONFIG: Record<
  MaplePlusPlanId,
  {
    id: MaplePlusPlanId;
    label: string;
    months: number;
    durationDays: number;
    totalPriceCents: number;
    bundleName: string;
  }
> = {
  '3m': {
    id: '3m',
    label: '3 Months',
    months: 3,
    durationDays: 90,
    totalPriceCents: 1797,
    bundleName: 'Maple+ (3 Months)',
  },
  '6m': {
    id: '6m',
    label: '6 Months',
    months: 6,
    durationDays: 180,
    totalPriceCents: 3234,
    bundleName: 'Maple+ (6 Months)',
  },
  '12m': {
    id: '12m',
    label: '12 Months',
    months: 12,
    durationDays: 365,
    totalPriceCents: 4788,
    bundleName: 'Maple+ (12 Months)',
  },
};

export type DiscordGuildJoinStatus =
  | 'joined'
  | 'already_member'
  | 'authorization_required'
  | 'failed';

export interface AccountView {
  id: string;
  mapleId: string;
  handle: string;
  email: string | null;
  emailVerified: boolean;
  mapleAccountCompleted: boolean;
  mapleAccountCompletedAtIso: string | null;
  role: MapleUserRole;
  accountStatus: MapleAccountStatus;
  punishmentNotifyPreference: 'both' | 'discord' | 'email' | 'none';
  betaAccess: boolean;
  maplePlus: boolean;
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  maplePlusExpiresAtIso: string | null;
  createdAtIso: string;
  authProviders: {
    provider: 'email' | 'discord' | 'microsoft';
    providerSubjectLabel: string;
    verified: boolean;
    addedAtIso: string;
  }[];
  linkedDiscord: {
    discordUserId: string;
    username: string;
    globalName: string;
    avatarUrl: string | null;
    linkedAtIso: string;
    guildMemberVerified: boolean;
    guildsJoinAuthorized: boolean;
    guildJoinStatus: DiscordGuildJoinStatus;
    guildJoinError: string | null;
    guildJoinUpdatedAtIso: string | null;
  } | null;
  linkedMinecraft: {
    minecraftUuid: string;
    currentUsername: string;
    skinPreviewUrl: string;
    skinVariant: 'classic' | 'slim';
    verifiedAtIso: string;
    ownershipVerifiedViaMicrosoft: boolean;
  } | null;
  shardsBalance: number;
  pendingShardsBalance: number;
  primaryRole: IdentityRoleDto | null;
  secondaryRoles: PlayerSecondaryRoleDto[];
  teamRole: {
    key: string;
    label: string;
    colorHex: string;
    title: string | null;
  } | null;
  mapleIcon: MapleIconPresentationDto | null;
  customStatus: CustomStatusDto | null;
  badges: PlayerBadgeDto[];
  equippedBadge: PlayerBadgeDto | null;
  ownedCosmetics: {
    cosmeticId: string;
    cosmeticName: string;
    kind: string;
    equipped: boolean;
    textureUrl: string | null;
    grantedAtIso: string;
  }[];
  pendingLegacyClaims: {
    count: number;
    totalShards: number;
    totalPendingShards: number;
    hasMaplePlus: boolean;
    betaAccess: boolean;
    cosmeticsCount: number;
  };
}

interface UserRow extends Record<string, unknown> {
  id: string;
  maple_short_id?: string | null;
  handle: string;
  handle_lower: string;
  primary_email: string | null;
  primary_email_lower: string | null;
  email_verified: number | boolean;
  maple_account_completed?: number | boolean;
  maple_account_completed_at?: string | null;
  role: string;
  account_status: string;
  punishment_notify_preference?: string | null;
  beta_access: number | boolean;
  maple_plus: number | boolean;
  maple_plus_plan_id: string | null;
  maple_plus_expires_at: string | null;
  shards_balance: number;
  pending_shards_balance: number;
  created_at: string;
  updated_at: string;
}

interface AuthIdentityRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  provider: 'email' | 'discord' | 'microsoft';
  provider_subject: string;
  provider_label: string;
  password_hash: string | null;
  verified: number | boolean;
  created_at: string;
}

interface DiscordLinkRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  discord_user_id: string;
  username: string;
  global_name: string;
  avatar_url: string | null;
  guild_member_verified: number | boolean;
  guilds_join_authorized: number | boolean;
  guild_join_status: string | null;
  guild_join_error: string | null;
  guild_join_updated_at: string | null;
  linked_at: string;
}

interface MinecraftLinkRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  microsoft_subject: string;
  minecraft_uuid: string;
  current_username: string;
  skin_url: string;
  skin_variant: string;
  ownership_verified: number | boolean;
  verified_at: string;
}

interface SessionJoinRow extends Record<string, unknown> {
  session_id: string;
  user_id: string;
  expires_at: string;
  revoked_at: string | null;
  last_seen_at?: string | null;
}

interface OAuthStateRow extends Record<string, unknown> {
  state_hash: string;
  provider: 'discord' | 'microsoft';
  mode: 'login' | 'link';
  code_verifier_enc: string;
  user_id: string | null;
  session_binding_hash: string;
  redirect_uri: string;
  nonce_hash?: string | null;
  expires_at: string;
  consumed_at: string | null;
}

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
export const EMAIL_VERIFY_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
export const PASSWORD_RESET_TTL_MS = 1000 * 60 * 30; // 30 minutes
export const OAUTH_STATE_TTL_MS = 1000 * 60 * 10; // 10 minutes

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export function isValidHandle(handle: string): boolean {
  return handle.length >= 3 && handle.length <= 24 && /^[a-zA-Z0-9_.-]+$/.test(handle);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function validatePasswordPolicy(password: string): {ok: true} | {ok: false; error: string} {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return {ok: false, error: 'Password must be between 8 and 128 characters.'};
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return {
      ok: false,
      error: 'Password must include at least one special character (e.g. !@#$%^&*).',
    };
  }
  return {ok: true};
}

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

export function normalizeRole(raw: unknown): MapleUserRole {
  if (raw === 'admin' || raw === 'staff' || raw === 'moderator') return raw;
  return 'player';
}

function normalizeStatus(raw: unknown): MapleAccountStatus {
  if (raw === 'suspended' || raw === 'banned') return raw;
  return 'active';
}

export function isStaffRole(role: MapleUserRole): boolean {
  return role === 'admin' || role === 'staff' || role === 'moderator';
}

const ROLE_RANK: Record<MapleUserRole, number> = {player: 0, moderator: 1, staff: 2, admin: 3};

/** Admins may act on everyone; other staff only on accounts below their own role. */
export function canActOnRole(actorRole: MapleUserRole, targetRole: MapleUserRole): boolean {
  return actorRole === 'admin' || ROLE_RANK[actorRole] > ROLE_RANK[targetRole];
}

/** Admins may give every role; other staff only roles up to their own. */
export function canGrantRole(actorRole: MapleUserRole, grantedRole: MapleUserRole): boolean {
  return actorRole === 'admin' || ROLE_RANK[actorRole] >= ROLE_RANK[grantedRole];
}

function normalizeGuildJoinStatus(raw: unknown, guildVerified: boolean): DiscordGuildJoinStatus {
  if (
    raw === 'joined' ||
    raw === 'already_member' ||
    raw === 'authorization_required' ||
    raw === 'failed'
  ) {
    return raw;
  }
  return guildVerified ? 'already_member' : 'authorization_required';
}

export function normalizeMaplePlusPlanId(raw: unknown): MaplePlusPlanId | null {
  if (raw === '3m' || raw === '6m' || raw === '12m') return raw;
  return null;
}

export function isMaplePlusActive(
  expiresAtIso: string | null | undefined,
  maplePlusFlag?: number | boolean | null,
): boolean {
  if (maplePlusFlag !== undefined && maplePlusFlag !== null && !toBool(maplePlusFlag)) {
    return false;
  }
  if (!expiresAtIso) {
    return maplePlusFlag !== undefined && maplePlusFlag !== null ? toBool(maplePlusFlag) : false;
  }
  const parsed = Date.parse(expiresAtIso);
  return Number.isFinite(parsed) && parsed > Date.now();
}

const MAPLE_USER_ROLE_RANK: Record<MapleUserRole, number> = {
  player: 0,
  moderator: 1,
  staff: 2,
  admin: 3,
};

/**
 * Deprecated: email addresses (STAFF_EMAILS / panel_access_emails) MUST NEVER grant
 * administrative or staff permissions under Maple's verified Minecraft UUID identity model.
 * Retained strictly as a no-op returning null so legacy callers cannot escalate privileges.
 */
export async function resolveEmailGrantedRole(
  _exec: SqlExecutor,
  _emailLower: string,
  _staffEmails?: string[],
  _options: {requireVerifiedStaffEmail?: boolean; emailVerified?: boolean} = {},
): Promise<MapleUserRole | null> {
  return null;
}

export async function ensureMinecraftEntitlementRow(
  exec: SqlExecutor,
  params: {
    minecraftUuid: string;
    username?: string | null;
    skinUrl?: string | null;
    skinVariant?: 'classic' | 'slim' | string | null;
    nowIso?: string;
  },
): Promise<string> {
  const normalizedUuid = normalizeMinecraftUuid(params.minecraftUuid);
  const nowIso = params.nowIso ?? new Date().toISOString();
  await exec.execute(
    `INSERT INTO minecraft_entitlements (
       minecraft_uuid, current_username, skin_url, skin_variant,
       beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at,
       shards_balance, pending_shards_balance, created_at, updated_at
     )
     VALUES ($1, $2, $3, $4, 0, 0, NULL, NULL, 0, 0, $5, $5)
     ON CONFLICT (minecraft_uuid) DO NOTHING`,
    [
      normalizedUuid,
      params.username ?? null,
      params.skinUrl ?? null,
      params.skinVariant ?? 'classic',
      nowIso,
    ],
  );
  if (params.username || params.skinUrl || params.skinVariant) {
    await exec.execute(
      `UPDATE minecraft_entitlements
       SET current_username = COALESCE($1, current_username),
           skin_url = COALESCE($2, skin_url),
           skin_variant = COALESCE($3, skin_variant),
           updated_at = $4
       WHERE minecraft_uuid = $5`,
      [
        params.username ?? null,
        params.skinUrl ?? null,
        params.skinVariant ?? null,
        nowIso,
        normalizedUuid,
      ],
    );
  }
  return normalizedUuid;
}

export async function logIdentityOwnershipAudit(
  exec: SqlExecutor,
  params: {
    eventType: string;
    userId?: string | null;
    minecraftUuid?: string | null;
    microsoftSubject?: string | null;
    username?: string | null;
    actorUserId?: string | null;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  const id = `ida_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();
  await exec
    .execute(
      `INSERT INTO identity_ownership_audit_logs (
         id, event_type, user_id, minecraft_uuid, microsoft_subject,
         username, actor_user_id, details_json, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        params.eventType,
        params.userId ?? null,
        params.minecraftUuid ? normalizeMinecraftUuid(params.minecraftUuid) : null,
        params.microsoftSubject ?? null,
        params.username ?? null,
        params.actorUserId ?? null,
        JSON.stringify(params.details ?? {}),
        nowIso,
      ],
    )
    .catch(() => null);
}

export async function getAccountViewByUserId(
  exec: SqlExecutor,
  userId: string,
  options: {assetBaseUrl?: string} = {},
): Promise<AccountView | null> {
  const [user, authIdentities, discordLink, minecraftLink, pendingClaimRows] = await Promise.all([
    exec.queryOne<UserRow>(
      `SELECT id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified,
              maple_account_completed, maple_account_completed_at,
              role, account_status, punishment_notify_preference, beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at,
              shards_balance, pending_shards_balance, created_at, updated_at
       FROM maple_users
       WHERE id = $1`,
      [userId],
    ),
    exec.queryAll<AuthIdentityRow>(
      `SELECT id, user_id, provider, provider_subject, provider_label, verified, created_at
       FROM auth_identities
       WHERE user_id = $1
       ORDER BY created_at ASC`,
      [userId],
    ),
    exec.queryOne<DiscordLinkRow>(
      `SELECT id, user_id, discord_user_id, username, global_name, avatar_url,
              guild_member_verified, guilds_join_authorized, guild_join_status,
              guild_join_error, guild_join_updated_at, linked_at
       FROM linked_discord_identities
       WHERE user_id = $1`,
      [userId],
    ),
    exec.queryOne<MinecraftLinkRow>(
      `SELECT id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url,
              skin_variant, ownership_verified, verified_at
       FROM linked_minecraft_identities
       WHERE user_id = $1`,
      [userId],
    ),
    exec
      .queryAll<{
        claim_type: string;
        shards_amount: number;
        pending_shards_amount: number;
        maple_plus_expires_at: string | null;
      }>(
        `SELECT claim_type, shards_amount, pending_shards_amount, maple_plus_expires_at
         FROM legacy_pending_entitlement_claims
         WHERE source_user_id = $1 AND status = 'pending_claim'`,
        [userId],
      )
      .catch(() => []),
  ]);
  if (!user) return null;

  const verifiedMcUuid =
    minecraftLink && toBool(minecraftLink.ownership_verified)
      ? normalizeMinecraftUuid(minecraftLink.minecraft_uuid)
      : null;

  const [mcEnt, ownedCosmeticsRows] = verifiedMcUuid
    ? await Promise.all([
        exec
          .queryOne<{
            beta_access: number | boolean;
            maple_plus: number | boolean;
            maple_plus_plan_id: string | null;
            maple_plus_expires_at: string | null;
            shards_balance: number;
            pending_shards_balance: number;
          }>(
            `SELECT beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at,
                    shards_balance, pending_shards_balance
             FROM minecraft_entitlements
             WHERE minecraft_uuid = $1`,
            [verifiedMcUuid],
          )
          .catch(() => null),
        exec
          .queryAll<{
            cosmetic_id: string;
            cosmetic_name: string;
            kind: string;
            equipped: number | boolean;
            texture_url: string | null;
            granted_at: string;
          }>(
            `SELECT cosmetic_id, cosmetic_name, kind, equipped, texture_url, granted_at
             FROM minecraft_owned_cosmetics
             WHERE minecraft_uuid = $1 AND status = 'active'
               AND (expires_at IS NULL OR expires_at > $2)
             ORDER BY granted_at DESC`,
            [verifiedMcUuid, new Date().toISOString()],
          )
          .catch(() => []),
      ])
    : [null, []];
  const cosmeticAssetMap =
    ownedCosmeticsRows.length > 0
      ? await resolveCatalogCosmeticAssetMap(exec, options.assetBaseUrl ?? '')
      : new Map();

  let pendingShardsSum = 0;
  let pendingPendingShardsSum = 0;
  let pendingHasMaplePlus = false;
  let pendingBetaAccess = false;
  let pendingCosmeticsCount = 0;
  for (const row of pendingClaimRows) {
    if (row.claim_type === 'shards') {
      pendingShardsSum += Number(row.shards_amount ?? 0);
      pendingPendingShardsSum += Number(row.pending_shards_amount ?? 0);
    } else if (row.claim_type === 'maple_plus') {
      if (!row.maple_plus_expires_at || Date.parse(row.maple_plus_expires_at) > Date.now()) {
        pendingHasMaplePlus = true;
      }
    } else if (row.claim_type === 'beta_access') {
      pendingBetaAccess = true;
    } else if (row.claim_type === 'cosmetic') {
      pendingCosmeticsCount += 1;
    }
  }

  const discordGuildVerified = discordLink ? toBool(discordLink.guild_member_verified) : false;
  const maplePlusActive = mcEnt
    ? isMaplePlusActive(mcEnt.maple_plus_expires_at, mcEnt.maple_plus)
    : false;
  const maplePlusPlanId =
    maplePlusActive && mcEnt ? normalizeMaplePlusPlanId(mcEnt.maple_plus_plan_id) : null;

  const hasEmailAuth = authIdentities.some((a) => a.provider === 'email');
  const dbRole = normalizeRole(user.role);

  const [identityPresentation, badges, teamMemberRow, rawCustomStatus] = await Promise.all([
    verifiedMcUuid
      ? resolvePlayerIdentityPresentation(exec, verifiedMcUuid, {
          linkedAdminRole: dbRole,
          maplePlusActive,
        }).catch(() => null)
      : Promise.resolve(null),
    verifiedMcUuid
      ? resolveBadgesForMinecraftUuid(exec, verifiedMcUuid, {
          linkedRole: dbRole,
          maplePlusActive,
        }).catch(() => [] as PlayerBadgeDto[])
      : Promise.resolve([] as PlayerBadgeDto[]),
    findLinkedTeamMemberRowForUser(exec, userId).catch(() => null),
    maplePlusActive ? getCustomStatusForUser(exec, userId).catch(() => null) : Promise.resolve(null),
  ]);

  // Resolve staff hierarchy strictly from existing legitimate DB role or verified Minecraft UUID primary role.
  // Never grant or escalate permissions from email addresses or Discord IDs.
  let resolvedRole: MapleUserRole = dbRole;
  const uuidStaffPanelRole = identityPresentation?.primaryRole?.staffPanelRole ?? null;
  if (verifiedMcUuid && uuidStaffPanelRole) {
    const normalizedUuidRole = normalizeRole(uuidStaffPanelRole);
    if (MAPLE_USER_ROLE_RANK[normalizedUuidRole] > MAPLE_USER_ROLE_RANK[resolvedRole]) {
      resolvedRole = normalizedUuidRole;
    }
  }
  const completedFlag =
    toBool(user.maple_account_completed) || hasEmailAuth || isStaffRole(resolvedRole);
  const customStatus = maplePlusActive ? rawCustomStatus : null;
  const teamRoleSpec = teamMemberRow ? getTeamRoleSpec(teamMemberRow.role_key) : null;
  const teamRole = teamRoleSpec
    ? {
        key: teamRoleSpec.key,
        label: teamRoleSpec.label,
        colorHex: teamRoleSpec.colorHex,
        title: teamMemberRow?.title?.trim() || null,
      }
    : null;
  const equippedBadge = badges.find((b) => b.equipped) ?? null;

  return {
    id: user.id,
    mapleId:
      user.maple_short_id && user.maple_short_id.trim()
        ? user.maple_short_id.trim().toUpperCase()
        : deriveFallbackMapleShortId(user.id),
    handle: user.handle,
    email: user.primary_email,
    emailVerified: toBool(user.email_verified),
    mapleAccountCompleted: completedFlag,
    mapleAccountCompletedAtIso: user.maple_account_completed_at ?? null,
    role: resolvedRole,
    accountStatus: normalizeStatus(user.account_status),
    punishmentNotifyPreference: normalizeNotifyPreference(user.punishment_notify_preference),
    betaAccess: mcEnt ? toBool(mcEnt.beta_access) : false,
    maplePlus: maplePlusActive,
    maplePlusActive,
    maplePlusPlanId,
    maplePlusExpiresAtIso: maplePlusActive && mcEnt ? mcEnt.maple_plus_expires_at : null,
    createdAtIso: user.created_at,
    authProviders: authIdentities.map((row) => ({
      provider: row.provider,
      providerSubjectLabel: row.provider_label,
      verified: toBool(row.verified),
      addedAtIso: row.created_at,
    })),
    linkedDiscord: discordLink
      ? {
          discordUserId: discordLink.discord_user_id,
          username: discordLink.username,
          globalName: discordLink.global_name,
          avatarUrl: discordLink.avatar_url,
          linkedAtIso: discordLink.linked_at,
          guildMemberVerified: discordGuildVerified,
          guildsJoinAuthorized: toBool(discordLink.guilds_join_authorized),
          guildJoinStatus: normalizeGuildJoinStatus(
            discordLink.guild_join_status,
            discordGuildVerified,
          ),
          guildJoinError: discordLink.guild_join_error ?? null,
          guildJoinUpdatedAtIso: discordLink.guild_join_updated_at ?? null,
        }
      : null,
    linkedMinecraft: minecraftLink
      ? {
          minecraftUuid: normalizeMinecraftUuid(minecraftLink.minecraft_uuid),
          currentUsername: minecraftLink.current_username,
          skinPreviewUrl: minecraftLink.skin_url,
          skinVariant: minecraftLink.skin_variant === 'slim' ? 'slim' : 'classic',
          verifiedAtIso: minecraftLink.verified_at,
          ownershipVerifiedViaMicrosoft: toBool(minecraftLink.ownership_verified),
        }
      : null,
    shardsBalance: mcEnt ? Number(mcEnt.shards_balance ?? 0) : 0,
    pendingShardsBalance: mcEnt ? Number(mcEnt.pending_shards_balance ?? 0) : 0,
    primaryRole: identityPresentation?.primaryRole ?? null,
    secondaryRoles: identityPresentation?.secondaryRoles ?? [],
    teamRole,
    mapleIcon: identityPresentation?.mapleIcon ?? null,
    customStatus,
    badges,
    equippedBadge,
    ownedCosmetics: ownedCosmeticsRows.map((c) => {
      const assetMeta = cosmeticAssetMap.get(c.cosmetic_id);
      return {
        cosmeticId: c.cosmetic_id,
        cosmeticName: c.cosmetic_name,
        kind: c.kind || 'cosmetic',
        equipped: toBool(c.equipped),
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
        grantedAtIso: c.granted_at,
      };
    }),
    pendingLegacyClaims: {
      count: pendingClaimRows.length,
      totalShards: pendingShardsSum,
      totalPendingShards: pendingPendingShardsSum,
      hasMaplePlus: pendingHasMaplePlus,
      betaAccess: pendingBetaAccess,
      cosmeticsCount: pendingCosmeticsCount,
    },
  };
}

export async function createSession(
  db: MapleDatabase,
  userId: string,
  meta: {userAgent?: string; ipAddress?: string},
): Promise<{token: string; expiresAtIso: string}> {
  const token = generateRandomToken(32);
  const tokenHash = sha256Hex(token);
  const now = new Date();
  const expiresAtIso = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  const id = `sess_${crypto.randomUUID().replace(/-/g, '')}`;

  await db.execute(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, user_agent, ip_address, created_at, last_seen_at)
     VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8)`,
    [
      id,
      userId,
      tokenHash,
      expiresAtIso,
      (meta.userAgent ?? '').slice(0, 250),
      (meta.ipAddress ?? '').slice(0, 80),
      now.toISOString(),
      now.toISOString(),
    ],
  );

  return {token, expiresAtIso};
}

export async function resolveSession(
  db: MapleDatabase,
  rawToken: string | undefined,
  options: {assetBaseUrl?: string; allowBlockedForSupport?: boolean} = {},
): Promise<{sessionId: string; userId: string; account: AccountView} | null> {
  if (!rawToken || rawToken.length < 20) return null;
  const tokenHash = sha256Hex(rawToken);
  const session = await db.queryOne<SessionJoinRow>(
    `SELECT id AS session_id, user_id, expires_at, revoked_at, last_seen_at
     FROM sessions
     WHERE token_hash = $1`,
    [tokenHash],
  );
  if (!session) return null;
  if (session.revoked_at) return null;
  const nowMs = Date.now();
  if (Date.parse(session.expires_at) <= nowMs) {
    return null;
  }

  const account = await getAccountViewByUserId(db, session.user_id, options);
  if (!account) return null;
  if (account.accountStatus !== 'active' && !options.allowBlockedForSupport) {
    return null;
  }

  const lastSeenMs = session.last_seen_at ? Date.parse(session.last_seen_at) : 0;
  if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > 5 * 60 * 1000) {
    await db
      .execute(`UPDATE sessions SET last_seen_at = $1 WHERE id = $2`, [
        new Date(nowMs).toISOString(),
        session.session_id,
      ])
      .catch(() => {});
  }

  return {sessionId: session.session_id, userId: session.user_id, account};
}

export async function revokeSessionByToken(db: MapleDatabase, rawToken: string): Promise<void> {
  if (!rawToken) return;
  await db.execute(`UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL`, [
    new Date().toISOString(),
    sha256Hex(rawToken),
  ]);
}

export async function revokeAllUserSessions(
  db: MapleDatabase,
  userId: string,
  exceptSessionId?: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  if (exceptSessionId) {
    await db.execute(
      `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND id <> $3 AND revoked_at IS NULL`,
      [nowIso, userId, exceptSessionId],
    );
    return;
  }
  await db.execute(`UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`, [
    nowIso,
    userId,
  ]);
}

export async function registerWithEmail(
  db: MapleDatabase,
  input: {
    handle?: string;
    email: string;
    password: string;
    staffEmails?: string[];
    requireVerifiedStaffEmail?: boolean;
  },
): Promise<
  | {ok: true; account: AccountView; verificationToken: string}
  | {ok: false; status: number; error: string}
> {
  const email = input.email.trim();
  const emailLower = email.toLowerCase();

  if (!isValidEmail(emailLower)) {
    return {ok: false, status: 400, error: 'Please enter a valid email address.'};
  }
  const passwordCheck = validatePasswordPolicy(input.password);
  if (!passwordCheck.ok) {
    return {ok: false, status: 400, error: passwordCheck.error};
  }

  let handle = normalizeHandle(input.handle ?? '');
  if (handle) {
    if (!isValidHandle(handle)) {
      return {
        ok: false,
        status: 400,
        error: 'Handle must be 3–24 characters using letters, numbers, underscores, hyphens, or periods.',
      };
    }
    const existingHandle = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_users WHERE handle_lower = $1`,
      [handle.toLowerCase()],
    );
    if (existingHandle) {
      return {ok: false, status: 409, error: 'That Maple username is already taken.'};
    }
  } else {
    handle = await generateUniqueHandleFromSeed(db, emailLower.split('@')[0] || 'MaplePlayer');
  }

  const existingEmail = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_users WHERE primary_email_lower = $1`,
    [emailLower],
  );
  if (existingEmail) {
    return {ok: false, status: 409, error: 'An account with this email address already exists.'};
  }

  const passwordHash = await hashPassword(input.password);
  const verificationToken = generateRandomToken(32);
  const verificationHash = sha256Hex(verificationToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const verifyExpiresIso = new Date(now.getTime() + EMAIL_VERIFY_TTL_MS).toISOString();
  const grantedRole = await resolveEmailGrantedRole(db, emailLower, input.staffEmails, {
    requireVerifiedStaffEmail: input.requireVerifiedStaffEmail,
    emailVerified: false,
  });
  const initialRole: MapleUserRole = grantedRole ?? 'player';

  const userId = generateUserId();
  const shortId = generateMapleShortId();
  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, maple_account_completed_at, role, account_status, beta_access, shards_balance, pending_shards_balance, created_at, updated_at)
       VALUES ($1, $9, $2, $3, $4, $5, 0, 1, $7, $6, 'active', 0, 0, 0, $7, $8)`,
      [userId, handle, handle.toLowerCase(), email, emailLower, initialRole, nowIso, nowIso, shortId],
    );

    await tx.execute(
      `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
       VALUES ($1, $2, 'email', $3, $4, $5, 0, $6, $7)`,
      [`auth_${crypto.randomUUID().replace(/-/g, '')}`, userId, emailLower, emailLower, passwordHash, nowIso, nowIso],
    );

    await tx.execute(
      `INSERT INTO email_verifications (id, user_id, email_lower, token_hash, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6)`,
      [`ver_${crypto.randomUUID().replace(/-/g, '')}`, userId, emailLower, verificationHash, verifyExpiresIso, nowIso],
    );
  });

  const account = await getAccountViewByUserId(db, userId);
  if (!account) {
    return {ok: false, status: 500, error: 'Failed to initialize Maple Account.'};
  }
  return {ok: true, account, verificationToken};
}

export async function loginWithEmail(
  db: MapleDatabase,
  input: {
    email: string;
    password: string;
    staffEmails?: string[];
    requireVerifiedStaffEmail?: boolean;
    allowBlockedForSupport?: boolean;
  },
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const emailLower = input.email.trim().toLowerCase();
  if (!isValidEmail(emailLower) || !input.password) {
    return {ok: false, status: 400, error: 'Enter your email address and password.'};
  }

  const identity = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at
     FROM auth_identities
     WHERE provider = 'email' AND provider_subject = $1`,
    [emailLower],
  );

  if (!identity || !identity.password_hash) {
    return {ok: false, status: 401, error: 'Invalid email or password.'};
  }

  const valid = await verifyPassword(input.password, identity.password_hash);
  if (!valid) {
    return {ok: false, status: 401, error: 'Invalid email or password.'};
  }

  const owner = await db.queryOne<{
    email_verified: number | boolean;
    primary_email_lower: string | null;
  }>(`SELECT email_verified, primary_email_lower FROM maple_users WHERE id = $1`, [identity.user_id]);
  const grantedRole = await resolveEmailGrantedRole(db, emailLower, input.staffEmails, {
    requireVerifiedStaffEmail: input.requireVerifiedStaffEmail,
    emailVerified: toBool(owner?.email_verified) && owner?.primary_email_lower === emailLower,
  });
  if (grantedRole) {
    await db.execute(
      `UPDATE maple_users SET role = $1, updated_at = $2 WHERE id = $3 AND role = 'player'`,
      [grantedRole, new Date().toISOString(), identity.user_id],
    );
  }

  const account = await getAccountViewByUserId(db, identity.user_id);
  if (!account) {
    return {ok: false, status: 401, error: 'Invalid email or password.'};
  }
  if (account.accountStatus !== 'active') {
    const activeAccountBlock = await db.queryOne<{id: string; platform: string}>(
      `SELECT id, platform FROM maple_punishments
       WHERE target_user_id = $1 AND status = 'active'
         AND platform IN ('account', 'website', 'client')
         AND punishment_type IN ('block', 'temp_block')
       LIMIT 1`,
      [account.id],
    );
    if (input.allowBlockedForSupport) {
      return {ok: true, account};
    }
    return {
      ok: false,
      status: 403,
      error: activeAccountBlock
        ? `Your Maple Account is ${account.accountStatus}. You can still access Maple Support to appeal.`
        : `This Maple Account is ${account.accountStatus}. Contact Maple support for assistance.`,
    };
  }
  return {ok: true, account};
}

export function normalizeNotifyPreference(
  raw: unknown,
): 'both' | 'discord' | 'email' | 'none' {
  if (raw === 'discord' || raw === 'email' || raw === 'both' || raw === 'none') {
    return raw;
  }
  return 'both';
}

export async function updatePunishmentNotifyPreference(
  db: MapleDatabase,
  userId: string,
  preference: 'both' | 'discord' | 'email' | 'none',
): Promise<AccountView | null> {
  const clean = normalizeNotifyPreference(preference);
  await db.execute(
    `UPDATE maple_users SET punishment_notify_preference = $1, updated_at = $2 WHERE id = $3`,
    [clean, new Date().toISOString(), userId],
  );
  return getAccountViewByUserId(db, userId);
}

export async function verifyEmailToken(
  db: MapleDatabase,
  rawToken: string,
  options: {staffEmails?: string[]} = {},
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16) {
    return {ok: false, status: 400, error: 'Invalid verification token.'};
  }
  const tokenHash = sha256Hex(trimmed);
  const record = await db.queryOne<{
    id: string;
    user_id: string;
    email_lower: string;
    expires_at: string;
    consumed_at: string | null;
  }>(
    `SELECT id, user_id, email_lower, expires_at, consumed_at
     FROM email_verifications
     WHERE token_hash = $1`,
    [tokenHash],
  );

  if (!record || record.consumed_at) {
    return {ok: false, status: 400, error: 'This verification link is invalid or has already been used.'};
  }
  if (Date.parse(record.expires_at) <= Date.now()) {
    return {ok: false, status: 400, error: 'This verification link has expired. Request a new one.'};
  }

  const nowIso = new Date().toISOString();
  const consumed = await db.transaction(async (tx) => {
    const claim = await tx.execute(
      `UPDATE email_verifications SET consumed_at = $1 WHERE id = $2 AND consumed_at IS NULL`,
      [nowIso, record.id],
    );
    if (claim.rowCount === 0) return false;
    await tx.execute(
      `UPDATE maple_users SET email_verified = 1, updated_at = $1 WHERE id = $2 AND primary_email_lower = $3`,
      [nowIso, record.user_id, record.email_lower],
    );
    await tx.execute(
      `UPDATE auth_identities SET verified = 1, updated_at = $1 WHERE user_id = $2 AND provider = 'email' AND provider_subject = $3`,
      [nowIso, record.user_id, record.email_lower],
    );
    const grantedRole = await resolveEmailGrantedRole(tx, record.email_lower, options.staffEmails);
    if (grantedRole) {
      await tx.execute(
        `UPDATE maple_users SET role = $1, updated_at = $2
         WHERE id = $3 AND primary_email_lower = $4 AND role = 'player'`,
        [grantedRole, nowIso, record.user_id, record.email_lower],
      );
    }
    return true;
  });
  if (!consumed) {
    return {ok: false, status: 400, error: 'This verification link is invalid or has already been used.'};
  }

  const account = await getAccountViewByUserId(db, record.user_id);
  if (!account) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }
  return {ok: true, account};
}

export async function issueEmailVerification(
  db: MapleDatabase,
  userId: string,
): Promise<{ok: true; email: string; handle: string; token: string} | {ok: false; status: number; error: string}> {
  const user = await db.queryOne<UserRow>(
    `SELECT id, handle, primary_email, primary_email_lower, email_verified FROM maple_users WHERE id = $1`,
    [userId],
  );
  if (!user || !user.primary_email || !user.primary_email_lower) {
    return {ok: false, status: 400, error: 'No email address is attached to this Maple Account.'};
  }
  if (toBool(user.email_verified)) {
    return {ok: false, status: 400, error: 'Your email address is already verified.'};
  }

  const token = generateRandomToken(32);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + EMAIL_VERIFY_TTL_MS).toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE email_verifications SET consumed_at = $1 WHERE user_id = $2 AND consumed_at IS NULL`,
      [nowIso, user.id],
    );
    await tx.execute(
      `INSERT INTO email_verifications (id, user_id, email_lower, token_hash, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6)`,
      [`ver_${crypto.randomUUID().replace(/-/g, '')}`, user.id, user.primary_email_lower, sha256Hex(token), expiresIso, nowIso],
    );
  });

  return {ok: true, email: user.primary_email, handle: user.handle, token};
}

export async function createPasswordResetRequest(
  db: MapleDatabase,
  rawEmail: string,
): Promise<{found: true; email: string; handle: string; token: string} | {found: false}> {
  const emailLower = rawEmail.trim().toLowerCase();
  if (!isValidEmail(emailLower)) return {found: false};

  const identity = await db.queryOne<{user_id: string; handle: string; primary_email: string}>(
    `SELECT ai.user_id, u.handle, u.primary_email
     FROM auth_identities ai
     INNER JOIN maple_users u ON u.id = ai.user_id
     WHERE ai.provider = 'email' AND ai.provider_subject = $1`,
    [emailLower],
  );
  if (!identity || !identity.primary_email) {
    return {found: false};
  }

  const token = generateRandomToken(32);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + PASSWORD_RESET_TTL_MS).toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE password_resets SET consumed_at = $1 WHERE user_id = $2 AND consumed_at IS NULL`,
      [nowIso, identity.user_id],
    );
    await tx.execute(
      `INSERT INTO password_resets (id, user_id, token_hash, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, NULL, $5)`,
      [`rst_${crypto.randomUUID().replace(/-/g, '')}`, identity.user_id, sha256Hex(token), expiresIso, nowIso],
    );
  });

  return {found: true, email: identity.primary_email, handle: identity.handle, token};
}

export async function resetPasswordWithToken(
  db: MapleDatabase,
  input: {token: string; newPassword: string},
): Promise<{ok: true; userId: string} | {ok: false; status: number; error: string}> {
  if (!input.token || input.token.length < 16) {
    return {ok: false, status: 400, error: 'Invalid password reset token.'};
  }
  const passwordCheck = validatePasswordPolicy(input.newPassword);
  if (!passwordCheck.ok) {
    return {ok: false, status: 400, error: passwordCheck.error};
  }

  const tokenHash = sha256Hex(input.token.trim());
  const record = await db.queryOne<{
    id: string;
    user_id: string;
    expires_at: string;
    consumed_at: string | null;
  }>(
    `SELECT id, user_id, expires_at, consumed_at
     FROM password_resets
     WHERE token_hash = $1`,
    [tokenHash],
  );

  if (!record || record.consumed_at) {
    return {ok: false, status: 400, error: 'This password reset link is invalid or has already been used.'};
  }
  if (Date.parse(record.expires_at) <= Date.now()) {
    return {ok: false, status: 400, error: 'This password reset link has expired.'};
  }

  const newHash = await hashPassword(input.newPassword);
  const nowIso = new Date().toISOString();

  const consumed = await db.transaction(async (tx) => {
    const claim = await tx.execute(
      `UPDATE password_resets SET consumed_at = $1 WHERE id = $2 AND consumed_at IS NULL`,
      [nowIso, record.id],
    );
    if (claim.rowCount === 0) return false;
    await tx.execute(
      `UPDATE auth_identities SET password_hash = $1, updated_at = $2 WHERE user_id = $3 AND provider = 'email'`,
      [newHash, nowIso, record.user_id],
    );
    await tx.execute(
      `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
      [nowIso, record.user_id],
    );
    return true;
  });
  if (!consumed) {
    return {ok: false, status: 400, error: 'This password reset link is invalid or has already been used.'};
  }

  return {ok: true, userId: record.user_id};
}

export async function changeOrSetEmailPassword(
  db: MapleDatabase,
  input: {
    userId: string;
    currentPassword?: string;
    newPassword: string;
    emailForOAuthOnlyAccount?: string;
    currentSessionId?: string;
    requireVerifiedStaffEmail?: boolean;
  },
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const passwordCheck = validatePasswordPolicy(input.newPassword);
  if (!passwordCheck.ok) {
    return {ok: false, status: 400, error: passwordCheck.error};
  }

  const emailIdentity = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at
     FROM auth_identities
     WHERE user_id = $1 AND provider = 'email'`,
    [input.userId],
  );

  const nowIso = new Date().toISOString();

  if (emailIdentity && emailIdentity.password_hash) {
    if (!input.currentPassword) {
      return {ok: false, status: 400, error: 'Enter your current password to confirm this change.'};
    }
    const matches = await verifyPassword(input.currentPassword, emailIdentity.password_hash);
    if (!matches) {
      return {ok: false, status: 401, error: 'Current password is incorrect.'};
    }

    const nextHash = await hashPassword(input.newPassword);
    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE auth_identities SET password_hash = $1, updated_at = $2 WHERE id = $3`,
        [nextHash, nowIso, emailIdentity.id],
      );
      if (input.currentSessionId) {
        await tx.execute(
          `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND id <> $3 AND revoked_at IS NULL`,
          [nowIso, input.userId, input.currentSessionId],
        );
      }
    });
  } else {
    const email = (input.emailForOAuthOnlyAccount ?? '').trim();
    const emailLower = email.toLowerCase();
    if (!isValidEmail(emailLower)) {
      return {ok: false, status: 400, error: 'Provide a valid email address to enable email login.'};
    }
    const conflict = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_users WHERE primary_email_lower = $1 AND id <> $2`,
      [emailLower, input.userId],
    );
    if (conflict) {
      return {ok: false, status: 409, error: 'That email address is already linked to another Maple Account.'};
    }
    const nextHash = await hashPassword(input.newPassword);
    const grantedRole = await resolveEmailGrantedRole(db, emailLower, undefined, {
      requireVerifiedStaffEmail: input.requireVerifiedStaffEmail,
      emailVerified: false,
    });
    await db.transaction(async (tx) => {
      await tx.execute(
        grantedRole
          ? `UPDATE maple_users
             SET primary_email = $1,
                 primary_email_lower = $2,
                 email_verified = 0,
                 role = CASE WHEN role = 'player' THEN $3 ELSE role END,
                 updated_at = $4
             WHERE id = $5`
          : `UPDATE maple_users
             SET primary_email = $1,
                 primary_email_lower = $2,
                 email_verified = 0,
                 updated_at = $3
             WHERE id = $4`,
        grantedRole
          ? [email, emailLower, grantedRole, nowIso, input.userId]
          : [email, emailLower, nowIso, input.userId],
      );
      await tx.execute(
        `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
         VALUES ($1, $2, 'email', $3, $4, $5, 0, $6, $7)`,
        [`auth_${crypto.randomUUID().replace(/-/g, '')}`, input.userId, emailLower, emailLower, nextHash, nowIso, nowIso],
      );
    });
  }

  const account = await getAccountViewByUserId(db, input.userId);
  if (!account) {
    return {ok: false, status: 404, error: 'Account not found.'};
  }
  return {ok: true, account};
}

export async function updateHandle(
  db: MapleDatabase,
  userId: string,
  nextRawHandle: string,
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const cleaned = normalizeHandle(nextRawHandle);
  if (!isValidHandle(cleaned)) {
    return {
      ok: false,
      status: 400,
      error: 'Handle must be 3–24 characters using letters, numbers, _, -, or .',
    };
  }

  const conflict = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_users WHERE handle_lower = $1 AND id <> $2`,
    [cleaned.toLowerCase(), userId],
  );
  if (conflict) {
    return {ok: false, status: 409, error: 'That Maple username is already in use.'};
  }

  await db.execute(`UPDATE maple_users SET handle = $1, handle_lower = $2, updated_at = $3 WHERE id = $4`, [
    cleaned,
    cleaned.toLowerCase(),
    new Date().toISOString(),
    userId,
  ]);

  const account = await getAccountViewByUserId(db, userId);
  if (!account) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }
  return {ok: true, account};
}

export async function createOAuthStateRecord(
  db: MapleDatabase,
  secret: string,
  params: {
    provider: 'discord' | 'microsoft';
    mode: 'login' | 'link';
    userId: string | null;
    redirectUri: string;
    codeVerifier: string;
    nonce?: string | null;
  },
): Promise<{state: string; bindingCookie: string}> {
  const state = generateRandomToken(32);
  const bindingCookie = generateRandomToken(32);
  const now = new Date();
  const expiresAtIso = new Date(now.getTime() + OAUTH_STATE_TTL_MS).toISOString();
  const nonceHash = params.nonce ? sha256Hex(params.nonce) : null;

  await db.execute(
    `INSERT INTO oauth_states (state_hash, provider, mode, code_verifier_enc, user_id, session_binding_hash, redirect_uri, nonce_hash, expires_at, consumed_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10)`,
    [
      sha256Hex(state),
      params.provider,
      params.mode,
      encryptSensitiveText(params.codeVerifier, secret),
      params.userId,
      sha256Hex(bindingCookie),
      params.redirectUri,
      nonceHash,
      expiresAtIso,
      now.toISOString(),
    ],
  );

  return {state, bindingCookie};
}

export async function consumeOAuthStateRecord(
  db: MapleDatabase,
  secret: string,
  params: {
    provider: 'discord' | 'microsoft';
    state: string;
    bindingCookie: string | undefined;
    currentSessionUserId: string | null;
  },
): Promise<
  | {
      ok: true;
      mode: 'login' | 'link';
      userId: string | null;
      codeVerifier: string;
      redirectUri: string;
      nonceHash: string | null;
    }
  | {ok: false; error: string}
> {
  if (!params.state || !params.bindingCookie) {
    return {ok: false, error: 'Missing OAuth state or browser security cookie.'};
  }

  const stateHash = sha256Hex(params.state);
  const row = await db.queryOne<OAuthStateRow>(
    `SELECT state_hash, provider, mode, code_verifier_enc, user_id, session_binding_hash, redirect_uri, nonce_hash, expires_at, consumed_at
     FROM oauth_states
     WHERE state_hash = $1`,
    [stateHash],
  );

  if (!row || row.provider !== params.provider || row.consumed_at) {
    return {ok: false, error: 'Invalid or already consumed OAuth state.'};
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return {ok: false, error: 'OAuth authorization session expired. Please try again.'};
  }

  const expectedBind = Buffer.from(row.session_binding_hash, 'hex');
  const actualBind = Buffer.from(sha256Hex(params.bindingCookie), 'hex');
  if (expectedBind.length !== actualBind.length || !crypto.timingSafeEqual(expectedBind, actualBind)) {
    return {ok: false, error: 'OAuth browser session mismatch (CSRF check failed).'};
  }

  if (row.mode === 'link') {
    if (!row.user_id || !params.currentSessionUserId || row.user_id !== params.currentSessionUserId) {
      return {ok: false, error: 'Authenticated Maple Account session changed before OAuth completed.'};
    }
  }

  const codeVerifier = decryptSensitiveText(row.code_verifier_enc, secret);
  if (!codeVerifier) {
    return {ok: false, error: 'Unable to validate PKCE verifier.'};
  }

  const updated = await db.execute(
    `UPDATE oauth_states SET consumed_at = $1 WHERE state_hash = $2 AND consumed_at IS NULL`,
    [new Date().toISOString(), stateHash],
  );
  if (updated.rowCount !== 1) {
    return {ok: false, error: 'OAuth state already consumed.'};
  }

  return {
    ok: true,
    mode: row.mode,
    userId: row.user_id,
    codeVerifier,
    redirectUri: row.redirect_uri,
    nonceHash: typeof row.nonce_hash === 'string' && row.nonce_hash ? row.nonce_hash : null,
  };
}

async function generateUniqueHandleFromSeed(exec: SqlExecutor, seed: string): Promise<string> {
  const sanitized = seed.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 18);
  const base = sanitized.length >= 3 ? sanitized : 'MaplePlayer';
  const candidate = base;
  const firstConflict = await exec.queryOne<{id: string}>(
    `SELECT id FROM maple_users WHERE handle_lower = $1`,
    [candidate.toLowerCase()],
  );
  if (!firstConflict) return candidate;

  for (let i = 0; i < 10; i++) {
    const suffix = crypto.randomBytes(2).toString('hex');
    const next = `${base.slice(0, 19)}_${suffix}`;
    const conflict = await exec.queryOne<{id: string}>(
      `SELECT id FROM maple_users WHERE handle_lower = $1`,
      [next.toLowerCase()],
    );
    if (!conflict) return next;
  }
  return `player_${crypto.randomBytes(4).toString('hex')}`;
}

export async function linkOrSignInWithDiscord(
  db: MapleDatabase,
  params: {
    mode: 'login' | 'link';
    sessionUserId: string | null;
    discordUserId: string;
    username: string;
    globalName: string;
    avatarUrl: string | null;
    guildsJoinAuthorized?: boolean;
    guildJoinStatus?: DiscordGuildJoinStatus;
    guildJoinError?: string | null;
    guildMemberVerified?: boolean;
  },
): Promise<{ok: true; userId: string; account: AccountView} | {ok: false; status: number; error: string}> {
  const existingLink = await db.queryOne<DiscordLinkRow>(
    `SELECT id, user_id, discord_user_id FROM linked_discord_identities WHERE discord_user_id = $1`,
    [params.discordUserId],
  );

  const existingAuth = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id FROM auth_identities WHERE provider = 'discord' AND provider_subject = $1`,
    [params.discordUserId],
  );

  const existingOwnerId = existingLink?.user_id ?? existingAuth?.user_id ?? null;
  const nowIso = new Date().toISOString();

  if (params.mode !== 'link') {
    return {
      ok: false,
      status: 403,
      error: 'Direct Discord sign-in is disabled. Sign in to your Maple Account first, then link your Discord account.',
    };
  }

  if (!params.sessionUserId) {
    return {ok: false, status: 401, error: 'Sign in to your Maple Account before linking Discord.'};
  }
  if (existingOwnerId && existingOwnerId !== params.sessionUserId) {
    return {
      ok: false,
      status: 409,
      error: 'This Discord account is already linked to a different Maple Account.',
    };
  }

  const userDiscord = await db.queryOne<DiscordLinkRow>(
    `SELECT id, discord_user_id, guild_member_verified, guilds_join_authorized, guild_join_status
     FROM linked_discord_identities WHERE user_id = $1`,
    [params.sessionUserId],
  );
  if (userDiscord && userDiscord.discord_user_id !== params.discordUserId) {
    return {
      ok: false,
      status: 409,
      error: 'Your Maple Account already has a different Discord account linked. Unlink it first.',
    };
  }

  const guildsJoinAuthorized =
    params.guildsJoinAuthorized !== undefined
      ? params.guildsJoinAuthorized
        ? 1
        : 0
      : userDiscord
        ? toBool(userDiscord.guilds_join_authorized)
          ? 1
          : 0
        : 0;
  const guildMemberVerified =
    params.guildMemberVerified !== undefined
      ? params.guildMemberVerified
        ? 1
        : 0
      : userDiscord
        ? toBool(userDiscord.guild_member_verified)
          ? 1
          : 0
        : 0;
  const guildJoinStatus =
    params.guildJoinStatus ??
    (userDiscord
      ? normalizeGuildJoinStatus(userDiscord.guild_join_status, guildMemberVerified === 1)
      : 'authorization_required');
  const guildJoinError = params.guildJoinError !== undefined ? params.guildJoinError : null;

  await db.transaction(async (tx) => {
    if (userDiscord) {
      await tx.execute(
        `UPDATE linked_discord_identities
         SET username = $1,
             global_name = $2,
             avatar_url = $3,
             guild_member_verified = $4,
             guilds_join_authorized = $5,
             guild_join_status = $6,
             guild_join_error = $7,
             guild_join_updated_at = $8,
             updated_at = $9
         WHERE user_id = $10`,
        [
          params.username,
          params.globalName,
          params.avatarUrl,
          guildMemberVerified,
          guildsJoinAuthorized,
          guildJoinStatus,
          guildJoinError,
          nowIso,
          nowIso,
          params.sessionUserId,
        ],
      );
    } else {
      await tx.execute(
        `INSERT INTO linked_discord_identities (
           id, user_id, discord_user_id, username, global_name, avatar_url,
           guild_member_verified, guilds_join_authorized, guild_join_status,
           guild_join_error, guild_join_updated_at, linked_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          `dsc_${crypto.randomUUID().replace(/-/g, '')}`,
          params.sessionUserId,
          params.discordUserId,
          params.username,
          params.globalName,
          params.avatarUrl,
          guildMemberVerified,
          guildsJoinAuthorized,
          guildJoinStatus,
          guildJoinError,
          nowIso,
          nowIso,
          nowIso,
        ],
      );
    }
  });

  const account = await getAccountViewByUserId(db, params.sessionUserId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, userId: params.sessionUserId, account};
}

export async function updateDiscordGuildJoinOutcome(
  db: MapleDatabase,
  params: {
    userId: string;
    guildsJoinAuthorized: boolean;
    guildMemberVerified: boolean;
    guildJoinStatus: DiscordGuildJoinStatus;
    guildJoinError: string | null;
  },
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE linked_discord_identities
     SET guild_member_verified = $1,
         guilds_join_authorized = $2,
         guild_join_status = $3,
         guild_join_error = $4,
         guild_join_updated_at = $5,
         updated_at = $6
     WHERE user_id = $7`,
    [
      params.guildMemberVerified ? 1 : 0,
      params.guildsJoinAuthorized ? 1 : 0,
      params.guildJoinStatus,
      params.guildJoinError,
      nowIso,
      nowIso,
      params.userId,
    ],
  );
}

export async function linkOrSignInWithMicrosoftAndMinecraft(
  db: MapleDatabase,
  params: {
    mode: 'login' | 'link';
    sessionUserId: string | null;
    microsoftSubject: string;
    minecraftUuid: string;
    username: string;
    skinUrl: string;
    skinVariant: 'classic' | 'slim';
  },
): Promise<
  | {ok: true; userId: string; account: AccountView; createdAccount: boolean}
  | {ok: false; status: number; error: string}
> {
  const normalizedUuid = normalizeMinecraftUuid(params.minecraftUuid);
  const existingByUuid = await db.queryOne<MinecraftLinkRow>(
    `SELECT id, user_id, minecraft_uuid, microsoft_subject FROM linked_minecraft_identities WHERE minecraft_uuid = $1`,
    [normalizedUuid],
  );
  const existingByMsSubject = await db.queryOne<MinecraftLinkRow>(
    `SELECT id, user_id, minecraft_uuid, microsoft_subject FROM linked_minecraft_identities WHERE microsoft_subject = $1`,
    [params.microsoftSubject],
  );
  const existingAuth = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id FROM auth_identities WHERE provider = 'microsoft' AND provider_subject = $1`,
    [params.microsoftSubject],
  );

  const existingOwnerId =
    existingByUuid?.user_id ?? existingByMsSubject?.user_id ?? existingAuth?.user_id ?? null;
  const nowIso = new Date().toISOString();

  if (params.mode === 'link') {
    if (!params.sessionUserId) {
      return {
        ok: false,
        status: 401,
        error: 'Sign in to your Maple Account before connecting Minecraft.',
      };
    }
    if (existingOwnerId && existingOwnerId !== params.sessionUserId) {
      await logIdentityOwnershipAudit(db, {
        eventType: 'unauthorized_reassignment_blocked',
        userId: params.sessionUserId,
        minecraftUuid: normalizedUuid,
        microsoftSubject: params.microsoftSubject,
        username: params.username,
        actorUserId: params.sessionUserId,
        details: {existingOwnerId, mode: 'link'},
      });
      return {
        ok: false,
        status: 409,
        error: 'This Microsoft / Minecraft Java account is already linked to another Maple Account.',
      };
    }

    const userMinecraft = await db.queryOne<MinecraftLinkRow>(
      `SELECT id, minecraft_uuid FROM linked_minecraft_identities WHERE user_id = $1`,
      [params.sessionUserId],
    );
    if (
      userMinecraft &&
      normalizeMinecraftUuid(userMinecraft.minecraft_uuid) !== normalizedUuid
    ) {
      await logIdentityOwnershipAudit(db, {
        eventType: 'unauthorized_reassignment_blocked',
        userId: params.sessionUserId,
        minecraftUuid: normalizedUuid,
        microsoftSubject: params.microsoftSubject,
        username: params.username,
        actorUserId: params.sessionUserId,
        details: {
          existingLinkedUuid: normalizeMinecraftUuid(userMinecraft.minecraft_uuid),
          mode: 'link',
        },
      });
      return {
        ok: false,
        status: 409,
        error: 'Your Maple Account already has another Minecraft Java profile linked. Unlink it first.',
      };
    }

    await db.transaction(async (tx) => {
      if (userMinecraft) {
        await tx.execute(
          `UPDATE linked_minecraft_identities
           SET microsoft_subject = $1, current_username = $2, skin_url = $3, skin_variant = $4, ownership_verified = 1, updated_at = $5
           WHERE user_id = $6`,
          [
            params.microsoftSubject,
            params.username,
            params.skinUrl,
            params.skinVariant,
            nowIso,
            params.sessionUserId,
          ],
        );
      } else {
        await tx.execute(
          `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9)`,
          [
            `mc_${crypto.randomUUID().replace(/-/g, '')}`,
            params.sessionUserId,
            params.microsoftSubject,
            normalizedUuid,
            params.username,
            params.skinUrl,
            params.skinVariant,
            nowIso,
            nowIso,
          ],
        );
      }

      await ensureMinecraftEntitlementRow(tx, {
        minecraftUuid: normalizedUuid,
        username: params.username,
        skinUrl: params.skinUrl,
        skinVariant: params.skinVariant,
        nowIso,
      });

      const userHasMsAuth = await tx.queryOne<{id: string}>(
        `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft'`,
        [params.sessionUserId],
      );
      if (existingAuth) {
        await tx.execute(
          `UPDATE auth_identities SET provider_label = $1, updated_at = $2 WHERE id = $3`,
          [params.username, nowIso, existingAuth.id],
        );
      } else if (userHasMsAuth) {
        await tx.execute(
          `UPDATE auth_identities SET provider_subject = $1, provider_label = $2, verified = 1, updated_at = $3 WHERE id = $4`,
          [params.microsoftSubject, params.username, nowIso, userHasMsAuth.id],
        );
      } else {
        await tx.execute(
          `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
           VALUES ($1, $2, 'microsoft', $3, $4, NULL, 1, $5, $6)`,
          [
            `auth_${crypto.randomUUID().replace(/-/g, '')}`,
            params.sessionUserId,
            params.microsoftSubject,
            params.username,
            nowIso,
            nowIso,
          ],
        );
      }

      await logIdentityOwnershipAudit(tx, {
        eventType: 'minecraft_verified_link',
        userId: params.sessionUserId,
        minecraftUuid: normalizedUuid,
        microsoftSubject: params.microsoftSubject,
        username: params.username,
        actorUserId: params.sessionUserId,
        details: {mode: 'link'},
      });
    });

    const account = await getAccountViewByUserId(db, params.sessionUserId);
    if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
    return {ok: true, userId: params.sessionUserId, account, createdAccount: false};
  }

  // mode === 'login': resolve any Maple Account already linked with this Minecraft or Microsoft account; never auto-merge solely by email
  // If Microsoft subject resolved to user B while Minecraft UUID already belongs to user A, protect existing UUID ownership.
  if (
    existingByUuid &&
    existingByMsSubject &&
    existingByUuid.user_id !== existingByMsSubject.user_id
  ) {
    return {
      ok: false,
      status: 409,
      error:
        'Identity conflict detected between Microsoft and Minecraft links. Please sign in with email and resolve linked identities.',
    };
  }

  let targetUserId = existingOwnerId;
  const createdAccount = !targetUserId;

  await db.transaction(async (tx) => {
    if (!targetUserId) {
      targetUserId = generateUserId();
      const shortId = generateMapleShortId();
      const handle = await generateUniqueHandleFromSeed(tx, params.username);
      await tx.execute(
        `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, maple_account_completed_at, shards_balance, pending_shards_balance, created_at, updated_at)
         VALUES ($1, $6, $2, $3, NULL, NULL, 0, 0, NULL, 0, 0, $4, $5)`,
        [targetUserId, handle, handle.toLowerCase(), nowIso, nowIso, shortId],
      );
    }

    const authBySubject = await tx.queryOne<{id: string; user_id: string}>(
      `SELECT id, user_id FROM auth_identities WHERE provider = 'microsoft' AND provider_subject = $1`,
      [params.microsoftSubject],
    );
    const authByUser = await tx.queryOne<{id: string; provider_subject: string}>(
      `SELECT id, provider_subject FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft'`,
      [targetUserId],
    );

    if (authBySubject) {
      if (authBySubject.user_id === targetUserId) {
        await tx.execute(
          `UPDATE auth_identities SET provider_label = $1, verified = 1, updated_at = $2 WHERE id = $3`,
          [params.username, nowIso, authBySubject.id],
        );
      } else {
        const stubHasLinks = await tx.queryOne<{cnt: number | string}>(
          `SELECT (
             (SELECT COUNT(*) FROM auth_identities WHERE user_id = $1 AND provider != 'microsoft') +
             (SELECT COUNT(*) FROM linked_minecraft_identities WHERE user_id = $1) +
             (SELECT COUNT(*) FROM linked_discord_identities WHERE user_id = $1) +
             (SELECT COUNT(*) FROM payment_records WHERE user_id = $1)
           ) AS cnt`,
          [authBySubject.user_id],
        );
        if (!authByUser && Number(stubHasLinks?.cnt ?? 0) === 0) {
          await tx.execute(
            `UPDATE auth_identities SET user_id = $1, provider_label = $2, verified = 1, updated_at = $3 WHERE id = $4`,
            [targetUserId, params.username, nowIso, authBySubject.id],
          );
        }
      }
    } else if (authByUser) {
      await tx.execute(
        `UPDATE auth_identities SET provider_subject = $1, provider_label = $2, verified = 1, updated_at = $3 WHERE id = $4`,
        [params.microsoftSubject, params.username, nowIso, authByUser.id],
      );
    } else {
      await tx.execute(
        `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
         VALUES ($1, $2, 'microsoft', $3, $4, NULL, 1, $5, $6)`,
        [
          `auth_${crypto.randomUUID().replace(/-/g, '')}`,
          targetUserId,
          params.microsoftSubject,
          params.username,
          nowIso,
          nowIso,
        ],
      );
    }

    const linkRow = await tx.queryOne<{
      id: string;
      microsoft_subject: string;
      minecraft_uuid: string;
    }>(
      `SELECT id, microsoft_subject, minecraft_uuid FROM linked_minecraft_identities WHERE user_id = $1`,
      [targetUserId],
    );
    if (!linkRow) {
      await tx.execute(
        `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9)`,
        [
          `mc_${crypto.randomUUID().replace(/-/g, '')}`,
          targetUserId,
          params.microsoftSubject,
          normalizedUuid,
          params.username,
          params.skinUrl,
          params.skinVariant,
          nowIso,
          nowIso,
        ],
      );
    } else if (normalizeMinecraftUuid(linkRow.minecraft_uuid) === normalizedUuid) {
      const canSyncSubject =
        !existingByMsSubject || existingByMsSubject.user_id === targetUserId;
      await tx.execute(
        `UPDATE linked_minecraft_identities
         SET microsoft_subject = $1, current_username = $2, skin_url = $3, skin_variant = $4, ownership_verified = 1, updated_at = $5
         WHERE user_id = $6`,
        [
          canSyncSubject ? params.microsoftSubject : linkRow.microsoft_subject,
          params.username,
          params.skinUrl,
          params.skinVariant,
          nowIso,
          targetUserId,
        ],
      );
    } else {
      throw new Error('MINECRAFT_UUID_MISMATCH');
    }

    await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: normalizedUuid,
      username: params.username,
      skinUrl: params.skinUrl,
      skinVariant: params.skinVariant,
      nowIso,
    });

    await logIdentityOwnershipAudit(tx, {
      eventType: createdAccount ? 'microsoft_login_created_uncompleted' : 'microsoft_login_verified',
      userId: targetUserId,
      minecraftUuid: normalizedUuid,
      microsoftSubject: params.microsoftSubject,
      username: params.username,
      actorUserId: targetUserId,
      details: {createdAccount},
    });
  }).catch((err: unknown) => {
    if (err instanceof Error && err.message === 'MINECRAFT_UUID_MISMATCH') {
      return 'MISMATCH' as const;
    }
    throw err;
  });

  if (!targetUserId) {
    return {ok: false, status: 500, error: 'Could not resolve Microsoft login account.'};
  }
  const account = await getAccountViewByUserId(db, targetUserId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  if (
    account.linkedMinecraft &&
    normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid) !== normalizedUuid
  ) {
    return {
      ok: false,
      status: 409,
      error:
        'This Microsoft sign-in resolved to a Maple Account already linked to a different Minecraft UUID. Purchases are never transferred across UUIDs automatically.',
    };
  }
  return {ok: true, userId: targetUserId, account, createdAccount};
}

export async function completeMapleAccount(
  db: MapleDatabase,
  input: {
    userId: string;
    handle?: string;
    email: string;
    password: string;
    staffEmails?: string[];
    requireVerifiedStaffEmail?: boolean;
  },
): Promise<
  | {ok: true; account: AccountView; verificationToken: string | null}
  | {ok: false; status: number; error: string}
> {
  const email = input.email.trim();
  const emailLower = email.toLowerCase();
  if (!isValidEmail(emailLower)) {
    return {ok: false, status: 400, error: 'Please enter a valid email address.'};
  }

  const passwordCheck = validatePasswordPolicy(input.password);
  if (!passwordCheck.ok) {
    return {ok: false, status: 400, error: passwordCheck.error};
  }

  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  let verificationToken: string | null = null;

  const outcome = await db.transaction(async (tx) => {
    const user = await tx.queryOne<UserRow>(
      `SELECT id, handle, handle_lower, primary_email, primary_email_lower, email_verified,
              maple_account_completed, role, account_status
       FROM maple_users
       WHERE id = $1${lockClause}`,
      [input.userId],
    );
    if (!user) {
      return {ok: false as const, status: 404, error: 'Maple Account not found.'};
    }

    let nextHandle = user.handle;
    if (input.handle && input.handle.trim()) {
      const candidate = normalizeHandle(input.handle);
      if (!isValidHandle(candidate)) {
        return {
          ok: false as const,
          status: 400,
          error:
            'Handle must be 3–24 characters using letters, numbers, underscores, hyphens, or periods.',
        };
      }
      if (candidate.toLowerCase() !== user.handle_lower) {
        const dupHandle = await tx.queryOne<{id: string}>(
          `SELECT id FROM maple_users WHERE handle_lower = $1 AND id <> $2`,
          [candidate.toLowerCase(), user.id],
        );
        if (dupHandle) {
          return {ok: false as const, status: 409, error: 'That Maple username is already taken.'};
        }
      }
      nextHandle = candidate;
    }

    const dupEmailUser = await tx.queryOne<{id: string}>(
      `SELECT id FROM maple_users WHERE primary_email_lower = $1 AND id <> $2`,
      [emailLower, user.id],
    );
    const dupEmailAuth = await tx.queryOne<{id: string}>(
      `SELECT id FROM auth_identities WHERE provider = 'email' AND provider_subject = $1 AND user_id <> $2`,
      [emailLower, user.id],
    );
    if (dupEmailUser || dupEmailAuth) {
      return {
        ok: false as const,
        status: 409,
        error: 'An account with this email address already exists.',
      };
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const passwordHash = await hashPassword(input.password);
    const emailChanged = user.primary_email_lower !== emailLower;
    const nextEmailVerified = emailChanged ? 0 : toBool(user.email_verified) ? 1 : 0;
    const grantedRole = await resolveEmailGrantedRole(tx, emailLower, input.staffEmails, {
      requireVerifiedStaffEmail: input.requireVerifiedStaffEmail,
      emailVerified: nextEmailVerified === 1,
    });
    const nextRole: MapleUserRole =
      grantedRole && !isStaffRole(normalizeRole(user.role))
        ? grantedRole
        : normalizeRole(user.role);

    await tx.execute(
      `UPDATE maple_users
       SET handle = $1,
           handle_lower = $2,
           primary_email = $3,
           primary_email_lower = $4,
           email_verified = $5,
           role = $6,
           maple_account_completed = 1,
           maple_account_completed_at = COALESCE(maple_account_completed_at, $7),
           updated_at = $7
       WHERE id = $8`,
      [
        nextHandle,
        nextHandle.toLowerCase(),
        email,
        emailLower,
        nextEmailVerified,
        nextRole,
        nowIso,
        user.id,
      ],
    );

    const existingEmailAuth = await tx.queryOne<{id: string}>(
      `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'email'`,
      [user.id],
    );
    if (existingEmailAuth) {
      await tx.execute(
        `UPDATE auth_identities
         SET provider_subject = $1, provider_label = $1, password_hash = $2, verified = $3, updated_at = $4
         WHERE id = $5`,
        [emailLower, passwordHash, nextEmailVerified, nowIso, existingEmailAuth.id],
      );
    } else {
      await tx.execute(
        `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
         VALUES ($1, $2, 'email', $3, $3, $4, 0, $5, $6)`,
        [`auth_${crypto.randomUUID().replace(/-/g, '')}`, user.id, emailLower, passwordHash, nowIso, nowIso],
      );
    }

    if (nextEmailVerified === 0) {
      verificationToken = generateRandomToken(32);
      const verificationHash = sha256Hex(verificationToken);
      const verifyExpiresIso = new Date(now.getTime() + EMAIL_VERIFY_TTL_MS).toISOString();
      await tx.execute(
        `UPDATE email_verifications SET consumed_at = $1 WHERE user_id = $2 AND consumed_at IS NULL`,
        [nowIso, user.id],
      );
      await tx.execute(
        `INSERT INTO email_verifications (id, user_id, email_lower, token_hash, expires_at, consumed_at, created_at)
         VALUES ($1, $2, $3, $4, $5, NULL, $6)`,
        [
          `ver_${crypto.randomUUID().replace(/-/g, '')}`,
          user.id,
          emailLower,
          verificationHash,
          verifyExpiresIso,
          nowIso,
        ],
      );
    }

    await logIdentityOwnershipAudit(tx, {
      eventType: 'maple_account_completed',
      userId: user.id,
      actorUserId: user.id,
      details: {handle: nextHandle, emailDomain: emailLower.split('@')[1] ?? ''},
    });

    return {ok: true as const};
  });

  if (!outcome.ok) return outcome;
  const account = await getAccountViewByUserId(db, input.userId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, account, verificationToken};
}

export async function claimLegacyEntitlementsForUser(
  db: MapleDatabase,
  userId: string,
): Promise<
  | {
      ok: true;
      claimedCount: number;
      minecraftUuid: string;
      account: AccountView;
    }
  | {ok: false; status: number; error: string}
> {
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  const txResult = await db.transaction(async (tx) => {
    const linkRow = await tx.queryOne<{
      minecraft_uuid: string;
      current_username: string;
      skin_url: string;
      skin_variant: string;
      ownership_verified: number | boolean;
    }>(
      `SELECT minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified
       FROM linked_minecraft_identities
       WHERE user_id = $1`,
      [userId],
    );
    if (!linkRow || !toBool(linkRow.ownership_verified)) {
      return {
        ok: false as const,
        status: 403,
        error:
          'Link and verify your Minecraft: Java Edition account via Microsoft before claiming legacy purchases.',
      };
    }

    const mcUuid = await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: linkRow.minecraft_uuid,
      username: linkRow.current_username,
      skinUrl: linkRow.skin_url,
      skinVariant: linkRow.skin_variant,
    });

    const claims = await tx.queryAll<{
      id: string;
      source_user_id: string;
      claim_type: 'shards' | 'maple_plus' | 'cosmetic' | 'beta_access';
      shards_amount: number;
      pending_shards_amount: number;
      maple_plus_plan_id: string | null;
      maple_plus_expires_at: string | null;
      cosmetic_id: string | null;
      cosmetic_name: string | null;
      source_payment_id: string | null;
    }>(
      `SELECT id, source_user_id, claim_type, shards_amount, pending_shards_amount,
              maple_plus_plan_id, maple_plus_expires_at, cosmetic_id, cosmetic_name, source_payment_id
       FROM legacy_pending_entitlement_claims
       WHERE source_user_id = $1 AND status = 'pending_claim'${lockClause}`,
      [userId],
    );

    if (claims.length === 0) {
      return {ok: true as const, claimedCount: 0, minecraftUuid: mcUuid};
    }

    const ent = await tx.queryOne<{
      shards_balance: number;
      pending_shards_balance: number;
      maple_plus: number | boolean;
      maple_plus_plan_id: string | null;
      maple_plus_expires_at: string | null;
      beta_access: number | boolean;
    }>(
      `SELECT shards_balance, pending_shards_balance, maple_plus, maple_plus_plan_id, maple_plus_expires_at, beta_access
       FROM minecraft_entitlements
       WHERE minecraft_uuid = $1${lockClause}`,
      [mcUuid],
    );

    let nextShards = Number(ent?.shards_balance ?? 0);
    let nextPendingShards = Number(ent?.pending_shards_balance ?? 0);
    let nextBeta = toBool(ent?.beta_access);
    let nextPlusPlan = ent?.maple_plus_plan_id ?? null;
    let nextPlusExpires = ent?.maple_plus_expires_at ?? null;
    let nextPlusActive = isMaplePlusActive(nextPlusExpires, ent?.maple_plus);

    const nowIso = new Date().toISOString();
    let claimedCount = 0;

    for (const c of claims) {
      const updated = await tx.execute(
        `UPDATE legacy_pending_entitlement_claims
         SET status = 'claimed', claimed_minecraft_uuid = $1, claimed_at = $2, updated_at = $2
         WHERE id = $3 AND source_user_id = $4 AND status = 'pending_claim'`,
        [mcUuid, nowIso, c.id, userId],
      );
      if (updated.rowCount !== 1) continue;
      claimedCount += 1;

      if (c.claim_type === 'shards') {
        const delta = Number(c.shards_amount ?? 0);
        const pendingDelta = Number(c.pending_shards_amount ?? 0);
        nextShards += delta;
        nextPendingShards += pendingDelta;
        if (delta !== 0) {
          await tx.execute(
            `INSERT INTO minecraft_shards_ledger (
               id, minecraft_uuid, initiated_by_user_id, payment_record_id,
               entry_type, delta_shards, balance_after, reference_id, description, created_at
             )
             VALUES ($1, $2, $3, NULL, 'legacy_claim', $4, $5, $6, $7, $8)`,
            [
              `mcled_${crypto.randomUUID().replace(/-/g, '')}`,
              mcUuid,
              userId,
              delta,
              nextShards,
              c.id,
              'Redeemed pre-migration legacy Maple Shards balance',
              nowIso,
            ],
          );
        }
      } else if (c.claim_type === 'maple_plus') {
        const currentMs = nextPlusExpires ? Date.parse(nextPlusExpires) : 0;
        const claimMs = c.maple_plus_expires_at ? Date.parse(c.maple_plus_expires_at) : 0;
        if (claimMs > Date.now() && claimMs > currentMs) {
          nextPlusExpires = c.maple_plus_expires_at;
          nextPlusPlan = c.maple_plus_plan_id ?? nextPlusPlan ?? '3m';
          nextPlusActive = true;
        }
      } else if (c.claim_type === 'beta_access') {
        nextBeta = true;
      } else if (c.claim_type === 'cosmetic' && c.cosmetic_id && c.cosmetic_name) {
        await tx.execute(
          `INSERT INTO minecraft_owned_cosmetics (
             id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
             texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
           )
           VALUES ($1, $2, $3, $4, 'cosmetic', 0, NULL, $5, NULL, 'active', $6, NULL)
           ON CONFLICT (minecraft_uuid, cosmetic_id) DO UPDATE SET status = 'active', revoked_at = NULL`,
          [
            `mcos_${crypto.randomUUID().replace(/-/g, '')}`,
            mcUuid,
            c.cosmetic_id,
            c.cosmetic_name,
            c.source_payment_id,
            nowIso,
          ],
        );
      }
    }

    await tx.execute(
      `UPDATE minecraft_entitlements
       SET shards_balance = $1,
           pending_shards_balance = $2,
           beta_access = $3,
           maple_plus = $4,
           maple_plus_plan_id = $5,
           maple_plus_expires_at = $6,
           updated_at = $7
       WHERE minecraft_uuid = $8`,
      [
        nextShards,
        nextPendingShards,
        nextBeta ? 1 : 0,
        nextPlusActive ? 1 : 0,
        nextPlusPlan,
        nextPlusExpires,
        nowIso,
        mcUuid,
      ],
    );

    if (claimedCount > 0) {
      await tx.execute(
        `UPDATE maple_users
         SET shards_balance = 0, pending_shards_balance = 0, beta_access = 0,
             maple_plus = 0, maple_plus_plan_id = NULL, maple_plus_expires_at = NULL, updated_at = $1
         WHERE id = $2`,
        [nowIso, userId],
      );
      await logIdentityOwnershipAudit(tx, {
        eventType: 'legacy_claims_redeemed',
        userId,
        minecraftUuid: mcUuid,
        actorUserId: userId,
        details: {claimedCount},
      });
    }

    return {ok: true as const, claimedCount, minecraftUuid: mcUuid};
  });

  if (!txResult.ok) return txResult;
  const account = await getAccountViewByUserId(db, userId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {
    ok: true,
    claimedCount: txResult.claimedCount,
    minecraftUuid: txResult.minecraftUuid,
    account,
  };
}

export async function equipCosmeticForMinecraftUuid(
  db: MapleDatabase,
  minecraftUuid: string,
  cosmeticId: string,
  equipped: boolean,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const normalizedUuid = normalizeMinecraftUuid(minecraftUuid);
  const cleanKey = cosmeticId.trim();
  const nowIso = new Date().toISOString();
  let target = await db.queryOne<{id: string; kind: string; status: string}>(
    `SELECT id, kind, status
     FROM minecraft_owned_cosmetics
     WHERE minecraft_uuid = $1 AND cosmetic_id = $2
       AND (expires_at IS NULL OR expires_at > $3)`,
    [normalizedUuid, cleanKey, nowIso],
  );
  if (!target && cleanKey) {
    const catalogMatch = await db.queryOne<{id: string}>(
      `SELECT id FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
      [cleanKey],
    );
    if (catalogMatch && catalogMatch.id !== cleanKey) {
      target = await db.queryOne<{id: string; kind: string; status: string}>(
        `SELECT id, kind, status
         FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND cosmetic_id = $2
           AND (expires_at IS NULL OR expires_at > $3)`,
        [normalizedUuid, catalogMatch.id, nowIso],
      );
    }
  }
  if (!target || target.status !== 'active') {
    return {
      ok: false,
      status: 404,
      error: 'This cosmetic is not owned by the verified Minecraft account.',
    };
  }

  await db.transaction(async (tx) => {
    if (equipped && target.kind) {
      await tx.execute(
        `UPDATE minecraft_owned_cosmetics
         SET equipped = 0
         WHERE minecraft_uuid = $1 AND kind = $2 AND status = 'active'
           AND (expires_at IS NULL OR expires_at > $3)`,
        [normalizedUuid, target.kind, nowIso],
      );
    }
    await tx.execute(
      `UPDATE minecraft_owned_cosmetics
       SET equipped = $1
       WHERE id = $2 AND status = 'active'
         AND (expires_at IS NULL OR expires_at > $3)`,
      [equipped ? 1 : 0, target.id, nowIso],
    );
  });

  return {ok: true};
}

export async function signInWithMicrosoftIdentityOnly(
  db: MapleDatabase,
  params: {
    microsoftSubject: string;
    microsoftLabel: string;
  },
): Promise<{ok: true; userId: string; account: AccountView} | {ok: false; status: number; error: string}> {
  const existingAuth = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id FROM auth_identities WHERE provider = 'microsoft' AND provider_subject = $1`,
    [params.microsoftSubject],
  );
  const existingMc = await db.queryOne<MinecraftLinkRow>(
    `SELECT id, user_id FROM linked_minecraft_identities WHERE microsoft_subject = $1`,
    [params.microsoftSubject],
  );

  let targetUserId = existingAuth?.user_id ?? existingMc?.user_id ?? null;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (!targetUserId) {
      targetUserId = generateUserId();
      const shortId = generateMapleShortId();
      const seed = params.microsoftLabel.split('@')[0] || 'MaplePlayer';
      const handle = await generateUniqueHandleFromSeed(tx, seed);
      await tx.execute(
        `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, shards_balance, pending_shards_balance, created_at, updated_at)
         VALUES ($1, $6, $2, $3, NULL, NULL, 0, 0, 0, 0, $4, $5)`,
        [targetUserId, handle, handle.toLowerCase(), nowIso, nowIso, shortId],
      );
    }

    const authBySubject = await tx.queryOne<{id: string}>(
      `SELECT id FROM auth_identities WHERE provider = 'microsoft' AND provider_subject = $1`,
      [params.microsoftSubject],
    );
    const authByUser = await tx.queryOne<{id: string}>(
      `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft'`,
      [targetUserId],
    );
    if (!authBySubject && !authByUser) {
      await tx.execute(
        `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
         VALUES ($1, $2, 'microsoft', $3, $4, NULL, 1, $5, $6)`,
        [
          `auth_${crypto.randomUUID().replace(/-/g, '')}`,
          targetUserId,
          params.microsoftSubject,
          params.microsoftLabel,
          nowIso,
          nowIso,
        ],
      );
    } else if (authByUser && !authBySubject) {
      await tx.execute(
        `UPDATE auth_identities SET provider_subject = $1, provider_label = $2, updated_at = $3 WHERE id = $4`,
        [params.microsoftSubject, params.microsoftLabel, nowIso, authByUser.id],
      );
    }
  });

  if (!targetUserId) {
    return {ok: false, status: 500, error: 'Could not resolve Microsoft login account.'};
  }
  const account = await getAccountViewByUserId(db, targetUserId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, userId: targetUserId, account};
}

export async function unlinkDiscordIdentity(
  db: MapleDatabase,
  userId: string,
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const authCountRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM auth_identities WHERE user_id = $1`,
    [userId],
  );
  const discordAuth = await db.queryOne<{id: string}>(
    `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'discord'`,
    [userId],
  );
  const totalAuths = Number(authCountRow?.cnt ?? 0);
  if (discordAuth && totalAuths <= 1) {
    return {
      ok: false,
      status: 400,
      error: 'Add an email password or Microsoft sign-in before unlinking Discord so you do not lose access to your Maple Account.',
    };
  }

  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM linked_discord_identities WHERE user_id = $1`, [userId]);
    await tx.execute(`DELETE FROM auth_identities WHERE user_id = $1 AND provider = 'discord'`, [
      userId,
    ]);
  });

  const account = await getAccountViewByUserId(db, userId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, account};
}

export async function unlinkMinecraftIdentity(
  db: MapleDatabase,
  userId: string,
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const emailAuth = await db.queryOne<{id: string}>(
    `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'email'`,
    [userId],
  );
  if (!emailAuth) {
    return {
      ok: false,
      status: 400,
      error: 'Add an email and password before disconnecting Microsoft so you do not lose access to your Maple Account.',
    };
  }

  const existingMc = await db.queryOne<{minecraft_uuid: string; current_username: string}>(
    `SELECT minecraft_uuid, current_username FROM linked_minecraft_identities WHERE user_id = $1`,
    [userId],
  );

  await db.transaction(async (tx) => {
    if (existingMc) {
      await logIdentityOwnershipAudit(tx, {
        eventType: 'minecraft_unlinked',
        userId,
        minecraftUuid: existingMc.minecraft_uuid,
        username: existingMc.current_username,
        actorUserId: userId,
        details: {entitlementsPreservedOnUuid: true},
      });
    }
    await tx.execute(`UPDATE launcher_sessions SET user_id = NULL WHERE user_id = $1`, [userId]);
    await tx.execute(`DELETE FROM linked_minecraft_identities WHERE user_id = $1`, [userId]);
    await tx.execute(`DELETE FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft'`, [
      userId,
    ]);
  });

  const account = await getAccountViewByUserId(db, userId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, account};
}

export async function revokeMinecraftVerification(
  db: MapleDatabase,
  params: {userId?: string | null; microsoftSubject?: string | null},
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  let updated = false;
  if (params.userId) {
    const res = await db.execute(
      `UPDATE linked_minecraft_identities
       SET ownership_verified = 0, updated_at = $1
       WHERE user_id = $2 AND ownership_verified = 1`,
      [nowIso, params.userId],
    );
    if (res.rowCount > 0) updated = true;
  }
  if (params.microsoftSubject) {
    const res = await db.execute(
      `UPDATE linked_minecraft_identities
       SET ownership_verified = 0, updated_at = $1
       WHERE microsoft_subject = $2 AND ownership_verified = 1`,
      [nowIso, params.microsoftSubject],
    );
    if (res.rowCount > 0) updated = true;
  }
  if (updated) {
    await logIdentityOwnershipAudit(db, {
      eventType: 'minecraft_ownership_revoked',
      userId: params.userId ?? null,
      microsoftSubject: params.microsoftSubject ?? null,
      actorUserId: params.userId ?? null,
    });
  }
  return updated;
}

function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as {code?: unknown; message?: unknown};
  const code = String(e.code ?? '');
  const msg = String(e.message ?? '');
  return (
    code === '42P01' ||
    code === '42703' ||
    /no such table|no such column|does not exist/i.test(msg)
  );
}

async function execCleanupQuery(tx: SqlExecutor, sql: string, params: Parameters<SqlExecutor['execute']>[1]): Promise<void> {
  try {
    await tx.execute(sql, params);
  } catch (err) {
    if (isMissingRelationError(err)) {
      return;
    }
    throw err;
  }
}

export async function cleanupUserReferencesBeforeDelete(
  tx: SqlExecutor,
  params: {
    userId: string;
    primaryEmailLower: string | null;
    preserveMinecraftUuidData?: boolean;
  },
): Promise<void> {
  const {userId, primaryEmailLower} = params;
  const preserveMinecraftUuidData = params.preserveMinecraftUuidData !== false;
  const voterKey = `u_${userId}`;
  const tombstone = `deleted:${sha256Hex(userId).slice(0, 16)}`;

  const mcRow = await tx.queryOne<{minecraft_uuid: string; current_username: string}>(
    `SELECT minecraft_uuid, current_username FROM linked_minecraft_identities WHERE user_id = $1`,
    [userId],
  );
  await logIdentityOwnershipAudit(tx, {
    eventType: 'maple_account_deleted',
    userId: null,
    minecraftUuid: mcRow?.minecraft_uuid ?? null,
    username: mcRow?.current_username ?? null,
    details: {
      deletedUserRef: tombstone,
      uuidEntitlementsPreserved: Boolean(mcRow && preserveMinecraftUuidData),
    },
  });

  // Preserve Minecraft UUID playtime unless explicitly requested for full UUID purge.
  if (mcRow && !preserveMinecraftUuidData) {
    await deletePlaytime(tx, mcRow.minecraft_uuid);
  }

  // Tombstone NOT NULL audit/gift/invitation columns so historical records remain intact with zero orphans.
  const tombstoneColumns: [string, string][] = [
    ['admin_audit_logs', 'actor_user_id'],
    ['admin_audit_logs', 'target_user_id'],
    ['cosmetic_gift_records', 'sender_user_id'],
    ['role_assignment_audit_logs', 'actor_user_id'],
    ['maple_partnership_invitations', 'created_by_user_id'],
  ];
  for (const [table, col] of tombstoneColumns) {
    await execCleanupQuery(tx, `UPDATE ${table} SET ${col} = $1 WHERE ${col} = $2`, [
      tombstone,
      userId,
    ]);
  }

  // Null nullable user_id references across migrations 0001-0053 while preserving
  // financial records, purchases, cosmetics, partnerships, moderation history, and support logs.
  const nullableUserColumns: [string, string][] = [
    ['badge_ownership_history', 'actor_user_id'],
    ['client_pkce_codes', 'user_id'],
    ['community_announcements', 'created_by_user_id'],
    ['cosmetic_change_history', 'actor_user_id'],
    ['cosmetic_claim_campaigns', 'created_by_user_id'],
    ['cosmetic_claim_campaigns', 'updated_by_user_id'],
    ['cosmetic_claim_logs', 'user_id'],
    ['cosmetic_gift_records', 'recipient_user_id'],
    ['daily_reward_blacklist', 'user_id'],
    ['daily_reward_blacklist', 'created_by_user_id'],
    ['discord_bot_link_sessions', 'consumed_by_user_id'],
    ['financial_audit_logs', 'user_id'],
    ['identity_ownership_audit_logs', 'user_id'],
    ['identity_ownership_audit_logs', 'actor_user_id'],
    ['launcher_sessions', 'user_id'],
    ['maple_partnership_active', 'responsible_rep_user_id'],
    ['maple_partnership_agreement_acceptances', 'accepted_by_user_id'],
    ['maple_partnership_agreements', 'maple_approved_by_user_id'],
    ['maple_partnership_audit_logs', 'actor_user_id'],
    ['maple_partnership_documents', 'uploaded_by_user_id'],
    ['maple_partnership_form_submissions', 'reviewed_by_user_id'],
    ['maple_partnership_form_templates', 'created_by_user_id'],
    ['maple_partnership_invitations', 'maple_approved_by_user_id'],
    ['maple_partnership_messages', 'sender_user_id'],
    ['maple_partnership_negotiations', 'sender_user_id'],
    ['maple_partnership_notifications', 'recipient_user_id'],
    ['maple_partnership_organizations', 'assigned_rep_user_id'],
    ['maple_partnership_organizations', 'linked_partner_user_id'],
    ['maple_partnership_proposal_templates', 'created_by_user_id'],
    ['maple_partnership_proposal_versions', 'author_user_id'],
    ['maple_partnership_proposals', 'maple_approved_by_user_id'],
    ['maple_partnership_proposals', 'created_by_user_id'],
    ['maple_partnership_updates', 'author_user_id'],
    ['maple_punishment_evidences', 'added_by_user_id'],
    ['maple_punishments', 'target_user_id'],
    ['maple_punishments', 'issued_by_user_id'],
    ['maple_punishments', 'revoked_by_user_id'],
    ['maple_shard_packages', 'updated_by_user_id'],
    ['maple_social_reports', 'reviewed_by_user_id'],
    ['maple_team_members', 'user_id'],
    ['maple_team_members', 'created_by_user_id'],
    ['minecraft_entitlement_grants', 'granted_by_user_id'],
    ['minecraft_entitlement_grants', 'revoked_by_user_id'],
    ['minecraft_maple_plus_subscriptions', 'initiated_by_user_id'],
    ['minecraft_owned_badges', 'granted_by_user_id'],
    ['minecraft_owned_badges', 'revoked_by_user_id'],
    ['minecraft_primary_roles', 'user_id'],
    ['minecraft_primary_roles', 'assigned_by_user_id'],
    ['minecraft_secondary_roles', 'user_id'],
    ['minecraft_secondary_roles', 'assigned_by_user_id'],
    ['minecraft_secondary_roles', 'revoked_by_user_id'],
    ['minecraft_shards_ledger', 'initiated_by_user_id'],
    ['moderation_appeals', 'reviewed_by_user_id'],
    ['moderation_case_notes', 'author_user_id'],
    ['moderation_cases', 'moderator_user_id'],
    ['moderation_config_audit_logs', 'actor_user_id'],
    ['moderation_guild_configs', 'updated_by_user_id'],
    ['moderation_incident_actions', 'actor_user_id'],
    ['moderation_member_reports', 'linked_user_id'],
    ['moderation_member_reports', 'reviewed_by_user_id'],
    ['moderation_role_permissions', 'updated_by_user_id'],
    ['panel_access_emails', 'granted_by_user_id'],
    ['partner_badge_campaigns', 'created_by_user_id'],
    ['partner_badge_campaigns', 'updated_by_user_id'],
    ['partner_server_integrations', 'created_by_user_id'],
    ['partner_server_integrations', 'revoked_by_user_id'],
    ['partner_servers', 'created_by_user_id'],
    ['payment_records', 'user_id'],
    ['payment_records', 'initiated_by_user_id'],
    ['payment_records', 'reviewed_by_user_id'],
    ['platform_feature_flags', 'updated_by_user_id'],
    ['role_assignment_audit_logs', 'target_user_id'],
    ['site_homepage_config', 'updated_by_user_id'],
    ['store_cosmetic_catalog', 'created_by_user_id'],
    ['support_agent_icons', 'created_by_user_id'],
    ['support_attachments', 'uploader_user_id'],
    ['support_audit_logs', 'actor_user_id'],
    ['support_automation_rules', 'created_by_user_id'],
    ['support_canned_messages', 'created_by_user_id'],
    ['support_csat_feedback', 'user_id'],
    ['support_csat_feedback', 'agent_user_id'],
    ['support_customer_notes', 'author_user_id'],
    ['support_email_templates', 'updated_by_user_id'],
    ['support_kb_articles', 'author_user_id'],
    ['support_settings', 'updated_by_user_id'],
    ['support_ticket_activities', 'actor_user_id'],
    ['support_ticket_links', 'created_by_user_id'],
    ['support_ticket_messages', 'author_user_id'],
    ['support_tickets', 'user_id'],
    ['support_tickets', 'assigned_staff_id'],
    ['support_tickets', 'assigned_agent_id'],
    ['tebex_checkout_sessions', 'initiated_by_user_id'],
    ['tebex_product_mappings', 'updated_by_user_id'],
    ['tebex_webhook_events', 'user_id'],
  ];
  for (const [table, col] of nullableUserColumns) {
    await execCleanupQuery(tx, `UPDATE ${table} SET ${col} = NULL WHERE ${col} = $1`, [userId]);
  }

  // Delete personal ephemeral/account-scoped rows without touching financial or MC UUID history.
  const personalDeleteTables: [string, string][] = [
    ['maple_custom_statuses', 'user_id'],
    ['maple_daily_streaks', 'user_id'],
    ['maple_dashboard_notification_reads', 'user_id'],
    ['maple_partnership_staff_permissions', 'user_id'],
    ['user_social_links', 'user_id'],
  ];
  for (const [table, col] of personalDeleteTables) {
    await execCleanupQuery(tx, `DELETE FROM ${table} WHERE ${col} = $1`, [userId]);
  }
  await execCleanupQuery(
    tx,
    `UPDATE maple_partnership_staff_permissions SET granted_by_user_id = NULL WHERE granted_by_user_id = $1`,
    [userId],
  );

  const votedArticles = await tx.queryAll<{article_id: string}>(
    `SELECT DISTINCT article_id FROM support_kb_votes WHERE voter_key = $1`,
    [voterKey],
  );
  if (votedArticles.length > 0) {
    await tx.execute(`DELETE FROM support_kb_votes WHERE voter_key = $1`, [voterKey]);
    for (const row of votedArticles) {
      await tx.execute(
        `UPDATE support_kb_articles
         SET helpful_yes = (
               SELECT COUNT(*) FROM support_kb_votes v
               WHERE v.article_id = support_kb_articles.id AND v.vote = 'yes'
             ),
             helpful_no = (
               SELECT COUNT(*) FROM support_kb_votes v
               WHERE v.article_id = support_kb_articles.id AND v.vote = 'no'
             )
         WHERE id = $1`,
        [row.article_id],
      );
    }
  }

  if (primaryEmailLower) {
    await execCleanupQuery(tx, `DELETE FROM panel_access_emails WHERE email_lower = $1`, [
      primaryEmailLower,
    ]);
  }
}

export async function changeAccountEmail(
  db: MapleDatabase,
  input: {
    userId: string;
    newEmail: string;
    currentPassword?: string;
    currentSessionId?: string;
  },
): Promise<
  | {
      ok: true;
      account: AccountView;
      verificationToken: string;
      newEmail: string;
      previousEmail: string | null;
    }
  | {ok: false; status: number; error: string}
> {
  const newEmail = input.newEmail.trim();
  const newEmailLower = newEmail.toLowerCase();

  if (!isValidEmail(newEmailLower)) {
    return {ok: false, status: 400, error: 'Please enter a valid email address.'};
  }

  const user = await db.queryOne<UserRow>(
    `SELECT id, handle, primary_email, primary_email_lower, email_verified, role
     FROM maple_users
     WHERE id = $1`,
    [input.userId],
  );
  if (!user) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }

  if (user.primary_email_lower === newEmailLower) {
    return {ok: false, status: 400, error: 'That is already your current account email address.'};
  }

  const emailIdentity = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at
     FROM auth_identities
     WHERE user_id = $1 AND provider = 'email'`,
    [input.userId],
  );

  if (emailIdentity && emailIdentity.password_hash) {
    if (!input.currentPassword) {
      return {
        ok: false,
        status: 400,
        error: 'Enter your current password to confirm changing your email address.',
      };
    }
    const valid = await verifyPassword(input.currentPassword, emailIdentity.password_hash);
    if (!valid) {
      return {ok: false, status: 401, error: 'Current password is incorrect.'};
    }
  }

  const conflictingUser = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_users WHERE primary_email_lower = $1 AND id <> $2`,
    [newEmailLower, input.userId],
  );
  const conflictingIdentity = await db.queryOne<{id: string}>(
    `SELECT id FROM auth_identities WHERE provider = 'email' AND provider_subject = $1 AND user_id <> $2`,
    [newEmailLower, input.userId],
  );
  if (conflictingUser || conflictingIdentity) {
    return {
      ok: false,
      status: 409,
      error: 'That email address is already linked to another Maple Account.',
    };
  }

  const verificationToken = generateRandomToken(32);
  const verificationHash = sha256Hex(verificationToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const verifyExpiresIso = new Date(now.getTime() + EMAIL_VERIFY_TTL_MS).toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE maple_users
       SET primary_email = $1,
           primary_email_lower = $2,
           email_verified = 0,
           updated_at = $3
       WHERE id = $4`,
      [newEmail, newEmailLower, nowIso, input.userId],
    );

    if (emailIdentity) {
      await tx.execute(
        `UPDATE auth_identities
         SET provider_subject = $1,
             provider_label = $2,
             verified = 0,
             updated_at = $3
         WHERE id = $4`,
        [newEmailLower, newEmailLower, nowIso, emailIdentity.id],
      );
    }

    await tx.execute(
      `UPDATE email_verifications
       SET consumed_at = $1
       WHERE user_id = $2 AND consumed_at IS NULL`,
      [nowIso, input.userId],
    );

    await tx.execute(
      `INSERT INTO email_verifications (id, user_id, email_lower, token_hash, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6)`,
      [
        `ver_${crypto.randomUUID().replace(/-/g, '')}`,
        input.userId,
        newEmailLower,
        verificationHash,
        verifyExpiresIso,
        nowIso,
      ],
    );

    if (input.currentSessionId) {
      await tx.execute(
        `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND id <> $3 AND revoked_at IS NULL`,
        [nowIso, input.userId, input.currentSessionId],
      );
    }
  });

  const account = await getAccountViewByUserId(db, input.userId);
  if (!account) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }

  return {
    ok: true,
    account,
    verificationToken,
    newEmail,
    previousEmail: user.primary_email,
  };
}

export const ACCOUNT_DELETE_REAUTH_TTL_MS = 5 * 60 * 1000; // 5 minutes

function timingSafeSubjectEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export async function getLinkedMicrosoftSubjectForUser(
  exec: SqlExecutor,
  userId: string,
): Promise<string | null> {
  const authRow = await exec.queryOne<{provider_subject: string}>(
    `SELECT provider_subject FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft' LIMIT 1`,
    [userId],
  );
  if (authRow?.provider_subject?.trim()) {
    return authRow.provider_subject.trim();
  }
  const mcRow = await exec.queryOne<{microsoft_subject: string}>(
    `SELECT microsoft_subject FROM linked_minecraft_identities WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  return mcRow?.microsoft_subject?.trim() || null;
}

export async function createDeleteReauthIntent(
  db: MapleDatabase,
  params: {
    userId: string;
    state: string;
    expectedMicrosoftSubject: string;
  },
): Promise<{intentId: string; expiresAtIso: string}> {
  const intentId = `delreauth_${crypto.randomUUID().replace(/-/g, '')}`;
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + ACCOUNT_DELETE_REAUTH_TTL_MS).toISOString();
  const stateHash = sha256Hex(params.state);

  await db.transaction(async (tx) => {
    // Invalidate previous unconsumed deletion reauth intents for this user.
    await tx.execute(
      `UPDATE account_delete_reauth_intents SET consumed_at = $1 WHERE user_id = $2 AND consumed_at IS NULL`,
      [nowIso, params.userId],
    );
    await tx.execute(
      `INSERT INTO account_delete_reauth_intents (
         id, state_hash, user_id, expected_microsoft_subject,
         verification_token_hash, verified_microsoft_subject, verified_at,
         expires_at, consumed_at, created_at
       ) VALUES ($1, $2, $3, $4, NULL, NULL, NULL, $5, NULL, $6)`,
      [intentId, stateHash, params.userId, params.expectedMicrosoftSubject, expiresAtIso, nowIso],
    );
  });

  return {intentId, expiresAtIso};
}

export async function findDeleteReauthIntentByStateHash(
  db: MapleDatabase,
  rawState: string,
): Promise<{
  id: string;
  userId: string;
  expectedMicrosoftSubject: string;
  expiresAtIso: string;
  consumedAtIso: string | null;
} | null> {
  if (!rawState) return null;
  const row = await db.queryOne<{
    id: string;
    user_id: string;
    expected_microsoft_subject: string;
    expires_at: string;
    consumed_at: string | null;
  }>(
    `SELECT id, user_id, expected_microsoft_subject, expires_at, consumed_at
     FROM account_delete_reauth_intents
     WHERE state_hash = $1`,
    [sha256Hex(rawState)],
  );
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    expectedMicrosoftSubject: row.expected_microsoft_subject,
    expiresAtIso: row.expires_at,
    consumedAtIso: row.consumed_at ?? null,
  };
}

export async function completeDeleteReauthIntent(
  db: MapleDatabase,
  params: {
    intentId: string;
    expectedUserId: string;
    verifiedMicrosoftSubject: string;
  },
): Promise<
  | {ok: true; reauthToken: string; expiresAtIso: string}
  | {ok: false; status: number; error: string}
> {
  const row = await db.queryOne<{
    id: string;
    user_id: string;
    expected_microsoft_subject: string;
    verified_at: string | null;
    expires_at: string;
    consumed_at: string | null;
  }>(
    `SELECT id, user_id, expected_microsoft_subject, verified_at, expires_at, consumed_at
     FROM account_delete_reauth_intents
     WHERE id = $1`,
    [params.intentId],
  );
  if (!row || row.consumed_at || row.verified_at) {
    return {ok: false, status: 400, error: 'Deletion verification request is invalid or already used.'};
  }
  if (row.user_id !== params.expectedUserId) {
    return {ok: false, status: 403, error: 'Authenticated Maple Account changed before reauthentication finished.'};
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return {ok: false, status: 400, error: 'Deletion verification expired. Please try again.'};
  }
  if (!timingSafeSubjectEqual(row.expected_microsoft_subject, params.verifiedMicrosoftSubject.trim())) {
    await db.execute(
      `UPDATE account_delete_reauth_intents SET consumed_at = $1 WHERE id = $2 AND consumed_at IS NULL`,
      [new Date().toISOString(), row.id],
    );
    return {
      ok: false,
      status: 403,
      error:
        'The Microsoft account you signed in with does not match the Microsoft account linked to this Maple profile.',
    };
  }

  const reauthToken = generateRandomToken(32);
  const reauthTokenHash = sha256Hex(reauthToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const tokenExpiresIso = new Date(now.getTime() + ACCOUNT_DELETE_REAUTH_TTL_MS).toISOString();

  const updated = await db.execute(
    `UPDATE account_delete_reauth_intents
     SET verification_token_hash = $1,
         verified_microsoft_subject = $2,
         verified_at = $3,
         expires_at = $4
     WHERE id = $5 AND consumed_at IS NULL AND verified_at IS NULL`,
    [reauthTokenHash, params.verifiedMicrosoftSubject.trim(), nowIso, tokenExpiresIso, row.id],
  );
  if (updated.rowCount !== 1) {
    return {ok: false, status: 400, error: 'Deletion verification request was already processed.'};
  }
  return {ok: true, reauthToken, expiresAtIso: tokenExpiresIso};
}

export async function deleteOwnAccount(
  db: MapleDatabase,
  input: {
    userId: string;
    currentPassword?: string;
    reauthToken?: string;
    confirmText: string;
  },
): Promise<
  | {ok: true; deletedUserId: string; deletedHandle: string; discordUserId: string | null}
  | {ok: false; status: number; error: string}
> {
  if (input.confirmText.trim() !== 'DELETE') {
    return {
      ok: false,
      status: 400,
      error: 'Type DELETE to confirm permanent account deletion.',
    };
  }

  const [linkedMsSubject, emailIdentity] = await Promise.all([
    getLinkedMicrosoftSubjectForUser(db, input.userId),
    db.queryOne<AuthIdentityRow>(
      `SELECT id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at
       FROM auth_identities
       WHERE user_id = $1 AND provider = 'email'`,
      [input.userId],
    ),
  ]);

  if (!linkedMsSubject) {
    if (emailIdentity && emailIdentity.password_hash) {
      if (!input.currentPassword) {
        return {
          ok: false,
          status: 400,
          error: 'Enter your current password to confirm deleting your account.',
        };
      }
      const valid = await verifyPassword(input.currentPassword, emailIdentity.password_hash);
      if (!valid) {
        return {ok: false, status: 401, error: 'Current password is incorrect.'};
      }
    } else {
      return {
        ok: false,
        status: 403,
        error: 'A linked Microsoft identity is required to reauthenticate before deleting this account.',
      };
    }
  } else {
    const rawToken = typeof input.reauthToken === 'string' ? input.reauthToken.trim() : '';
    if (!rawToken || rawToken.length < 24) {
      return {
        ok: false,
        status: 403,
        error: 'Fresh Microsoft verification is required before permanently deleting your account.',
      };
    }
  }

  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  return db.transaction(async (tx) => {
    const user = await tx.queryOne<{
      id: string;
      handle: string;
      primary_email_lower: string | null;
      role: string;
    }>(
      `SELECT id, handle, primary_email_lower, role
       FROM maple_users
       WHERE id = $1${lockClause}`,
      [input.userId],
    );
    if (!user) {
      return {ok: false as const, status: 404, error: 'Maple Account not found.'};
    }

    if (normalizeRole(user.role) === 'admin') {
      const otherAdminRow = await tx.queryOne<{cnt: number | string}>(
        `SELECT COUNT(*) AS cnt FROM maple_users WHERE role = 'admin' AND id <> $1`,
        [user.id],
      );
      if (Number(otherAdminRow?.cnt ?? 0) === 0) {
        return {
          ok: false as const,
          status: 400,
          error:
            'You are the last administrator account. Assign another admin before deleting your account.',
        };
      }
    }

    // Re-check and atomically consume the single-use Microsoft reauthentication token inside the deletion transaction.
    if (linkedMsSubject) {
      const currentMsSubject = await getLinkedMicrosoftSubjectForUser(tx, user.id);
      if (!currentMsSubject || !timingSafeSubjectEqual(currentMsSubject, linkedMsSubject)) {
        return {
          ok: false as const,
          status: 409,
          error: 'Linked Microsoft identity changed. Please reauthenticate and try again.',
        };
      }
      const tokenHash = sha256Hex(input.reauthToken!.trim());
      const intent = await tx.queryOne<{
        id: string;
        user_id: string;
        expected_microsoft_subject: string;
        verified_microsoft_subject: string | null;
        verified_at: string | null;
        expires_at: string;
        consumed_at: string | null;
      }>(
        `SELECT id, user_id, expected_microsoft_subject, verified_microsoft_subject,
                verified_at, expires_at, consumed_at
         FROM account_delete_reauth_intents
         WHERE verification_token_hash = $1${lockClause}`,
        [tokenHash],
      );
      if (!intent || intent.user_id !== user.id) {
        return {
          ok: false as const,
          status: 403,
          error: 'Invalid Microsoft deletion verification. Please verify your Microsoft account again.',
        };
      }
      if (intent.consumed_at) {
        return {
          ok: false as const,
          status: 403,
          error: 'This Microsoft deletion verification has already been used. Please verify again.',
        };
      }
      if (!intent.verified_at || !intent.verified_microsoft_subject) {
        return {
          ok: false as const,
          status: 403,
          error: 'Microsoft verification has not completed yet.',
        };
      }
      if (Date.parse(intent.expires_at) <= Date.now()) {
        return {
          ok: false as const,
          status: 403,
          error: 'Microsoft deletion verification has expired. Please verify your Microsoft account again.',
        };
      }
      if (
        !timingSafeSubjectEqual(intent.expected_microsoft_subject, currentMsSubject) ||
        !timingSafeSubjectEqual(intent.verified_microsoft_subject, currentMsSubject)
      ) {
        return {
          ok: false as const,
          status: 403,
          error: 'Verified Microsoft identity does not match the account being deleted.',
        };
      }
      const consumeRes = await tx.execute(
        `UPDATE account_delete_reauth_intents
         SET consumed_at = $1
         WHERE id = $2 AND consumed_at IS NULL`,
        [new Date().toISOString(), intent.id],
      );
      if (consumeRes.rowCount !== 1) {
        return {
          ok: false as const,
          status: 403,
          error: 'This Microsoft deletion verification has already been used.',
        };
      }
    }

    const discordRow = await tx.queryOne<{discord_user_id: string}>(
      `SELECT discord_user_id FROM linked_discord_identities WHERE user_id = $1`,
      [user.id],
    );

    await cleanupUserReferencesBeforeDelete(tx, {
      userId: user.id,
      primaryEmailLower: user.primary_email_lower,
    });

    await tx.execute(`DELETE FROM maple_users WHERE id = $1`, [user.id]);

    return {
      ok: true as const,
      deletedUserId: user.id,
      deletedHandle: user.handle,
      discordUserId: discordRow?.discord_user_id ?? null,
    };
  });
}


