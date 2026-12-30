import type {ServerConfig} from '../config/env.ts';
import {isValidDiscordSnowflake} from '../../shared/moderation.ts';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_RETRY_AFTER_MS = 5000;

export interface DiscordApiResult<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  retried?: boolean;
  dryRun?: boolean;
}

const DISCORD_PERM_ADMINISTRATOR = 1n << 3n;
const DISCORD_PERM_MANAGE_ROLES = 1n << 28n;

async function parseRetryAfterMs(res: Response): Promise<number> {
  const header = res.headers.get('Retry-After');
  if (header) {
    const num = Number.parseFloat(header);
    if (Number.isFinite(num) && num > 0) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.round(num * 1000));
    }
  }
  try {
    const clone = res.clone();
    const json = (await clone.json()) as {retry_after?: number};
    if (typeof json.retry_after === 'number' && json.retry_after > 0) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.round(json.retry_after * 1000));
    }
  } catch {
    // ignore parse failure
  }
  return 1000;
}

function sanitizeReason(reason: string | undefined): string {
  if (!reason) return 'Maple Bot Moderation';
  return encodeURIComponent(reason.slice(0, 480));
}

export async function callDiscordBotApi<T = unknown>(params: {
  config: ServerConfig;
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auditReason?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  skipDelay?: boolean;
}): Promise<DiscordApiResult<T>> {
  if (params.config.discord.moderationDryRun && params.method !== 'GET') {
    console.info(`[Maple Moderation DRY-RUN] skipped ${params.method} ${params.path}`);
    return {
      ok: true,
      status: 0,
      dryRun: true,
    };
  }

  const botToken = params.config.discord.botToken?.trim();
  if (!botToken) {
    return {
      ok: false,
      status: 0,
      error: 'DISCORD_BOT_TOKEN is not configured on this server.',
    };
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${DISCORD_API_BASE}${params.path}`;
  const headers: Record<string, string> = {
    Authorization: `Bot ${botToken}`,
  };
  if (params.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (params.auditReason) {
    headers['X-Audit-Log-Reason'] = sanitizeReason(params.auditReason);
  }

  let retried = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchImpl(url, {
        method: params.method,
        headers,
        body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (res.status === 429 && attempt === 0) {
        retried = true;
        const waitMs = await parseRetryAfterMs(res);
        if (!params.skipDelay) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, MAX_RETRY_AFTER_MS)));
        }
        continue;
      }

      if (res.status === 204) {
        return {ok: true, status: 204, retried};
      }

      const text = await res.text().catch(() => '');
      let parsed: unknown = undefined;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = text;
        }
      }

      if (!res.ok) {
        const msg =
          parsed && typeof parsed === 'object' && 'message' in parsed
            ? String((parsed as {message: unknown}).message)
            : `Discord HTTP ${res.status}`;
        return {
          ok: false,
          status: res.status,
          error: msg,
          data: parsed as T,
          retried,
        };
      }

      return {ok: true, status: res.status, data: parsed as T, retried};
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error calling Discord API.';
      return {ok: false, status: 0, error: msg, retried};
    }
  }

  return {ok: false, status: 429, error: 'Discord rate limit exceeded after retry.', retried: true};
}

export async function deleteDiscordMessage(params: {
  config: ServerConfig;
  channelId: string;
  messageId: string;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult> {
  if (!isValidDiscordSnowflake(params.channelId) || !isValidDiscordSnowflake(params.messageId)) {
    return {ok: false, status: 400, error: 'Invalid channel or message ID.'};
  }
  return callDiscordBotApi({
    config: params.config,
    path: `/channels/${params.channelId}/messages/${params.messageId}`,
    method: 'DELETE',
    auditReason: params.reason,
    fetchImpl: params.fetchImpl,
  });
}

export async function sendDiscordDm(params: {
  config: ServerConfig;
  userId: string;
  content?: string;
  embeds?: Record<string, unknown>[];
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult> {
  if (!isValidDiscordSnowflake(params.userId)) {
    return {ok: false, status: 400, error: 'Invalid Discord user ID.'};
  }
  const ch = await callDiscordBotApi<{id?: string}>({
    config: params.config,
    path: `/users/@me/channels`,
    method: 'POST',
    body: {recipient_id: params.userId},
    fetchImpl: params.fetchImpl,
  });
  if (!ch.ok || !ch.data?.id) {
    return {ok: false, status: ch.status, error: ch.error || 'Could not open DM channel.'};
  }
  return callDiscordBotApi({
    config: params.config,
    path: `/channels/${ch.data.id}/messages`,
    method: 'POST',
    body: {
      ...(params.content ? {content: params.content.slice(0, 2000)} : {}),
      ...(params.embeds ? {embeds: params.embeds} : {}),
    },
    fetchImpl: params.fetchImpl,
  });
}

export async function timeoutDiscordMember(params: {
  config: ServerConfig;
  guildId: string;
  userId: string;
  durationMinutes: number;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult> {
  const safeMinutes = Math.max(1, Math.min(40320, Math.round(params.durationMinutes)));
  const untilIso = new Date(Date.now() + safeMinutes * 60000).toISOString();
  return callDiscordBotApi({
    config: params.config,
    path: `/guilds/${params.guildId}/members/${params.userId}`,
    method: 'PATCH',
    body: {communication_disabled_until: untilIso},
    auditReason: params.reason,
    fetchImpl: params.fetchImpl,
  });
}

export async function removeTimeoutDiscordMember(params: {
  config: ServerConfig;
  guildId: string;
  userId: string;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult> {
  return callDiscordBotApi({
    config: params.config,
    path: `/guilds/${params.guildId}/members/${params.userId}`,
    method: 'PATCH',
    body: {communication_disabled_until: null},
    auditReason: params.reason,
    fetchImpl: params.fetchImpl,
  });
}

export async function kickDiscordMember(params: {
  config: ServerConfig;
  guildId: string;
  userId: string;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult> {
  return callDiscordBotApi({
    config: params.config,
    path: `/guilds/${params.guildId}/members/${params.userId}`,
    method: 'DELETE',
    auditReason: params.reason,
    fetchImpl: params.fetchImpl,
  });
}

export async function banDiscordMember(params: {
  config: ServerConfig;
  guildId: string;
  userId: string;
  deleteMessageSeconds?: number;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult> {
  return callDiscordBotApi({
    config: params.config,
    path: `/guilds/${params.guildId}/bans/${params.userId}`,
    method: 'PUT',
    body: {
      delete_message_seconds: Math.max(0, Math.min(604800, params.deleteMessageSeconds ?? 0)),
    },
    auditReason: params.reason,
    fetchImpl: params.fetchImpl,
  });
}

export async function unbanDiscordMember(params: {
  config: ServerConfig;
  guildId: string;
  userId: string;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult> {
  return callDiscordBotApi({
    config: params.config,
    path: `/guilds/${params.guildId}/bans/${params.userId}`,
    method: 'DELETE',
    auditReason: params.reason,
    fetchImpl: params.fetchImpl,
  });
}

export async function assignDiscordMemberRole(params: {
  config: ServerConfig;
  guildId: string;
  userId: string;
  roleId: string;
  reason?: string;
  fetchImpl?: typeof fetch;
  skipDelay?: boolean;
}): Promise<DiscordApiResult> {
  if (!isValidDiscordSnowflake(params.roleId) || !isValidDiscordSnowflake(params.userId)) {
    return {ok: false, status: 400, error: 'Invalid Discord role or user ID.'};
  }
  return callDiscordBotApi({
    config: params.config,
    path: `/guilds/${params.guildId}/members/${params.userId}/roles/${params.roleId}`,
    method: 'PUT',
    auditReason: params.reason ?? 'Maple Bot Auto Role',
    fetchImpl: params.fetchImpl,
    skipDelay: params.skipDelay,
  });
}

export async function setChannelSlowmode(params: {
  config: ServerConfig;
  channelId: string;
  slowmodeSeconds: number;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult> {
  if (!isValidDiscordSnowflake(params.channelId)) {
    return {ok: false, status: 400, error: 'Invalid Discord channel ID.'};
  }
  return callDiscordBotApi({
    config: params.config,
    path: `/channels/${params.channelId}`,
    method: 'PATCH',
    body: {rate_limit_per_user: Math.max(0, Math.min(21600, Math.round(params.slowmodeSeconds)))},
    auditReason: params.reason,
    fetchImpl: params.fetchImpl,
  });
}

export async function postDiscordChannelMessage(params: {
  config: ServerConfig;
  channelId: string;
  content?: string;
  embeds?: Record<string, unknown>[];
  components?: Record<string, unknown>[];
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult<{id?: string; channel_id?: string}>> {
  if (!isValidDiscordSnowflake(params.channelId)) {
    return {ok: false, status: 400, error: 'Invalid Discord channel ID.'};
  }
  return callDiscordBotApi<{id?: string; channel_id?: string}>({
    config: params.config,
    path: `/channels/${params.channelId}/messages`,
    method: 'POST',
    body: {
      ...(params.content ? {content: params.content.slice(0, 2000)} : {}),
      ...(params.embeds ? {embeds: params.embeds} : {}),
      ...(params.components ? {components: params.components} : {}),
    },
    fetchImpl: params.fetchImpl,
  });
}

export async function postOrUpdateIncidentEmbed(params: {
  config: ServerConfig;
  channelId: string;
  messageId?: string | null;
  embed: Record<string, unknown>;
  components: Record<string, unknown>[];
  fetchImpl?: typeof fetch;
}): Promise<DiscordApiResult<{id?: string; channel_id?: string}>> {
  if (!isValidDiscordSnowflake(params.channelId)) {
    return {ok: false, status: 400, error: 'Mod log channel ID is not a valid Discord snowflake.'};
  }
  if (params.messageId && isValidDiscordSnowflake(params.messageId)) {
    return callDiscordBotApi<{id?: string; channel_id?: string}>({
      config: params.config,
      path: `/channels/${params.channelId}/messages/${params.messageId}`,
      method: 'PATCH',
      body: {embeds: [params.embed], components: params.components},
      fetchImpl: params.fetchImpl,
    });
  }
  return postDiscordChannelMessage({
    config: params.config,
    channelId: params.channelId,
    embeds: [params.embed],
    components: params.components,
    fetchImpl: params.fetchImpl,
  });
}

export interface AutoRoleValidationItem {
  roleId: string;
  exists: boolean;
  name: string | null;
  position: number | null;
  managed: boolean;
  botCanAssign: boolean;
  issue: string | null;
}

export interface AutoRoleValidationResult {
  ok: boolean;
  error?: string;
  botHasManageRoles: boolean;
  botHighestPosition: number;
  roles: AutoRoleValidationItem[];
}

export async function validateAutoRolesAgainstGuild(params: {
  config: ServerConfig;
  guildId: string;
  roleIds: string[];
  fetchImpl?: typeof fetch;
}): Promise<AutoRoleValidationResult> {
  const uniqueIds = Array.from(new Set(params.roleIds.filter(isValidDiscordSnowflake)));
  if (uniqueIds.length === 0) {
    return {ok: true, botHasManageRoles: true, botHighestPosition: 0, roles: []};
  }

  const [rolesRes, meRes] = await Promise.all([
    callDiscordBotApi<Array<{id: string; name: string; position: number; permissions: string; managed?: boolean}>>({
      config: params.config,
      path: `/guilds/${params.guildId}/roles`,
      method: 'GET',
      fetchImpl: params.fetchImpl,
    }),
    callDiscordBotApi<{id: string}>({
      config: params.config,
      path: `/users/@me`,
      method: 'GET',
      fetchImpl: params.fetchImpl,
    }),
  ]);

  if (!rolesRes.ok || !Array.isArray(rolesRes.data)) {
    return {
      ok: false,
      error: rolesRes.error || 'Could not fetch guild roles from Discord API.',
      botHasManageRoles: false,
      botHighestPosition: 0,
      roles: uniqueIds.map((roleId) => ({
        roleId,
        exists: false,
        name: null,
        position: null,
        managed: false,
        botCanAssign: false,
        issue: rolesRes.error || 'Unable to reach Discord API.',
      })),
    };
  }

  const guildRoles = new Map(rolesRes.data.map((r) => [r.id, r]));
  let botRoleIds: string[] = [];
  if (meRes.ok && meRes.data?.id) {
    const botMember = await callDiscordBotApi<{roles?: string[]}>({
      config: params.config,
      path: `/guilds/${params.guildId}/members/${meRes.data.id}`,
      method: 'GET',
      fetchImpl: params.fetchImpl,
    });
    if (botMember.ok && Array.isArray(botMember.data?.roles)) {
      botRoleIds = botMember.data.roles;
    }
  }

  let botHighestPosition = 0;
  let botHasManageRoles = false;
  for (const rid of botRoleIds) {
    const r = guildRoles.get(rid);
    if (!r) continue;
    if (r.position > botHighestPosition) botHighestPosition = r.position;
    try {
      const perms = BigInt(r.permissions || '0');
      if ((perms & DISCORD_PERM_ADMINISTRATOR) !== 0n || (perms & DISCORD_PERM_MANAGE_ROLES) !== 0n) {
        botHasManageRoles = true;
      }
    } catch {
      // ignore malformed bitfield
    }
  }

  const items: AutoRoleValidationItem[] = uniqueIds.map((roleId) => {
    const role = guildRoles.get(roleId);
    if (!role) {
      return {
        roleId,
        exists: false,
        name: null,
        position: null,
        managed: false,
        botCanAssign: false,
        issue: 'Role does not exist in this Discord server.',
      };
    }
    if (role.managed) {
      return {
        roleId,
        exists: true,
        name: role.name,
        position: role.position,
        managed: true,
        botCanAssign: false,
        issue: 'Role is managed by an integration/bot and cannot be manually assigned.',
      };
    }
    if (botRoleIds.length > 0 && !botHasManageRoles) {
      return {
        roleId,
        exists: true,
        name: role.name,
        position: role.position,
        managed: false,
        botCanAssign: false,
        issue: 'Bot lacks MANAGE_ROLES (or ADMINISTRATOR) permission.',
      };
    }
    if (botRoleIds.length > 0 && role.position >= botHighestPosition) {
      return {
        roleId,
        exists: true,
        name: role.name,
        position: role.position,
        managed: false,
        botCanAssign: false,
        issue: `Role position (${role.position}) is at or above bot's highest role (${botHighestPosition}).`,
      };
    }
    return {
      roleId,
      exists: true,
      name: role.name,
      position: role.position,
      managed: false,
      botCanAssign: true,
      issue: null,
    };
  });

  return {
    ok: items.every((i) => i.botCanAssign),
    botHasManageRoles,
    botHighestPosition,
    roles: items,
  };
}
