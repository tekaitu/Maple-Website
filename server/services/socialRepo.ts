import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor, SqlParam} from '../db/client.ts';
import {isMaplePlusActive, type MapleUserRole} from './accountRepo.ts';
import {resolveBadgesForMinecraftUuid, type PlayerBadgeDto} from './badgesRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  resolveIdentityPresentationsBatch,
  resolvePlayerIdentityPresentation,
  type IdentityRoleDto,
  type MapleIconPresentationDto,
} from './rolesRepo.ts';
import {
  getCustomStatusesByMinecraftUuids,
  type CustomStatusDto,
} from './customStatusRepo.ts';
import {
  canSendDirectMessage,
  canViewPresence,
  canonicalUuidPair,
  computeEffectivePresence,
  createSortableMessageId,
  decodeDmCursor,
  encodeDmCursor,
  normalizeSocialUuid,
  PRESENCE_HEARTBEAT_TTL_MS,
  sanitizeChatMessageBody,
  sanitizeDmPolicy,
  sanitizeFriendRequestPolicy,
  sanitizeOptionalNote,
  sanitizePresencePolicy,
  sanitizePresenceServerAddress,
  sanitizePresenceStatus,
  sanitizePresenceSurface,
  sanitizeReportCategory,
  sanitizeReportReason,
  sanitizeReportStatus,
  validateClientNonce,
  type DmPrivacyPolicy,
  type FriendRequestPolicy,
  type PresenceClientSurface,
  type PresenceStatus,
  type PresenceVisibilityPolicy,
  type SocialReportCategory,
  type SocialReportStatus,
} from './socialUtils.ts';

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

export interface SocialPlayerCardDto {
  minecraftUuid: string;
  username: string;
  skinUrl: string;
  skinVariant: 'classic' | 'slim';
  mapleVerified: true;
  rank: string;
  primaryRole: IdentityRoleDto;
  mapleIcon: MapleIconPresentationDto;
  maplePlusActive: boolean;
  customStatus: CustomStatusDto | null;
  equippedBadgeId: string | null;
  equippedBadge: PlayerBadgeDto | null;
}

export interface SocialPrivacySettingsDto {
  minecraftUuid: string;
  friendRequestsPolicy: FriendRequestPolicy;
  presencePolicy: PresenceVisibilityPolicy;
  dmPolicy: DmPrivacyPolicy;
  updatedAtIso: string | null;
}

export interface SocialPresenceDto {
  minecraftUuid: string;
  status: PresenceStatus;
  clientSurface: PresenceClientSurface | null;
  serverAddress: string | null;
  lastSeenAtIso: string | null;
  expiresAtIso: string | null;
  hidden: boolean;
  customStatus?: CustomStatusDto | null;
  doNotDisturb?: boolean;
}

export interface SocialFriendDto {
  friendshipId: string;
  sinceIso: string;
  player: SocialPlayerCardDto;
  presence: SocialPresenceDto;
}

export interface SocialFriendRequestDto {
  id: string;
  direction: 'incoming' | 'outgoing';
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  senderUuid: string;
  recipientUuid: string;
  createdAtIso: string;
  updatedAtIso: string;
  respondedAtIso: string | null;
  player: SocialPlayerCardDto;
}

export interface SocialBlockDto {
  blockedUuid: string;
  reason: string | null;
  createdAtIso: string;
  player: SocialPlayerCardDto | null;
}

export interface SocialRelationshipStatusDto {
  targetUuid: string;
  status:
    | 'self'
    | 'blocked_by_you'
    | 'blocked_by_them'
    | 'friends'
    | 'outgoing_request'
    | 'incoming_request'
    | 'none';
  requestId: string | null;
  canSendFriendRequest: boolean;
  canSendDirectMessage: boolean;
}

export interface DmMessageDto {
  id: string;
  conversationId: string;
  senderUuid: string;
  recipientUuid: string;
  body: string;
  clientNonce: string | null;
  createdAtIso: string;
  editedAtIso: string | null;
  deletedAtIso: string | null;
}

export interface DmConversationDto {
  id: string;
  peerUuid: string;
  peer: SocialPlayerCardDto;
  peerPresence: SocialPresenceDto;
  lastMessageId: string | null;
  lastMessagePreview: string | null;
  lastMessageAtIso: string | null;
  unreadCount: number;
  lastReadMessageId: string | null;
  lastReadAtIso: string | null;
  canSendDirectMessage: boolean;
  dmDisabledReason: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SocialReportDto {
  id: string;
  reporterUuid: string;
  reporterUsername: string | null;
  reportedUuid: string;
  reportedUsername: string | null;
  category: SocialReportCategory;
  reason: string;
  conversationId: string | null;
  messageId: string | null;
  messageExcerpt: string | null;
  status: SocialReportStatus;
  reviewedByUserId: string | null;
  reviewNote: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  resolvedAtIso: string | null;
}

export type SocialEventDto =
  | {
      type: 'dm_message';
      occurredAtIso: string;
      conversationId: string;
      message: DmMessageDto;
    }
  | {
      type: 'friend_request';
      occurredAtIso: string;
      requestId: string;
      status: string;
      senderUuid: string;
      recipientUuid: string;
    }
  | {
      type: 'friendship_created';
      occurredAtIso: string;
      friendshipId: string;
      friendUuid: string;
    }
  | {
      type: 'presence_update';
      occurredAtIso: string;
      presence: SocialPresenceDto;
    };

export type SocialErrorResult = {
  ok: false;
  status: number;
  code: string;
  error: string;
};

function defaultPrivacySettings(minecraftUuid: string): SocialPrivacySettingsDto {
  return {
    minecraftUuid,
    friendRequestsPolicy: 'everyone',
    presencePolicy: 'friends',
    dmPolicy: 'friends',
    updatedAtIso: null,
  };
}

function defaultAvatarUrl(minecraftUuid: string): string {
  return `https://mc-heads.net/avatar/${encodeURIComponent(minecraftUuid)}/96`;
}

export async function isPlayerInVerifiedRegistry(
  db: SqlExecutor,
  minecraftUuid: string,
): Promise<boolean> {
  const ent = await db.queryOne<{minecraft_uuid: string}>(
    `SELECT minecraft_uuid FROM minecraft_entitlements WHERE minecraft_uuid = $1 LIMIT 1`,
    [minecraftUuid],
  );
  if (ent) return true;
  const link = await db.queryOne<{ownership_verified: number | boolean}>(
    `SELECT ownership_verified FROM linked_minecraft_identities WHERE minecraft_uuid = $1 LIMIT 1`,
    [minecraftUuid],
  );
  return Boolean(link && toBool(link.ownership_verified));
}

export async function resolveVerifiedPlayerTarget(
  db: SqlExecutor,
  input: {targetUuid?: unknown; targetUsername?: unknown},
): Promise<{ok: true; minecraftUuid: string} | SocialErrorResult> {
  if (typeof input.targetUuid === 'string' && input.targetUuid.trim()) {
    const uuid = normalizeSocialUuid(input.targetUuid);
    if (!uuid) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_UUID',
        error: 'targetUuid must be a valid 32-character Minecraft UUID.',
      };
    }
    const exists = await isPlayerInVerifiedRegistry(db, uuid);
    if (!exists) {
      return {
        ok: false,
        status: 404,
        code: 'PLAYER_NOT_FOUND',
        error: 'Player was not found in the Maple verified registry.',
      };
    }
    return {ok: true, minecraftUuid: uuid};
  }

  if (typeof input.targetUsername === 'string' && input.targetUsername.trim()) {
    const cleanName = input.targetUsername.trim().toLowerCase();
    if (!/^[a-z0-9_]{1,32}$/.test(cleanName)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_USERNAME',
        error: 'Provide a valid Minecraft username.',
      };
    }
    const linked = await db.queryAll<{minecraft_uuid: string; ownership_verified: number | boolean}>(
      `SELECT minecraft_uuid, ownership_verified
       FROM linked_minecraft_identities
       WHERE LOWER(current_username) = $1`,
      [cleanName],
    );
    const verifiedLink = linked.find((row) => toBool(row.ownership_verified));
    if (verifiedLink) {
      return {ok: true, minecraftUuid: normalizeMinecraftUuid(verifiedLink.minecraft_uuid)};
    }
    const ent = await db.queryOne<{minecraft_uuid: string}>(
      `SELECT minecraft_uuid
       FROM minecraft_entitlements
       WHERE LOWER(current_username) = $1
       LIMIT 1`,
      [cleanName],
    );
    if (ent) {
      return {ok: true, minecraftUuid: normalizeMinecraftUuid(ent.minecraft_uuid)};
    }
    return {
      ok: false,
      status: 404,
      code: 'PLAYER_NOT_FOUND',
      error: 'Player was not found in the Maple verified registry.',
    };
  }

  return {
    ok: false,
    status: 400,
    code: 'VALIDATION_ERROR',
    error: 'targetUuid or targetUsername is required.',
  };
}

export async function resolveSocialPlayerCardsBatch(
  db: MapleDatabase,
  rawUuids: string[],
  assetBaseUrl = '',
): Promise<Map<string, SocialPlayerCardDto>> {
  const uuids = Array.from(
    new Set(rawUuids.map((u) => normalizeSocialUuid(u)).filter((u): u is string => Boolean(u))),
  );
  const result = new Map<string, SocialPlayerCardDto>();
  if (uuids.length === 0) return result;

  const placeholders = uuids.map((_, idx) => `$${idx + 1}`).join(', ');
  const params: SqlParam[] = [...uuids];

  const [entitlements, linkedRows] = await Promise.all([
    db.queryAll<{
      minecraft_uuid: string;
      current_username: string | null;
      skin_url: string | null;
      skin_variant: string | null;
      maple_plus: number | boolean;
      maple_plus_expires_at: string | null;
    }>(
      `SELECT minecraft_uuid, current_username, skin_url, skin_variant, maple_plus, maple_plus_expires_at
       FROM minecraft_entitlements
       WHERE minecraft_uuid IN (${placeholders})`,
      params,
    ),
    db.queryAll<{
      minecraft_uuid: string;
      current_username: string;
      skin_url: string;
      skin_variant: string;
      ownership_verified: number | boolean;
      role: MapleUserRole;
    }>(
      `SELECT lmi.minecraft_uuid, lmi.current_username, lmi.skin_url, lmi.skin_variant, lmi.ownership_verified, u.role
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       WHERE lmi.minecraft_uuid IN (${placeholders})`,
      params,
    ),
  ]);

  const entMap = new Map(entitlements.map((e) => [e.minecraft_uuid, e]));
  const linkMap = new Map(
    linkedRows.filter((l) => toBool(l.ownership_verified)).map((l) => [l.minecraft_uuid, l]),
  );

  const presentInputs = uuids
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

  const [presentations, customStatusMap] = await Promise.all([
    resolveIdentityPresentationsBatch(db, presentInputs),
    getCustomStatusesByMinecraftUuids(db, presentInputs.map((i) => i.minecraftUuid)),
  ]);

  await Promise.all(
    presentInputs.map(async (item) => {
      const ent = entMap.get(item.minecraftUuid);
      const link = linkMap.get(item.minecraftUuid);
      const [badges, presentation] = await Promise.all([
        resolveBadgesForMinecraftUuid(db, item.minecraftUuid, {
          linkedRole: link?.role ?? null,
          maplePlusActive: item.maplePlusActive,
          assetBaseUrl,
        }),
        presentations.get(item.minecraftUuid)
          ? Promise.resolve(presentations.get(item.minecraftUuid)!)
          : resolvePlayerIdentityPresentation(db, item.minecraftUuid, {
              linkedAdminRole: link?.role ?? null,
              maplePlusActive: item.maplePlusActive,
            }),
      ]);
      const equippedBadge = badges.find((b) => b.equipped) ?? null;
      const customStatus = item.maplePlusActive
        ? customStatusMap.get(item.minecraftUuid) ?? null
        : null;
      result.set(item.minecraftUuid, {
        minecraftUuid: item.minecraftUuid,
        username: ent?.current_username ?? link?.current_username ?? item.minecraftUuid,
        skinUrl: ent?.skin_url ?? link?.skin_url ?? defaultAvatarUrl(item.minecraftUuid),
        skinVariant: (ent?.skin_variant ?? link?.skin_variant) === 'slim' ? 'slim' : 'classic',
        mapleVerified: true,
        rank: presentation.primaryRole.id,
        primaryRole: presentation.primaryRole,
        mapleIcon: presentation.mapleIcon,
        maplePlusActive: item.maplePlusActive,
        customStatus,
        equippedBadgeId: equippedBadge?.id ?? null,
        equippedBadge,
      });
    }),
  );

  return result;
}

async function getPrivacySettingsMap(
  db: SqlExecutor,
  uuids: string[],
): Promise<Map<string, SocialPrivacySettingsDto>> {
  const unique = Array.from(new Set(uuids));
  const map = new Map<string, SocialPrivacySettingsDto>();
  for (const uuid of unique) {
    map.set(uuid, defaultPrivacySettings(uuid));
  }
  if (unique.length === 0) return map;

  const placeholders = unique.map((_, idx) => `$${idx + 1}`).join(', ');
  const rows = await db.queryAll<{
    minecraft_uuid: string;
    friend_requests_policy: FriendRequestPolicy;
    presence_policy: PresenceVisibilityPolicy;
    dm_policy: DmPrivacyPolicy;
    updated_at: string;
  }>(
    `SELECT minecraft_uuid, friend_requests_policy, presence_policy, dm_policy, updated_at
     FROM maple_social_privacy_settings
     WHERE minecraft_uuid IN (${placeholders})`,
    unique,
  );
  for (const row of rows) {
    map.set(row.minecraft_uuid, {
      minecraftUuid: row.minecraft_uuid,
      friendRequestsPolicy: row.friend_requests_policy,
      presencePolicy: row.presence_policy,
      dmPolicy: row.dm_policy,
      updatedAtIso: row.updated_at,
    });
  }
  return map;
}

async function getBlockSetsForCaller(
  db: SqlExecutor,
  callerUuid: string,
): Promise<{
  blockedByMe: Set<string>;
  blockedMe: Set<string>;
  eitherBlocked: Set<string>;
}> {
  const rows = await db.queryAll<{blocker_uuid: string; blocked_uuid: string}>(
    `SELECT blocker_uuid, blocked_uuid
     FROM maple_player_blocks
     WHERE blocker_uuid = $1 OR blocked_uuid = $1`,
    [callerUuid],
  );
  const blockedByMe = new Set<string>();
  const blockedMe = new Set<string>();
  const eitherBlocked = new Set<string>();
  for (const row of rows) {
    if (row.blocker_uuid === callerUuid) {
      blockedByMe.add(row.blocked_uuid);
      eitherBlocked.add(row.blocked_uuid);
    } else if (row.blocked_uuid === callerUuid) {
      blockedMe.add(row.blocker_uuid);
      eitherBlocked.add(row.blocker_uuid);
    }
  }
  return {blockedByMe, blockedMe, eitherBlocked};
}

async function getFriendUuidSet(db: SqlExecutor, callerUuid: string): Promise<Set<string>> {
  const rows = await db.queryAll<{user_a_uuid: string; user_b_uuid: string}>(
    `SELECT user_a_uuid, user_b_uuid
     FROM maple_friendships
     WHERE user_a_uuid = $1 OR user_b_uuid = $1`,
    [callerUuid],
  );
  const set = new Set<string>();
  for (const row of rows) {
    set.add(row.user_a_uuid === callerUuid ? row.user_b_uuid : row.user_a_uuid);
  }
  return set;
}

export async function getSocialPrivacySettings(
  db: MapleDatabase,
  callerUuid: string,
): Promise<SocialPrivacySettingsDto> {
  const map = await getPrivacySettingsMap(db, [callerUuid]);
  return map.get(callerUuid) ?? defaultPrivacySettings(callerUuid);
}

export async function updateSocialPrivacySettings(
  db: MapleDatabase,
  callerUuid: string,
  input: {
    friendRequestsPolicy?: unknown;
    presencePolicy?: unknown;
    dmPolicy?: unknown;
  },
): Promise<{ok: true; settings: SocialPrivacySettingsDto} | SocialErrorResult> {
  const hasFriend = input.friendRequestsPolicy !== undefined;
  const hasPresence = input.presencePolicy !== undefined;
  const hasDm = input.dmPolicy !== undefined;
  if (!hasFriend && !hasPresence && !hasDm) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'Provide at least one privacy setting to update.',
    };
  }

  const nextFriend = hasFriend ? sanitizeFriendRequestPolicy(input.friendRequestsPolicy) : null;
  if (hasFriend && !nextFriend) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'friendRequestsPolicy must be everyone, friends_of_friends, or nobody.',
    };
  }

  const nextPresence = hasPresence ? sanitizePresencePolicy(input.presencePolicy) : null;
  if (hasPresence && !nextPresence) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'presencePolicy must be everyone, friends, or nobody.',
    };
  }

  const nextDm = hasDm ? sanitizeDmPolicy(input.dmPolicy) : null;
  if (hasDm && !nextDm) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'dmPolicy must be everyone, friends, or nobody.',
    };
  }

  const current = await getSocialPrivacySettings(db, callerUuid);
  const nowIso = new Date().toISOString();
  const finalSettings: SocialPrivacySettingsDto = {
    minecraftUuid: callerUuid,
    friendRequestsPolicy: nextFriend ?? current.friendRequestsPolicy,
    presencePolicy: nextPresence ?? current.presencePolicy,
    dmPolicy: nextDm ?? current.dmPolicy,
    updatedAtIso: nowIso,
  };

  await db.execute(
    `INSERT INTO maple_social_privacy_settings (
       minecraft_uuid, friend_requests_policy, presence_policy, dm_policy, updated_at
     ) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (minecraft_uuid) DO UPDATE SET
       friend_requests_policy = EXCLUDED.friend_requests_policy,
       presence_policy = EXCLUDED.presence_policy,
       dm_policy = EXCLUDED.dm_policy,
       updated_at = EXCLUDED.updated_at`,
    [
      callerUuid,
      finalSettings.friendRequestsPolicy,
      finalSettings.presencePolicy,
      finalSettings.dmPolicy,
      nowIso,
    ],
  );

  return {ok: true, settings: finalSettings};
}

export async function searchSocialPlayers(
  db: MapleDatabase,
  callerUuid: string,
  rawQuery: string,
  limit = 20,
  assetBaseUrl = '',
): Promise<SocialPlayerCardDto[]> {
  const q = rawQuery.trim();
  if (q.length < 2) return [];

  const cappedLimit = Math.max(1, Math.min(25, limit));
  const blocked = await getBlockSetsForCaller(db, callerUuid);
  const maybeUuid = normalizeSocialUuid(q);

  const matchedUuids: string[] = [];
  if (maybeUuid) {
    if (maybeUuid !== callerUuid && !blocked.eitherBlocked.has(maybeUuid)) {
      if (await isPlayerInVerifiedRegistry(db, maybeUuid)) {
        matchedUuids.push(maybeUuid);
      }
    }
  } else {
    const escaped = q.toLowerCase().replace(/[!%_]/g, (ch) => `!${ch}`);
    const pattern = `%${escaped}%`;
    const [entRows, linkRows] = await Promise.all([
      db.queryAll<{minecraft_uuid: string}>(
        `SELECT minecraft_uuid
         FROM minecraft_entitlements
         WHERE current_username IS NOT NULL AND LOWER(current_username) LIKE $1 ESCAPE '!'
         LIMIT 50`,
        [pattern],
      ),
      db.queryAll<{minecraft_uuid: string; ownership_verified: number | boolean}>(
        `SELECT minecraft_uuid, ownership_verified
         FROM linked_minecraft_identities
         WHERE LOWER(current_username) LIKE $1 ESCAPE '!'
         LIMIT 50`,
        [pattern],
      ),
    ]);
    const seen = new Set<string>();
    for (const r of linkRows) {
      if (!toBool(r.ownership_verified)) continue;
      const u = normalizeMinecraftUuid(r.minecraft_uuid);
      if (u !== callerUuid && !blocked.eitherBlocked.has(u) && !seen.has(u)) {
        seen.add(u);
        matchedUuids.push(u);
      }
    }
    for (const r of entRows) {
      const u = normalizeMinecraftUuid(r.minecraft_uuid);
      if (u !== callerUuid && !blocked.eitherBlocked.has(u) && !seen.has(u)) {
        seen.add(u);
        matchedUuids.push(u);
      }
    }
  }

  const sliced = matchedUuids.slice(0, cappedLimit);
  if (sliced.length === 0) return [];
  const cards = await resolveSocialPlayerCardsBatch(db, sliced, assetBaseUrl);
  const lowerQ = q.toLowerCase();
  return sliced
    .map((u) => cards.get(u))
    .filter((c): c is SocialPlayerCardDto => Boolean(c))
    .sort((a, b) => {
      const aPrefix = a.username.toLowerCase().startsWith(lowerQ) ? 0 : 1;
      const bPrefix = b.username.toLowerCase().startsWith(lowerQ) ? 0 : 1;
      if (aPrefix !== bPrefix) return aPrefix - bPrefix;
      return a.username.localeCompare(b.username);
    });
}

export async function upsertPresenceHeartbeat(
  db: MapleDatabase,
  callerUuid: string,
  input: {
    status: unknown;
    clientSurface?: unknown;
    serverAddress?: unknown;
  },
  nowMs = Date.now(),
): Promise<{ok: true; presence: SocialPresenceDto} | SocialErrorResult> {
  const status = sanitizePresenceStatus(input.status);
  if (!status) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'status must be one of: online, away, offline.',
    };
  }
  const surface = sanitizePresenceSurface(input.clientSurface);
  if (!surface) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'clientSurface must be one of: launcher, mod, web.',
    };
  }
  const serverCheck = sanitizePresenceServerAddress(input.serverAddress);
  if (!serverCheck.ok) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: serverCheck.error,
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const isOffline = status === 'offline';
  const expiresAtIso = isOffline ? nowIso : new Date(nowMs + PRESENCE_HEARTBEAT_TTL_MS).toISOString();
  const finalServerAddress = isOffline ? null : serverCheck.serverAddress;

  await db.execute(
    `INSERT INTO maple_player_presence (
       minecraft_uuid, status, client_surface, server_address,
       last_heartbeat_at, expires_at, last_seen_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (minecraft_uuid) DO UPDATE SET
       status = EXCLUDED.status,
       client_surface = EXCLUDED.client_surface,
       server_address = EXCLUDED.server_address,
       last_heartbeat_at = EXCLUDED.last_heartbeat_at,
       expires_at = EXCLUDED.expires_at,
       last_seen_at = EXCLUDED.last_seen_at,
       updated_at = EXCLUDED.updated_at`,
    [
      callerUuid,
      status,
      surface,
      finalServerAddress,
      nowIso,
      expiresAtIso,
      nowIso,
      nowIso,
    ],
  );

  return {
    ok: true,
    presence: {
      minecraftUuid: callerUuid,
      status,
      clientSurface: isOffline ? null : surface,
      serverAddress: finalServerAddress,
      lastSeenAtIso: nowIso,
      expiresAtIso: isOffline ? null : expiresAtIso,
      hidden: false,
    },
  };
}

export async function getBatchPresence(
  db: MapleDatabase,
  callerUuid: string,
  rawUuids: string[],
  nowMs = Date.now(),
): Promise<{
  presences: Record<string, SocialPresenceDto>;
  items: SocialPresenceDto[];
}> {
  const uuids = Array.from(
    new Set(rawUuids.map((u) => normalizeSocialUuid(u)).filter((u): u is string => Boolean(u))),
  ).slice(0, 50);

  if (uuids.length === 0) {
    return {presences: {}, items: []};
  }

  const placeholders = uuids.map((_, idx) => `$${idx + 1}`).join(', ');
  const [rows, privacyMap, friendSet, blocks, customStatusMap] = await Promise.all([
    db.queryAll<{
      minecraft_uuid: string;
      status: PresenceStatus;
      client_surface: PresenceClientSurface;
      server_address: string | null;
      expires_at: string;
      last_seen_at: string;
    }>(
      `SELECT minecraft_uuid, status, client_surface, server_address, expires_at, last_seen_at
       FROM maple_player_presence
       WHERE minecraft_uuid IN (${placeholders})`,
      uuids,
    ),
    getPrivacySettingsMap(db, uuids),
    getFriendUuidSet(db, callerUuid),
    getBlockSetsForCaller(db, callerUuid),
    getCustomStatusesByMinecraftUuids(db, uuids, nowMs),
  ]);

  const rowMap = new Map(rows.map((r) => [r.minecraft_uuid, r]));
  const presences: Record<string, SocialPresenceDto> = {};
  const items: SocialPresenceDto[] = [];

  for (const uuid of uuids) {
    const isSelf = uuid === callerUuid;
    const isBlocked = blocks.eitherBlocked.has(uuid);
    const isFriend = friendSet.has(uuid);
    const policy = privacyMap.get(uuid)?.presencePolicy ?? 'friends';
    const customStatus = customStatusMap.get(uuid) ?? null;

    if (!canViewPresence({policy, isSelf, isFriend, isBlocked})) {
      const hiddenDto: SocialPresenceDto = {
        minecraftUuid: uuid,
        status: 'offline',
        clientSurface: null,
        serverAddress: null,
        lastSeenAtIso: null,
        expiresAtIso: null,
        hidden: true,
        customStatus: isBlocked ? null : customStatus,
        doNotDisturb: isBlocked ? false : Boolean(customStatus?.muteNotifications),
      };
      presences[uuid] = hiddenDto;
      items.push(hiddenDto);
      continue;
    }

    const row = rowMap.get(uuid);
    const eff = computeEffectivePresence({
      status: row?.status ?? 'offline',
      expiresAtIso: row?.expires_at ?? null,
      serverAddress: row?.server_address ?? null,
      nowMs,
    });

    const dto: SocialPresenceDto = {
      minecraftUuid: uuid,
      status: eff.effectiveStatus,
      clientSurface: eff.active ? row?.client_surface ?? 'launcher' : null,
      serverAddress: eff.serverAddress,
      lastSeenAtIso: row?.last_seen_at ?? null,
      expiresAtIso: eff.active ? row?.expires_at ?? null : null,
      hidden: false,
      customStatus,
      doNotDisturb: Boolean(customStatus?.muteNotifications),
    };
    presences[uuid] = dto;
    items.push(dto);
  }

  return {presences, items};
}

export async function listFriends(
  db: MapleDatabase,
  callerUuid: string,
  assetBaseUrl = '',
): Promise<SocialFriendDto[]> {
  const rows = await db.queryAll<{
    id: string;
    user_a_uuid: string;
    user_b_uuid: string;
    created_at: string;
  }>(
    `SELECT id, user_a_uuid, user_b_uuid, created_at
     FROM maple_friendships
     WHERE user_a_uuid = $1 OR user_b_uuid = $1
     ORDER BY created_at DESC`,
    [callerUuid],
  );
  if (rows.length === 0) return [];

  const friendUuids = rows.map((r) => (r.user_a_uuid === callerUuid ? r.user_b_uuid : r.user_a_uuid));
  const [cards, presenceBatch] = await Promise.all([
    resolveSocialPlayerCardsBatch(db, friendUuids, assetBaseUrl),
    getBatchPresence(db, callerUuid, friendUuids),
  ]);

  const friends: SocialFriendDto[] = [];
  for (const row of rows) {
    const peerUuid = row.user_a_uuid === callerUuid ? row.user_b_uuid : row.user_a_uuid;
    const card = cards.get(peerUuid);
    if (!card) continue;
    const presence = presenceBatch.presences[peerUuid] ?? {
      minecraftUuid: peerUuid,
      status: 'offline' as const,
      clientSurface: null,
      serverAddress: null,
      lastSeenAtIso: null,
      expiresAtIso: null,
      hidden: false,
    };
    friends.push({
      friendshipId: row.id,
      sinceIso: row.created_at,
      player: card,
      presence,
    });
  }

  return friends;
}

export async function listFriendRequests(
  db: MapleDatabase,
  callerUuid: string,
  assetBaseUrl = '',
): Promise<{
  incoming: SocialFriendRequestDto[];
  outgoing: SocialFriendRequestDto[];
}> {
  const rows = await db.queryAll<{
    id: string;
    sender_uuid: string;
    recipient_uuid: string;
    status: 'pending';
    created_at: string;
    updated_at: string;
    responded_at: string | null;
  }>(
    `SELECT id, sender_uuid, recipient_uuid, status, created_at, updated_at, responded_at
     FROM maple_friend_requests
     WHERE status = 'pending' AND (sender_uuid = $1 OR recipient_uuid = $1)
     ORDER BY created_at DESC`,
    [callerUuid],
  );
  if (rows.length === 0) return {incoming: [], outgoing: []};

  const otherUuids = rows.map((r) => (r.sender_uuid === callerUuid ? r.recipient_uuid : r.sender_uuid));
  const cards = await resolveSocialPlayerCardsBatch(db, otherUuids, assetBaseUrl);

  const incoming: SocialFriendRequestDto[] = [];
  const outgoing: SocialFriendRequestDto[] = [];

  for (const row of rows) {
    const isOutgoing = row.sender_uuid === callerUuid;
    const otherUuid = isOutgoing ? row.recipient_uuid : row.sender_uuid;
    const card = cards.get(otherUuid);
    if (!card) continue;
    const dto: SocialFriendRequestDto = {
      id: row.id,
      direction: isOutgoing ? 'outgoing' : 'incoming',
      status: row.status,
      senderUuid: row.sender_uuid,
      recipientUuid: row.recipient_uuid,
      createdAtIso: row.created_at,
      updatedAtIso: row.updated_at,
      respondedAtIso: row.responded_at ?? null,
      player: card,
    };
    if (isOutgoing) outgoing.push(dto);
    else incoming.push(dto);
  }

  return {incoming, outgoing};
}

export async function listBlockedPlayers(
  db: MapleDatabase,
  callerUuid: string,
  assetBaseUrl = '',
): Promise<SocialBlockDto[]> {
  const rows = await db.queryAll<{
    blocked_uuid: string;
    reason: string | null;
    created_at: string;
  }>(
    `SELECT blocked_uuid, reason, created_at
     FROM maple_player_blocks
     WHERE blocker_uuid = $1
     ORDER BY created_at DESC`,
    [callerUuid],
  );
  if (rows.length === 0) return [];
  const cards = await resolveSocialPlayerCardsBatch(
    db,
    rows.map((r) => r.blocked_uuid),
    assetBaseUrl,
  );
  return rows.map((r) => ({
    blockedUuid: r.blocked_uuid,
    reason: r.reason ?? null,
    createdAtIso: r.created_at,
    player: cards.get(r.blocked_uuid) ?? null,
  }));
}

export async function getRelationshipStatus(
  db: MapleDatabase,
  callerUuid: string,
  rawTargetUuid: string,
): Promise<{ok: true; relationship: SocialRelationshipStatusDto} | SocialErrorResult> {
  const targetUuid = normalizeSocialUuid(rawTargetUuid);
  if (!targetUuid) {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid Minecraft UUID.'};
  }
  if (targetUuid === callerUuid) {
    return {
      ok: true,
      relationship: {
        targetUuid,
        status: 'self',
        requestId: null,
        canSendFriendRequest: false,
        canSendDirectMessage: false,
      },
    };
  }
  if (!(await isPlayerInVerifiedRegistry(db, targetUuid))) {
    return {
      ok: false,
      status: 404,
      code: 'PLAYER_NOT_FOUND',
      error: 'Player was not found in the Maple verified registry.',
    };
  }

  const [a, b] = canonicalUuidPair(callerUuid, targetUuid);
  const [blocks, friendship, pendingReqs, targetPrivacy] = await Promise.all([
    getBlockSetsForCaller(db, callerUuid),
    db.queryOne<{id: string}>(
      `SELECT id FROM maple_friendships WHERE user_a_uuid = $1 AND user_b_uuid = $2`,
      [a, b],
    ),
    db.queryAll<{id: string; sender_uuid: string; recipient_uuid: string}>(
      `SELECT id, sender_uuid, recipient_uuid
       FROM maple_friend_requests
       WHERE status = 'pending' AND ((sender_uuid = $1 AND recipient_uuid = $2) OR (sender_uuid = $2 AND recipient_uuid = $1))`,
      [callerUuid, targetUuid],
    ),
    getSocialPrivacySettings(db, targetUuid),
  ]);

  if (blocks.blockedByMe.has(targetUuid)) {
    return {
      ok: true,
      relationship: {
        targetUuid,
        status: 'blocked_by_you',
        requestId: null,
        canSendFriendRequest: false,
        canSendDirectMessage: false,
      },
    };
  }
  if (blocks.blockedMe.has(targetUuid)) {
    return {
      ok: true,
      relationship: {
        targetUuid,
        status: 'blocked_by_them',
        requestId: null,
        canSendFriendRequest: false,
        canSendDirectMessage: false,
      },
    };
  }

  const isFriend = Boolean(friendship);
  const dmCheck = canSendDirectMessage({
    dmPolicy: targetPrivacy.dmPolicy,
    isFriend,
    isBlocked: false,
  });

  if (isFriend) {
    return {
      ok: true,
      relationship: {
        targetUuid,
        status: 'friends',
        requestId: null,
        canSendFriendRequest: false,
        canSendDirectMessage: dmCheck.ok,
      },
    };
  }

  const outgoing = pendingReqs.find((r) => r.sender_uuid === callerUuid);
  if (outgoing) {
    return {
      ok: true,
      relationship: {
        targetUuid,
        status: 'outgoing_request',
        requestId: outgoing.id,
        canSendFriendRequest: false,
        canSendDirectMessage: dmCheck.ok,
      },
    };
  }

  const incoming = pendingReqs.find((r) => r.recipient_uuid === callerUuid);
  if (incoming) {
    return {
      ok: true,
      relationship: {
        targetUuid,
        status: 'incoming_request',
        requestId: incoming.id,
        canSendFriendRequest: true,
        canSendDirectMessage: dmCheck.ok,
      },
    };
  }

  let canSendFriendRequest = targetPrivacy.friendRequestsPolicy === 'everyone';
  if (targetPrivacy.friendRequestsPolicy === 'friends_of_friends') {
    const [callerFriends, targetFriends] = await Promise.all([
      getFriendUuidSet(db, callerUuid),
      getFriendUuidSet(db, targetUuid),
    ]);
    canSendFriendRequest = Array.from(callerFriends).some((u) => targetFriends.has(u));
  }

  return {
    ok: true,
    relationship: {
      targetUuid,
      status: 'none',
      requestId: null,
      canSendFriendRequest,
      canSendDirectMessage: dmCheck.ok,
    },
  };
}

export async function sendFriendRequest(
  db: MapleDatabase,
  callerUuid: string,
  input: {targetUuid?: unknown; targetUsername?: unknown},
  assetBaseUrl = '',
): Promise<
  | {
      ok: true;
      status: 200 | 201;
      action: 'request_sent' | 'accepted_mutual';
      request: SocialFriendRequestDto | null;
      friendship: SocialFriendDto | null;
    }
  | SocialErrorResult
> {
  const targetRes = await resolveVerifiedPlayerTarget(db, input);
  if (!targetRes.ok) return targetRes;
  const targetUuid = targetRes.minecraftUuid;

  if (targetUuid === callerUuid) {
    return {
      ok: false,
      status: 400,
      code: 'SELF_ACTION_NOT_ALLOWED',
      error: 'You cannot send a friend request to yourself.',
    };
  }

  const blocks = await getBlockSetsForCaller(db, callerUuid);
  if (blocks.eitherBlocked.has(targetUuid)) {
    return {
      ok: false,
      status: 403,
      code: 'USER_BLOCKED',
      error: 'Friend requests cannot be sent when a block exists between players.',
    };
  }

  const nowIso = new Date().toISOString();
  const [userA, userB] = canonicalUuidPair(callerUuid, targetUuid);

  const txOutcome = await db.transaction(async (tx) => {
    const existingFriendship = await tx.queryOne<{id: string}>(
      `SELECT id FROM maple_friendships WHERE user_a_uuid = $1 AND user_b_uuid = $2`,
      [userA, userB],
    );
    if (existingFriendship) {
      return {
        ok: false as const,
        status: 409,
        code: 'ALREADY_FRIENDS',
        error: 'You are already friends with this player.',
      };
    }

    const existingOutgoing = await tx.queryOne<{id: string}>(
      `SELECT id FROM maple_friend_requests
       WHERE sender_uuid = $1 AND recipient_uuid = $2 AND status = 'pending'`,
      [callerUuid, targetUuid],
    );
    if (existingOutgoing) {
      return {
        ok: false as const,
        status: 409,
        code: 'REQUEST_ALREADY_SENT',
        error: 'A friend request to this player is already pending.',
      };
    }

    const reverseIncoming = await tx.queryOne<{id: string; created_at: string}>(
      `SELECT id, created_at FROM maple_friend_requests
       WHERE sender_uuid = $1 AND recipient_uuid = $2 AND status = 'pending'`,
      [targetUuid, callerUuid],
    );
    if (reverseIncoming) {
      await tx.execute(
        `UPDATE maple_friend_requests
         SET status = 'accepted', updated_at = $1, responded_at = $1
         WHERE id = $2`,
        [nowIso, reverseIncoming.id],
      );
      const friendshipId = `fr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      await tx.execute(
        `INSERT INTO maple_friendships (id, user_a_uuid, user_b_uuid, initiated_by_uuid, created_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_a_uuid, user_b_uuid) DO NOTHING`,
        [friendshipId, userA, userB, targetUuid, nowIso],
      );
      const savedFriendship = await tx.queryOne<{id: string; created_at: string}>(
        `SELECT id, created_at FROM maple_friendships WHERE user_a_uuid = $1 AND user_b_uuid = $2`,
        [userA, userB],
      );
      return {
        ok: true as const,
        action: 'accepted_mutual' as const,
        requestId: reverseIncoming.id,
        requestCreatedAt: reverseIncoming.created_at,
        friendshipId: savedFriendship?.id ?? friendshipId,
        friendshipCreatedAt: savedFriendship?.created_at ?? nowIso,
      };
    }

    const privacyMap = await getPrivacySettingsMap(tx, [targetUuid]);
    const policy = privacyMap.get(targetUuid)?.friendRequestsPolicy ?? 'everyone';
    if (policy === 'nobody') {
      return {
        ok: false as const,
        status: 403,
        code: 'FRIEND_REQUESTS_DISABLED',
        error: 'This player is not accepting friend requests.',
      };
    }
    if (policy === 'friends_of_friends') {
      const [callerFriends, targetFriends] = await Promise.all([
        getFriendUuidSet(tx, callerUuid),
        getFriendUuidSet(tx, targetUuid),
      ]);
      const hasMutual = Array.from(callerFriends).some((u) => targetFriends.has(u));
      if (!hasMutual) {
        return {
          ok: false as const,
          status: 403,
          code: 'FRIEND_REQUESTS_RESTRICTED',
          error: 'This player only accepts friend requests from friends of friends.',
        };
      }
    }

    const requestId = `freq_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    await tx.execute(
      `INSERT INTO maple_friend_requests (
         id, sender_uuid, recipient_uuid, status, created_at, updated_at, responded_at
       ) VALUES ($1, $2, $3, 'pending', $4, $4, NULL)`,
      [requestId, callerUuid, targetUuid, nowIso],
    );
    return {
      ok: true as const,
      action: 'request_sent' as const,
      requestId,
      requestCreatedAt: nowIso,
    };
  });

  if (!txOutcome.ok) return txOutcome;

  const [cards, presenceBatch] = await Promise.all([
    resolveSocialPlayerCardsBatch(db, [targetUuid], assetBaseUrl),
    txOutcome.action === 'accepted_mutual'
      ? getBatchPresence(db, callerUuid, [targetUuid])
      : Promise.resolve(null),
  ]);
  const card = cards.get(targetUuid);
  if (!card) {
    return {
      ok: false,
      status: 404,
      code: 'PLAYER_NOT_FOUND',
      error: 'Player card could not be resolved.',
    };
  }

  if (txOutcome.action === 'accepted_mutual') {
    const presence = presenceBatch?.presences[targetUuid] ?? {
      minecraftUuid: targetUuid,
      status: 'offline' as const,
      clientSurface: null,
      serverAddress: null,
      lastSeenAtIso: null,
      expiresAtIso: null,
      hidden: false,
    };
    return {
      ok: true,
      status: 200,
      action: 'accepted_mutual',
      request: {
        id: txOutcome.requestId,
        direction: 'incoming',
        status: 'accepted',
        senderUuid: targetUuid,
        recipientUuid: callerUuid,
        createdAtIso: txOutcome.requestCreatedAt,
        updatedAtIso: nowIso,
        respondedAtIso: nowIso,
        player: card,
      },
      friendship: {
        friendshipId: txOutcome.friendshipId,
        sinceIso: txOutcome.friendshipCreatedAt,
        player: card,
        presence,
      },
    };
  }

  return {
    ok: true,
    status: 201,
    action: 'request_sent',
    request: {
      id: txOutcome.requestId,
      direction: 'outgoing',
      status: 'pending',
      senderUuid: callerUuid,
      recipientUuid: targetUuid,
      createdAtIso: txOutcome.requestCreatedAt,
      updatedAtIso: txOutcome.requestCreatedAt,
      respondedAtIso: null,
      player: card,
    },
    friendship: null,
  };
}

export async function respondToFriendRequest(
  db: MapleDatabase,
  callerUuid: string,
  requestId: string,
  action: 'accept' | 'reject',
  assetBaseUrl = '',
): Promise<
  | {
      ok: true;
      action: 'accept' | 'reject';
      requestId: string;
      friendship: SocialFriendDto | null;
    }
  | SocialErrorResult
> {
  const cleanId = requestId.trim();
  if (!cleanId) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'Invalid friend request ID.'};
  }

  const nowIso = new Date().toISOString();
  const txRes = await db.transaction(async (tx) => {
    const row = await tx.queryOne<{
      id: string;
      sender_uuid: string;
      recipient_uuid: string;
      status: string;
    }>(
      `SELECT id, sender_uuid, recipient_uuid, status
       FROM maple_friend_requests
       WHERE id = $1`,
      [cleanId],
    );
    if (!row) {
      return {
        ok: false as const,
        status: 404,
        code: 'REQUEST_NOT_FOUND',
        error: 'Friend request not found.',
      };
    }
    if (row.recipient_uuid !== callerUuid) {
      return {
        ok: false as const,
        status: 403,
        code: 'FORBIDDEN',
        error: 'Only the recipient may respond to this friend request.',
      };
    }
    if (row.status !== 'pending') {
      return {
        ok: false as const,
        status: 409,
        code: 'REQUEST_NOT_PENDING',
        error: `This friend request is already ${row.status}.`,
      };
    }

    if (action === 'reject') {
      await tx.execute(
        `UPDATE maple_friend_requests
         SET status = 'rejected', updated_at = $1, responded_at = $1
         WHERE id = $2`,
        [nowIso, row.id],
      );
      return {
        ok: true as const,
        senderUuid: row.sender_uuid,
        friendshipId: null as string | null,
      };
    }

    const blocks = await getBlockSetsForCaller(tx, callerUuid);
    if (blocks.eitherBlocked.has(row.sender_uuid)) {
      return {
        ok: false as const,
        status: 403,
        code: 'USER_BLOCKED',
        error: 'Cannot accept friend request when a block exists.',
      };
    }

    await tx.execute(
      `UPDATE maple_friend_requests
       SET status = 'accepted', updated_at = $1, responded_at = $1
       WHERE id = $2`,
      [nowIso, row.id],
    );
    const [userA, userB] = canonicalUuidPair(callerUuid, row.sender_uuid);
    const newFriendshipId = `fr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    await tx.execute(
      `INSERT INTO maple_friendships (id, user_a_uuid, user_b_uuid, initiated_by_uuid, created_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_a_uuid, user_b_uuid) DO NOTHING`,
      [newFriendshipId, userA, userB, row.sender_uuid, nowIso],
    );
    const saved = await tx.queryOne<{id: string; created_at: string}>(
      `SELECT id, created_at FROM maple_friendships WHERE user_a_uuid = $1 AND user_b_uuid = $2`,
      [userA, userB],
    );
    return {
      ok: true as const,
      senderUuid: row.sender_uuid,
      friendshipId: saved?.id ?? newFriendshipId,
      friendshipCreatedAt: saved?.created_at ?? nowIso,
    };
  });

  if (!txRes.ok) return txRes;

  if (action === 'reject' || !txRes.friendshipId) {
    return {ok: true, action, requestId: cleanId, friendship: null};
  }

  const [cards, presenceBatch] = await Promise.all([
    resolveSocialPlayerCardsBatch(db, [txRes.senderUuid], assetBaseUrl),
    getBatchPresence(db, callerUuid, [txRes.senderUuid]),
  ]);
  const card = cards.get(txRes.senderUuid);
  const presence = presenceBatch.presences[txRes.senderUuid] ?? {
    minecraftUuid: txRes.senderUuid,
    status: 'offline' as const,
    clientSurface: null,
    serverAddress: null,
    lastSeenAtIso: null,
    expiresAtIso: null,
    hidden: false,
  };

  return {
    ok: true,
    action,
    requestId: cleanId,
    friendship: card
      ? {
          friendshipId: txRes.friendshipId,
          sinceIso: txRes.friendshipCreatedAt ?? nowIso,
          player: card,
          presence,
        }
      : null,
  };
}

export async function cancelFriendRequest(
  db: MapleDatabase,
  callerUuid: string,
  requestId: string,
): Promise<{ok: true; requestId: string} | SocialErrorResult> {
  const cleanId = requestId.trim();
  if (!cleanId) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'Invalid friend request ID.'};
  }
  const nowIso = new Date().toISOString();

  return db.transaction(async (tx) => {
    const row = await tx.queryOne<{id: string; sender_uuid: string; status: string}>(
      `SELECT id, sender_uuid, status FROM maple_friend_requests WHERE id = $1`,
      [cleanId],
    );
    if (!row) {
      return {ok: false, status: 404, code: 'REQUEST_NOT_FOUND', error: 'Friend request not found.'};
    }
    if (row.sender_uuid !== callerUuid) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        error: 'Only the sender may cancel this friend request.',
      };
    }
    if (row.status !== 'pending') {
      return {
        ok: false,
        status: 409,
        code: 'REQUEST_NOT_PENDING',
        error: `This friend request is already ${row.status}.`,
      };
    }
    await tx.execute(
      `UPDATE maple_friend_requests SET status = 'cancelled', updated_at = $1, responded_at = $1 WHERE id = $2`,
      [nowIso, row.id],
    );
    return {ok: true, requestId: row.id};
  });
}

export async function removeFriend(
  db: MapleDatabase,
  callerUuid: string,
  rawTargetUuid: string,
): Promise<{ok: true; removed: boolean; targetUuid: string} | SocialErrorResult> {
  const targetUuid = normalizeSocialUuid(rawTargetUuid);
  if (!targetUuid) {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid Minecraft UUID.'};
  }
  if (targetUuid === callerUuid) {
    return {
      ok: false,
      status: 400,
      code: 'SELF_ACTION_NOT_ALLOWED',
      error: 'Invalid target UUID.',
    };
  }
  const [userA, userB] = canonicalUuidPair(callerUuid, targetUuid);
  const res = await db.execute(
    `DELETE FROM maple_friendships WHERE user_a_uuid = $1 AND user_b_uuid = $2`,
    [userA, userB],
  );
  return {ok: true, removed: res.rowCount > 0, targetUuid};
}

export async function blockPlayer(
  db: MapleDatabase,
  callerUuid: string,
  input: {targetUuid?: unknown; targetUsername?: unknown; reason?: unknown},
): Promise<{ok: true; blockedUuid: string; createdAtIso: string} | SocialErrorResult> {
  const targetRes = await resolveVerifiedPlayerTarget(db, input);
  if (!targetRes.ok) return targetRes;
  const targetUuid = targetRes.minecraftUuid;

  if (targetUuid === callerUuid) {
    return {
      ok: false,
      status: 400,
      code: 'SELF_ACTION_NOT_ALLOWED',
      error: 'You cannot block yourself.',
    };
  }

  const reason = sanitizeOptionalNote(input.reason, 240);
  const nowIso = new Date().toISOString();
  const [userA, userB] = canonicalUuidPair(callerUuid, targetUuid);

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO maple_player_blocks (blocker_uuid, blocked_uuid, reason, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (blocker_uuid, blocked_uuid) DO UPDATE SET
         reason = EXCLUDED.reason,
         created_at = EXCLUDED.created_at`,
      [callerUuid, targetUuid, reason, nowIso],
    );
    await tx.execute(
      `DELETE FROM maple_friendships WHERE user_a_uuid = $1 AND user_b_uuid = $2`,
      [userA, userB],
    );
    await tx.execute(
      `UPDATE maple_friend_requests
       SET status = 'cancelled', updated_at = $1, responded_at = $1
       WHERE status = 'pending'
         AND ((sender_uuid = $2 AND recipient_uuid = $3) OR (sender_uuid = $3 AND recipient_uuid = $2))`,
      [nowIso, callerUuid, targetUuid],
    );
  });

  return {ok: true, blockedUuid: targetUuid, createdAtIso: nowIso};
}

export async function unblockPlayer(
  db: MapleDatabase,
  callerUuid: string,
  rawTargetUuid: string,
): Promise<{ok: true; unblocked: boolean; targetUuid: string} | SocialErrorResult> {
  const targetUuid = normalizeSocialUuid(rawTargetUuid);
  if (!targetUuid) {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid Minecraft UUID.'};
  }
  const res = await db.execute(
    `DELETE FROM maple_player_blocks WHERE blocker_uuid = $1 AND blocked_uuid = $2`,
    [callerUuid, targetUuid],
  );
  return {ok: true, unblocked: res.rowCount > 0, targetUuid};
}

export async function getOrCreateDmConversation(
  db: MapleDatabase,
  callerUuid: string,
  input: {peerUuid?: unknown; peerUsername?: unknown},
  assetBaseUrl = '',
): Promise<{ok: true; created: boolean; conversation: DmConversationDto} | SocialErrorResult> {
  const targetRes = await resolveVerifiedPlayerTarget(db, {
    targetUuid: input.peerUuid,
    targetUsername: input.peerUsername,
  });
  if (!targetRes.ok) return targetRes;
  const peerUuid = targetRes.minecraftUuid;

  if (peerUuid === callerUuid) {
    return {
      ok: false,
      status: 400,
      code: 'SELF_ACTION_NOT_ALLOWED',
      error: 'You cannot open a direct message conversation with yourself.',
    };
  }

  const blocks = await getBlockSetsForCaller(db, callerUuid);
  if (blocks.eitherBlocked.has(peerUuid)) {
    return {
      ok: false,
      status: 403,
      code: 'USER_BLOCKED',
      error: 'Direct messages cannot be opened when a block exists between players.',
    };
  }

  const [partA, partB] = canonicalUuidPair(callerUuid, peerUuid);
  const existing = await db.queryOne<{
    id: string;
    participant_a_uuid: string;
    participant_b_uuid: string;
    last_message_id: string | null;
    last_message_preview: string | null;
    last_message_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, participant_a_uuid, participant_b_uuid, last_message_id,
            last_message_preview, last_message_at, created_at, updated_at
     FROM maple_dm_conversations
     WHERE participant_a_uuid = $1 AND participant_b_uuid = $2`,
    [partA, partB],
  );

  const [peerPrivacy, friendsSet] = await Promise.all([
    getSocialPrivacySettings(db, peerUuid),
    getFriendUuidSet(db, callerUuid),
  ]);
  const isFriend = friendsSet.has(peerUuid);
  const sendCheck = canSendDirectMessage({
    dmPolicy: peerPrivacy.dmPolicy,
    isFriend,
    isBlocked: false,
  });

  if (!existing && !sendCheck.ok) {
    return {
      ok: false,
      status: sendCheck.status,
      code: sendCheck.code,
      error: sendCheck.error,
    };
  }

  let created = false;
  let convRow = existing;
  if (!convRow) {
    const nowIso = new Date().toISOString();
    const convId = `dm_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const insertRes = await db.execute(
      `INSERT INTO maple_dm_conversations (
         id, participant_a_uuid, participant_b_uuid,
         last_message_id, last_message_preview, last_message_at,
         created_at, updated_at
       ) VALUES ($1, $2, $3, NULL, NULL, NULL, $4, $4)
       ON CONFLICT (participant_a_uuid, participant_b_uuid) DO NOTHING`,
      [convId, partA, partB, nowIso],
    );
    created = insertRes.rowCount > 0;
    convRow = await db.queryOne(
      `SELECT id, participant_a_uuid, participant_b_uuid, last_message_id,
              last_message_preview, last_message_at, created_at, updated_at
       FROM maple_dm_conversations
       WHERE participant_a_uuid = $1 AND participant_b_uuid = $2`,
      [partA, partB],
    );
  }

  if (!convRow) {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL_ERROR',
      error: 'Unable to resolve direct message conversation.',
    };
  }

  const hydrated = await hydrateDmConversations(db, callerUuid, [convRow], assetBaseUrl);
  const conversation = hydrated[0];
  if (!conversation) {
    return {
      ok: false,
      status: 404,
      code: 'PLAYER_NOT_FOUND',
      error: 'Peer player could not be resolved.',
    };
  }

  return {ok: true, created, conversation};
}

async function hydrateDmConversations(
  db: MapleDatabase,
  callerUuid: string,
  convRows: Array<{
    id: string;
    participant_a_uuid: string;
    participant_b_uuid: string;
    last_message_id: string | null;
    last_message_preview: string | null;
    last_message_at: string | null;
    created_at: string;
    updated_at: string;
  }>,
  assetBaseUrl = '',
): Promise<DmConversationDto[]> {
  if (convRows.length === 0) return [];
  const convIds = convRows.map((c) => c.id);
  const peerUuids = convRows.map((c) =>
    c.participant_a_uuid === callerUuid ? c.participant_b_uuid : c.participant_a_uuid,
  );

  const convPlaceholders = convIds.map((_, idx) => `$${idx + 2}`).join(', ');
  const [cards, presenceBatch, peerPrivacyMap, friendSet, blocks, readStates] = await Promise.all([
    resolveSocialPlayerCardsBatch(db, peerUuids, assetBaseUrl),
    getBatchPresence(db, callerUuid, peerUuids),
    getPrivacySettingsMap(db, peerUuids),
    getFriendUuidSet(db, callerUuid),
    getBlockSetsForCaller(db, callerUuid),
    db.queryAll<{
      conversation_id: string;
      last_read_message_id: string | null;
      last_read_at: string;
    }>(
      `SELECT conversation_id, last_read_message_id, last_read_at
       FROM maple_dm_read_states
       WHERE minecraft_uuid = $1 AND conversation_id IN (${convPlaceholders})`,
      [callerUuid, ...convIds],
    ),
  ]);

  const readMap = new Map(readStates.map((r) => [r.conversation_id, r]));

  const unreadCounts = new Map<string, number>();
  await Promise.all(
    convRows.map(async (conv) => {
      const readState = readMap.get(conv.id);
      if (!conv.last_message_id) {
        unreadCounts.set(conv.id, 0);
        return;
      }
      if (readState) {
        const countRow = await db.queryOne<{cnt: number | string}>(
          `SELECT COUNT(*) AS cnt
           FROM maple_dm_messages
           WHERE conversation_id = $1
             AND sender_uuid <> $2
             AND deleted_at IS NULL
             AND (
               created_at > $3
               OR (created_at = $3 AND id > $4)
             )`,
          [
            conv.id,
            callerUuid,
            readState.last_read_at,
            readState.last_read_message_id ?? '',
          ],
        );
        unreadCounts.set(conv.id, Number(countRow?.cnt ?? 0));
      } else {
        const countRow = await db.queryOne<{cnt: number | string}>(
          `SELECT COUNT(*) AS cnt
           FROM maple_dm_messages
           WHERE conversation_id = $1
             AND sender_uuid <> $2
             AND deleted_at IS NULL`,
          [conv.id, callerUuid],
        );
        unreadCounts.set(conv.id, Number(countRow?.cnt ?? 0));
      }
    }),
  );

  const out: DmConversationDto[] = [];
  for (const conv of convRows) {
    const peerUuid =
      conv.participant_a_uuid === callerUuid ? conv.participant_b_uuid : conv.participant_a_uuid;
    const card = cards.get(peerUuid);
    if (!card) continue;
    const readState = readMap.get(conv.id);
    const peerPrivacy = peerPrivacyMap.get(peerUuid) ?? defaultPrivacySettings(peerUuid);
    const dmGate = canSendDirectMessage({
      dmPolicy: peerPrivacy.dmPolicy,
      isFriend: friendSet.has(peerUuid),
      isBlocked: blocks.eitherBlocked.has(peerUuid),
    });

    out.push({
      id: conv.id,
      peerUuid,
      peer: card,
      peerPresence: presenceBatch.presences[peerUuid] ?? {
        minecraftUuid: peerUuid,
        status: 'offline',
        clientSurface: null,
        serverAddress: null,
        lastSeenAtIso: null,
        expiresAtIso: null,
        hidden: false,
      },
      lastMessageId: conv.last_message_id ?? null,
      lastMessagePreview: conv.last_message_preview ?? null,
      lastMessageAtIso: conv.last_message_at ?? null,
      unreadCount: unreadCounts.get(conv.id) ?? 0,
      lastReadMessageId: readState?.last_read_message_id ?? null,
      lastReadAtIso: readState?.last_read_at ?? null,
      canSendDirectMessage: dmGate.ok,
      dmDisabledReason: dmGate.ok ? null : dmGate.error,
      createdAtIso: conv.created_at,
      updatedAtIso: conv.updated_at,
    });
  }

  return out;
}

export async function listDmConversations(
  db: MapleDatabase,
  callerUuid: string,
  limit = 50,
  assetBaseUrl = '',
): Promise<DmConversationDto[]> {
  const capped = Math.max(1, Math.min(100, limit));
  const convRows = await db.queryAll<{
    id: string;
    participant_a_uuid: string;
    participant_b_uuid: string;
    last_message_id: string | null;
    last_message_preview: string | null;
    last_message_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, participant_a_uuid, participant_b_uuid, last_message_id,
            last_message_preview, last_message_at, created_at, updated_at
     FROM maple_dm_conversations
     WHERE participant_a_uuid = $1 OR participant_b_uuid = $1
     ORDER BY COALESCE(last_message_at, updated_at) DESC, id DESC
     LIMIT $2`,
    [callerUuid, capped],
  );
  return hydrateDmConversations(db, callerUuid, convRows, assetBaseUrl);
}

function mapDmMessageRow(row: {
  id: string;
  conversation_id: string;
  sender_uuid: string;
  recipient_uuid: string;
  body: string;
  client_nonce: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
}): DmMessageDto {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderUuid: row.sender_uuid,
    recipientUuid: row.recipient_uuid,
    body: row.deleted_at ? '' : row.body,
    clientNonce: row.client_nonce ?? null,
    createdAtIso: row.created_at,
    editedAtIso: row.edited_at ?? null,
    deletedAtIso: row.deleted_at ?? null,
  };
}

export async function listDmMessages(
  db: MapleDatabase,
  callerUuid: string,
  conversationId: string,
  options: {before?: unknown; after?: unknown; limit?: unknown} = {},
): Promise<
  | {
      ok: true;
      conversationId: string;
      messages: DmMessageDto[];
      hasMore: boolean;
      prevCursor: string | null;
      nextCursor: string | null;
    }
  | SocialErrorResult
> {
  const cleanConvId = conversationId.trim();
  const conv = await db.queryOne<{
    id: string;
    participant_a_uuid: string;
    participant_b_uuid: string;
  }>(
    `SELECT id, participant_a_uuid, participant_b_uuid
     FROM maple_dm_conversations
     WHERE id = $1`,
    [cleanConvId],
  );
  if (!conv) {
    return {
      ok: false,
      status: 404,
      code: 'CONVERSATION_NOT_FOUND',
      error: 'Direct message conversation not found.',
    };
  }
  if (conv.participant_a_uuid !== callerUuid && conv.participant_b_uuid !== callerUuid) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'You are not a participant of this conversation.',
    };
  }

  const parsedLimit =
    typeof options.limit === 'string' || typeof options.limit === 'number'
      ? Number(options.limit)
      : 50;
  const limit = Number.isFinite(parsedLimit)
    ? Math.max(1, Math.min(100, Math.floor(parsedLimit)))
    : 50;

  const hasBefore = typeof options.before === 'string' && options.before.trim().length > 0;
  const hasAfter = typeof options.after === 'string' && options.after.trim().length > 0;
  if (hasBefore && hasAfter) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CURSOR',
      error: 'Specify at most one of before or after.',
    };
  }

  const beforeCursor = hasBefore ? decodeDmCursor(options.before) : null;
  if (hasBefore && !beforeCursor) {
    return {ok: false, status: 400, code: 'INVALID_CURSOR', error: 'Invalid before cursor.'};
  }
  const afterCursor = hasAfter ? decodeDmCursor(options.after) : null;
  if (hasAfter && !afterCursor) {
    return {ok: false, status: 400, code: 'INVALID_CURSOR', error: 'Invalid after cursor.'};
  }

  type RawMsg = {
    id: string;
    conversation_id: string;
    sender_uuid: string;
    recipient_uuid: string;
    body: string;
    client_nonce: string | null;
    created_at: string;
    edited_at: string | null;
    deleted_at: string | null;
  };

  let rows: RawMsg[];
  let hasMore = false;

  if (afterCursor) {
    const fetched = await db.queryAll<RawMsg>(
      `SELECT id, conversation_id, sender_uuid, recipient_uuid, body,
              client_nonce, created_at, edited_at, deleted_at
       FROM maple_dm_messages
       WHERE conversation_id = $1
         AND deleted_at IS NULL
         AND (
           created_at > $2
           OR (created_at = $2 AND id > $3)
         )
       ORDER BY created_at ASC, id ASC
       LIMIT $4`,
      [cleanConvId, afterCursor.createdAtIso, afterCursor.id, limit + 1],
    );
    hasMore = fetched.length > limit;
    rows = fetched.slice(0, limit);
  } else if (beforeCursor) {
    const fetched = await db.queryAll<RawMsg>(
      `SELECT id, conversation_id, sender_uuid, recipient_uuid, body,
              client_nonce, created_at, edited_at, deleted_at
       FROM maple_dm_messages
       WHERE conversation_id = $1
         AND deleted_at IS NULL
         AND (
           created_at < $2
           OR (created_at = $2 AND id < $3)
         )
       ORDER BY created_at DESC, id DESC
       LIMIT $4`,
      [cleanConvId, beforeCursor.createdAtIso, beforeCursor.id, limit + 1],
    );
    hasMore = fetched.length > limit;
    rows = fetched.slice(0, limit).reverse();
  } else {
    const fetched = await db.queryAll<RawMsg>(
      `SELECT id, conversation_id, sender_uuid, recipient_uuid, body,
              client_nonce, created_at, edited_at, deleted_at
       FROM maple_dm_messages
       WHERE conversation_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      [cleanConvId, limit + 1],
    );
    hasMore = fetched.length > limit;
    rows = fetched.slice(0, limit).reverse();
  }

  const messages = rows.map(mapDmMessageRow);
  const firstMsg = messages[0];
  const lastMsg = messages[messages.length - 1];

  return {
    ok: true,
    conversationId: cleanConvId,
    messages,
    hasMore,
    prevCursor: firstMsg ? encodeDmCursor({createdAtIso: firstMsg.createdAtIso, id: firstMsg.id}) : null,
    nextCursor: lastMsg ? encodeDmCursor({createdAtIso: lastMsg.createdAtIso, id: lastMsg.id}) : null,
  };
}

export async function sendDmMessage(
  db: MapleDatabase,
  callerUuid: string,
  conversationId: string,
  input: {body: unknown; clientNonce?: unknown},
): Promise<
  | {ok: true; status: 200 | 201; deduplicated: boolean; message: DmMessageDto}
  | SocialErrorResult
> {
  const cleanConvId = conversationId.trim();
  const bodyCheck = sanitizeChatMessageBody(input.body);
  if (!bodyCheck.ok) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: bodyCheck.error};
  }
  const nonceCheck = validateClientNonce(input.clientNonce);
  if (!nonceCheck.ok) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: nonceCheck.error};
  }

  const conv = await db.queryOne<{
    id: string;
    participant_a_uuid: string;
    participant_b_uuid: string;
  }>(
    `SELECT id, participant_a_uuid, participant_b_uuid
     FROM maple_dm_conversations
     WHERE id = $1`,
    [cleanConvId],
  );
  if (!conv) {
    return {
      ok: false,
      status: 404,
      code: 'CONVERSATION_NOT_FOUND',
      error: 'Direct message conversation not found.',
    };
  }
  if (conv.participant_a_uuid !== callerUuid && conv.participant_b_uuid !== callerUuid) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'You are not a participant of this conversation.',
    };
  }
  const recipientUuid =
    conv.participant_a_uuid === callerUuid ? conv.participant_b_uuid : conv.participant_a_uuid;

  const [blocks, privacyMap, friendSet] = await Promise.all([
    getBlockSetsForCaller(db, callerUuid),
    getPrivacySettingsMap(db, [recipientUuid]),
    getFriendUuidSet(db, callerUuid),
  ]);
  const gate = canSendDirectMessage({
    dmPolicy: privacyMap.get(recipientUuid)?.dmPolicy ?? 'friends',
    isFriend: friendSet.has(recipientUuid),
    isBlocked: blocks.eitherBlocked.has(recipientUuid),
  });
  if (!gate.ok) {
    return gate;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const messageId = createSortableMessageId(nowMs);

  return db.transaction(async (tx) => {
    if (nonceCheck.nonce) {
      const existingMsg = await tx.queryOne<{
        id: string;
        conversation_id: string;
        sender_uuid: string;
        recipient_uuid: string;
        body: string;
        client_nonce: string | null;
        created_at: string;
        edited_at: string | null;
        deleted_at: string | null;
      }>(
        `SELECT id, conversation_id, sender_uuid, recipient_uuid, body,
                client_nonce, created_at, edited_at, deleted_at
         FROM maple_dm_messages
         WHERE conversation_id = $1 AND sender_uuid = $2 AND client_nonce = $3`,
        [cleanConvId, callerUuid, nonceCheck.nonce],
      );
      if (existingMsg) {
        return {
          ok: true as const,
          status: 200 as const,
          deduplicated: true,
          message: mapDmMessageRow(existingMsg),
        };
      }
    }

    await tx.execute(
      `INSERT INTO maple_dm_messages (
         id, conversation_id, sender_uuid, recipient_uuid,
         body, client_nonce, created_at, edited_at, deleted_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, NULL)`,
      [
        messageId,
        cleanConvId,
        callerUuid,
        recipientUuid,
        bodyCheck.body,
        nonceCheck.nonce,
        nowIso,
      ],
    );

    await tx.execute(
      `UPDATE maple_dm_conversations
       SET last_message_id = $1,
           last_message_preview = $2,
           last_message_at = $3,
           updated_at = $3
       WHERE id = $4`,
      [messageId, bodyCheck.preview, nowIso, cleanConvId],
    );

    await tx.execute(
      `INSERT INTO maple_dm_read_states (
         conversation_id, minecraft_uuid, last_read_message_id, last_read_at, updated_at
       ) VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT (conversation_id, minecraft_uuid) DO UPDATE SET
         last_read_message_id = EXCLUDED.last_read_message_id,
         last_read_at = EXCLUDED.last_read_at,
         updated_at = EXCLUDED.updated_at`,
      [cleanConvId, callerUuid, messageId, nowIso],
    );

    return {
      ok: true as const,
      status: 201 as const,
      deduplicated: false,
      message: {
        id: messageId,
        conversationId: cleanConvId,
        senderUuid: callerUuid,
        recipientUuid,
        body: bodyCheck.body,
        clientNonce: nonceCheck.nonce,
        createdAtIso: nowIso,
        editedAtIso: null,
        deletedAtIso: null,
      },
    };
  });
}

export async function markDmConversationRead(
  db: MapleDatabase,
  callerUuid: string,
  conversationId: string,
  input: {lastReadMessageId?: unknown} = {},
): Promise<
  | {
      ok: true;
      conversationId: string;
      lastReadMessageId: string | null;
      lastReadAtIso: string;
      unreadCount: number;
    }
  | SocialErrorResult
> {
  const cleanConvId = conversationId.trim();
  const conv = await db.queryOne<{
    id: string;
    participant_a_uuid: string;
    participant_b_uuid: string;
    last_message_id: string | null;
    last_message_at: string | null;
  }>(
    `SELECT id, participant_a_uuid, participant_b_uuid, last_message_id, last_message_at
     FROM maple_dm_conversations
     WHERE id = $1`,
    [cleanConvId],
  );
  if (!conv) {
    return {
      ok: false,
      status: 404,
      code: 'CONVERSATION_NOT_FOUND',
      error: 'Direct message conversation not found.',
    };
  }
  if (conv.participant_a_uuid !== callerUuid && conv.participant_b_uuid !== callerUuid) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'You are not a participant of this conversation.',
    };
  }

  let targetMessageId: string | null = conv.last_message_id ?? null;
  let targetReadAtIso = conv.last_message_at ?? new Date().toISOString();

  if (typeof input.lastReadMessageId === 'string' && input.lastReadMessageId.trim()) {
    const requestedId = input.lastReadMessageId.trim();
    const msgRow = await db.queryOne<{id: string; created_at: string}>(
      `SELECT id, created_at FROM maple_dm_messages
       WHERE id = $1 AND conversation_id = $2`,
      [requestedId, cleanConvId],
    );
    if (!msgRow) {
      return {
        ok: false,
        status: 404,
        code: 'MESSAGE_NOT_FOUND',
        error: 'Specified message was not found in this conversation.',
      };
    }
    targetMessageId = msgRow.id;
    targetReadAtIso = msgRow.created_at;
  }

  const nowIso = new Date().toISOString();
  await db.execute(
    `INSERT INTO maple_dm_read_states (
       conversation_id, minecraft_uuid, last_read_message_id, last_read_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (conversation_id, minecraft_uuid) DO UPDATE SET
       last_read_message_id = EXCLUDED.last_read_message_id,
       last_read_at = EXCLUDED.last_read_at,
       updated_at = EXCLUDED.updated_at`,
    [cleanConvId, callerUuid, targetMessageId, targetReadAtIso, nowIso],
  );

  const countRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt
     FROM maple_dm_messages
     WHERE conversation_id = $1
       AND sender_uuid <> $2
       AND deleted_at IS NULL
       AND (created_at > $3 OR (created_at = $3 AND id > $4))`,
    [cleanConvId, callerUuid, targetReadAtIso, targetMessageId ?? ''],
  );

  return {
    ok: true,
    conversationId: cleanConvId,
    lastReadMessageId: targetMessageId,
    lastReadAtIso: targetReadAtIso,
    unreadCount: Number(countRow?.cnt ?? 0),
  };
}

export async function pollSocialEvents(
  db: MapleDatabase,
  callerUuid: string,
  options: {after?: unknown; limit?: unknown} = {},
): Promise<
  | {
      ok: true;
      afterIso: string;
      cursorIso: string;
      serverTimeIso: string;
      hasMore: boolean;
      events: SocialEventDto[];
    }
  | SocialErrorResult
> {
  const serverNowMs = Date.now();
  const serverNowIso = new Date(serverNowMs).toISOString();

  let afterIso = new Date(serverNowMs - 60 * 1000).toISOString();
  if (typeof options.after === 'string' && options.after.trim()) {
    const parsed = Date.parse(options.after.trim());
    if (!Number.isFinite(parsed)) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: 'after query parameter must be a valid ISO-8601 timestamp.',
      };
    }
    afterIso = new Date(parsed).toISOString();
  }

  const parsedLimit =
    typeof options.limit === 'string' || typeof options.limit === 'number'
      ? Number(options.limit)
      : 60;
  const limit = Number.isFinite(parsedLimit)
    ? Math.max(1, Math.min(100, Math.floor(parsedLimit)))
    : 60;

  // Split into two small stages so a single poll cannot occupy all 5 serverless pool slots at once.
  const [blocks, friendSet] = await Promise.all([
    getBlockSetsForCaller(db, callerUuid),
    getFriendUuidSet(db, callerUuid),
  ]);
  const [dmRows, reqRows, friendshipRows] = await Promise.all([
    db.queryAll<{
      id: string;
      conversation_id: string;
      sender_uuid: string;
      recipient_uuid: string;
      body: string;
      client_nonce: string | null;
      created_at: string;
      edited_at: string | null;
      deleted_at: string | null;
    }>(
      `SELECT id, conversation_id, sender_uuid, recipient_uuid, body,
              client_nonce, created_at, edited_at, deleted_at
       FROM maple_dm_messages
       WHERE (recipient_uuid = $1 OR sender_uuid = $1)
         AND created_at > $2
         AND deleted_at IS NULL
       ORDER BY created_at ASC, id ASC
       LIMIT $3`,
      [callerUuid, afterIso, limit],
    ),
    db.queryAll<{
      id: string;
      sender_uuid: string;
      recipient_uuid: string;
      status: string;
      updated_at: string;
    }>(
      `SELECT id, sender_uuid, recipient_uuid, status, updated_at
       FROM maple_friend_requests
       WHERE (sender_uuid = $1 OR recipient_uuid = $1)
         AND updated_at > $2
       ORDER BY updated_at ASC
       LIMIT $3`,
      [callerUuid, afterIso, limit],
    ),
    db.queryAll<{
      id: string;
      user_a_uuid: string;
      user_b_uuid: string;
      created_at: string;
    }>(
      `SELECT id, user_a_uuid, user_b_uuid, created_at
       FROM maple_friendships
       WHERE (user_a_uuid = $1 OR user_b_uuid = $1)
         AND created_at > $2
       ORDER BY created_at ASC
       LIMIT $3`,
      [callerUuid, afterIso, limit],
    ),
  ]);

  const friendUuids = Array.from(friendSet).filter((u) => !blocks.eitherBlocked.has(u));
  let presenceEvents: SocialEventDto[] = [];
  if (friendUuids.length > 0) {
    const placeholders = friendUuids.map((_, idx) => `$${idx + 2}`).join(', ');
    const changedPresenceRows = await db.queryAll<{
      minecraft_uuid: string;
      updated_at: string;
    }>(
      `SELECT minecraft_uuid, updated_at
       FROM maple_player_presence
       WHERE updated_at > $1
         AND minecraft_uuid IN (${placeholders})
       ORDER BY updated_at ASC`,
      [afterIso, ...friendUuids],
    );
    if (changedPresenceRows.length > 0) {
      const batch = await getBatchPresence(
        db,
        callerUuid,
        changedPresenceRows.map((r) => r.minecraft_uuid),
        serverNowMs,
      );
      presenceEvents = changedPresenceRows
        .map((row) => {
          const dto = batch.presences[row.minecraft_uuid];
          if (!dto || dto.hidden) return null;
          return {
            type: 'presence_update' as const,
            occurredAtIso: row.updated_at,
            presence: dto,
          };
        })
        .filter((e): e is Extract<SocialEventDto, {type: 'presence_update'}> => Boolean(e));
    }
  }

  const events: SocialEventDto[] = [];

  for (const row of dmRows) {
    const otherUuid = row.sender_uuid === callerUuid ? row.recipient_uuid : row.sender_uuid;
    if (blocks.eitherBlocked.has(otherUuid)) continue;
    events.push({
      type: 'dm_message',
      occurredAtIso: row.created_at,
      conversationId: row.conversation_id,
      message: mapDmMessageRow(row),
    });
  }

  for (const reqRow of reqRows) {
    const otherUuid =
      reqRow.sender_uuid === callerUuid ? reqRow.recipient_uuid : reqRow.sender_uuid;
    if (blocks.eitherBlocked.has(otherUuid)) continue;
    events.push({
      type: 'friend_request',
      occurredAtIso: reqRow.updated_at,
      requestId: reqRow.id,
      status: reqRow.status,
      senderUuid: reqRow.sender_uuid,
      recipientUuid: reqRow.recipient_uuid,
    });
  }

  for (const fRow of friendshipRows) {
    const friendUuid = fRow.user_a_uuid === callerUuid ? fRow.user_b_uuid : fRow.user_a_uuid;
    if (blocks.eitherBlocked.has(friendUuid)) continue;
    events.push({
      type: 'friendship_created',
      occurredAtIso: fRow.created_at,
      friendshipId: fRow.id,
      friendUuid,
    });
  }

  events.push(...presenceEvents);
  events.sort((a, b) => a.occurredAtIso.localeCompare(b.occurredAtIso));

  const hasMore = events.length > limit;
  const sliced = events.slice(0, limit);
  const lastEventIso = sliced.length > 0 ? sliced[sliced.length - 1].occurredAtIso : null;
  const cursorIso =
    hasMore && lastEventIso ? lastEventIso : serverNowIso > (lastEventIso ?? '') ? serverNowIso : lastEventIso ?? serverNowIso;

  return {
    ok: true,
    afterIso,
    cursorIso,
    serverTimeIso: serverNowIso,
    hasMore,
    events: sliced,
  };
}

export async function createSocialReport(
  db: MapleDatabase,
  callerUuid: string,
  input: {
    reportedUuid?: unknown;
    reportedUsername?: unknown;
    category?: unknown;
    reason?: unknown;
    conversationId?: unknown;
    messageId?: unknown;
  },
): Promise<{ok: true; report: SocialReportDto} | SocialErrorResult> {
  const targetRes = await resolveVerifiedPlayerTarget(db, {
    targetUuid: input.reportedUuid,
    targetUsername: input.reportedUsername,
  });
  if (!targetRes.ok) return targetRes;
  const reportedUuid = targetRes.minecraftUuid;

  if (reportedUuid === callerUuid) {
    return {
      ok: false,
      status: 400,
      code: 'SELF_ACTION_NOT_ALLOWED',
      error: 'You cannot file an abuse report against yourself.',
    };
  }

  const category = sanitizeReportCategory(input.category);
  if (!category) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'category must be one of: spam, harassment, impersonation, scam, inappropriate_content, other.',
    };
  }

  const reasonCheck = sanitizeReportReason(input.reason);
  if (!reasonCheck.ok) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: reasonCheck.error};
  }

  let conversationId: string | null =
    typeof input.conversationId === 'string' && input.conversationId.trim()
      ? input.conversationId.trim()
      : null;
  let messageId: string | null =
    typeof input.messageId === 'string' && input.messageId.trim() ? input.messageId.trim() : null;
  let messageExcerpt: string | null = null;

  if (conversationId) {
    const conv = await db.queryOne<{
      id: string;
      participant_a_uuid: string;
      participant_b_uuid: string;
    }>(
      `SELECT id, participant_a_uuid, participant_b_uuid
       FROM maple_dm_conversations
       WHERE id = $1`,
      [conversationId],
    );
    if (!conv) {
      return {ok: false, status: 404, code: 'CONVERSATION_NOT_FOUND', error: 'Conversation not found.'};
    }
    if (conv.participant_a_uuid !== callerUuid && conv.participant_b_uuid !== callerUuid) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        error: 'You are not a participant of the referenced conversation.',
      };
    }
  }

  if (messageId) {
    const msg = await db.queryOne<{
      id: string;
      conversation_id: string;
      sender_uuid: string;
      recipient_uuid: string;
      body: string;
    }>(
      `SELECT id, conversation_id, sender_uuid, recipient_uuid, body
       FROM maple_dm_messages
       WHERE id = $1`,
      [messageId],
    );
    if (!msg) {
      return {ok: false, status: 404, code: 'MESSAGE_NOT_FOUND', error: 'Referenced message not found.'};
    }
    if (conversationId && msg.conversation_id !== conversationId) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: 'Referenced message does not belong to the specified conversation.',
      };
    }
    if (msg.sender_uuid !== callerUuid && msg.recipient_uuid !== callerUuid) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        error: 'You are not a participant of the referenced message.',
      };
    }
    conversationId = msg.conversation_id;
    messageId = msg.id;
    messageExcerpt = msg.body.slice(0, 400);
  }

  const nowIso = new Date().toISOString();
  const reportId = `srep_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

  await db.execute(
    `INSERT INTO maple_social_reports (
       id, reporter_uuid, reported_uuid, category, reason,
       conversation_id, message_id, message_excerpt,
       status, reviewed_by_user_id, review_note,
       created_at, updated_at, resolved_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', NULL, NULL, $9, $9, NULL)`,
    [
      reportId,
      callerUuid,
      reportedUuid,
      category,
      reasonCheck.reason,
      conversationId,
      messageId,
      messageExcerpt,
      nowIso,
    ],
  );

  const [repUser, tgtUser] = await Promise.all([
    db.queryOne<{current_username: string | null}>(
      `SELECT current_username FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [callerUuid],
    ),
    db.queryOne<{current_username: string | null}>(
      `SELECT current_username FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [reportedUuid],
    ),
  ]);

  return {
    ok: true,
    report: {
      id: reportId,
      reporterUuid: callerUuid,
      reporterUsername: repUser?.current_username ?? null,
      reportedUuid,
      reportedUsername: tgtUser?.current_username ?? null,
      category,
      reason: reasonCheck.reason,
      conversationId,
      messageId,
      messageExcerpt,
      status: 'open',
      reviewedByUserId: null,
      reviewNote: null,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      resolvedAtIso: null,
    },
  };
}

export async function listSocialReportsForStaff(
  db: MapleDatabase,
  options: {status?: unknown; limit?: unknown} = {},
): Promise<SocialReportDto[]> {
  const parsedLimit =
    typeof options.limit === 'string' || typeof options.limit === 'number'
      ? Number(options.limit)
      : 50;
  const limit = Number.isFinite(parsedLimit)
    ? Math.max(1, Math.min(200, Math.floor(parsedLimit)))
    : 50;

  const statusFilter =
    typeof options.status === 'string' && options.status.trim() && options.status.trim() !== 'all'
      ? sanitizeReportStatus(options.status)
      : null;

  const whereClause = statusFilter ? `WHERE r.status = $1` : '';
  const params: SqlParam[] = statusFilter ? [statusFilter, limit] : [limit];
  const limitPlaceholder = statusFilter ? '$2' : '$1';

  const rows = await db.queryAll<{
    id: string;
    reporter_uuid: string;
    reporter_username: string | null;
    reported_uuid: string;
    reported_username: string | null;
    category: SocialReportCategory;
    reason: string;
    conversation_id: string | null;
    message_id: string | null;
    message_excerpt: string | null;
    status: SocialReportStatus;
    reviewed_by_user_id: string | null;
    review_note: string | null;
    created_at: string;
    updated_at: string;
    resolved_at: string | null;
  }>(
    `SELECT r.id, r.reporter_uuid, me_rep.current_username AS reporter_username,
            r.reported_uuid, me_tgt.current_username AS reported_username,
            r.category, r.reason, r.conversation_id, r.message_id, r.message_excerpt,
            r.status, r.reviewed_by_user_id, r.review_note,
            r.created_at, r.updated_at, r.resolved_at
     FROM maple_social_reports r
     LEFT JOIN minecraft_entitlements me_rep ON me_rep.minecraft_uuid = r.reporter_uuid
     LEFT JOIN minecraft_entitlements me_tgt ON me_tgt.minecraft_uuid = r.reported_uuid
     ${whereClause}
     ORDER BY r.created_at DESC
     LIMIT ${limitPlaceholder}`,
    params,
  );

  return rows.map((r) => ({
    id: r.id,
    reporterUuid: r.reporter_uuid,
    reporterUsername: r.reporter_username ?? null,
    reportedUuid: r.reported_uuid,
    reportedUsername: r.reported_username ?? null,
    category: r.category,
    reason: r.reason,
    conversationId: r.conversation_id ?? null,
    messageId: r.message_id ?? null,
    messageExcerpt: r.message_excerpt ?? null,
    status: r.status,
    reviewedByUserId: r.reviewed_by_user_id ?? null,
    reviewNote: r.review_note ?? null,
    createdAtIso: r.created_at,
    updatedAtIso: r.updated_at,
    resolvedAtIso: r.resolved_at ?? null,
  }));
}

export async function reviewSocialReportByStaff(
  db: MapleDatabase,
  reportId: string,
  actorUserId: string,
  input: {status?: unknown; reviewNote?: unknown},
): Promise<{ok: true; report: SocialReportDto} | SocialErrorResult> {
  const cleanId = reportId.trim();
  const nextStatus = sanitizeReportStatus(input.status);
  if (!nextStatus) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'status must be one of: open, reviewing, resolved, dismissed.',
    };
  }
  const reviewNote = sanitizeOptionalNote(input.reviewNote, 1000);
  const nowIso = new Date().toISOString();
  const resolvedAtIso = nextStatus === 'resolved' || nextStatus === 'dismissed' ? nowIso : null;

  const existing = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_social_reports WHERE id = $1`,
    [cleanId],
  );
  if (!existing) {
    return {ok: false, status: 404, code: 'REPORT_NOT_FOUND', error: 'Social report not found.'};
  }

  await db.execute(
    `UPDATE maple_social_reports
     SET status = $1,
         reviewed_by_user_id = $2,
         review_note = $3,
         updated_at = $4,
         resolved_at = $5
     WHERE id = $6`,
    [nextStatus, actorUserId, reviewNote, nowIso, resolvedAtIso, cleanId],
  );

  const updated = await db.queryOne<{
    id: string;
    reporter_uuid: string;
    reporter_username: string | null;
    reported_uuid: string;
    reported_username: string | null;
    category: SocialReportCategory;
    reason: string;
    conversation_id: string | null;
    message_id: string | null;
    message_excerpt: string | null;
    status: SocialReportStatus;
    reviewed_by_user_id: string | null;
    review_note: string | null;
    created_at: string;
    updated_at: string;
    resolved_at: string | null;
  }>(
    `SELECT r.id, r.reporter_uuid, me_rep.current_username AS reporter_username,
            r.reported_uuid, me_tgt.current_username AS reported_username,
            r.category, r.reason, r.conversation_id, r.message_id, r.message_excerpt,
            r.status, r.reviewed_by_user_id, r.review_note,
            r.created_at, r.updated_at, r.resolved_at
     FROM maple_social_reports r
     LEFT JOIN minecraft_entitlements me_rep ON me_rep.minecraft_uuid = r.reporter_uuid
     LEFT JOIN minecraft_entitlements me_tgt ON me_tgt.minecraft_uuid = r.reported_uuid
     WHERE r.id = $1`,
    [cleanId],
  );

  if (!updated) {
    return {ok: false, status: 404, code: 'REPORT_NOT_FOUND', error: 'Social report not found.'};
  }

  return {
    ok: true,
    report: {
      id: updated.id,
      reporterUuid: updated.reporter_uuid,
      reporterUsername: updated.reporter_username ?? null,
      reportedUuid: updated.reported_uuid,
      reportedUsername: updated.reported_username ?? null,
      category: updated.category,
      reason: updated.reason,
      conversationId: updated.conversation_id ?? null,
      messageId: updated.message_id ?? null,
      messageExcerpt: updated.message_excerpt ?? null,
      status: updated.status,
      reviewedByUserId: updated.reviewed_by_user_id ?? null,
      reviewNote: updated.review_note ?? null,
      createdAtIso: updated.created_at,
      updatedAtIso: updated.updated_at,
      resolvedAtIso: updated.resolved_at ?? null,
    },
  };
}
