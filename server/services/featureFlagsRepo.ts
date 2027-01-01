import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import {
  getPermissionErrorMessage,
  hasPanelPermission,
  type PanelActor,
} from './panelRbac.ts';

export const COSMETICS_SHOWCASE_FLAG_KEY = 'beta_cosmetics_showcase';

export type FeatureFlagKind = 'section' | 'feature';

export interface PlatformFeatureFlagDto {
  key: string;
  label: string;
  description: string;
  buttonLabel: string;
  targetPath: string;
  kind: FeatureFlagKind;
  sortOrder: number;
  isBeta: boolean;
  isEnabled: boolean;
  isSystem: boolean;
  updatedByHandle: string | null;
  updatedAtIso: string;
}

export interface PublicFeatureButtonDto {
  key: string;
  label: string;
  buttonLabel: string;
  targetPath: string;
  kind: FeatureFlagKind;
  isBeta: boolean;
}

export interface PublicFeatureMapEntry {
  enabled: boolean;
  isBeta: boolean;
  kind: FeatureFlagKind;
}

interface FeatureFlagRow extends Record<string, unknown> {
  key: string;
  label: string;
  description: string;
  button_label: string;
  target_path: string;
  kind: string;
  sort_order: number;
  is_beta: number | boolean;
  is_enabled: number | boolean;
  is_system: number | boolean;
  updated_by_user_id: string | null;
  updated_by_handle: string | null;
  created_at: string;
  updated_at: string;
}

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function normalizeKind(raw: unknown): FeatureFlagKind {
  return raw === 'feature' ? 'feature' : 'section';
}

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

function normalizeTargetPath(raw: string | undefined): string | null {
  const trimmed = (raw ?? '/store').trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || /[\r\n\0\\]/.test(trimmed)) {
    return null;
  }
  return trimmed.slice(0, 160);
}

function mapFeatureFlagRow(row: FeatureFlagRow): PlatformFeatureFlagDto {
  return {
    key: row.key,
    label: row.label,
    description: row.description,
    buttonLabel: row.button_label,
    targetPath: row.target_path,
    kind: normalizeKind(row.kind),
    sortOrder: Number(row.sort_order ?? 50),
    isBeta: toBool(row.is_beta),
    isEnabled: toBool(row.is_enabled),
    isSystem: toBool(row.is_system),
    updatedByHandle: row.updated_by_handle ?? null,
    updatedAtIso: row.updated_at,
  };
}

const FEATURE_FLAGS_CACHE_TTL_MS = 30_000;
const featureFlagsCacheByDb = new WeakMap<
  object,
  {expiresAt: number; items: PlatformFeatureFlagDto[]}
>();

export function invalidateFeatureFlagsCache(db?: object): void {
  if (db) featureFlagsCacheByDb.delete(db);
}

export async function listFeatureFlags(
  db: MapleDatabase,
  options: {bypassCache?: boolean} = {},
): Promise<PlatformFeatureFlagDto[]> {
  if (!options.bypassCache) {
    const cached = featureFlagsCacheByDb.get(db);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.items;
    }
  }
  const rows = await db.queryAll<FeatureFlagRow>(
    `SELECT key, label, description, button_label, target_path, kind, sort_order,
            is_beta, is_enabled, is_system, updated_by_user_id, updated_by_handle,
            created_at, updated_at
     FROM platform_feature_flags
     ORDER BY sort_order ASC, is_system DESC, created_at ASC`,
  );
  const items = rows.map(mapFeatureFlagRow);
  featureFlagsCacheByDb.set(db, {
    expiresAt: Date.now() + FEATURE_FLAGS_CACHE_TTL_MS,
    items,
  });
  return items;
}

export async function getPublicFeatureState(db: MapleDatabase): Promise<{
  featureFlags: Record<string, PublicFeatureMapEntry>;
  publicFeatures: PublicFeatureButtonDto[];
}> {
  const all = await listFeatureFlags(db);
  const featureFlags: Record<string, PublicFeatureMapEntry> = {};
  const publicFeatures: PublicFeatureButtonDto[] = [];

  for (const item of all) {
    featureFlags[item.key] = {
      enabled: item.isEnabled,
      isBeta: item.isBeta,
      kind: item.kind,
    };
  }

  return {featureFlags, publicFeatures};
}

export async function isFeatureEnabled(db: MapleDatabase, key: string): Promise<boolean> {
  const cleanKey = key.trim();
  if (!cleanKey) return false;
  const cached = featureFlagsCacheByDb.get(db);
  if (cached && cached.expiresAt > Date.now()) {
    const hit = cached.items.find((f) => f.key === cleanKey);
    return hit ? hit.isEnabled : false;
  }
  const all = await listFeatureFlags(db);
  const found = all.find((f) => f.key === cleanKey);
  return found ? found.isEnabled : false;
}

/**
 * Checks an ecosystem operational toggle (defaults to enabled if row is missing so
 * existing functionality never breaks during partial migrations).
 */
export async function isEcosystemFeatureEnabled(
  db: MapleDatabase,
  key: string,
): Promise<boolean> {
  const cleanKey = key.trim();
  if (!cleanKey) return true;
  const all = await listFeatureFlags(db);
  const found = all.find((f) => f.key === cleanKey);
  return found ? found.isEnabled : true;
}

export interface DailyRewardBlacklistEntryDto {
  userId: string;
  mapleId: string | null;
  username: string;
  email: string | null;
  minecraftUsername: string | null;
  reason: string;
  createdByHandle: string | null;
  createdAtIso: string;
}

interface DailyRewardBlacklistRow extends Record<string, unknown> {
  user_id: string;
  maple_short_id: string | null;
  handle: string | null;
  primary_email: string | null;
  minecraft_username: string | null;
  reason: string | null;
  created_by_handle: string | null;
  created_at: string;
}

export async function isUserBlacklistedFromDailyRewards(
  db: MapleDatabase,
  userId: string,
): Promise<{blacklisted: true; reason: string} | {blacklisted: false}> {
  if (!userId) return {blacklisted: false};
  const row = await db.queryOne<{user_id: string; reason: string | null}>(
    `SELECT user_id, reason FROM daily_reward_blacklist WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  if (!row) return {blacklisted: false};
  return {blacklisted: true, reason: (row.reason ?? '').trim()};
}

export async function listDailyRewardBlacklist(
  db: MapleDatabase,
): Promise<DailyRewardBlacklistEntryDto[]> {
  const rows = await db.queryAll<DailyRewardBlacklistRow>(
    `SELECT b.user_id,
            u.maple_short_id,
            u.handle,
            u.primary_email,
            mc.current_username AS minecraft_username,
            b.reason,
            b.created_by_handle,
            b.created_at
     FROM daily_reward_blacklist b
     LEFT JOIN maple_users u ON u.id = b.user_id
     LEFT JOIN linked_minecraft_identities mc ON mc.user_id = b.user_id
     ORDER BY b.created_at DESC`,
  );
  return rows.map((row) => ({
    userId: row.user_id,
    mapleId: row.maple_short_id ?? null,
    username: row.handle ?? row.user_id,
    email: row.primary_email ?? null,
    minecraftUsername: row.minecraft_username ?? null,
    reason: (row.reason ?? '').trim(),
    createdByHandle: row.created_by_handle ?? null,
    createdAtIso: row.created_at,
  }));
}

export async function blacklistUserFromDailyRewards(
  db: MapleDatabase,
  actor: PanelActor,
  input: {query: string; reason?: string},
): Promise<
  | {ok: true; entry: DailyRewardBlacklistEntryDto}
  | {ok: false; status: number; error: string}
> {
  if (!hasPanelPermission(actor.role, 'rewards.blacklist.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('rewards.blacklist.manage')};
  }
  const rawQuery = input.query.trim();
  if (rawQuery.length < 2 || rawQuery.length > 120) {
    return {ok: false, status: 400, error: 'Enter a valid Maple ID, username, email, or Minecraft name.'};
  }
  const normalizedShortId = rawQuery.toUpperCase().replace(/\s+/g, '');
  const withDashShortId =
    !normalizedShortId.includes('-') && normalizedShortId.startsWith('M') && normalizedShortId.length === 7
      ? `M-${normalizedShortId.slice(1)}`
      : normalizedShortId.length === 6 && /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/.test(normalizedShortId)
        ? `M-${normalizedShortId}`
        : normalizedShortId;
  const lower = rawQuery.toLowerCase();

  const target = await db.queryOne<{
    id: string;
    maple_short_id: string | null;
    handle: string;
    primary_email: string | null;
    minecraft_username: string | null;
  }>(
    `SELECT u.id, u.maple_short_id, u.handle, u.primary_email, mc.current_username AS minecraft_username
     FROM maple_users u
     LEFT JOIN linked_minecraft_identities mc ON mc.user_id = u.id
     WHERE u.id = $1
        OR UPPER(COALESCE(u.maple_short_id, '')) = $2
        OR u.handle_lower = $3
        OR LOWER(COALESCE(u.primary_email_lower, '')) = $3
        OR LOWER(COALESCE(mc.current_username, '')) = $3
     LIMIT 1`,
    [rawQuery, withDashShortId, lower],
  );

  if (!target) {
    return {ok: false, status: 404, error: `No Maple account matched "${rawQuery}".`};
  }

  const reason = (input.reason ?? '').trim().slice(0, 240);
  const nowIso = new Date().toISOString();
  await db.execute(
    `INSERT INTO daily_reward_blacklist (user_id, reason, created_by_user_id, created_by_handle, created_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id) DO UPDATE SET
       reason = EXCLUDED.reason,
       created_by_user_id = EXCLUDED.created_by_user_id,
       created_by_handle = EXCLUDED.created_by_handle,
       created_at = EXCLUDED.created_at`,
    [target.id, reason, actor.userId, actor.handle, nowIso],
  );

  return {
    ok: true,
    entry: {
      userId: target.id,
      mapleId: target.maple_short_id ?? null,
      username: target.handle,
      email: target.primary_email ?? null,
      minecraftUsername: target.minecraft_username ?? null,
      reason,
      createdByHandle: actor.handle,
      createdAtIso: nowIso,
    },
  };
}

export async function unblacklistUserFromDailyRewards(
  db: MapleDatabase,
  actor: PanelActor,
  userId: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  if (!hasPanelPermission(actor.role, 'rewards.blacklist.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('rewards.blacklist.manage')};
  }
  const cleanId = userId.trim();
  if (!cleanId) {
    return {ok: false, status: 400, error: 'User ID is required.'};
  }
  const existing = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM daily_reward_blacklist WHERE user_id = $1 LIMIT 1`,
    [cleanId],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Player is not on the daily rewards blacklist.'};
  }
  await db.execute(`DELETE FROM daily_reward_blacklist WHERE user_id = $1`, [cleanId]);
  return {ok: true};
}

export async function createFeatureFlag(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  input: {
    key?: string;
    label: string;
    description: string;
    buttonLabel?: string;
    targetPath?: string;
    kind?: FeatureFlagKind;
    sortOrder?: number;
    isBeta?: boolean;
    isEnabled?: boolean;
  },
): Promise<{ok: true; flag: PlatformFeatureFlagDto} | {ok: false; status: number; error: string}> {
  const label = input.label.trim();
  if (label.length < 2 || label.length > 80) {
    return {ok: false, status: 400, error: 'Feature label must be between 2 and 80 characters.'};
  }
  const description = input.description.trim().slice(0, 300);
  const buttonLabel = (input.buttonLabel ?? label).trim().slice(0, 48) || label;
  const targetPath = normalizeTargetPath(input.targetPath);
  if (!targetPath) {
    return {ok: false, status: 400, error: 'Target path must be a relative route starting with /.'};
  }

  const derivedKey = normalizeKey(
    input.key && input.key.trim()
      ? input.key
      : `${input.kind === 'feature' ? 'feature' : 'section'}_${label}_${crypto.randomBytes(2).toString('hex')}`,
  );
  if (derivedKey.length < 2) {
    return {ok: false, status: 400, error: 'Feature key must be at least 2 alphanumeric characters.'};
  }

  const existing = await db.queryOne<{key: string}>(
    `SELECT key FROM platform_feature_flags WHERE key = $1 LIMIT 1`,
    [derivedKey],
  );
  if (existing) {
    return {ok: false, status: 409, error: `Feature flag "${derivedKey}" already exists.`};
  }

  const kind = normalizeKind(input.kind);
  const sortOrder =
    typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
      ? Math.max(0, Math.min(9999, Math.round(input.sortOrder)))
      : 50;
  const isBeta = input.isBeta === true;
  const isEnabled = input.isEnabled === true;
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO platform_feature_flags (
       key, label, description, button_label, target_path, kind, sort_order,
       is_beta, is_enabled, is_system, updated_by_user_id, updated_by_handle,
       created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12, $12)`,
    [
      derivedKey,
      label,
      description,
      buttonLabel,
      targetPath,
      kind,
      sortOrder,
      isBeta ? 1 : 0,
      isEnabled ? 1 : 0,
      actor.userId,
      actor.handle,
      nowIso,
    ],
  );

  invalidateFeatureFlagsCache(db);
  const created = await db.queryOne<FeatureFlagRow>(
    `SELECT * FROM platform_feature_flags WHERE key = $1 LIMIT 1`,
    [derivedKey],
  );
  return {ok: true, flag: mapFeatureFlagRow(created!)};
}

export async function updateFeatureFlag(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  key: string,
  patch: {
    label?: string;
    description?: string;
    buttonLabel?: string;
    targetPath?: string;
    kind?: FeatureFlagKind;
    sortOrder?: number;
    isBeta?: boolean;
    isEnabled?: boolean;
  },
): Promise<{ok: true; flag: PlatformFeatureFlagDto} | {ok: false; status: number; error: string}> {
  const cleanKey = key.trim();
  const existing = await db.queryOne<FeatureFlagRow>(
    `SELECT * FROM platform_feature_flags WHERE key = $1 LIMIT 1`,
    [cleanKey],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Feature flag not found.'};
  }

  let nextLabel = existing.label;
  if (typeof patch.label === 'string') {
    const trimmed = patch.label.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      return {ok: false, status: 400, error: 'Feature label must be between 2 and 80 characters.'};
    }
    nextLabel = trimmed;
  }

  const nextDescription =
    typeof patch.description === 'string'
      ? patch.description.trim().slice(0, 300)
      : existing.description;
  const nextButtonLabel =
    typeof patch.buttonLabel === 'string'
      ? patch.buttonLabel.trim().slice(0, 48) || nextLabel
      : existing.button_label;

  let nextTargetPath = existing.target_path;
  if (typeof patch.targetPath === 'string') {
    const validatedPath = normalizeTargetPath(patch.targetPath);
    if (!validatedPath) {
      return {ok: false, status: 400, error: 'Target path must be a relative route starting with /.'};
    }
    nextTargetPath = validatedPath;
  }

  const nextKind = patch.kind ? normalizeKind(patch.kind) : normalizeKind(existing.kind);
  const nextSortOrder =
    typeof patch.sortOrder === 'number' && Number.isFinite(patch.sortOrder)
      ? Math.max(0, Math.min(9999, Math.round(patch.sortOrder)))
      : Number(existing.sort_order ?? 50);
  const nextIsBeta = typeof patch.isBeta === 'boolean' ? patch.isBeta : toBool(existing.is_beta);
  const nextIsEnabled =
    typeof patch.isEnabled === 'boolean' ? patch.isEnabled : toBool(existing.is_enabled);
  const nowIso = new Date().toISOString();

  await db.execute(
    `UPDATE platform_feature_flags
     SET label = $1,
         description = $2,
         button_label = $3,
         target_path = $4,
         kind = $5,
         sort_order = $6,
         is_beta = $7,
         is_enabled = $8,
         updated_by_user_id = $9,
         updated_by_handle = $10,
         updated_at = $11
     WHERE key = $12`,
    [
      nextLabel,
      nextDescription,
      nextButtonLabel,
      nextTargetPath,
      nextKind,
      nextSortOrder,
      nextIsBeta ? 1 : 0,
      nextIsEnabled ? 1 : 0,
      actor.userId,
      actor.handle,
      nowIso,
      cleanKey,
    ],
  );

  invalidateFeatureFlagsCache(db);
  const updated = await db.queryOne<FeatureFlagRow>(
    `SELECT * FROM platform_feature_flags WHERE key = $1 LIMIT 1`,
    [cleanKey],
  );
  return {ok: true, flag: mapFeatureFlagRow(updated!)};
}

export async function bulkUpdateFeatureFlags(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  keys: string[],
  patch: {isBeta?: boolean; isEnabled?: boolean},
): Promise<{ok: true; updated: PlatformFeatureFlagDto[]} | {ok: false; status: number; error: string}> {
  const cleanKeys = Array.from(new Set(keys.map((k) => k.trim()).filter(Boolean)));
  if (cleanKeys.length === 0) {
    return {ok: false, status: 400, error: 'Provide at least one feature key to update.'};
  }
  if (typeof patch.isBeta !== 'boolean' && typeof patch.isEnabled !== 'boolean') {
    return {ok: false, status: 400, error: 'Provide isBeta and/or isEnabled to update.'};
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    for (const cleanKey of cleanKeys) {
      const existing = await tx.queryOne<FeatureFlagRow>(
        `SELECT * FROM platform_feature_flags WHERE key = $1 LIMIT 1`,
        [cleanKey],
      );
      if (!existing) continue;
      const nextBeta = typeof patch.isBeta === 'boolean' ? patch.isBeta : toBool(existing.is_beta);
      const nextEnabled =
        typeof patch.isEnabled === 'boolean' ? patch.isEnabled : toBool(existing.is_enabled);
      await tx.execute(
        `UPDATE platform_feature_flags
         SET is_beta = $1,
             is_enabled = $2,
             updated_by_user_id = $3,
             updated_by_handle = $4,
             updated_at = $5
         WHERE key = $6`,
        [nextBeta ? 1 : 0, nextEnabled ? 1 : 0, actor.userId, actor.handle, nowIso, cleanKey],
      );
    }
  });

  invalidateFeatureFlagsCache(db);
  const updated = await listFeatureFlags(db, {bypassCache: true});
  return {ok: true, updated: updated.filter((f) => cleanKeys.includes(f.key))};
}

export async function deleteFeatureFlag(
  db: MapleDatabase,
  _actor: {userId: string; handle: string},
  key: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const cleanKey = key.trim();
  const existing = await db.queryOne<{key: string; is_system: number | boolean}>(
    `SELECT key, is_system FROM platform_feature_flags WHERE key = $1 LIMIT 1`,
    [cleanKey],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Feature flag not found.'};
  }
  if (toBool(existing.is_system)) {
    return {ok: false, status: 403, error: 'System feature flags cannot be deleted.'};
  }
  await db.execute(`DELETE FROM platform_feature_flags WHERE key = $1`, [cleanKey]);
  invalidateFeatureFlagsCache(db);
  return {ok: true};
}
