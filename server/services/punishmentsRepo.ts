import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor, SqlParam} from '../db/client.ts';
import type {AccountView} from './accountRepo.ts';
import {stripLeadingAt} from './mailer.ts';

export type PunishmentType = 'warning' | 'mute' | 'kick' | 'temp_ban' | 'perm_ban';
export type PunishmentPlatform = 'discord' | 'client' | 'website';
export type PunishmentStatus = 'active' | 'expired' | 'revoked' | 'appealed';
export type PunishmentEvidenceType = 'image' | 'log' | 'url' | 'note';

export interface PunishmentEvidenceDto {
  id: string;
  punishmentId: string;
  evidenceType: PunishmentEvidenceType;
  title: string;
  url: string | null;
  note: string | null;
  originalName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  downloadUrl: string | null;
  addedByHandle: string;
  createdAtIso: string;
}

export interface PunishmentRecordDto {
  id: string;
  punishmentNumber: number | null;
  punishmentCode: string;
  linkGroupId: string;
  targetUserId: string | null;
  targetHandle: string | null;
  targetEmail: string | null;
  targetDiscordId: string | null;
  targetDiscordUsername: string | null;
  targetMinecraftUuid: string | null;
  targetMinecraftUsername: string | null;
  punishmentType: PunishmentType;
  platform: PunishmentPlatform;
  reasons: string[];
  reasonText: string;
  durationMinutes: number | null;
  expiresAtIso: string | null;
  status: PunishmentStatus;
  issuedByUserId: string | null;
  issuedByHandle: string;
  revokedByHandle: string | null;
  revokedReason: string | null;
  revokedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  evidences: PunishmentEvidenceDto[];
  linkedRecordsCount: number;
}

export interface PunishmentTargetCandidate {
  userId: string | null;
  handle: string | null;
  email: string | null;
  accountStatus: string | null;
  discordId: string | null;
  discordUsername: string | null;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  existingLinkGroupId: string | null;
  priorPunishmentsCount: number;
}

export interface EvidenceInput {
  evidenceType: PunishmentEvidenceType;
  title?: string;
  url?: string;
  note?: string;
  originalName?: string;
  mimeType?: string;
  contentBase64?: string;
}

const VALID_TYPES = new Set<PunishmentType>(['warning', 'mute', 'kick', 'temp_ban', 'perm_ban']);
const VALID_PLATFORMS = new Set<PunishmentPlatform>(['discord', 'client', 'website']);
const VALID_STATUSES = new Set<PunishmentStatus>(['active', 'expired', 'revoked', 'appealed']);
const MAX_EVIDENCE_BYTES = 3 * 1024 * 1024; // 3 MB

export const PUNISHMENT_PRESET_REASONS: string[] = [
  'Cheating / Unauthorized Client Mod',
  'Bug / Glitch Exploitation',
  'Harassment or Hate Speech',
  'Scamming / Fraud',
  'Chargeback / Payment Abuse',
  'Spam / Advertising',
  'Impersonating Maple Staff',
  'Evading Previous Punishment',
  'Ban Appeal / Terms Violation',
];

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizePunishmentType(raw: unknown): PunishmentType | null {
  return typeof raw === 'string' && VALID_TYPES.has(raw as PunishmentType)
    ? (raw as PunishmentType)
    : null;
}

export function normalizePunishmentPlatform(raw: unknown): PunishmentPlatform | null {
  return typeof raw === 'string' && VALID_PLATFORMS.has(raw as PunishmentPlatform)
    ? (raw as PunishmentPlatform)
    : null;
}

export function normalizePunishmentStatus(raw: unknown): PunishmentStatus | null {
  return typeof raw === 'string' && VALID_STATUSES.has(raw as PunishmentStatus)
    ? (raw as PunishmentStatus)
    : null;
}

function detectAllowedImageMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF89a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF87a')
  ) {
    return 'image/gif';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function isCleanTextLog(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  return !sample.includes(0x00);
}

interface ValidatedEvidence {
  evidenceType: PunishmentEvidenceType;
  title: string;
  url: string | null;
  note: string | null;
  originalName: string | null;
  mimeType: string | null;
  contentBase64: string | null;
  sizeBytes: number | null;
}

function validateEvidenceInput(raw: EvidenceInput): {ok: true; value: ValidatedEvidence} | {ok: false; error: string} {
  const kind = raw.evidenceType;
  if (kind === 'url') {
    const rawUrl = (raw.url ?? '').trim();
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return {ok: false, error: 'Evidence URLs must use http:// or https://.'};
      }
    } catch {
      return {ok: false, error: 'Enter a valid http(s) URL for link evidence.'};
    }
    const title = (raw.title ?? '').trim().slice(0, 120) || 'External Evidence Link';
    return {
      ok: true,
      value: {
        evidenceType: 'url',
        title,
        url: rawUrl.slice(0, 600),
        note: (raw.note ?? '').trim().slice(0, 1000) || null,
        originalName: null,
        mimeType: null,
        contentBase64: null,
        sizeBytes: null,
      },
    };
  }

  if (kind === 'note') {
    const noteText = (raw.note ?? '').trim().slice(0, 4000);
    if (noteText.length < 2) {
      return {ok: false, error: 'Evidence note must be at least 2 characters.'};
    }
    const title = (raw.title ?? '').trim().slice(0, 120) || 'Staff Observation';
    return {
      ok: true,
      value: {
        evidenceType: 'note',
        title,
        url: null,
        note: noteText,
        originalName: null,
        mimeType: null,
        contentBase64: null,
        sizeBytes: null,
      },
    };
  }

  if (kind === 'image' || kind === 'log') {
    const rawBase64 = (raw.contentBase64 ?? '').replace(/^data:[^;]+;base64,/i, '').trim();
    if (!rawBase64) {
      return {ok: false, error: 'Evidence file upload content is empty.'};
    }
    const buf = Buffer.from(rawBase64, 'base64');
    if (buf.length === 0) {
      return {ok: false, error: 'Evidence file is empty.'};
    }
    if (buf.length > MAX_EVIDENCE_BYTES) {
      return {ok: false, error: 'Evidence file must be 3 MB or smaller.'};
    }

    const rawName = (raw.originalName ?? '').trim().split(/[/\\]/).pop() || (kind === 'image' ? 'evidence.png' : 'evidence.log');
    const safeOrigName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);

    if (kind === 'image') {
      const detectedMime = detectAllowedImageMime(buf);
      if (!detectedMime) {
        return {
          ok: false,
          error: `Image evidence "${safeOrigName}" must be a valid PNG, JPG, WEBP, or GIF file.`,
        };
      }
      return {
        ok: true,
        value: {
          evidenceType: 'image',
          title: (raw.title ?? '').trim().slice(0, 120) || safeOrigName,
          url: null,
          note: (raw.note ?? '').trim().slice(0, 1000) || null,
          originalName: safeOrigName,
          mimeType: detectedMime,
          contentBase64: buf.toString('base64'),
          sizeBytes: buf.length,
        },
      };
    }

    if (!isCleanTextLog(buf)) {
      return {ok: false, error: `Log file "${safeOrigName}" must be valid plain UTF-8 text.`};
    }
    return {
      ok: true,
      value: {
        evidenceType: 'log',
        title: (raw.title ?? '').trim().slice(0, 120) || safeOrigName,
        url: null,
        note: (raw.note ?? '').trim().slice(0, 1000) || null,
        originalName: safeOrigName,
        mimeType: 'text/plain',
        contentBase64: buf.toString('base64'),
        sizeBytes: buf.length,
      },
    };
  }

  return {ok: false, error: 'Unsupported evidence type.'};
}

async function generateNextPunishmentNumber(
  exec: SqlExecutor,
): Promise<{punishmentNumber: number; punishmentCode: string}> {
  await exec.execute(
    `INSERT INTO maple_punishment_seq (seq_key, next_num) VALUES ('default', 1) ON CONFLICT DO NOTHING`,
  );
  const updated = await exec.queryOne<{next_num: number}>(
    `UPDATE maple_punishment_seq
     SET next_num = next_num + 1
     WHERE seq_key = 'default'
     RETURNING next_num`,
  );
  const punishmentNumber = Math.max(1, Number(updated?.next_num ?? 2) - 1);
  return {
    punishmentNumber,
    punishmentCode: `#P-${punishmentNumber}`,
  };
}

interface ResolvedTargetIdentities {
  targetUserId: string | null;
  targetHandle: string | null;
  targetEmail: string | null;
  targetDiscordId: string | null;
  targetDiscordUsername: string | null;
  targetMinecraftUuid: string | null;
  targetMinecraftUsername: string | null;
  linkGroupId: string;
}

async function resolveTargetAndLinkGroup(
  exec: SqlExecutor,
  input: {
    targetIdentifier?: string;
    targetUserId?: string | null;
    targetDiscordId?: string | null;
    targetDiscordUsername?: string | null;
    targetMinecraftUuid?: string | null;
    targetMinecraftUsername?: string | null;
  },
): Promise<ResolvedTargetIdentities> {
  const rawIdent = (input.targetIdentifier ?? '').trim();
  const cleanIdent = stripLeadingAt(rawIdent);
  const lowerIdent = cleanIdent.toLowerCase();

  let userId = input.targetUserId?.trim() || null;
  let discordId = input.targetDiscordId?.trim() || null;
  let minecraftUuid = input.targetMinecraftUuid?.trim() || null;
  let minecraftUsername = input.targetMinecraftUsername?.trim() || null;
  let discordUsername = input.targetDiscordUsername ? stripLeadingAt(input.targetDiscordUsername) : null;
  let handle: string | null = null;
  let email: string | null = null;

  // Try resolving Maple user directly
  if (userId) {
    const u = await exec.queryOne<{id: string; handle: string; primary_email: string | null}>(
      `SELECT id, handle, primary_email FROM maple_users WHERE id = $1`,
      [userId],
    );
    if (u) {
      userId = u.id;
      handle = stripLeadingAt(u.handle);
      email = u.primary_email;
    } else {
      userId = null;
    }
  }

  if (!userId && cleanIdent) {
    const u = await exec.queryOne<{id: string; handle: string; primary_email: string | null}>(
      `SELECT id, handle, primary_email FROM maple_users
       WHERE id = $1 OR handle_lower = $2 OR primary_email_lower = $2`,
      [rawIdent, lowerIdent],
    );
    if (u) {
      userId = u.id;
      handle = stripLeadingAt(u.handle);
      email = u.primary_email;
    }
  }

  if (!userId && (discordId || (/^\d{15,22}$/.test(cleanIdent) && cleanIdent))) {
    const dLookup = discordId || cleanIdent;
    const dRow = await exec.queryOne<{
      user_id: string;
      discord_user_id: string;
      username: string;
    }>(
      `SELECT user_id, discord_user_id, username FROM linked_discord_identities WHERE discord_user_id = $1`,
      [dLookup],
    );
    if (dRow) {
      userId = dRow.user_id;
      discordId = dRow.discord_user_id;
      discordUsername = discordUsername ?? stripLeadingAt(dRow.username);
    }
  }

  if (!userId && (minecraftUuid || minecraftUsername || cleanIdent)) {
    const mcRow = await exec.queryOne<{
      user_id: string;
      minecraft_uuid: string;
      current_username: string;
    }>(
      `SELECT user_id, minecraft_uuid, current_username
       FROM linked_minecraft_identities
       WHERE minecraft_uuid = $1 OR LOWER(current_username) = $2`,
      [minecraftUuid || rawIdent, (minecraftUsername || cleanIdent).toLowerCase()],
    );
    if (mcRow) {
      userId = mcRow.user_id;
      minecraftUuid = mcRow.minecraft_uuid;
      minecraftUsername = minecraftUsername ?? mcRow.current_username;
    }
  }

  // Hydrate all linked identities whenever a Maple userId was resolved
  if (userId) {
    const [u, dRow, mcRow] = await Promise.all([
      exec.queryOne<{id: string; handle: string; primary_email: string | null}>(
        `SELECT id, handle, primary_email FROM maple_users WHERE id = $1`,
        [userId],
      ),
      exec.queryOne<{discord_user_id: string; username: string}>(
        `SELECT discord_user_id, username FROM linked_discord_identities WHERE user_id = $1`,
        [userId],
      ),
      exec.queryOne<{minecraft_uuid: string; current_username: string}>(
        `SELECT minecraft_uuid, current_username FROM linked_minecraft_identities WHERE user_id = $1`,
        [userId],
      ),
    ]);
    if (u) {
      handle = stripLeadingAt(u.handle);
      email = u.primary_email;
    }
    if (dRow) {
      discordId = discordId ?? dRow.discord_user_id;
      discordUsername = discordUsername ?? stripLeadingAt(dRow.username);
    }
    if (mcRow) {
      minecraftUuid = minecraftUuid ?? mcRow.minecraft_uuid;
      minecraftUsername = minecraftUsername ?? mcRow.current_username;
    }
  }

  // Fallback: if cleanIdent was supplied and unmatched to maple_users, carry as display target on that platform
  if (!userId && cleanIdent) {
    if (/^\d{15,22}$/.test(cleanIdent) && !discordId) {
      discordId = cleanIdent;
    } else if (/^[0-9a-f-]{32,36}$/i.test(cleanIdent) && !minecraftUuid) {
      minecraftUuid = cleanIdent;
    } else if (cleanIdent.includes('@') && !email) {
      email = cleanIdent;
    } else if (!handle && !discordUsername && !minecraftUsername) {
      handle = cleanIdent;
    }
  }

  // Find existing punishments sharing ANY of these identifiers so they share one link_group_id
  const matchingExisting = await findPunishmentsByAnyIdentifier(exec, {
    userId,
    discordId,
    minecraftUuid,
    handle,
    email,
    discordUsername,
    minecraftUsername,
  });

  const existingGroups = Array.from(new Set(matchingExisting.map((r) => r.link_group_id)));
  const linkGroupId = existingGroups[0] || `pgrp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

  if (existingGroups.length > 1) {
    for (const extraGroupId of existingGroups.slice(1)) {
      await exec.execute(
        `UPDATE maple_punishments SET link_group_id = $1 WHERE link_group_id = $2`,
        [linkGroupId, extraGroupId],
      );
    }
  }

  return {
    targetUserId: userId,
    targetHandle: handle,
    targetEmail: email,
    targetDiscordId: discordId,
    targetDiscordUsername: discordUsername,
    targetMinecraftUuid: minecraftUuid,
    targetMinecraftUsername: minecraftUsername,
    linkGroupId,
  };
}

async function findPunishmentsByAnyIdentifier(
  exec: SqlExecutor,
  ids: {
    userId?: string | null;
    discordId?: string | null;
    minecraftUuid?: string | null;
    handle?: string | null;
    email?: string | null;
    discordUsername?: string | null;
    minecraftUsername?: string | null;
  },
): Promise<{id: string; link_group_id: string}[]> {
  const clauses: string[] = [];
  const params: SqlParam[] = [];

  if (ids.userId) {
    params.push(ids.userId);
    clauses.push(`target_user_id = $${params.length}`);
  }
  if (ids.discordId) {
    params.push(ids.discordId);
    clauses.push(`target_discord_id = $${params.length}`);
  }
  if (ids.minecraftUuid) {
    params.push(ids.minecraftUuid);
    clauses.push(`target_minecraft_uuid = $${params.length}`);
  }
  if (ids.handle) {
    params.push(ids.handle.toLowerCase());
    clauses.push(`LOWER(target_handle) = $${params.length}`);
  }
  if (ids.email) {
    params.push(ids.email.toLowerCase());
    clauses.push(`LOWER(target_email) = $${params.length}`);
  }
  if (ids.minecraftUsername) {
    params.push(ids.minecraftUsername.toLowerCase());
    clauses.push(`LOWER(target_minecraft_username) = $${params.length}`);
  }

  if (clauses.length === 0) return [];
  return exec.queryAll<{id: string; link_group_id: string}>(
    `SELECT id, link_group_id FROM maple_punishments WHERE ${clauses.join(' OR ')}`,
    params,
  );
}

interface RawPunishmentRow extends Record<string, unknown> {
  id: string;
  punishment_number: number | null;
  punishment_code: string;
  link_group_id: string;
  target_user_id: string | null;
  target_handle: string | null;
  target_email: string | null;
  target_discord_id: string | null;
  target_discord_username: string | null;
  target_minecraft_uuid: string | null;
  target_minecraft_username: string | null;
  punishment_type: PunishmentType;
  platform: PunishmentPlatform;
  reasons_json: string;
  reason_text: string;
  duration_minutes: number | null;
  expires_at: string | null;
  status: PunishmentStatus;
  issued_by_user_id: string | null;
  issued_by_handle: string;
  revoked_by_user_id: string | null;
  revoked_by_handle: string | null;
  revoked_reason: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawEvidenceRow extends Record<string, unknown> {
  id: string;
  punishment_id: string;
  evidence_type: PunishmentEvidenceType;
  title: string;
  url: string | null;
  note: string | null;
  original_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  added_by_handle: string;
  created_at: string;
}

function mapEvidenceRow(row: RawEvidenceRow): PunishmentEvidenceDto {
  const hasFile = row.evidence_type === 'image' || row.evidence_type === 'log';
  return {
    id: row.id,
    punishmentId: row.punishment_id,
    evidenceType: row.evidence_type,
    title: row.title,
    url: row.url ?? null,
    note: row.note ?? null,
    originalName: row.original_name ?? null,
    mimeType: row.mime_type ?? null,
    sizeBytes: row.size_bytes !== null && row.size_bytes !== undefined ? Number(row.size_bytes) : null,
    downloadUrl: hasFile ? `/api/v1/punishments/evidences/${row.id}/file` : null,
    addedByHandle: stripLeadingAt(row.added_by_handle),
    createdAtIso: row.created_at,
  };
}

function effectiveStatus(row: RawPunishmentRow): PunishmentStatus {
  if (
    row.status === 'active' &&
    row.expires_at &&
    Number.isFinite(Date.parse(row.expires_at)) &&
    Date.parse(row.expires_at) <= Date.now()
  ) {
    return 'expired';
  }
  return row.status;
}

async function hydratePunishmentRows(
  db: MapleDatabase,
  rows: RawPunishmentRow[],
): Promise<PunishmentRecordDto[]> {
  if (rows.length === 0) return [];
  const allEvidences = await db.queryAll<RawEvidenceRow>(
    `SELECT id, punishment_id, evidence_type, title, url, note, original_name, mime_type, size_bytes, added_by_handle, created_at
     FROM maple_punishment_evidences
     ORDER BY created_at ASC`,
  );
  const allGroupCounts = await db.queryAll<{link_group_id: string; cnt: number | string}>(
    `SELECT link_group_id, COUNT(*) AS cnt FROM maple_punishments GROUP BY link_group_id`,
  );
  const groupCountMap = new Map(allGroupCounts.map((g) => [g.link_group_id, Number(g.cnt)]));
  const evByPunishment = new Map<string, PunishmentEvidenceDto[]>();
  for (const ev of allEvidences) {
    const list = evByPunishment.get(ev.punishment_id) ?? [];
    list.push(mapEvidenceRow(ev));
    evByPunishment.set(ev.punishment_id, list);
  }

  return rows.map((r) => ({
    id: r.id,
    punishmentNumber:
      r.punishment_number !== null && r.punishment_number !== undefined ? Number(r.punishment_number) : null,
    punishmentCode: r.punishment_code,
    linkGroupId: r.link_group_id,
    targetUserId: r.target_user_id,
    targetHandle: r.target_handle ? stripLeadingAt(r.target_handle) : null,
    targetEmail: r.target_email,
    targetDiscordId: r.target_discord_id,
    targetDiscordUsername: r.target_discord_username ? stripLeadingAt(r.target_discord_username) : null,
    targetMinecraftUuid: r.target_minecraft_uuid,
    targetMinecraftUsername: r.target_minecraft_username,
    punishmentType: r.punishment_type,
    platform: r.platform,
    reasons: parseJson<string[]>(r.reasons_json, []),
    reasonText: r.reason_text,
    durationMinutes:
      r.duration_minutes !== null && r.duration_minutes !== undefined ? Number(r.duration_minutes) : null,
    expiresAtIso: r.expires_at,
    status: effectiveStatus(r),
    issuedByUserId: r.issued_by_user_id,
    issuedByHandle: stripLeadingAt(r.issued_by_handle),
    revokedByHandle: r.revoked_by_handle ? stripLeadingAt(r.revoked_by_handle) : null,
    revokedReason: r.revoked_reason,
    revokedAtIso: r.revoked_at,
    createdAtIso: r.created_at,
    updatedAtIso: r.updated_at,
    evidences: evByPunishment.get(r.id) ?? [],
    linkedRecordsCount: groupCountMap.get(r.link_group_id) ?? 1,
  }));
}

async function syncTargetAccountStatusFromPunishments(
  exec: SqlExecutor,
  targetUserId: string,
  nowIso: string,
): Promise<void> {
  const userRow = await exec.queryOne<{id: string; account_status: string}>(
    `SELECT id, account_status FROM maple_users WHERE id = $1`,
    [targetUserId],
  );
  if (!userRow) return;

  const activeRows = await exec.queryAll<{
    punishment_type: PunishmentType;
    platform: PunishmentPlatform;
    expires_at: string | null;
  }>(
    `SELECT punishment_type, platform, expires_at
     FROM maple_punishments
     WHERE target_user_id = $1 AND status = 'active' AND platform IN ('website', 'client')`,
    [targetUserId],
  );

  const nowMs = Date.now();
  const stillActive = activeRows.filter(
    (r) => !r.expires_at || !Number.isFinite(Date.parse(r.expires_at)) || Date.parse(r.expires_at) > nowMs,
  );

  const hasPermBan = stillActive.some((r) => r.punishment_type === 'perm_ban');
  const hasTempBan = stillActive.some((r) => r.punishment_type === 'temp_ban');

  const nextStatus = hasPermBan ? 'banned' : hasTempBan ? 'suspended' : 'active';
  if (userRow.account_status !== nextStatus) {
    await exec.execute(`UPDATE maple_users SET account_status = $1, updated_at = $2 WHERE id = $3`, [
      nextStatus,
      nowIso,
      targetUserId,
    ]);
    if (nextStatus === 'banned' || nextStatus === 'suspended') {
      await exec.execute(
        `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
        [nowIso, targetUserId],
      );
    }
  }
}

export async function resolveTargetCandidates(
  db: MapleDatabase,
  query: string,
): Promise<PunishmentTargetCandidate[]> {
  const clean = stripLeadingAt(query.trim());
  if (!clean) return [];
  const pattern = `%${clean.toLowerCase()}%`;

  const [users, discords, minecrafts, allPunishments] = await Promise.all([
    db.queryAll<{id: string; handle: string; primary_email: string | null; account_status: string}>(
      `SELECT id, handle, primary_email, account_status
       FROM maple_users
       WHERE id = $1 OR handle_lower LIKE $2 OR COALESCE(primary_email_lower, '') LIKE $2
       LIMIT 12`,
      [clean, pattern],
    ),
    db.queryAll<{user_id: string; discord_user_id: string; username: string}>(
      `SELECT user_id, discord_user_id, username
       FROM linked_discord_identities
       WHERE discord_user_id = $1 OR LOWER(username) LIKE $2 OR LOWER(global_name) LIKE $2
       LIMIT 12`,
      [clean, pattern],
    ),
    db.queryAll<{user_id: string; minecraft_uuid: string; current_username: string}>(
      `SELECT user_id, minecraft_uuid, current_username
       FROM linked_minecraft_identities
       WHERE minecraft_uuid = $1 OR LOWER(current_username) LIKE $2
       LIMIT 12`,
      [clean, pattern],
    ),
    db.queryAll<{
      link_group_id: string;
      target_user_id: string | null;
      target_handle: string | null;
      target_email: string | null;
      target_discord_id: string | null;
      target_discord_username: string | null;
      target_minecraft_uuid: string | null;
      target_minecraft_username: string | null;
    }>(
      `SELECT link_group_id, target_user_id, target_handle, target_email, target_discord_id,
              target_discord_username, target_minecraft_uuid, target_minecraft_username
       FROM maple_punishments`,
    ),
  ]);

  const userIds = Array.from(
    new Set([
      ...users.map((u) => u.id),
      ...discords.map((d) => d.user_id),
      ...minecrafts.map((m) => m.user_id),
    ]),
  ).slice(0, 12);

  const results: PunishmentTargetCandidate[] = [];
  for (const uid of userIds) {
    const [u, d, m] = await Promise.all([
      db.queryOne<{id: string; handle: string; primary_email: string | null; account_status: string}>(
        `SELECT id, handle, primary_email, account_status FROM maple_users WHERE id = $1`,
        [uid],
      ),
      db.queryOne<{discord_user_id: string; username: string}>(
        `SELECT discord_user_id, username FROM linked_discord_identities WHERE user_id = $1`,
        [uid],
      ),
      db.queryOne<{minecraft_uuid: string; current_username: string}>(
        `SELECT minecraft_uuid, current_username FROM linked_minecraft_identities WHERE user_id = $1`,
        [uid],
      ),
    ]);
    if (!u) continue;
    const relatedPuns = allPunishments.filter(
      (p) =>
        p.target_user_id === u.id ||
        (d && p.target_discord_id === d.discord_user_id) ||
        (m && p.target_minecraft_uuid === m.minecraft_uuid),
    );
    results.push({
      userId: u.id,
      handle: stripLeadingAt(u.handle),
      email: u.primary_email,
      accountStatus: u.account_status,
      discordId: d?.discord_user_id ?? null,
      discordUsername: d ? stripLeadingAt(d.username) : null,
      minecraftUuid: m?.minecraft_uuid ?? null,
      minecraftUsername: m?.current_username ?? null,
      existingLinkGroupId: relatedPuns[0]?.link_group_id ?? null,
      priorPunishmentsCount: relatedPuns.length,
    });
  }

  return results;
}

export async function listPunishments(
  db: MapleDatabase,
  filters: {
    platform?: string;
    punishmentType?: string;
    status?: string;
    search?: string;
    targetUserId?: string;
    discordId?: string;
    minecraftUuid?: string;
    linkGroupId?: string;
  } = {},
): Promise<PunishmentRecordDto[]> {
  const rows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments ORDER BY created_at DESC LIMIT 400`,
  );
  const hydrated = await hydratePunishmentRows(db, rows);

  const search = filters.search?.trim().toLowerCase().replace(/^@+/, '') ?? '';
  const platform =
    filters.platform && filters.platform !== 'all'
      ? normalizePunishmentPlatform(filters.platform)
      : null;
  const pType =
    filters.punishmentType && filters.punishmentType !== 'all'
      ? normalizePunishmentType(filters.punishmentType)
      : null;
  const status =
    filters.status && filters.status !== 'all' ? normalizePunishmentStatus(filters.status) : null;

  return hydrated.filter((item) => {
    if (platform && item.platform !== platform) return false;
    if (pType && item.punishmentType !== pType) return false;
    if (status && item.status !== status) return false;
    if (filters.targetUserId && item.targetUserId !== filters.targetUserId) return false;
    if (filters.discordId && item.targetDiscordId !== filters.discordId) return false;
    if (filters.minecraftUuid && item.targetMinecraftUuid !== filters.minecraftUuid) return false;
    if (filters.linkGroupId && item.linkGroupId !== filters.linkGroupId) return false;
    if (search) {
      const fields = [
        item.punishmentCode,
        item.targetHandle ?? '',
        item.targetEmail ?? '',
        item.targetDiscordId ?? '',
        item.targetDiscordUsername ?? '',
        item.targetMinecraftUuid ?? '',
        item.targetMinecraftUsername ?? '',
        item.reasonText,
        ...item.reasons,
        item.issuedByHandle,
      ];
      if (!fields.some((f) => f.toLowerCase().includes(search))) return false;
    }
    return true;
  });
}

export async function getPunishmentDetail(
  db: MapleDatabase,
  idOrCode: string,
): Promise<{
  punishment: PunishmentRecordDto;
  linkedPunishments: PunishmentRecordDto[];
} | null> {
  const cleaned = idOrCode.trim();
  const row = await db.queryOne<RawPunishmentRow>(
    `SELECT * FROM maple_punishments WHERE id = $1 OR UPPER(punishment_code) = UPPER($1) LIMIT 1`,
    [cleaned],
  );
  if (!row) return null;

  const groupRows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments WHERE link_group_id = $1 ORDER BY created_at DESC`,
    [row.link_group_id],
  );
  const hydrated = await hydratePunishmentRows(db, groupRows);
  const current = hydrated.find((p) => p.id === row.id) ?? hydrated[0];
  if (!current) return null;

  return {
    punishment: current,
    linkedPunishments: hydrated,
  };
}

export async function createPunishment(
  db: MapleDatabase,
  actor: {userId: string | null; handle: string},
  input: {
    targetIdentifier?: string;
    targetUserId?: string | null;
    targetDiscordId?: string | null;
    targetDiscordUsername?: string | null;
    targetMinecraftUuid?: string | null;
    targetMinecraftUsername?: string | null;
    punishmentType: PunishmentType;
    platform: PunishmentPlatform;
    reasons?: string[];
    reasonText: string;
    durationMinutes?: number | null;
    evidences?: EvidenceInput[];
  },
): Promise<
  | {ok: true; punishment: PunishmentRecordDto; linkedPunishments: PunishmentRecordDto[]}
  | {ok: false; status: number; error: string}
> {
  const cleanReasons = Array.from(
    new Set(
      (input.reasons ?? [])
        .map((r) => String(r).trim().slice(0, 120))
        .filter(Boolean),
    ),
  );
  const cleanReasonText = input.reasonText.trim().slice(0, 2000);
  if (cleanReasons.length === 0 && cleanReasonText.length < 3) {
    return {
      ok: false,
      status: 400,
      error: 'Select at least one reason or enter a reason description (3+ characters).',
    };
  }
  const finalReasonText = cleanReasonText || cleanReasons.join(', ');

  if (
    !input.targetIdentifier?.trim() &&
    !input.targetUserId?.trim() &&
    !input.targetDiscordId?.trim() &&
    !input.targetMinecraftUuid?.trim() &&
    !input.targetMinecraftUsername?.trim()
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Specify a target player (Maple handle, email, Discord ID, or Minecraft username).',
    };
  }

  let durationMinutes: number | null = null;
  let expiresAtIso: string | null = null;
  const now = new Date();
  const nowIso = now.toISOString();
  if (
    (input.punishmentType === 'temp_ban' || input.punishmentType === 'mute') &&
    input.durationMinutes !== undefined &&
    input.durationMinutes !== null
  ) {
    const mins = Math.round(Number(input.durationMinutes));
    if (!Number.isFinite(mins) || mins < 1 || mins > 60 * 24 * 365 * 5) {
      return {ok: false, status: 400, error: 'Duration must be between 1 minute and 5 years.'};
    }
    durationMinutes = mins;
    expiresAtIso = new Date(now.getTime() + mins * 60_000).toISOString();
  } else if (input.punishmentType === 'temp_ban') {
    return {ok: false, status: 400, error: 'Temporary bans require a valid duration.'};
  }

  const validatedEvidences: ValidatedEvidence[] = [];
  for (const rawEv of (input.evidences ?? []).slice(0, 10)) {
    const check = validateEvidenceInput(rawEv);
    if (!check.ok) {
      return {ok: false, status: 400, error: check.error};
    }
    validatedEvidences.push(check.value);
  }

  const cleanActorHandle = stripLeadingAt(actor.handle || 'MapleStaff');
  let createdId = '';

  await db.transaction(async (tx) => {
    const resolved = await resolveTargetAndLinkGroup(tx, input);
    const seq = await generateNextPunishmentNumber(tx);
    createdId = `pun_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

    await tx.execute(
      `INSERT INTO maple_punishments (
        id, punishment_number, punishment_code, link_group_id,
        target_user_id, target_handle, target_email,
        target_discord_id, target_discord_username,
        target_minecraft_uuid, target_minecraft_username,
        punishment_type, platform, reasons_json, reason_text,
        duration_minutes, expires_at, status,
        issued_by_user_id, issued_by_handle,
        revoked_by_user_id, revoked_by_handle, revoked_reason, revoked_at,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7,
        $8, $9,
        $10, $11,
        $12, $13, $14, $15,
        $16, $17, 'active',
        $18, $19,
        NULL, NULL, NULL, NULL,
        $20, $21
      )`,
      [
        createdId,
        seq.punishmentNumber,
        seq.punishmentCode,
        resolved.linkGroupId,
        resolved.targetUserId,
        resolved.targetHandle,
        resolved.targetEmail,
        resolved.targetDiscordId,
        resolved.targetDiscordUsername,
        resolved.targetMinecraftUuid,
        resolved.targetMinecraftUsername,
        input.punishmentType,
        input.platform,
        JSON.stringify(cleanReasons),
        finalReasonText,
        durationMinutes,
        expiresAtIso,
        actor.userId,
        cleanActorHandle,
        nowIso,
        nowIso,
      ],
    );

    for (const ev of validatedEvidences) {
      const evId = `pev_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await tx.execute(
        `INSERT INTO maple_punishment_evidences (
          id, punishment_id, evidence_type, title, url, note,
          original_name, mime_type, content_base64, size_bytes,
          added_by_user_id, added_by_handle, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          evId,
          createdId,
          ev.evidenceType,
          ev.title,
          ev.url,
          ev.note,
          ev.originalName,
          ev.mimeType,
          ev.contentBase64,
          ev.sizeBytes,
          actor.userId,
          cleanActorHandle,
          nowIso,
        ],
      );
    }

    if (resolved.targetUserId && (input.platform === 'website' || input.platform === 'client')) {
      await syncTargetAccountStatusFromPunishments(tx, resolved.targetUserId, nowIso);
    }

    const targetLabel =
      resolved.targetHandle ||
      resolved.targetMinecraftUsername ||
      resolved.targetDiscordUsername ||
      resolved.targetDiscordId ||
      resolved.targetEmail ||
      seq.punishmentCode;

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId ?? 'system',
        cleanActorHandle,
        resolved.targetUserId ?? resolved.linkGroupId,
        targetLabel,
        'punishment_issued',
        `${seq.punishmentCode} [${input.platform}/${input.punishmentType}] ${finalReasonText}`.slice(0, 500),
        nowIso,
      ],
    );
  });

  const detail = await getPunishmentDetail(db, createdId);
  if (!detail) {
    return {ok: false, status: 500, error: 'Failed to load created punishment.'};
  }
  return {
    ok: true,
    punishment: detail.punishment,
    linkedPunishments: detail.linkedPunishments,
  };
}

export async function addPunishmentEvidence(
  db: MapleDatabase,
  actor: {userId: string | null; handle: string},
  punishmentIdOrCode: string,
  evidence: EvidenceInput,
): Promise<{ok: true; punishment: PunishmentRecordDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<RawPunishmentRow>(
    `SELECT * FROM maple_punishments WHERE id = $1 OR UPPER(punishment_code) = UPPER($1) LIMIT 1`,
    [punishmentIdOrCode.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Punishment record not found.'};
  }

  const check = validateEvidenceInput(evidence);
  if (!check.ok) {
    return {ok: false, status: 400, error: check.error};
  }
  const ev = check.value;
  const nowIso = new Date().toISOString();
  const cleanActor = stripLeadingAt(actor.handle || 'MapleStaff');

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO maple_punishment_evidences (
        id, punishment_id, evidence_type, title, url, note,
        original_name, mime_type, content_base64, size_bytes,
        added_by_user_id, added_by_handle, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        `pev_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        existing.id,
        ev.evidenceType,
        ev.title,
        ev.url,
        ev.note,
        ev.originalName,
        ev.mimeType,
        ev.contentBase64,
        ev.sizeBytes,
        actor.userId,
        cleanActor,
        nowIso,
      ],
    );
    await tx.execute(`UPDATE maple_punishments SET updated_at = $1 WHERE id = $2`, [
      nowIso,
      existing.id,
    ]);
  });

  const detail = await getPunishmentDetail(db, existing.id);
  if (!detail) {
    return {ok: false, status: 404, error: 'Punishment record not found.'};
  }
  return {ok: true, punishment: detail.punishment};
}

export async function updatePunishmentStatus(
  db: MapleDatabase,
  actor: {userId: string | null; handle: string},
  punishmentIdOrCode: string,
  input: {status: PunishmentStatus; reason?: string},
): Promise<{ok: true; punishment: PunishmentRecordDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<RawPunishmentRow>(
    `SELECT * FROM maple_punishments WHERE id = $1 OR UPPER(punishment_code) = UPPER($1) LIMIT 1`,
    [punishmentIdOrCode.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Punishment record not found.'};
  }

  const nowIso = new Date().toISOString();
  const cleanActor = stripLeadingAt(actor.handle || 'MapleStaff');
  const isClearing = input.status === 'revoked' || input.status === 'appealed' || input.status === 'expired';
  const cleanReason = input.reason?.trim().slice(0, 500) || null;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE maple_punishments
       SET status = $1,
           revoked_by_user_id = CASE WHEN $2 = 1 THEN $3 ELSE NULL END,
           revoked_by_handle = CASE WHEN $2 = 1 THEN $4 ELSE NULL END,
           revoked_reason = CASE WHEN $2 = 1 THEN $5 ELSE NULL END,
           revoked_at = CASE WHEN $2 = 1 THEN $6 ELSE NULL END,
           updated_at = $6
       WHERE id = $7`,
      [
        input.status,
        isClearing ? 1 : 0,
        actor.userId,
        cleanActor,
        cleanReason,
        nowIso,
        existing.id,
      ],
    );

    if (existing.target_user_id && (existing.platform === 'website' || existing.platform === 'client')) {
      await syncTargetAccountStatusFromPunishments(tx, existing.target_user_id, nowIso);
    }

    const targetLabel =
      existing.target_handle ||
      existing.target_minecraft_username ||
      existing.target_discord_username ||
      existing.target_discord_id ||
      existing.punishment_code;

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId ?? 'system',
        cleanActor,
        existing.target_user_id ?? existing.link_group_id,
        targetLabel,
        isClearing ? 'punishment_revoked' : 'punishment_reactivated',
        `${existing.punishment_code} -> ${input.status}${cleanReason ? ` (${cleanReason})` : ''}`.slice(0, 500),
        nowIso,
      ],
    );
  });

  const detail = await getPunishmentDetail(db, existing.id);
  if (!detail) {
    return {ok: false, status: 404, error: 'Punishment record not found.'};
  }
  return {ok: true, punishment: detail.punishment};
}

export async function getPunishmentEvidenceBinary(
  db: MapleDatabase,
  evidenceId: string,
  requester: {userId: string; isStaff: boolean; account?: AccountView} | null,
): Promise<
  | {ok: true; originalName: string; mimeType: string; content: Buffer}
  | {ok: false; status: number; error: string}
> {
  if (!requester) {
    return {ok: false, status: 401, error: 'Authentication required.'};
  }
  const row = await db.queryOne<{
    id: string;
    punishment_id: string;
    evidence_type: string;
    original_name: string | null;
    mime_type: string | null;
    content_base64: string | null;
    target_user_id: string | null;
    target_discord_id: string | null;
    target_minecraft_uuid: string | null;
  }>(
    `SELECT ev.id, ev.punishment_id, ev.evidence_type, ev.original_name, ev.mime_type, ev.content_base64,
            p.target_user_id, p.target_discord_id, p.target_minecraft_uuid
     FROM maple_punishment_evidences ev
     JOIN maple_punishments p ON p.id = ev.punishment_id
     WHERE ev.id = $1`,
    [evidenceId],
  );
  if (!row || !row.content_base64) {
    return {ok: false, status: 404, error: 'Evidence file not found.'};
  }

  if (!requester.isStaff) {
    const ownsRecord =
      row.target_user_id === requester.userId ||
      (requester.account?.linkedDiscord?.discordUserId &&
        row.target_discord_id === requester.account.linkedDiscord.discordUserId) ||
      (requester.account?.linkedMinecraft?.minecraftUuid &&
        row.target_minecraft_uuid === requester.account.linkedMinecraft.minecraftUuid);
    if (!ownsRecord) {
      return {ok: false, status: 403, error: 'You do not have access to this evidence file.'};
    }
  }

  const content = Buffer.from(row.content_base64, 'base64');
  return {
    ok: true,
    originalName: (row.original_name || 'evidence').replace(/[^a-zA-Z0-9._-]/g, '_'),
    mimeType: row.mime_type || 'application/octet-stream',
    content,
  };
}

export async function listPunishmentsForAccount(
  db: MapleDatabase,
  account: AccountView,
): Promise<PunishmentRecordDto[]> {
  const matched = await findPunishmentsByAnyIdentifier(db, {
    userId: account.id,
    discordId: account.linkedDiscord?.discordUserId ?? null,
    minecraftUuid: account.linkedMinecraft?.minecraftUuid ?? null,
    handle: stripLeadingAt(account.handle),
    email: account.email,
  });
  if (matched.length === 0) return [];
  const groupIds = new Set(matched.map((m) => m.link_group_id));
  const rows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments ORDER BY created_at DESC LIMIT 400`,
  );
  const filtered = rows.filter((r) => groupIds.has(r.link_group_id));
  return hydratePunishmentRows(db, filtered);
}

export async function listPunishmentsByMinecraftUuid(
  db: MapleDatabase,
  rawMinecraftUuid: string,
): Promise<PunishmentRecordDto[]> {
  const normalized = rawMinecraftUuid.trim().toLowerCase().replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(normalized)) {
    return [];
  }
  const rows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments
     WHERE LOWER(REPLACE(COALESCE(target_minecraft_uuid, ''), '-', '')) = $1
     ORDER BY created_at DESC
     LIMIT 100`,
    [normalized],
  );
  const hydrated = await hydratePunishmentRows(db, rows);
  return hydrated.map((item) => ({
    ...item,
    targetEmail: null,
  }));
}

