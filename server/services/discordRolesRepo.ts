import {
  buildDiscordRoleIconUrl,
  discordIntColorToHex,
  isValidDiscordSnowflake,
  normalizeUnicodeEmoji,
  sortDiscordRolesHierarchy,
  type DiscordPanelPermissionRole,
  type DiscordRoleDto,
  type DiscordRoleMappingInput,
} from '../../shared/discordRoles.ts';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';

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

export async function updateImportedDiscordRoleMapping(
  db: MapleDatabase,
  discordRoleId: string,
  input: DiscordRoleMappingInput,
): Promise<DiscordRoleDto | null> {
  const existing = await getImportedDiscordRoleById(db, discordRoleId);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  await db.execute(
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
  return getImportedDiscordRoleById(db, discordRoleId);
}

export async function deleteImportedDiscordRole(
  db: MapleDatabase,
  discordRoleId: string,
): Promise<boolean> {
  const existing = await getImportedDiscordRoleById(db, discordRoleId);
  if (!existing) return false;
  await db.execute(`DELETE FROM discord_imported_roles WHERE discord_role_id = $1`, [discordRoleId]);
  return true;
}
