import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import {
  getTeamRoleSpec,
  type TeamMemberDto,
  type TeamRoleKey,
  type ValidatedTeamMemberInput,
} from '../../shared/teamRoster.ts';

interface TeamMemberRow {
  [key: string]: unknown;
  id: string;
  display_name: string;
  minecraft_username: string;
  minecraft_uuid: string | null;
  role_key: string;
  title: string | null;
  country_code: string | null;
  social_url: string | null;
  sort_order: number | string;
  created_at: string;
  updated_at: string;
}

function mapRow(row: TeamMemberRow): TeamMemberDto {
  return {
    id: row.id,
    displayName: row.display_name,
    minecraftUsername: row.minecraft_username,
    minecraftUuid: row.minecraft_uuid ?? null,
    roleKey: getTeamRoleSpec(row.role_key).key as TeamRoleKey,
    title: row.title ?? null,
    countryCode: row.country_code ?? null,
    socialUrl: row.social_url ?? null,
    sortOrder: Number(row.sort_order) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listTeamMembers(db: MapleDatabase): Promise<TeamMemberDto[]> {
  const rows = await db.queryAll<TeamMemberRow>(
    `SELECT id, display_name, minecraft_username, minecraft_uuid, role_key, title,
            country_code, social_url, sort_order, created_at, updated_at
     FROM maple_team_members
     ORDER BY sort_order ASC, LOWER(display_name) ASC, created_at ASC`,
  );
  return rows.map(mapRow);
}

export async function getTeamMemberById(
  db: MapleDatabase,
  id: string,
): Promise<TeamMemberDto | null> {
  const row = await db.queryOne<TeamMemberRow>(
    `SELECT id, display_name, minecraft_username, minecraft_uuid, role_key, title,
            country_code, social_url, sort_order, created_at, updated_at
     FROM maple_team_members
     WHERE id = $1`,
    [id],
  );
  return row ? mapRow(row) : null;
}

export async function createTeamMember(
  db: MapleDatabase,
  input: ValidatedTeamMemberInput,
  actorUserId: string | null,
): Promise<TeamMemberDto> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO maple_team_members (
       id, display_name, minecraft_username, minecraft_uuid, role_key,
       title, country_code, social_url, sort_order, created_by_user_id,
       created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      id,
      input.displayName,
      input.minecraftUsername,
      input.minecraftUuid,
      input.roleKey,
      input.title,
      input.countryCode,
      input.socialUrl,
      input.sortOrder,
      actorUserId,
      now,
      now,
    ],
  );
  return {
    id,
    displayName: input.displayName,
    minecraftUsername: input.minecraftUsername,
    minecraftUuid: input.minecraftUuid,
    roleKey: input.roleKey,
    title: input.title,
    countryCode: input.countryCode,
    socialUrl: input.socialUrl,
    sortOrder: input.sortOrder,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateTeamMember(
  db: MapleDatabase,
  id: string,
  input: ValidatedTeamMemberInput,
): Promise<TeamMemberDto | null> {
  const existing = await getTeamMemberById(db, id);
  if (!existing) return null;
  const now = new Date().toISOString();
  await db.execute(
    `UPDATE maple_team_members
     SET display_name = $1,
         minecraft_username = $2,
         minecraft_uuid = $3,
         role_key = $4,
         title = $5,
         country_code = $6,
         social_url = $7,
         sort_order = $8,
         updated_at = $9
     WHERE id = $10`,
    [
      input.displayName,
      input.minecraftUsername,
      input.minecraftUuid,
      input.roleKey,
      input.title,
      input.countryCode,
      input.socialUrl,
      input.sortOrder,
      now,
      id,
    ],
  );
  return {
    ...existing,
    displayName: input.displayName,
    minecraftUsername: input.minecraftUsername,
    minecraftUuid: input.minecraftUuid,
    roleKey: input.roleKey,
    title: input.title,
    countryCode: input.countryCode,
    socialUrl: input.socialUrl,
    sortOrder: input.sortOrder,
    updatedAt: now,
  };
}

export async function deleteTeamMember(db: MapleDatabase, id: string): Promise<boolean> {
  const existing = await getTeamMemberById(db, id);
  if (!existing) return false;
  await db.execute(`DELETE FROM maple_team_members WHERE id = $1`, [id]);
  return true;
}
