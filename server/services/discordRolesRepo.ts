import crypto from 'node:crypto';
import {
  buildDiscordAvatarUrl,
  buildDiscordRoleIconUrl,
  discordIntColorToHex,
  filterDiscordMembersByRole,
  isValidDiscordSnowflake,
  normalizeUnicodeEmoji,
  parseDiscordMemberSearchQuery,
  parseDiscordRetryAfterSeconds,
  sortDiscordMemberRolesHierarchy,
  sortDiscordRolesHierarchy,
  type DiscordMaplePanelRole,
  type DiscordMemberInspectionDto,
  type DiscordMemberLinkedAccountDto,
  type DiscordMemberRoleAssignmentInput,
  type DiscordMemberRoleDto,
  type DiscordMemberSearchMode,
  type DiscordPanelPermissionRole,
  type DiscordRoleDto,
  type DiscordRoleMappingInput,
} from '../../shared/discordRoles.ts';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {assignPrimaryRole} from './rolesRepo.ts';

interface DiscordApiRole {
  id?: unknown;
  name?: unknown;
  color?: unknown;
  hoist?: unknown;
  icon?: unknown;
  unicode_emoji?: unknown;
  position?: unknown;
  permissions?: unknown;
  managed?: unknown;
  mentionable?: unknown;
}

interface DiscordApiMember {
  roles?: unknown;
  user?: {id?: unknown};
}

interface DiscordImportedRoleRow extends Record<string, unknown> {
  discord_role_id: string;
  guild_id: string;
  name: string;
  color_int: number | string;
  color_hex: string | null;
  icon_hash: string | null;
  icon_url: string | null;
  unicode_emoji: string | null;
  position: number | string;
  hoist: number | boolean;
  managed: number | boolean;
  mentionable: number | boolean;
  permissions_bitfield: string | null;
  member_count: number | string | null;
  is_everyone: number | boolean;
  mapped_identity_role_id: string | null;
  mapped_panel_role: string | null;
  auto_sync_enabled: number | boolean;
  notes: string | null;
  missing_on_last_sync: number | boolean;
  imported_at: string;
  last_synced_at: string;
  updated_at: string;
}

export type DiscordMemberCountSource = 'role_member_counts' | 'guild_members' | 'unavailable';

export interface DiscordRoleImportResult {
  ok: true;
  guildId: string;
  importedCount: number;
  updatedCount: number;
  missingCount: number;
  iconsFound: number;
  unicodeEmojiCount: number;
  memberCountSource: DiscordMemberCountSource;
  notice: string | null;
  lastSyncedAt: string;
  roles: DiscordRoleDto[];
}

export interface DiscordRoleImportError {
  ok: false;
  status: number;
  error: string;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function mapRow(row: DiscordImportedRoleRow): DiscordRoleDto {
  const validPanelRole =
    row.mapped_panel_role === 'moderator' ||
    row.mapped_panel_role === 'staff' ||
    row.mapped_panel_role === 'admin'
      ? (row.mapped_panel_role as DiscordPanelPermissionRole)
      : null;

  return {
    discordRoleId: row.discord_role_id,
    guildId: row.guild_id,
    name: row.name,
    colorInt: Number(row.color_int) || 0,
    colorHex: row.color_hex ?? null,
    iconHash: row.icon_hash ?? null,
    iconUrl: row.icon_url ?? buildDiscordRoleIconUrl(row.discord_role_id, row.icon_hash),
    unicodeEmoji: row.unicode_emoji ?? null,
    position: Number(row.position) || 0,
    hoist: toBool(row.hoist),
    managed: toBool(row.managed),
    mentionable: toBool(row.mentionable),
    permissionsBitfield: row.permissions_bitfield ?? null,
    memberCount:
      row.member_count === null || row.member_count === undefined
        ? null
        : Number.isFinite(Number(row.member_count))
          ? Number(row.member_count)
          : null,
    isEveryone: toBool(row.is_everyone),
    mappedIdentityRoleId: row.mapped_identity_role_id ?? null,
    mappedPanelRole: validPanelRole,
    autoSyncEnabled: toBool(row.auto_sync_enabled),
    notes: row.notes ?? null,
    missingOnLastSync: toBool(row.missing_on_last_sync),
    importedAt: row.imported_at,
    lastSyncedAt: row.last_synced_at,
    updatedAt: row.updated_at,
  };
}

export async function listImportedDiscordRoles(
  db: MapleDatabase,
  guildId?: string | null,
): Promise<DiscordRoleDto[]> {
  const rows = guildId
    ? await db.queryAll<DiscordImportedRoleRow>(
        `SELECT * FROM discord_imported_roles WHERE guild_id = $1`,
        [guildId],
      )
    : await db.queryAll<DiscordImportedRoleRow>(`SELECT * FROM discord_imported_roles`);
  return sortDiscordRolesHierarchy(rows.map(mapRow));
}

export async function getImportedDiscordRoleById(
  db: MapleDatabase,
  discordRoleId: string,
): Promise<DiscordRoleDto | null> {
  const row = await db.queryOne<DiscordImportedRoleRow>(
    `SELECT * FROM discord_imported_roles WHERE discord_role_id = $1 LIMIT 1`,
    [discordRoleId],
  );
  return row ? mapRow(row) : null;
}

async function fetchMemberCounts(
  config: ServerConfig,
  fetchImpl: typeof fetch,
  guildId: string,
): Promise<{counts: Map<string, number> | null; source: DiscordMemberCountSource; notice: string | null}> {
  const authHeader = {Authorization: `Bot ${config.discord.botToken}`};

  // Primary: Discord's official role member counts endpoint (no privileged Guild Members intent needed)
  try {
    const countsRes = await fetchImpl(
      `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/roles/member-counts`,
      {
        method: 'GET',
        headers: authHeader,
        signal: AbortSignal.timeout(8000),
      },
    );
    if (countsRes.ok) {
      const payload = (await countsRes.json().catch(() => null)) as Record<string, unknown> | null;
      if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
        const counts = new Map<string, number>();
        for (const [roleId, rawCount] of Object.entries(payload)) {
          if (isValidDiscordSnowflake(roleId) && Number.isFinite(Number(rawCount))) {
            counts.set(roleId, Math.max(0, Math.trunc(Number(rawCount))));
          }
        }
        return {counts, source: 'role_member_counts', notice: null};
      }
    }
  } catch {
    // Fall through to members pagination fallback
  }

  // Fallback: paginate /members if the bot has the Server Members privileged intent (capped at 5,000 members)
  try {
    const counts = new Map<string, number>();
    let after: string | null = null;
    let totalFetched = 0;
    const maxPages = 5;

    for (let page = 0; page < maxPages; page += 1) {
      const qs = new URLSearchParams({limit: '1000'});
      if (after) qs.set('after', after);
      const membersRes = await fetchImpl(
        `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members?${qs.toString()}`,
        {
          method: 'GET',
          headers: authHeader,
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!membersRes.ok) {
        if (page === 0) {
          return {
            counts: null,
            source: 'unavailable',
            notice:
              membersRes.status === 403
                ? 'Member counts are unavailable because the bot lacks the Server Members intent; all roles, icons, and colors were still imported.'
                : 'Member counts could not be retrieved from Discord right now; all roles, icons, and colors were still imported.',
          };
        }
        break;
      }
      const members = (await membersRes.json().catch(() => null)) as DiscordApiMember[] | null;
      if (!Array.isArray(members) || members.length === 0) break;

      totalFetched += members.length;
      for (const m of members) {
        if (Array.isArray(m.roles)) {
          for (const rid of m.roles) {
            if (isValidDiscordSnowflake(rid)) {
              counts.set(rid, (counts.get(rid) ?? 0) + 1);
            }
          }
        }
        if (m.user?.id && isValidDiscordSnowflake(m.user.id)) {
          after = m.user.id;
        }
      }

      if (members.length < 1000) break;
    }

    counts.set(guildId, totalFetched);
    return {
      counts,
      source: 'guild_members',
      notice:
        totalFetched >= 5000
          ? 'Member counts were sampled from the first 5,000 members.'
          : null,
    };
  } catch {
    return {
      counts: null,
      source: 'unavailable',
      notice:
        'Member counts could not be retrieved from Discord right now; all roles, icons, and colors were still imported.',
    };
  }
}

export async function importDiscordGuildRoles(
  db: MapleDatabase,
  config: ServerConfig,
  options: {fetchImpl?: typeof fetch} = {},
): Promise<DiscordRoleImportResult | DiscordRoleImportError> {
  if (!config.discord.botToken || !config.discord.guildId) {
    return {
      ok: false,
      status: 503,
      error:
        'DISCORD_BOT_TOKEN and DISCORD_GUILD_ID must be configured on the server before importing Discord roles.',
    };
  }

  const guildId = config.discord.guildId.trim();
  const fetchImpl = options.fetchImpl ?? fetch;

  let rolesRes: Response;
  try {
    rolesRes = await fetchImpl(
      `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/roles`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bot ${config.discord.botToken}`,
        },
        signal: AbortSignal.timeout(10000),
      },
    );
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Could not reach the Discord API to fetch server roles. Please try again.',
    };
  }

  if (!rolesRes.ok) {
    if (rolesRes.status === 401) {
      return {
        ok: false,
        status: 502,
        error: 'Discord rejected the bot token (401 Unauthorized). Check DISCORD_BOT_TOKEN.',
      };
    }
    if (rolesRes.status === 403) {
      return {
        ok: false,
        status: 502,
        error: 'Discord bot does not have permission to read roles in this server (403 Forbidden).',
      };
    }
    if (rolesRes.status === 404) {
      return {
        ok: false,
        status: 502,
        error: 'Discord server not found or the Maple bot is not currently in that server (404).',
      };
    }
    if (rolesRes.status === 429) {
      return {
        ok: false,
        status: 429,
        error: 'Discord API rate limit reached. Wait a moment and retry.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: `Discord API returned HTTP ${rolesRes.status} while fetching server roles.`,
    };
  }

  const rawRoles = (await rolesRes.json().catch(() => null)) as unknown;
  if (!Array.isArray(rawRoles)) {
    return {
      ok: false,
      status: 502,
      error: 'Discord API returned an unexpected roles payload.',
    };
  }

  const memberCountResult = await fetchMemberCounts(config, fetchImpl, guildId);
  const nowIso = new Date().toISOString();

  // Load existing rows to count imported vs updated and mark missing roles without wiping manual mappings
  const existingRows = await db.queryAll<{discord_role_id: string}>(
    `SELECT discord_role_id FROM discord_imported_roles WHERE guild_id = $1`,
    [guildId],
  );
  const existingSet = new Set(existingRows.map((r) => r.discord_role_id));
  const seenIds = new Set<string>();

  let importedCount = 0;
  let updatedCount = 0;
  let iconsFound = 0;
  let unicodeEmojiCount = 0;

  await db.transaction(async (tx) => {
    for (const item of rawRoles) {
      const role = item as DiscordApiRole;
      if (!isValidDiscordSnowflake(role?.id) || typeof role?.name !== 'string') continue;

      const roleId = role.id.trim();
      const name = role.name.trim().slice(0, 100) || roleId;
      const colorInt = Number.isFinite(Number(role.color)) ? Math.max(0, Math.trunc(Number(role.color))) : 0;
      const colorHex = discordIntColorToHex(colorInt);
      const iconHash = typeof role.icon === 'string' && role.icon.trim() ? role.icon.trim() : null;
      const iconUrl = buildDiscordRoleIconUrl(roleId, iconHash);
      const unicodeEmoji = normalizeUnicodeEmoji(role.unicode_emoji);
      const position = Number.isFinite(Number(role.position)) ? Math.trunc(Number(role.position)) : 0;
      const hoist = role.hoist === true ? 1 : 0;
      const managed = role.managed === true ? 1 : 0;
      const mentionable = role.mentionable === true ? 1 : 0;
      const permissionsBitfield =
        typeof role.permissions === 'string' && /^\d{1,30}$/.test(role.permissions.trim())
          ? role.permissions.trim()
          : null;
      const isEveryone = roleId === guildId || name === '@everyone' ? 1 : 0;
      const memberCount = memberCountResult.counts
        ? (memberCountResult.counts.get(roleId) ?? (isEveryone ? null : 0))
        : null;

      if (iconUrl) iconsFound += 1;
      if (unicodeEmoji) unicodeEmojiCount += 1;
      seenIds.add(roleId);

      if (existingSet.has(roleId)) {
        updatedCount += 1;
        // Preserve manual Maple role mappings (mapped_identity_role_id, mapped_panel_role, auto_sync_enabled, notes)
        await tx.execute(
          `UPDATE discord_imported_roles
           SET guild_id = $1,
               name = $2,
               color_int = $3,
               color_hex = $4,
               icon_hash = $5,
               icon_url = $6,
               unicode_emoji = $7,
               position = $8,
               hoist = $9,
               managed = $10,
               mentionable = $11,
               permissions_bitfield = $12,
               member_count = COALESCE($13, member_count),
               is_everyone = $14,
               missing_on_last_sync = 0,
               last_synced_at = $15,
               updated_at = $15
           WHERE discord_role_id = $16`,
          [
            guildId,
            name,
            colorInt,
            colorHex,
            iconHash,
            iconUrl,
            unicodeEmoji,
            position,
            hoist,
            managed,
            mentionable,
            permissionsBitfield,
            memberCount,
            isEveryone,
            nowIso,
            roleId,
          ],
        );
      } else {
        importedCount += 1;
        // Imported roles NEVER automatically grant Maple website roles or staff permissions
        await tx.execute(
          `INSERT INTO discord_imported_roles (
             discord_role_id, guild_id, name, color_int, color_hex, icon_hash, icon_url,
             unicode_emoji, position, hoist, managed, mentionable, permissions_bitfield,
             member_count, is_everyone, mapped_identity_role_id, mapped_panel_role,
             auto_sync_enabled, notes, missing_on_last_sync, imported_at, last_synced_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11, $12, $13,
             $14, $15, NULL, NULL,
             0, NULL, 0, $16, $16, $16
           )`,
          [
            roleId,
            guildId,
            name,
            colorInt,
            colorHex,
            iconHash,
            iconUrl,
            unicodeEmoji,
            position,
            hoist,
            managed,
            mentionable,
            permissionsBitfield,
            memberCount,
            isEveryone,
            nowIso,
          ],
        );
      }
    }

    // Mark roles absent from Discord's latest response as missing without destroying manual mappings
    for (const oldId of existingSet) {
      if (!seenIds.has(oldId)) {
        await tx.execute(
          `UPDATE discord_imported_roles
           SET missing_on_last_sync = 1, updated_at = $1
           WHERE discord_role_id = $2`,
          [nowIso, oldId],
        );
      }
    }
  });

  const missingCount = Array.from(existingSet).filter((id) => !seenIds.has(id)).length;
  const roles = await listImportedDiscordRoles(db, guildId);

  return {
    ok: true,
    guildId,
    importedCount,
    updatedCount,
    missingCount,
    iconsFound,
    unicodeEmojiCount,
    memberCountSource: memberCountResult.source,
    notice: memberCountResult.notice,
    lastSyncedAt: nowIso,
    roles,
  };
}

export interface DiscordRoleAuditActor {
  userId: string;
  handle: string;
  panelRole: DiscordMaplePanelRole;
  isRootEmail?: boolean;
}

async function writeDiscordAdminAuditLog(
  exec: SqlExecutor,
  params: {
    actorUserId: string;
    actorHandle: string;
    targetUserId: string;
    targetHandle: string;
    actionType: string;
    reason: string;
    nowIso?: string;
  },
): Promise<string> {
  const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const nowIso = params.nowIso ?? new Date().toISOString();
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
      nowIso,
    ],
  );
  return auditId;
}

export async function updateImportedDiscordRoleMapping(
  db: MapleDatabase,
  discordRoleId: string,
  input: DiscordRoleMappingInput,
  actor?: DiscordRoleAuditActor,
): Promise<DiscordRoleDto | null> {
  const existing = await getImportedDiscordRoleById(db, discordRoleId);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE discord_imported_roles
       SET mapped_identity_role_id = $1,
           mapped_panel_role = $2,
           auto_sync_enabled = $3,
           notes = $4,
           updated_at = $5
       WHERE discord_role_id = $6`,
      [
        input.mappedIdentityRoleId,
        input.mappedPanelRole,
        input.autoSyncEnabled ? 1 : 0,
        input.notes,
        nowIso,
        discordRoleId,
      ],
    );
    if (actor) {
      const isClearing = !input.mappedIdentityRoleId && !input.mappedPanelRole && !input.notes;
      await writeDiscordAdminAuditLog(tx, {
        actorUserId: actor.userId,
        actorHandle: actor.handle,
        targetUserId: discordRoleId,
        targetHandle: existing.name,
        actionType: isClearing ? 'discord_clear_role_mapping' : 'discord_map_role',
        reason: `identity=${input.mappedIdentityRoleId ?? 'none'}, panel=${input.mappedPanelRole ?? 'none'}${input.notes ? `, notes=${input.notes}` : ''}`,
        nowIso,
      });
    }
  });
  return getImportedDiscordRoleById(db, discordRoleId);
}

export async function deleteImportedDiscordRole(
  db: MapleDatabase,
  discordRoleId: string,
  actor?: DiscordRoleAuditActor,
): Promise<boolean> {
  const existing = await getImportedDiscordRoleById(db, discordRoleId);
  if (!existing) return false;
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM discord_imported_roles WHERE discord_role_id = $1`, [
      discordRoleId,
    ]);
    if (actor) {
      await writeDiscordAdminAuditLog(tx, {
        actorUserId: actor.userId,
        actorHandle: actor.handle,
        targetUserId: discordRoleId,
        targetHandle: existing.name,
        actionType: 'discord_delete_imported_role',
        reason: `Removed imported Discord role "${existing.name}" (${discordRoleId})`,
      });
    }
  });
  return true;
}

interface DiscordApiMemberFull {
  user?: {
    id?: unknown;
    username?: unknown;
    global_name?: unknown;
    avatar?: unknown;
    bot?: unknown;
  };
  nick?: unknown;
  avatar?: unknown;
  roles?: unknown;
  joined_at?: unknown;
}

function normalizePanelRole(raw: unknown): DiscordMaplePanelRole {
  if (raw === 'admin' || raw === 'staff' || raw === 'moderator') {
    return raw;
  }
  return 'player';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchDiscordGetWithRateLimit(
  url: string,
  botToken: string,
  fetchImpl: typeof fetch,
  options: {timeoutMs?: number; maxRetries?: number} = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRetries = options.maxRetries ?? 1;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bot ${botToken}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status !== 429 || attempt >= maxRetries) {
      return res;
    }

    const retrySeconds = parseDiscordRetryAfterSeconds(res.headers);
    if (retrySeconds > 2) {
      return res;
    }
    await sleep(Math.max(150, retrySeconds * 1000));
  }

  return fetchImpl(url, {
    method: 'GET',
    headers: {
      Authorization: `Bot ${botToken}`,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function buildMemberRolesList(
  rawRoleIds: readonly string[],
  guildId: string,
  importedById: ReadonlyMap<string, DiscordRoleDto>,
): {roles: DiscordMemberRoleDto[]; missingRoleIds: string[]} {
  const uniqueIds = new Set<string>();
  for (const rid of rawRoleIds) {
    if (isValidDiscordSnowflake(rid)) {
      uniqueIds.add(rid.trim());
    }
  }
  // Discord omits @everyone from member.roles; include it if imported for completeness
  if (isValidDiscordSnowflake(guildId) && importedById.has(guildId)) {
    uniqueIds.add(guildId);
  }

  const roles: DiscordMemberRoleDto[] = [];
  const missingRoleIds: string[] = [];

  for (const rid of uniqueIds) {
    const imported = importedById.get(rid);
    if (imported) {
      roles.push({
        discordRoleId: imported.discordRoleId,
        name: imported.name,
        colorHex: imported.colorHex,
        iconUrl: imported.iconUrl,
        unicodeEmoji: imported.unicodeEmoji,
        position: imported.position,
        hoist: imported.hoist,
        managed: imported.managed,
        isEveryone: imported.isEveryone,
        mappedIdentityRoleId: imported.mappedIdentityRoleId,
        mappedPanelRole: imported.mappedPanelRole,
        imported: true,
      });
    } else {
      missingRoleIds.push(rid);
      roles.push({
        discordRoleId: rid,
        name: 'Unimported Role',
        colorHex: null,
        iconUrl: null,
        unicodeEmoji: null,
        position: -1,
        hoist: false,
        managed: false,
        isEveryone: rid === guildId,
        mappedIdentityRoleId: null,
        mappedPanelRole: null,
        imported: false,
      });
    }
  }

  return {
    roles: sortDiscordMemberRolesHierarchy(roles),
    missingRoleIds,
  };
}

async function loadLinkedMapleAccountsByDiscordIds(
  db: MapleDatabase,
  discordUserIds: readonly string[],
): Promise<Map<string, DiscordMemberLinkedAccountDto>> {
  const out = new Map<string, DiscordMemberLinkedAccountDto>();
  const cleanIds = Array.from(new Set(discordUserIds.filter((id) => isValidDiscordSnowflake(id))));
  if (cleanIds.length === 0) return out;

  const placeholders = cleanIds.map((_, i) => `$${i + 1}`).join(', ');
  const rows = await db.queryAll<{
    discord_user_id: string;
    user_id: string;
    handle: string;
    role: string;
    minecraft_uuid: string | null;
    current_username: string | null;
    ownership_verified: number | boolean | null;
    primary_role_id: string | null;
    primary_role_name: string | null;
  }>(
    `SELECT ldi.discord_user_id,
            u.id AS user_id,
            u.handle,
            u.role,
            lmi.minecraft_uuid,
            lmi.current_username,
            lmi.ownership_verified,
            mpr.role_id AS primary_role_id,
            mir.name AS primary_role_name
     FROM linked_discord_identities ldi
     INNER JOIN maple_users u ON u.id = ldi.user_id
     LEFT JOIN linked_minecraft_identities lmi ON lmi.user_id = u.id
     LEFT JOIN minecraft_primary_roles mpr ON mpr.minecraft_uuid = lmi.minecraft_uuid
     LEFT JOIN maple_identity_roles mir ON mir.id = mpr.role_id
     WHERE ldi.discord_user_id IN (${placeholders})`,
    cleanIds,
  );

  const mcUuids = Array.from(
    new Set(
      rows
        .map((r) => (typeof r.minecraft_uuid === 'string' ? r.minecraft_uuid : null))
        .filter((u): u is string => Boolean(u)),
    ),
  );
  const secondaryByUuid = new Map<string, string[]>();
  if (mcUuids.length > 0) {
    const nowIso = new Date().toISOString();
    const mcPlaceholders = mcUuids.map((_, i) => `$${i + 1}`).join(', ');
    const secRows = await db
      .queryAll<{minecraft_uuid: string; role_id: string}>(
        `SELECT minecraft_uuid, role_id
         FROM minecraft_secondary_roles
         WHERE minecraft_uuid IN (${mcPlaceholders})
           AND status = 'active'
           AND (expires_at IS NULL OR expires_at > $${mcUuids.length + 1})`,
        [...mcUuids, nowIso],
      )
      .catch(() => []);
    for (const sr of secRows) {
      const list = secondaryByUuid.get(sr.minecraft_uuid) ?? [];
      list.push(sr.role_id);
      secondaryByUuid.set(sr.minecraft_uuid, list);
    }
  }

  for (const row of rows) {
    const mcUuid = row.minecraft_uuid ?? null;
    out.set(row.discord_user_id, {
      userId: row.user_id,
      handle: row.handle,
      panelRole: normalizePanelRole(row.role),
      minecraftUuid: mcUuid,
      minecraftUsername: row.current_username ?? null,
      ownershipVerified: toBool(row.ownership_verified),
      primaryIdentityRoleId: row.primary_role_id ?? (mcUuid ? 'player' : null),
      primaryIdentityRoleName: row.primary_role_name ?? (mcUuid ? 'Player' : null),
      secondaryIdentityRoleIds: mcUuid ? (secondaryByUuid.get(mcUuid) ?? []) : [],
    });
  }

  return out;
}

function mapDiscordApiMember(
  raw: DiscordApiMemberFull,
  guildId: string,
  importedById: ReadonlyMap<string, DiscordRoleDto>,
  linkedByDiscordId: ReadonlyMap<string, DiscordMemberLinkedAccountDto>,
): DiscordMemberInspectionDto | null {
  const userId = typeof raw.user?.id === 'string' ? raw.user.id.trim() : '';
  if (!isValidDiscordSnowflake(userId)) return null;

  const username =
    typeof raw.user?.username === 'string' && raw.user.username.trim()
      ? raw.user.username.trim().slice(0, 64)
      : userId;
  const globalName =
    typeof raw.user?.global_name === 'string' && raw.user.global_name.trim()
      ? raw.user.global_name.trim().slice(0, 64)
      : null;
  const nickname =
    typeof raw.nick === 'string' && raw.nick.trim() ? raw.nick.trim().slice(0, 64) : null;
  const displayName = nickname ?? globalName ?? username;
  const avatarHash =
    typeof raw.user?.avatar === 'string' && raw.user.avatar.trim()
      ? raw.user.avatar.trim()
      : null;
  const roleIds = Array.isArray(raw.roles)
    ? raw.roles.filter((r): r is string => isValidDiscordSnowflake(r)).map((r) => r.trim())
    : [];
  const {roles, missingRoleIds} = buildMemberRolesList(roleIds, guildId, importedById);

  return {
    discordUserId: userId,
    username,
    globalName,
    nickname,
    displayName,
    avatarHash,
    avatarUrl: buildDiscordAvatarUrl(userId, avatarHash, 128),
    isBot: raw.user?.bot === true,
    joinedAt: typeof raw.joined_at === 'string' ? raw.joined_at : null,
    roleIds,
    roles,
    missingRoleIds,
    liveInspection: true,
    linkedAccount: linkedByDiscordId.get(userId) ?? null,
  };
}

export interface DiscordMemberInspectionResult {
  ok: true;
  member: DiscordMemberInspectionDto;
}

export interface DiscordMemberSearchResponse {
  ok: true;
  query: string;
  mode: DiscordMemberSearchMode;
  roleIdFilter: string | null;
  source: 'discord_member_lookup' | 'discord_member_search' | 'linked_accounts';
  notice: string | null;
  members: DiscordMemberInspectionDto[];
}

export interface DiscordMemberApiError {
  ok: false;
  status: number;
  error: string;
  retryAfterSeconds?: number;
}

function mapDiscordMemberHttpError(
  status: number,
  headers: Headers,
  context: 'lookup' | 'search',
): DiscordMemberApiError {
  if (status === 401) {
    return {
      ok: false,
      status: 502,
      error: 'Discord rejected the bot token (401 Unauthorized). Check DISCORD_BOT_TOKEN.',
    };
  }
  if (status === 403) {
    return {
      ok: false,
      status: 403,
      error:
        context === 'search'
          ? 'Discord denied username search (403). Enable Server Members Intent for username search, or search by exact Discord User ID instead.'
          : 'Discord denied access to read this member (403 Forbidden). Verify bot permissions.',
    };
  }
  if (status === 404) {
    return {
      ok: false,
      status: 404,
      error: 'Discord member not found in this server.',
    };
  }
  if (status === 429) {
    const retryAfterSeconds = parseDiscordRetryAfterSeconds(headers);
    return {
      ok: false,
      status: 429,
      retryAfterSeconds,
      error: `Discord API rate limit reached. Retry in ${retryAfterSeconds}s.`,
    };
  }
  return {
    ok: false,
    status: 502,
    error: `Discord API returned HTTP ${status} while inspecting server members.`,
  };
}

/**
 * Read-only single member lookup by Discord User ID.
 * Uses GET /guilds/{guildId}/members/{userId}, which does NOT require Server Members Intent.
 */
export async function lookupDiscordMemberById(
  db: MapleDatabase,
  config: ServerConfig,
  discordUserId: string,
  options: {fetchImpl?: typeof fetch} = {},
): Promise<DiscordMemberInspectionResult | DiscordMemberApiError> {
  const cleanUserId = discordUserId.trim();
  if (!isValidDiscordSnowflake(cleanUserId)) {
    return {
      ok: false,
      status: 400,
      error: 'Enter a valid Discord User ID (15 to 22 digits).',
    };
  }
  if (!config.discord.botToken || !config.discord.guildId) {
    return {
      ok: false,
      status: 503,
      error:
        'DISCORD_BOT_TOKEN and DISCORD_GUILD_ID must be configured on the server to inspect Discord members.',
    };
  }

  const guildId = config.discord.guildId.trim();
  const fetchImpl = options.fetchImpl ?? fetch;

  let res: Response;
  try {
    res = await fetchDiscordGetWithRateLimit(
      `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(cleanUserId)}`,
      config.discord.botToken,
      fetchImpl,
      {timeoutMs: 8000, maxRetries: 1},
    );
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Could not reach the Discord API to inspect this member. Please try again.',
    };
  }

  if (!res.ok) {
    return mapDiscordMemberHttpError(res.status, res.headers, 'lookup');
  }

  const rawMember = (await res.json().catch(() => null)) as DiscordApiMemberFull | null;
  if (!rawMember || typeof rawMember !== 'object') {
    return {
      ok: false,
      status: 502,
      error: 'Discord API returned an unexpected member payload.',
    };
  }

  const [importedRoles, linkedAccounts] = await Promise.all([
    listImportedDiscordRoles(db, guildId),
    loadLinkedMapleAccountsByDiscordIds(db, [cleanUserId]),
  ]);
  const importedById = new Map(importedRoles.map((r) => [r.discordRoleId, r]));
  const member = mapDiscordApiMember(rawMember, guildId, importedById, linkedAccounts);
  if (!member) {
    return {
      ok: false,
      status: 502,
      error: 'Discord API response was missing member identity fields.',
    };
  }

  return {ok: true, member};
}

/**
 * Search Discord members by exact Discord User ID (no Server Members Intent needed)
 * or username (uses GET /guilds/{id}/members/search with graceful fallback to linked accounts on 403).
 * Empty query lists locally linked Maple Discord accounts without triggering bulk member scraping.
 */
export async function searchDiscordMembers(
  db: MapleDatabase,
  config: ServerConfig,
  options: {
    query?: string;
    roleId?: string | null;
    limit?: number;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<DiscordMemberSearchResponse | DiscordMemberApiError> {
  const {query, mode} = parseDiscordMemberSearchQuery(options.query);
  const rawRoleId = typeof options.roleId === 'string' ? options.roleId.trim() : '';
  const roleIdFilter = rawRoleId && isValidDiscordSnowflake(rawRoleId) ? rawRoleId : null;
  if (rawRoleId && !roleIdFilter) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Discord role ID filter.',
    };
  }
  const limit = Math.max(1, Math.min(50, Math.trunc(Number(options.limit) || 20)));
  const guildId = (config.discord.guildId ?? '').trim();

  if (mode === 'linked') {
    const linkedRows = await db.queryAll<{
      discord_user_id: string;
      username: string;
      global_name: string | null;
      avatar_url: string | null;
      linked_at: string;
    }>(
      `SELECT discord_user_id, username, global_name, avatar_url, linked_at
       FROM linked_discord_identities
       ORDER BY updated_at DESC
       LIMIT $1`,
      [limit],
    );
    const linkedAccounts = await loadLinkedMapleAccountsByDiscordIds(
      db,
      linkedRows.map((r) => r.discord_user_id),
    );
    const members: DiscordMemberInspectionDto[] = linkedRows.map((row) => ({
      discordUserId: row.discord_user_id,
      username: row.username,
      globalName: row.global_name ?? null,
      nickname: null,
      displayName: row.global_name || row.username,
      avatarHash: null,
      avatarUrl: row.avatar_url || buildDiscordAvatarUrl(row.discord_user_id, null, 128),
      isBot: false,
      joinedAt: null,
      roleIds: [],
      roles: [],
      missingRoleIds: [],
      liveInspection: false,
      linkedAccount: linkedAccounts.get(row.discord_user_id) ?? null,
    }));

    return {
      ok: true,
      query,
      mode,
      roleIdFilter,
      source: 'linked_accounts',
      notice: roleIdFilter
        ? 'Enter a Discord username or exact User ID to inspect live Discord roles and filter by this role.'
        : 'Showing linked Maple accounts. Search by Discord User ID or username to inspect a member’s live Discord roles.',
      members: roleIdFilter ? [] : members,
    };
  }

  if (mode === 'id') {
    const lookup = await lookupDiscordMemberById(db, config, query, {
      fetchImpl: options.fetchImpl,
    });
    if (!lookup.ok) {
      return lookup;
    }
    const filtered = filterDiscordMembersByRole([lookup.member], roleIdFilter);
    return {
      ok: true,
      query,
      mode,
      roleIdFilter,
      source: 'discord_member_lookup',
      notice:
        roleIdFilter && filtered.length === 0
          ? 'This member does not hold the selected Discord role.'
          : null,
      members: filtered,
    };
  }

  if (!config.discord.botToken || !guildId) {
    return {
      ok: false,
      status: 503,
      error:
        'DISCORD_BOT_TOKEN and DISCORD_GUILD_ID must be configured on the server to search Discord members.',
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const qs = new URLSearchParams({query, limit: String(limit)});
  let res: Response;
  try {
    res = await fetchDiscordGetWithRateLimit(
      `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/search?${qs.toString()}`,
      config.discord.botToken,
      fetchImpl,
      {timeoutMs: 8000, maxRetries: 1},
    );
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Could not reach the Discord API to search server members. Please try again.',
    };
  }

  if (!res.ok) {
    // Gracefully fall back to locally linked Maple accounts if username search returns 403 (missing intent)
    if (res.status === 403) {
      const pattern = `%${query.toLowerCase()}%`;
      const linkedRows = await db.queryAll<{
        discord_user_id: string;
        username: string;
        global_name: string | null;
        avatar_url: string | null;
      }>(
        `SELECT discord_user_id, username, global_name, avatar_url
         FROM linked_discord_identities
         WHERE LOWER(username) LIKE $1 OR LOWER(COALESCE(global_name, '')) LIKE $1
         ORDER BY updated_at DESC
         LIMIT $2`,
        [pattern, limit],
      );
      const linkedAccounts = await loadLinkedMapleAccountsByDiscordIds(
        db,
        linkedRows.map((r) => r.discord_user_id),
      );
      const fallbackMembers: DiscordMemberInspectionDto[] = linkedRows.map((row) => ({
        discordUserId: row.discord_user_id,
        username: row.username,
        globalName: row.global_name ?? null,
        nickname: null,
        displayName: row.global_name || row.username,
        avatarHash: null,
        avatarUrl: row.avatar_url || buildDiscordAvatarUrl(row.discord_user_id, null, 128),
        isBot: false,
        joinedAt: null,
        roleIds: [],
        roles: [],
        missingRoleIds: [],
        liveInspection: false,
        linkedAccount: linkedAccounts.get(row.discord_user_id) ?? null,
      }));
      return {
        ok: true,
        query,
        mode,
        roleIdFilter,
        source: 'linked_accounts',
        notice:
          'Discord denied username search without Server Members Intent. Search by exact Discord User ID to inspect live roles for any member.',
        members: roleIdFilter ? [] : fallbackMembers,
      };
    }
    return mapDiscordMemberHttpError(res.status, res.headers, 'search');
  }

  const rawMembers = (await res.json().catch(() => null)) as unknown;
  if (!Array.isArray(rawMembers)) {
    return {
      ok: false,
      status: 502,
      error: 'Discord API returned an unexpected member search payload.',
    };
  }

  const discordIds = rawMembers
    .map((m) => (m as DiscordApiMemberFull)?.user?.id)
    .filter((id): id is string => isValidDiscordSnowflake(id));
  const [importedRoles, linkedAccounts] = await Promise.all([
    listImportedDiscordRoles(db, guildId),
    loadLinkedMapleAccountsByDiscordIds(db, discordIds),
  ]);
  const importedById = new Map(importedRoles.map((r) => [r.discordRoleId, r]));

  const members: DiscordMemberInspectionDto[] = [];
  for (const item of rawMembers) {
    const mapped = mapDiscordApiMember(
      item as DiscordApiMemberFull,
      guildId,
      importedById,
      linkedAccounts,
    );
    if (mapped) members.push(mapped);
  }

  const filtered = filterDiscordMembersByRole(members, roleIdFilter);
  return {
    ok: true,
    query,
    mode,
    roleIdFilter,
    source: 'discord_member_search',
    notice:
      roleIdFilter && members.length > 0 && filtered.length === 0
        ? 'Matching Discord members were found, but none hold the selected role.'
        : null,
    members: filtered,
  };
}

export interface DiscordMemberRoleChangeResult {
  ok: true;
  linkedAccount: DiscordMemberLinkedAccountDto;
  previousPanelRole: DiscordMaplePanelRole;
  newPanelRole: DiscordMaplePanelRole;
  identityRoleUpdated: boolean;
  auditLogId: string;
}

export async function assignMapleRoleForDiscordMember(
  db: MapleDatabase,
  config: ServerConfig,
  actor: DiscordRoleAuditActor,
  params: {
    discordUserId: string;
    input: DiscordMemberRoleAssignmentInput;
  },
): Promise<DiscordMemberRoleChangeResult | DiscordMemberApiError> {
  if (actor.panelRole !== 'admin') {
    return {
      ok: false,
      status: 403,
      error: 'Only authorized Maple administrators can assign Maple roles.',
    };
  }

  const discordUserId = params.discordUserId.trim();
  if (!isValidDiscordSnowflake(discordUserId)) {
    return {ok: false, status: 400, error: 'Invalid Discord User ID.'};
  }

  const linkedRow = await db.queryOne<{
    user_id: string;
    handle: string;
    role: string;
    primary_email_lower: string | null;
    minecraft_uuid: string | null;
    ownership_verified: number | boolean | null;
  }>(
    `SELECT u.id AS user_id,
            u.handle,
            u.role,
            u.primary_email_lower,
            lmi.minecraft_uuid,
            lmi.ownership_verified
     FROM linked_discord_identities ldi
     INNER JOIN maple_users u ON u.id = ldi.user_id
     LEFT JOIN linked_minecraft_identities lmi ON lmi.user_id = u.id
     WHERE ldi.discord_user_id = $1
     LIMIT 1`,
    [discordUserId],
  );

  if (!linkedRow) {
    return {
      ok: false,
      status: 404,
      error:
        'This Discord member has not linked a Maple website account yet. Ask them to sign in and link Discord first.',
    };
  }

  const previousPanelRole = normalizePanelRole(linkedRow.role);
  const nextPanelRole = params.input.panelRole;

  if (linkedRow.user_id === actor.userId && nextPanelRole !== previousPanelRole) {
    return {
      ok: false,
      status: 400,
      error: 'You cannot change your own Maple website role from this panel.',
    };
  }

  const rootEmails = config.staff.emails.map((e) => e.trim().toLowerCase());
  if (
    previousPanelRole === 'admin' &&
    nextPanelRole !== 'admin' &&
    linkedRow.primary_email_lower &&
    rootEmails.includes(linkedRow.primary_email_lower.trim().toLowerCase())
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Root server administrator accounts cannot be demoted here.',
    };
  }

  if (previousPanelRole === 'admin' && nextPanelRole !== 'admin') {
    const otherAdmins = await db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM maple_users WHERE role = 'admin' AND id <> $1`,
      [linkedRow.user_id],
    );
    if (Number(otherAdmins?.cnt ?? 0) === 0) {
      return {
        ok: false,
        status: 400,
        error: 'Cannot remove the last remaining administrator account.',
      };
    }
  }

  if (params.input.primaryIdentityRoleId) {
    if (!linkedRow.minecraft_uuid || !toBool(linkedRow.ownership_verified)) {
      return {
        ok: false,
        status: 400,
        error:
          'Assigning a Maple Identity Role requires a verified linked Minecraft account. Leave Maple Identity Role set to "Keep unchanged" to update only the website role.',
      };
    }
  }

  let selectedDiscordRoleName: string | null = null;
  if (params.input.selectedDiscordRoleId) {
    const imported = await getImportedDiscordRoleById(db, params.input.selectedDiscordRoleId);
    selectedDiscordRoleName = imported?.name ?? params.input.selectedDiscordRoleId;
  }

  const nowIso = new Date().toISOString();
  const reasonParts = [
    `Maple panel role: ${previousPanelRole} -> ${nextPanelRole}`,
    `discord_user=${discordUserId}`,
  ];
  if (selectedDiscordRoleName) {
    reasonParts.push(`discord_role=${selectedDiscordRoleName}`);
  }
  if (params.input.reason) {
    reasonParts.push(params.input.reason);
  }
  const auditReason = reasonParts.join(' | ');
  const isRemoval = previousPanelRole !== 'player' && nextPanelRole === 'player';

  const auditLogId = await db.transaction(async (tx) => {
    await tx.execute(`UPDATE maple_users SET role = $1, updated_at = $2 WHERE id = $3`, [
      nextPanelRole,
      nowIso,
      linkedRow.user_id,
    ]);
    return writeDiscordAdminAuditLog(tx, {
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      targetUserId: linkedRow.user_id,
      targetHandle: linkedRow.handle,
      actionType: isRemoval ? 'discord_remove_maple_role' : 'discord_assign_maple_role',
      reason: auditReason,
      nowIso,
    });
  });

  let identityRoleUpdated = false;
  if (params.input.primaryIdentityRoleId && linkedRow.minecraft_uuid) {
    const idResult = await assignPrimaryRole(
      db,
      {
        userId: actor.userId,
        handle: actor.handle,
        panelRole: actor.panelRole,
        isRootEmail: actor.isRootEmail,
      },
      {
        minecraftUuid: linkedRow.minecraft_uuid,
        roleId: params.input.primaryIdentityRoleId,
        reason: params.input.reason ?? `Assigned via Discord Member Inspection (${discordUserId})`,
      },
    );
    if (!idResult.ok) {
      return {ok: false, status: idResult.status, error: idResult.error};
    }
    identityRoleUpdated = true;
  }

  const linkedMap = await loadLinkedMapleAccountsByDiscordIds(db, [discordUserId]);
  const updatedAccount = linkedMap.get(discordUserId);
  if (!updatedAccount) {
    return {ok: false, status: 404, error: 'Linked Maple account could not be reloaded.'};
  }

  return {
    ok: true,
    linkedAccount: updatedAccount,
    previousPanelRole,
    newPanelRole: nextPanelRole,
    identityRoleUpdated,
    auditLogId,
  };
}

export async function removeMaplePanelRoleForDiscordMember(
  db: MapleDatabase,
  config: ServerConfig,
  actor: DiscordRoleAuditActor,
  params: {discordUserId: string; reason?: string | null},
): Promise<DiscordMemberRoleChangeResult | DiscordMemberApiError> {
  return assignMapleRoleForDiscordMember(db, config, actor, {
    discordUserId: params.discordUserId,
    input: {
      panelRole: 'player',
      primaryIdentityRoleId: null,
      selectedDiscordRoleId: null,
      reason: params.reason ?? 'Removed Maple staff panel role via Discord Member Inspection',
    },
  });
}

export interface DiscordRolePushSummary {
  attempted: boolean;
  synced: boolean;
  discordUserId: string | null;
  addedRoleIds: string[];
  removedRoleIds: string[];
  note: string | null;
}

const IDENTITY_ROLE_PRIORITY_RANK: Record<string, number> = {
  owner: 100,
  manager: 90,
  admin: 80,
  development: 60,
  head: 60,
  production: 50,
  moderation: 40,
  creator: 20,
  partner: 20,
  booster: 15,
  player: 10,
};

function panelRoleRank(role: string | null | undefined): number {
  if (role === 'admin') return 3;
  if (role === 'staff') return 2;
  if (role === 'moderator') return 1;
  return 0;
}

async function modifyDiscordMemberRole(
  config: ServerConfig,
  discordUserId: string,
  discordRoleId: string,
  action: 'add' | 'remove',
  fetchImpl: typeof fetch,
): Promise<{ok: boolean; status: number; error?: string}> {
  const token = config.discord.botToken;
  const guildId = (config.discord.guildId ?? '').trim();
  if (!token || !guildId) {
    return {ok: false, status: 503, error: 'Discord bot token or guild ID is not configured.'};
  }
  if (!isValidDiscordSnowflake(discordUserId) || !isValidDiscordSnowflake(discordRoleId)) {
    return {ok: false, status: 400, error: 'Invalid Discord snowflake ID.'};
  }
  const url = `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(discordUserId)}/roles/${encodeURIComponent(discordRoleId)}`;
  try {
    const res = await fetchImpl(url, {
      method: action === 'add' ? 'PUT' : 'DELETE',
      headers: {
        Authorization: `Bot ${token}`,
        'X-Audit-Log-Reason': encodeURIComponent('Maple Website two-way role sync'),
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok || res.status === 204) {
      return {ok: true, status: res.status};
    }
    if (res.status === 403) {
      return {
        ok: false,
        status: 403,
        error: 'Bot lacks Manage Roles permission or its role is below the target Discord role.',
      };
    }
    if (res.status === 404) {
      return {ok: false, status: 404, error: 'Member or role not found in the Discord server.'};
    }
    return {ok: false, status: res.status, error: `Discord API returned HTTP ${res.status}.`};
  } catch {
    return {ok: false, status: 502, error: 'Could not reach Discord API to update member role.'};
  }
}

/**
 * Web -> Discord sync: pushes mapped Discord roles when staff updates a player's Maple role.
 */
export async function syncMapleRoleChangeToDiscord(
  db: MapleDatabase,
  config: ServerConfig,
  params: {
    minecraftUuid: string;
    roleId: string;
    action: 'assign_primary' | 'assign_secondary' | 'revoke_secondary';
    previousRoleId?: string | null;
    fetchImpl?: typeof fetch;
  },
): Promise<DiscordRolePushSummary> {
  if (!config.discord.botToken || !config.discord.guildId) {
    return {
      attempted: false,
      synced: false,
      discordUserId: null,
      addedRoleIds: [],
      removedRoleIds: [],
      note: 'DISCORD_BOT_TOKEN not configured on server; web role saved locally.',
    };
  }

  const linkRow = await db.queryOne<{discord_user_id: string}>(
    `SELECT ldi.discord_user_id
     FROM linked_minecraft_identities lmi
     INNER JOIN linked_discord_identities ldi ON ldi.user_id = lmi.user_id
     WHERE lmi.minecraft_uuid = $1
     LIMIT 1`,
    [params.minecraftUuid.trim().toLowerCase()],
  );
  if (!linkRow?.discord_user_id) {
    return {
      attempted: false,
      synced: false,
      discordUserId: null,
      addedRoleIds: [],
      removedRoleIds: [],
      note: 'Player has no linked Discord account.',
    };
  }

  const guildId = config.discord.guildId.trim();
  const importedRoles = await listImportedDiscordRoles(db, guildId);
  const fetchImpl = params.fetchImpl ?? fetch;

  const targetAddRoleIds: string[] = [];
  const targetRemoveRoleIds: string[] = [];

  if (params.action === 'assign_primary') {
    for (const r of importedRoles) {
      if (r.missingOnLastSync || r.isEveryone || r.managed) continue;
      if (r.mappedIdentityRoleId === params.roleId) {
        targetAddRoleIds.push(r.discordRoleId);
      } else if (
        params.previousRoleId &&
        params.previousRoleId !== params.roleId &&
        r.mappedIdentityRoleId === params.previousRoleId
      ) {
        targetRemoveRoleIds.push(r.discordRoleId);
      }
    }
  } else if (params.action === 'assign_secondary') {
    for (const r of importedRoles) {
      if (r.missingOnLastSync || r.isEveryone || r.managed) continue;
      if (r.mappedIdentityRoleId === params.roleId) {
        targetAddRoleIds.push(r.discordRoleId);
      }
    }
  } else if (params.action === 'revoke_secondary') {
    for (const r of importedRoles) {
      if (r.missingOnLastSync || r.isEveryone || r.managed) continue;
      if (r.mappedIdentityRoleId === params.roleId) {
        targetRemoveRoleIds.push(r.discordRoleId);
      }
    }
  }

  if (targetAddRoleIds.length === 0 && targetRemoveRoleIds.length === 0) {
    return {
      attempted: false,
      synced: false,
      discordUserId: linkRow.discord_user_id,
      addedRoleIds: [],
      removedRoleIds: [],
      note: 'No Discord role is mapped to this Maple role yet.',
    };
  }

  const addedRoleIds: string[] = [];
  const removedRoleIds: string[] = [];
  const errors: string[] = [];

  for (const rid of targetAddRoleIds) {
    const res = await modifyDiscordMemberRole(config, linkRow.discord_user_id, rid, 'add', fetchImpl);
    if (res.ok) addedRoleIds.push(rid);
    else if (res.error) errors.push(res.error);
  }
  for (const rid of targetRemoveRoleIds) {
    const res = await modifyDiscordMemberRole(config, linkRow.discord_user_id, rid, 'remove', fetchImpl);
    if (res.ok) removedRoleIds.push(rid);
    else if (res.error) errors.push(res.error);
  }

  return {
    attempted: true,
    synced: errors.length === 0,
    discordUserId: linkRow.discord_user_id,
    addedRoleIds,
    removedRoleIds,
    note: errors.length > 0 ? errors[0] : 'Synced with Discord.',
  };
}

/**
 * Discord -> Web sync: fetches a linked member's live Discord roles and applies mapped
 * Maple identity roles (and panel role when auto-sync is enabled) to their web account.
 */
export async function syncDiscordMemberRolesToMaple(
  db: MapleDatabase,
  config: ServerConfig,
  discordUserId: string,
  options: {fetchImpl?: typeof fetch; actor?: DiscordRoleAuditActor} = {},
): Promise<
  | {
      ok: true;
      member: DiscordMemberInspectionDto;
      changes: string[];
      panelRoleUpdated: boolean;
      identityRoleUpdated: boolean;
    }
  | DiscordMemberApiError
> {
  const lookup = await lookupDiscordMemberById(db, config, discordUserId, {
    fetchImpl: options.fetchImpl,
  });
  if (!lookup.ok) {
    return lookup;
  }

  const member = lookup.member;
  const linked = member.linkedAccount;
  if (!linked) {
    return {
      ok: false,
      status: 404,
      error: 'This Discord member is not linked to a Maple website account.',
    };
  }

  const guildId = (config.discord.guildId ?? '').trim();
  const importedRoles = await listImportedDiscordRoles(db, guildId);
  const memberRoleSet = new Set(member.roleIds);

  const matchedIdentityRoles = new Set<string>();
  let highestPanelRole: DiscordMaplePanelRole | null = null;
  let hasAutoSyncPanelRoleMapping = false;

  for (const r of importedRoles) {
    if (r.missingOnLastSync) continue;
    if (r.mappedPanelRole && r.autoSyncEnabled) {
      hasAutoSyncPanelRoleMapping = true;
    }
    if (!memberRoleSet.has(r.discordRoleId)) continue;
    if (r.mappedIdentityRoleId) {
      matchedIdentityRoles.add(r.mappedIdentityRoleId);
    }
    if (r.mappedPanelRole && r.autoSyncEnabled) {
      if (!highestPanelRole || panelRoleRank(r.mappedPanelRole) > panelRoleRank(highestPanelRole)) {
        highestPanelRole = r.mappedPanelRole;
      }
    }
  }

  const changes: string[] = [];
  let panelRoleUpdated = false;
  let identityRoleUpdated = false;
  const nowIso = new Date().toISOString();

  // Sync panel role when auto-sync mappings exist (protect root emails & self-demotion)
  if (hasAutoSyncPanelRoleMapping) {
    const userRow = await db.queryOne<{id: string; role: string; primary_email_lower: string | null}>(
      `SELECT id, role, primary_email_lower FROM maple_users WHERE id = $1 LIMIT 1`,
      [linked.userId],
    );
    const rootEmails = config.staff.emails.map((e) => e.trim().toLowerCase());
    const isProtectedRoot = Boolean(
      userRow?.primary_email_lower && rootEmails.includes(userRow.primary_email_lower.trim().toLowerCase()),
    );
    const desiredPanelRole: DiscordMaplePanelRole = highestPanelRole ?? 'player';
    if (
      userRow &&
      !isProtectedRoot &&
      userRow.role !== desiredPanelRole &&
      (!options.actor || options.actor.userId !== userRow.id || panelRoleRank(desiredPanelRole) >= panelRoleRank(userRow.role))
    ) {
      await db.execute(`UPDATE maple_users SET role = $1, updated_at = $2 WHERE id = $3`, [
        desiredPanelRole,
        nowIso,
        userRow.id,
      ]);
      panelRoleUpdated = true;
      changes.push(`Panel role: ${userRow.role} -> ${desiredPanelRole}`);
    }
  }

  // Sync identity roles when a verified Minecraft account is linked
  if (linked.minecraftUuid && linked.ownershipVerified && matchedIdentityRoles.size > 0) {
    const sorted = Array.from(matchedIdentityRoles).sort(
      (a, b) => (IDENTITY_ROLE_PRIORITY_RANK[b] ?? 10) - (IDENTITY_ROLE_PRIORITY_RANK[a] ?? 10),
    );
    const topIdentityRole = sorted[0];
    const currentAssign = await db.queryOne<{primary_role_id: string}>(
      `SELECT primary_role_id FROM player_role_assignments WHERE minecraft_uuid = $1 LIMIT 1`,
      [linked.minecraftUuid],
    );
    if (!currentAssign || currentAssign.primary_role_id !== topIdentityRole) {
      await db.execute(
        `INSERT INTO player_role_assignments (
           minecraft_uuid, user_id, primary_role_id, assigned_by_user_id, assigned_by_handle, reason, assigned_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (minecraft_uuid) DO UPDATE SET
           primary_role_id = EXCLUDED.primary_role_id,
           reason = EXCLUDED.reason,
           updated_at = EXCLUDED.updated_at`,
        [
          linked.minecraftUuid,
          linked.userId,
          topIdentityRole,
          options.actor?.userId ?? 'discord_sync',
          options.actor?.handle ?? 'Discord Sync',
          `Synced from Discord member ${discordUserId}`,
          nowIso,
          nowIso,
        ],
      );
      identityRoleUpdated = true;
      changes.push(`Primary identity role: ${currentAssign?.primary_role_id ?? 'player'} -> ${topIdentityRole}`);
    }

    for (const secRoleId of sorted.slice(1)) {
      const existingSec = await db.queryOne<{id: string}>(
        `SELECT id FROM player_secondary_roles WHERE minecraft_uuid = $1 AND role_id = $2 AND is_active = 1 LIMIT 1`,
        [linked.minecraftUuid, secRoleId],
      );
      if (!existingSec) {
        await db.execute(
          `INSERT INTO player_secondary_roles (
             id, minecraft_uuid, role_id, assigned_by_user_id, assigned_by_handle, reason, is_active, assigned_at, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, $9)`,
          [
            `psr_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
            linked.minecraftUuid,
            secRoleId,
            options.actor?.userId ?? 'discord_sync',
            options.actor?.handle ?? 'Discord Sync',
            `Synced from Discord member ${discordUserId}`,
            nowIso,
            nowIso,
            nowIso,
          ],
        );
        identityRoleUpdated = true;
        changes.push(`Added secondary role: ${secRoleId}`);
      }
    }
  }

  const refreshedAccounts = await loadLinkedMapleAccountsByDiscordIds(db, [discordUserId]);
  const updatedMember: DiscordMemberInspectionDto = {
    ...member,
    linkedAccount: refreshedAccounts.get(discordUserId) ?? member.linkedAccount,
  };

  return {
    ok: true,
    member: updatedMember,
    changes,
    panelRoleUpdated,
    identityRoleUpdated,
  };
}

export async function syncAllLinkedDiscordMembersToMaple(
  db: MapleDatabase,
  config: ServerConfig,
  options: {limit?: number; fetchImpl?: typeof fetch; actor?: DiscordRoleAuditActor} = {},
): Promise<
  | {
      ok: true;
      checkedCount: number;
      updatedCount: number;
      errorCount: number;
      summary: string[];
    }
  | DiscordMemberApiError
> {
  if (!config.discord.botToken || !config.discord.guildId) {
    return {
      ok: false,
      status: 503,
      error: 'DISCORD_BOT_TOKEN and DISCORD_GUILD_ID must be configured on the server to sync linked members.',
    };
  }
  const limit = Math.max(1, Math.min(50, Math.trunc(options.limit ?? 30)));
  const linkedRows = await db.queryAll<{discord_user_id: string}>(
    `SELECT discord_user_id FROM linked_discord_identities ORDER BY updated_at DESC LIMIT $1`,
    [limit],
  );
  let updatedCount = 0;
  let errorCount = 0;
  const summary: string[] = [];

  for (const row of linkedRows) {
    const res = await syncDiscordMemberRolesToMaple(db, config, row.discord_user_id, {
      fetchImpl: options.fetchImpl,
      actor: options.actor,
    });
    if (!res.ok) {
      errorCount += 1;
    } else if (res.changes.length > 0) {
      updatedCount += 1;
      summary.push(`${res.member.displayName}: ${res.changes.join(', ')}`);
    }
  }

  return {
    ok: true,
    checkedCount: linkedRows.length,
    updatedCount,
    errorCount,
    summary,
  };
}
