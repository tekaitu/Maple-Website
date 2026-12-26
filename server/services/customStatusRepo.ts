import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {stripDisallowedControlChars} from './socialUtils.ts';

export const MAX_CUSTOM_STATUS_LENGTH = 40;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface CustomStatusDto {
  label: string;
  colorHex: string;
  muteNotifications: boolean;
  updatedAtIso: string;
}

interface CustomStatusRow extends Record<string, unknown> {
  user_id: string;
  minecraft_uuid: string | null;
  label: string;
  color_hex: string;
  mute_notifications: number | boolean;
  updated_at: string;
}

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function isRowExpiredByMaplePlus(
  maplePlusFlag: unknown,
  expiresAt: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (expiresAt) {
    const ms = Date.parse(expiresAt);
    if (Number.isFinite(ms)) return ms <= nowMs;
  }
  return !toBool(maplePlusFlag);
}

function mapRow(row: CustomStatusRow): CustomStatusDto {
  return {
    label: row.label,
    colorHex: row.color_hex.toUpperCase(),
    muteNotifications: toBool(row.mute_notifications),
    updatedAtIso: row.updated_at,
  };
}

export function validateCustomStatusInput(input: {
  label?: unknown;
  colorHex?: unknown;
  muteNotifications?: unknown;
}):
  | {ok: true; label: string; colorHex: string; muteNotifications: boolean}
  | {ok: false; error: string} {
  if (typeof input.label !== 'string') {
    return {ok: false, error: 'Status name is required.'};
  }
  if (input.label.includes('\0')) {
    return {ok: false, error: 'Status name contains invalid characters.'};
  }
  const cleanedLabel = stripDisallowedControlChars(input.label, false)
    .replace(/\s+/g, ' ')
    .trim();
  if (cleanedLabel.length < 1) {
    return {ok: false, error: 'Status name cannot be empty.'};
  }
  if (cleanedLabel.length > MAX_CUSTOM_STATUS_LENGTH) {
    return {
      ok: false,
      error: `Status name must be ${MAX_CUSTOM_STATUS_LENGTH} characters or fewer.`,
    };
  }

  const rawColor = typeof input.colorHex === 'string' ? input.colorHex.trim() : '';
  if (!HEX_COLOR_RE.test(rawColor)) {
    return {ok: false, error: 'Status color must be a valid hex color (e.g. #22C55E).'};
  }

  const muteNotifications = input.muteNotifications === true;

  return {
    ok: true,
    label: cleanedLabel,
    colorHex: rawColor.toUpperCase(),
    muteNotifications,
  };
}

export async function getCustomStatusForUser(
  exec: SqlExecutor,
  userId: string,
): Promise<CustomStatusDto | null> {
  const row = await exec.queryOne<CustomStatusRow>(
    `SELECT user_id, minecraft_uuid, label, color_hex, mute_notifications, updated_at
     FROM maple_custom_statuses
     WHERE user_id = $1
     LIMIT 1`,
    [userId],
  );
  return row ? mapRow(row) : null;
}

export async function getCustomStatusForMinecraftUuid(
  exec: SqlExecutor,
  rawUuid: string,
): Promise<CustomStatusDto | null> {
  const uuid = normalizeMinecraftUuid(rawUuid);
  if (!uuid) return null;
  const map = await getCustomStatusesByMinecraftUuids(exec, [uuid]);
  return map.get(uuid) ?? null;
}

export async function getCustomStatusesByMinecraftUuids(
  exec: SqlExecutor,
  rawUuids: string[],
  nowMs = Date.now(),
): Promise<Map<string, CustomStatusDto>> {
  const result = new Map<string, CustomStatusDto>();
  const uuids = Array.from(
    new Set(rawUuids.map((u) => normalizeMinecraftUuid(u)).filter(Boolean)),
  );
  if (uuids.length === 0) return result;

  const placeholders = uuids.map((_, i) => `$${i + 1}`).join(', ');
  const [statusRows, entRows] = await Promise.all([
    exec
      .queryAll<CustomStatusRow>(
        `SELECT user_id, minecraft_uuid, label, color_hex, mute_notifications, updated_at
         FROM maple_custom_statuses
         WHERE minecraft_uuid IN (${placeholders})`,
        uuids,
      )
      .catch(() => [] as CustomStatusRow[]),
    exec
      .queryAll<{
        minecraft_uuid: string;
        maple_plus: number | boolean;
        maple_plus_expires_at: string | null;
      }>(
        `SELECT minecraft_uuid, maple_plus, maple_plus_expires_at
         FROM minecraft_entitlements
         WHERE minecraft_uuid IN (${placeholders})`,
        uuids,
      )
      .catch(() => []),
  ]);

  const activeSet = new Set<string>();
  for (const ent of entRows) {
    if (!isRowExpiredByMaplePlus(ent.maple_plus, ent.maple_plus_expires_at, nowMs)) {
      activeSet.add(normalizeMinecraftUuid(ent.minecraft_uuid));
    }
  }

  for (const row of statusRows) {
    const uuid = row.minecraft_uuid ? normalizeMinecraftUuid(row.minecraft_uuid) : '';
    if (!uuid || !activeSet.has(uuid)) continue;
    result.set(uuid, mapRow(row));
  }

  return result;
}

export async function upsertCustomStatus(
  db: MapleDatabase,
  params: {
    userId: string;
    minecraftUuid: string | null;
    label: string;
    colorHex: string;
    muteNotifications: boolean;
  },
): Promise<CustomStatusDto> {
  const nowIso = new Date().toISOString();
  const normalizedUuid = params.minecraftUuid
    ? normalizeMinecraftUuid(params.minecraftUuid) || null
    : null;

  await db.execute(
    `INSERT INTO maple_custom_statuses (
       user_id, minecraft_uuid, label, color_hex, mute_notifications, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id) DO UPDATE SET
       minecraft_uuid = EXCLUDED.minecraft_uuid,
       label = EXCLUDED.label,
       color_hex = EXCLUDED.color_hex,
       mute_notifications = EXCLUDED.mute_notifications,
       updated_at = EXCLUDED.updated_at`,
    [
      params.userId,
      normalizedUuid,
      params.label,
      params.colorHex.toUpperCase(),
      params.muteNotifications ? 1 : 0,
      nowIso,
    ],
  );

  return {
    label: params.label,
    colorHex: params.colorHex.toUpperCase(),
    muteNotifications: params.muteNotifications,
    updatedAtIso: nowIso,
  };
}

export async function deleteCustomStatusForUser(
  db: MapleDatabase,
  userId: string,
): Promise<void> {
  await db.execute(`DELETE FROM maple_custom_statuses WHERE user_id = $1`, [userId]);
}

export async function deleteCustomStatusForMinecraftUuid(
  db: MapleDatabase,
  rawUuid: string,
): Promise<void> {
  const uuid = normalizeMinecraftUuid(rawUuid);
  if (!uuid) return;
  await db.execute(`DELETE FROM maple_custom_statuses WHERE minecraft_uuid = $1`, [uuid]);
}

export async function isMaplePlusActiveForMinecraftUuid(
  exec: SqlExecutor,
  rawUuid: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const uuid = normalizeMinecraftUuid(rawUuid);
  if (!uuid) return false;
  const ent = await exec.queryOne<{
    maple_plus: number | boolean;
    maple_plus_expires_at: string | null;
  }>(
    `SELECT maple_plus, maple_plus_expires_at
     FROM minecraft_entitlements
     WHERE minecraft_uuid = $1
     LIMIT 1`,
    [uuid],
  );
  if (!ent) return false;
  return !isRowExpiredByMaplePlus(ent.maple_plus, ent.maple_plus_expires_at, nowMs);
}
