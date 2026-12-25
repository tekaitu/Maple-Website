import crypto from 'node:crypto';
import {
  isValidIsoCountryCode,
  normalizeIsoCountryCode,
} from '../../shared/countries.ts';
import {
  getTeamRoleSpec,
  normalizeTeamEmotePreference,
  type TeamMemberDto,
  type TeamRoleKey,
  type ValidatedTeamMemberInput,
} from '../../shared/teamRoster.ts';
import type {MapleDatabase} from '../db/client.ts';

interface TeamMemberRow {
  [key: string]: unknown;
  id: string;
  user_id?: string | null;
  display_name: string;
  minecraft_username: string;
  minecraft_uuid: string | null;
  role_key: string;
  title: string | null;
  country_code: string | null;
  show_country_flag?: number | string | boolean | null;
  social_url: string | null;
  sort_order: number | string;
  emote_key?: string | null;
  created_at: string;
  updated_at: string;
}

interface UserCountryPrefRow {
  [key: string]: unknown;
  id: string;
  handle: string;
  country_code: string | null;
  show_country_flag?: number | string | boolean | null;
}

interface LinkedMinecraftRow {
  [key: string]: unknown;
  minecraft_uuid: string | null;
  current_username: string | null;
}

export interface StaffCountryFlagPreferenceDto {
  countryCode: string | null;
  showCountryFlag: boolean;
  linkedTeamMember: {
    id: string;
    displayName: string;
    roleKey: TeamRoleKey;
  } | null;
}

export interface TeamFlagAuditActor {
  userId: string;
  handle: string;
}

function toBoolFlag(raw: unknown): boolean {
  return raw === true || raw === 1 || raw === '1' || raw === 'true';
}

function normalizeStoredCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  return isValidIsoCountryCode(upper) ? upper : null;
}

function mapStaffRow(row: TeamMemberRow): TeamMemberDto {
  return {
    id: row.id,
    userId: row.user_id ?? null,
    displayName: row.display_name,
    minecraftUsername: row.minecraft_username,
    minecraftUuid: row.minecraft_uuid ?? null,
    roleKey: getTeamRoleSpec(row.role_key).key as TeamRoleKey,
    title: row.title ?? null,
    countryCode: normalizeStoredCode(row.country_code),
    showCountryFlag: toBoolFlag(row.show_country_flag),
    socialUrl: row.social_url ?? null,
    sortOrder: Number(row.sort_order) || 0,
    emoteKey: normalizeTeamEmotePreference(row.emote_key),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPublicRow(row: TeamMemberRow): TeamMemberDto {
  const showFlag = toBoolFlag(row.show_country_flag);
  const validCode = normalizeStoredCode(row.country_code);
  return {
    id: row.id,
    displayName: row.display_name,
    minecraftUsername: row.minecraft_username,
    minecraftUuid: row.minecraft_uuid ?? null,
    roleKey: getTeamRoleSpec(row.role_key).key as TeamRoleKey,
    title: row.title ?? null,
    // Never expose hidden country codes to the public Staff List response.
    countryCode: showFlag && validCode ? validCode : null,
    socialUrl: row.social_url ?? null,
    sortOrder: Number(row.sort_order) || 0,
    emoteKey: normalizeTeamEmotePreference(row.emote_key),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type QueryRunner = Pick<MapleDatabase, 'queryAll' | 'queryOne' | 'execute'>;

async function insertTeamFlagAuditLog(
  exec: QueryRunner,
  params: {
    actorUserId: string;
    actorHandle: string;
    targetUserId: string;
    targetHandle: string;
    actionType: 'staff_country_flag_updated' | 'team_member_country_flag_updated';
    reason: string;
    nowIso: string;
  },
): Promise<string> {
  const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  await exec.execute(
    `INSERT INTO admin_audit_logs (
       id, actor_user_id, actor_handle, target_user_id, target_handle,
       action_type, previous_balance, amount_removed, new_balance, reason, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
    [
      auditId,
      params.actorUserId,
      params.actorHandle.slice(0, 120),
      params.targetUserId,
      params.targetHandle.slice(0, 120),
      params.actionType,
      params.reason.slice(0, 400),
      params.nowIso,
    ],
  );
  return auditId;
}

export async function listPublicTeamMembers(db: MapleDatabase): Promise<TeamMemberDto[]> {
  const rows = await db.queryAll<TeamMemberRow>(
    `SELECT id, display_name, minecraft_username, minecraft_uuid, role_key, title,
            country_code, show_country_flag, social_url, sort_order, emote_key, created_at, updated_at
     FROM maple_team_members
     ORDER BY sort_order ASC, LOWER(display_name) ASC, created_at ASC`,
  );
  return rows.map(mapPublicRow);
}

export async function listTeamMembers(db: MapleDatabase): Promise<TeamMemberDto[]> {
  const rows = await db.queryAll<TeamMemberRow>(
    `SELECT id, user_id, display_name, minecraft_username, minecraft_uuid, role_key, title,
            country_code, show_country_flag, social_url, sort_order, emote_key, created_at, updated_at
     FROM maple_team_members
     ORDER BY sort_order ASC, LOWER(display_name) ASC, created_at ASC`,
  );
  return rows.map(mapStaffRow);
}

export async function getTeamMemberById(
  db: QueryRunner,
  id: string,
): Promise<TeamMemberDto | null> {
  const row = await db.queryOne<TeamMemberRow>(
    `SELECT id, user_id, display_name, minecraft_username, minecraft_uuid, role_key, title,
            country_code, show_country_flag, social_url, sort_order, emote_key, created_at, updated_at
     FROM maple_team_members
     WHERE id = $1`,
    [id],
  );
  return row ? mapStaffRow(row) : null;
}

export async function findLinkedTeamMemberRowForUser(
  exec: QueryRunner,
  userId: string,
): Promise<TeamMemberRow | null> {
  const direct = await exec.queryOne<TeamMemberRow>(
    `SELECT id, user_id, display_name, minecraft_username, minecraft_uuid, role_key, title,
            country_code, show_country_flag, social_url, sort_order, emote_key, created_at, updated_at
     FROM maple_team_members
     WHERE user_id = $1
     ORDER BY sort_order ASC, created_at ASC
     LIMIT 1`,
    [userId],
  );
  if (direct) return direct;

  const linkedMc = await exec.queryOne<LinkedMinecraftRow>(
    `SELECT minecraft_uuid, current_username
     FROM linked_minecraft_identities
     WHERE user_id = $1
     LIMIT 1`,
    [userId],
  );
  if (linkedMc?.minecraft_uuid) {
    const cleanUuid = linkedMc.minecraft_uuid.trim().toLowerCase().replace(/-/g, '');
    if (cleanUuid) {
      const byUuid = await exec.queryOne<TeamMemberRow>(
        `SELECT id, user_id, display_name, minecraft_username, minecraft_uuid, role_key, title,
                country_code, show_country_flag, social_url, sort_order, emote_key, created_at, updated_at
         FROM maple_team_members
         WHERE (user_id IS NULL OR user_id = '')
           AND LOWER(REPLACE(COALESCE(minecraft_uuid, ''), '-', '')) = $1
         LIMIT 1`,
        [cleanUuid],
      );
      if (byUuid) return byUuid;
    }
  }
  if (linkedMc?.current_username) {
    const byIgn = await exec.queryOne<TeamMemberRow>(
      `SELECT id, user_id, display_name, minecraft_username, minecraft_uuid, role_key, title,
              country_code, show_country_flag, social_url, sort_order, emote_key, created_at, updated_at
       FROM maple_team_members
       WHERE (user_id IS NULL OR user_id = '')
         AND LOWER(minecraft_username) = LOWER($1)
       LIMIT 1`,
      [linkedMc.current_username.trim()],
    );
    if (byIgn) return byIgn;
  }

  return null;
}

export async function isTeamMemberOwnedByUser(
  exec: QueryRunner,
  teamMember: TeamMemberDto,
  userId: string,
): Promise<boolean> {
  if (teamMember.userId && teamMember.userId === userId) return true;
  if (teamMember.userId && teamMember.userId !== userId) return false;
  const linked = await findLinkedTeamMemberRowForUser(exec, userId);
  return linked?.id === teamMember.id;
}

export async function getStaffCountryFlagPreference(
  db: MapleDatabase,
  userId: string,
): Promise<StaffCountryFlagPreferenceDto | null> {
  const user = await db.queryOne<UserCountryPrefRow>(
    `SELECT id, handle, country_code, show_country_flag
     FROM maple_users
     WHERE id = $1`,
    [userId],
  );
  if (!user) return null;

  const linkedRow = await findLinkedTeamMemberRowForUser(db, userId);
  const userCode = normalizeStoredCode(user.country_code);
  const userShow = toBoolFlag(user.show_country_flag);

  return {
    countryCode: userCode,
    showCountryFlag: userShow,
    linkedTeamMember: linkedRow
      ? {
          id: linkedRow.id,
          displayName: linkedRow.display_name,
          roleKey: getTeamRoleSpec(linkedRow.role_key).key as TeamRoleKey,
        }
      : null,
  };
}

export async function updateStaffCountryFlagPreference(
  db: MapleDatabase,
  params: {
    userId: string;
    actorHandle: string;
    countryCode: string | null;
    showCountryFlag: boolean;
  },
): Promise<{preference: StaffCountryFlagPreferenceDto; auditLogId: string}> {
  const validated = normalizeIsoCountryCode(params.countryCode);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  const nextCode = validated.code;
  const nextShow = Boolean(params.showCountryFlag);
  const nextShowInt = nextShow ? 1 : 0;
  const nowIso = new Date().toISOString();

  return db.transaction(async (tx) => {
    const existing = await tx.queryOne<UserCountryPrefRow>(
      `SELECT id, handle, country_code, show_country_flag
       FROM maple_users
       WHERE id = $1`,
      [params.userId],
    );
    if (!existing) {
      throw new Error('Account not found.');
    }
    const prevCode = normalizeStoredCode(existing.country_code) ?? 'none';
    const prevShow = toBoolFlag(existing.show_country_flag);

    await tx.execute(
      `UPDATE maple_users
       SET country_code = $1,
           show_country_flag = $2,
           updated_at = $3
       WHERE id = $4`,
      [nextCode, nextShowInt, nowIso, params.userId],
    );

    const linkedRow = await findLinkedTeamMemberRowForUser(tx, params.userId);
    if (linkedRow) {
      await tx.execute(
        `UPDATE maple_team_members
         SET user_id = COALESCE(NULLIF(user_id, ''), $1),
             country_code = $2,
             show_country_flag = $3,
             updated_at = $4
         WHERE id = $5`,
        [params.userId, nextCode, nextShowInt, nowIso, linkedRow.id],
      );
    }

    const reason = `Country flag preference updated (country: ${prevCode} -> ${nextCode ?? 'none'}, visible: ${prevShow ? 'yes' : 'no'} -> ${nextShow ? 'yes' : 'no'}${linkedRow ? `, roster: ${linkedRow.display_name}` : ''}).`;
    const auditLogId = await insertTeamFlagAuditLog(tx, {
      actorUserId: params.userId,
      actorHandle: params.actorHandle || existing.handle,
      targetUserId: params.userId,
      targetHandle: existing.handle,
      actionType: 'staff_country_flag_updated',
      reason,
      nowIso,
    });

    return {
      preference: {
        countryCode: nextCode,
        showCountryFlag: nextShow,
        linkedTeamMember: linkedRow
          ? {
              id: linkedRow.id,
              displayName: linkedRow.display_name,
              roleKey: getTeamRoleSpec(linkedRow.role_key).key as TeamRoleKey,
            }
          : null,
      },
      auditLogId,
    };
  });
}

export async function createTeamMember(
  db: MapleDatabase,
  input: ValidatedTeamMemberInput,
  actorUserId: string | null,
  actor?: TeamFlagAuditActor,
): Promise<TeamMemberDto> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const showFlagInt = input.showCountryFlag ? 1 : 0;
  const linkedUserId = input.userId ?? null;

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO maple_team_members (
         id, user_id, display_name, minecraft_username, minecraft_uuid, role_key,
         title, country_code, show_country_flag, social_url, sort_order, emote_key,
         created_by_user_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        id,
        linkedUserId,
        input.displayName,
        input.minecraftUsername,
        input.minecraftUuid,
        input.roleKey,
        input.title,
        input.countryCode,
        showFlagInt,
        input.socialUrl,
        input.sortOrder,
        input.emoteKey,
        actorUserId,
        now,
        now,
      ],
    );

    if (linkedUserId && (input.countryCode !== null || input.showCountryFlag)) {
      await tx.execute(
        `UPDATE maple_users
         SET country_code = $1,
             show_country_flag = $2,
             updated_at = $3
         WHERE id = $4`,
        [input.countryCode, showFlagInt, now, linkedUserId],
      );
    }

    if (actor && (input.countryCode !== null || input.showCountryFlag)) {
      await insertTeamFlagAuditLog(tx, {
        actorUserId: actor.userId,
        actorHandle: actor.handle,
        targetUserId: linkedUserId ?? `team:${id}`,
        targetHandle: input.displayName,
        actionType: 'team_member_country_flag_updated',
        reason: `Roster member created with country flag settings (country: ${input.countryCode ?? 'none'}, visible: ${input.showCountryFlag ? 'yes' : 'no'}).`,
        nowIso: now,
      });
    }
  });

  return {
    id,
    userId: linkedUserId,
    displayName: input.displayName,
    minecraftUsername: input.minecraftUsername,
    minecraftUuid: input.minecraftUuid,
    roleKey: input.roleKey,
    title: input.title,
    countryCode: input.countryCode,
    showCountryFlag: input.showCountryFlag,
    socialUrl: input.socialUrl,
    sortOrder: input.sortOrder,
    emoteKey: input.emoteKey,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateTeamMember(
  db: MapleDatabase,
  id: string,
  input: ValidatedTeamMemberInput,
  actor?: TeamFlagAuditActor,
): Promise<TeamMemberDto | null> {
  const now = new Date().toISOString();
  const showFlagInt = input.showCountryFlag ? 1 : 0;

  return db.transaction(async (tx) => {
    const existing = await getTeamMemberById(tx, id);
    if (!existing) return null;

    const nextUserId = input.userId !== undefined ? input.userId : (existing.userId ?? null);
    const countryChanged =
      (existing.countryCode ?? null) !== (input.countryCode ?? null) ||
      Boolean(existing.showCountryFlag) !== Boolean(input.showCountryFlag);

    await tx.execute(
      `UPDATE maple_team_members
       SET user_id = $1,
           display_name = $2,
           minecraft_username = $3,
           minecraft_uuid = $4,
           role_key = $5,
           title = $6,
           country_code = $7,
           show_country_flag = $8,
           social_url = $9,
           sort_order = $10,
           emote_key = $11,
           updated_at = $12
       WHERE id = $13`,
      [
        nextUserId,
        input.displayName,
        input.minecraftUsername,
        input.minecraftUuid,
        input.roleKey,
        input.title,
        input.countryCode,
        showFlagInt,
        input.socialUrl,
        input.sortOrder,
        input.emoteKey,
        now,
        id,
      ],
    );

    if (countryChanged && nextUserId) {
      await tx.execute(
        `UPDATE maple_users
         SET country_code = $1,
             show_country_flag = $2,
             updated_at = $3
         WHERE id = $4`,
        [input.countryCode, showFlagInt, now, nextUserId],
      );
    }

    if (countryChanged && actor) {
      await insertTeamFlagAuditLog(tx, {
        actorUserId: actor.userId,
        actorHandle: actor.handle,
        targetUserId: nextUserId ?? `team:${id}`,
        targetHandle: input.displayName,
        actionType: 'team_member_country_flag_updated',
        reason: `Roster country flag updated (country: ${existing.countryCode ?? 'none'} -> ${input.countryCode ?? 'none'}, visible: ${existing.showCountryFlag ? 'yes' : 'no'} -> ${input.showCountryFlag ? 'yes' : 'no'}).`,
        nowIso: now,
      });
    }

    return {
      ...existing,
      userId: nextUserId,
      displayName: input.displayName,
      minecraftUsername: input.minecraftUsername,
      minecraftUuid: input.minecraftUuid,
      roleKey: input.roleKey,
      title: input.title,
      countryCode: input.countryCode,
      showCountryFlag: input.showCountryFlag,
      socialUrl: input.socialUrl,
      sortOrder: input.sortOrder,
      emoteKey: input.emoteKey,
      updatedAt: now,
    };
  });
}

export async function deleteTeamMember(db: MapleDatabase, id: string): Promise<boolean> {
  const existing = await getTeamMemberById(db, id);
  if (!existing) return false;
  await db.execute(`DELETE FROM maple_team_members WHERE id = $1`, [id]);
  return true;
}
