import crypto from 'node:crypto';
import {
  normalizeAnnouncementSeverity,
  type CommunityAnnouncementDto,
  type ValidatedAnnouncementInput,
} from '../../shared/announcements.ts';
import type {MapleDatabase} from '../db/client.ts';

interface CommunityAnnouncementRow {
  [key: string]: unknown;
  id: string;
  title: string;
  body: string;
  severity: string;
  link_label: string | null;
  link_url: string | null;
  is_active: number | string | boolean;
  expires_at: string | null;
  created_by_user_id: string | null;
  created_by_handle: string | null;
  created_at: string;
  updated_at: string;
}

function toBool(raw: unknown): boolean {
  return raw === true || raw === 1 || raw === '1' || raw === 'true';
}

function mapAnnouncementRow(row: CommunityAnnouncementRow): CommunityAnnouncementDto {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    severity: normalizeAnnouncementSeverity(row.severity),
    linkLabel: row.link_label ?? null,
    linkUrl: row.link_url ?? null,
    isActive: toBool(row.is_active),
    expiresAt: row.expires_at ?? null,
    createdByUserId: row.created_by_user_id ?? null,
    createdByHandle: row.created_by_handle ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listActiveAnnouncements(
  db: MapleDatabase,
  nowIso: string = new Date().toISOString(),
  limit = 20,
): Promise<CommunityAnnouncementDto[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const rows = await db.queryAll<CommunityAnnouncementRow>(
    `SELECT id, title, body, severity, link_label, link_url, is_active, expires_at,
            created_by_user_id, created_by_handle, created_at, updated_at
     FROM community_announcements
     WHERE is_active = 1
       AND (expires_at IS NULL OR expires_at > $1)
     ORDER BY created_at DESC
     LIMIT $2`,
    [nowIso, safeLimit],
  );
  return rows.map(mapAnnouncementRow);
}

export async function listAllAnnouncements(
  db: MapleDatabase,
): Promise<CommunityAnnouncementDto[]> {
  const rows = await db.queryAll<CommunityAnnouncementRow>(
    `SELECT id, title, body, severity, link_label, link_url, is_active, expires_at,
            created_by_user_id, created_by_handle, created_at, updated_at
     FROM community_announcements
     ORDER BY created_at DESC
     LIMIT 100`,
  );
  return rows.map(mapAnnouncementRow);
}

export async function getAnnouncementById(
  db: MapleDatabase,
  id: string,
): Promise<CommunityAnnouncementDto | null> {
  const row = await db.queryOne<CommunityAnnouncementRow>(
    `SELECT id, title, body, severity, link_label, link_url, is_active, expires_at,
            created_by_user_id, created_by_handle, created_at, updated_at
     FROM community_announcements
     WHERE id = $1`,
    [id],
  );
  return row ? mapAnnouncementRow(row) : null;
}

export async function createAnnouncement(
  db: MapleDatabase,
  input: ValidatedAnnouncementInput,
  actor: {userId: string; handle: string},
): Promise<CommunityAnnouncementDto> {
  const id = `ann_${crypto.randomBytes(10).toString('hex')}`;
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO community_announcements (
       id, title, body, severity, link_label, link_url, is_active, expires_at,
       created_by_user_id, created_by_handle, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      id,
      input.title,
      input.body,
      input.severity,
      input.linkLabel,
      input.linkUrl,
      input.isActive ? 1 : 0,
      input.expiresAt,
      actor.userId,
      actor.handle,
      now,
      now,
    ],
  );
  return {
    id,
    title: input.title,
    body: input.body,
    severity: input.severity,
    linkLabel: input.linkLabel,
    linkUrl: input.linkUrl,
    isActive: input.isActive,
    expiresAt: input.expiresAt,
    createdByUserId: actor.userId,
    createdByHandle: actor.handle,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateAnnouncement(
  db: MapleDatabase,
  id: string,
  input: ValidatedAnnouncementInput,
): Promise<CommunityAnnouncementDto | null> {
  const existing = await getAnnouncementById(db, id);
  if (!existing) return null;
  const now = new Date().toISOString();
  await db.execute(
    `UPDATE community_announcements
     SET title = $1,
         body = $2,
         severity = $3,
         link_label = $4,
         link_url = $5,
         is_active = $6,
         expires_at = $7,
         updated_at = $8
     WHERE id = $9`,
    [
      input.title,
      input.body,
      input.severity,
      input.linkLabel,
      input.linkUrl,
      input.isActive ? 1 : 0,
      input.expiresAt,
      now,
      id,
    ],
  );
  return {
    ...existing,
    ...input,
    updatedAt: now,
  };
}

export async function deleteAnnouncement(
  db: MapleDatabase,
  id: string,
): Promise<boolean> {
  const existing = await getAnnouncementById(db, id);
  if (!existing) return false;
  await db.execute(`DELETE FROM community_announcements WHERE id = $1`, [id]);
  return true;
}
