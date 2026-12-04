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
import type {StaffPaymentRecord} from './staffRepo.ts';
import {generateRandomToken, sha256Hex} from '../utils/crypto.ts';

export const LAUNCHER_ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const LAUNCHER_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface LauncherAuthContext {
  sessionId: string;
  familyId: string;
  minecraftUuid: string;
  minecraftUsername: string;
  linkedUserId: string | null;
  linkedAccountCompleted: boolean;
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
  role: MapleUserRole | null;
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
  maplePlusPlanId: MaplePlusPlanId | null;
  maplePlusExpiresAtIso: string | null;
  betaAccess: boolean;
  shardsBalance: number;
  pendingShardsBalance: number;
  cosmetics: LauncherCosmeticItem[];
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
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  equippedCosmetics: {
    id: string;
    kind: string;
    name: string;
    textureUrl: string | null;
  }[];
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
  const row = await db.queryOne<{
    user_id: string;
    handle: string;
    role: MapleUserRole;
    account_status: string;
    maple_account_completed: number | boolean;
  }>(
    `SELECT lmi.user_id, u.handle, u.role, u.account_status, u.maple_account_completed
     FROM linked_minecraft_identities lmi
     JOIN maple_users u ON u.id = lmi.user_id
     WHERE lmi.minecraft_uuid = $1 AND lmi.ownership_verified = 1
     LIMIT 1`,
    [minecraftUuid],
  );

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

  const [cosmeticRows, linkedRow] = await Promise.all([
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
       ORDER BY granted_at DESC`,
      [normalizedUuid],
    ),
    db.queryOne<{
      user_id: string;
      current_username: string;
      skin_url: string | null;
      skin_variant: string | null;
      handle: string;
      role: MapleUserRole;
      maple_account_completed: number | boolean;
      discord_user_id: string | null;
      discord_username: string | null;
      discord_linked_at: string | null;
    }>(
      `SELECT lmi.user_id, lmi.current_username, lmi.skin_url, lmi.skin_variant,
              u.handle, u.role, u.maple_account_completed,
              d.discord_user_id, d.username AS discord_username, d.linked_at AS discord_linked_at
       FROM linked_minecraft_identities lmi
       JOIN maple_users u ON u.id = lmi.user_id
       LEFT JOIN linked_discord_identities d ON d.user_id = lmi.user_id
       WHERE lmi.minecraft_uuid = $1 AND lmi.ownership_verified = 1
       LIMIT 1`,
      [normalizedUuid],
    ),
  ]);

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
    role: linkedRow?.role ?? null,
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
    maplePlusPlanId,
    maplePlusExpiresAtIso,
    betaAccess: toBool(ent.beta_access),
    shardsBalance: Number(ent.shards_balance ?? 0),
    pendingShardsBalance: Number(ent.pending_shards_balance ?? 0),
    cosmetics: cosmeticRows.map((c) => ({
      id: c.cosmetic_id,
      cosmeticId: c.cosmetic_id,
      kind: c.kind || 'cosmetic',
      name: c.cosmetic_name,
      cosmeticName: c.cosmetic_name,
      equipped: toBool(c.equipped),
      textureUrl: c.texture_url ?? null,
      grantedAtIso: c.granted_at,
    })),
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
         WHERE user_id = $5 AND minecraft_uuid = $6 AND ownership_verified = 1`,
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

  const snapshot = await getLauncherSnapshot(db, profile.minecraftUuid, params.websiteUrl);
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

  const snapshot = await getLauncherSnapshot(db, existing.minecraft_uuid, params.websiteUrl);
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

  if (params.accessToken && params.accessToken.trim().startsWith('mpl_la_')) {
    const accessHash = sha256Hex(params.accessToken.trim());
    const row = await db.queryOne<{id: string; family_id: string; minecraft_uuid: string}>(
      `SELECT id, family_id, minecraft_uuid FROM launcher_sessions WHERE access_token_hash = $1 LIMIT 1`,
      [accessHash],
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

  if (params.refreshToken && params.refreshToken.trim().startsWith('mpl_lr_')) {
    const refreshHash = sha256Hex(params.refreshToken.trim());
    const row = await db.queryOne<{id: string; family_id: string}>(
      `SELECT id, family_id FROM launcher_sessions WHERE refresh_token_hash = $1 LIMIT 1`,
      [refreshHash],
    );
    if (row) {
      const res = await db.execute(
        `UPDATE launcher_sessions
         SET revoked_at = $1, revoke_reason = 'user_revoked'
         WHERE family_id = $2 AND revoked_at IS NULL`,
        [nowIso, row.family_id],
      );
      revokedCount += res.rowCount;
    }
  }

  return {revokedCount};
}

export async function resolveLauncherAccessToken(
  db: MapleDatabase,
  authHeader: string | undefined,
): Promise<LauncherAuthContext | null> {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const rawToken = match?.[1]?.trim() ?? '';
  if (!rawToken.startsWith('mpl_la_')) {
    return null;
  }

  const row = await db.queryOne<LauncherSessionRow>(
    `SELECT * FROM launcher_sessions WHERE access_token_hash = $1 LIMIT 1`,
    [sha256Hex(rawToken)],
  );
  if (!row || row.revoked_at) {
    return null;
  }
  if (Date.parse(row.access_expires_at) <= Date.now()) {
    return null;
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

export async function listLauncherPunishments(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<PunishmentRecordDto[]> {
  return listPunishmentsByMinecraftUuid(db, minecraftUuid);
}

export async function lookupVerifiedPlayersForMod(
  db: MapleDatabase,
  rawUuids: unknown[],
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

  const [entitlements, linkedRows, cosmeticsRows] = await Promise.all([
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
    }>(
      `SELECT minecraft_uuid, current_username
       FROM linked_minecraft_identities
       WHERE minecraft_uuid IN (${placeholders}) AND ownership_verified = 1`,
      params,
    ),
    db.queryAll<{
      minecraft_uuid: string;
      cosmetic_id: string;
      cosmetic_name: string;
      kind: string | null;
      texture_url: string | null;
    }>(
      `SELECT minecraft_uuid, cosmetic_id, cosmetic_name, kind, texture_url
       FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid IN (${placeholders}) AND status = 'active' AND equipped = 1`,
      params,
    ),
  ]);

  const entMap = new Map(entitlements.map((e) => [e.minecraft_uuid, e]));
  const linkMap = new Map(linkedRows.map((l) => [l.minecraft_uuid, l]));
  const cosmeticsByUuid = new Map<
    string,
    {id: string; kind: string; name: string; textureUrl: string | null}[]
  >();

  for (const c of cosmeticsRows) {
    const arr = cosmeticsByUuid.get(c.minecraft_uuid) ?? [];
    arr.push({
      id: c.cosmetic_id,
      kind: c.kind || 'cosmetic',
      name: c.cosmetic_name,
      textureUrl: c.texture_url ?? null,
    });
    cosmeticsByUuid.set(c.minecraft_uuid, arr);
  }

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

    verifiedUuids.push(uuid);
    players[uuid] = {
      minecraftUuid: uuid,
      username: ent?.current_username ?? link?.current_username ?? null,
      mapleVerified: true,
      maplePlusActive,
      maplePlusPlanId,
      equippedCosmetics: cosmeticsByUuid.get(uuid) ?? [],
    };
  }

  return {verifiedUuids, players};
}
