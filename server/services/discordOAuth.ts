import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';

export type DiscordGuildJoinStatus =
  | 'joined'
  | 'already_member'
  | 'authorization_required'
  | 'failed';

export type DiscordMembershipLookupResult = 'member' | 'not_member' | 'unknown';

export type DiscordRoleSyncOutcome = {
  attempted: boolean;
  discordLinkedAssigned: boolean;
  minecraftLinkedAssigned: boolean;
  maplePlusAssigned: boolean;
  errors: string[];
};

export interface DiscordUserProfile {
  discordUserId: string;
  username: string;
  globalName: string;
  avatarUrl: string | null;
  accessToken?: string;
  grantedScopes?: string[];
}

export interface DiscordGuildJoinOutcome {
  status: DiscordGuildJoinStatus;
  guildsJoinAuthorized: boolean;
  guildMemberVerified: boolean;
  notice: string;
  error: string | null;
}

interface DiscordTokenResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface DiscordApiMeResponse {
  id?: string;
  username?: string;
  global_name?: string | null;
  discriminator?: string;
  avatar?: string | null;
}

interface DiscordApiErrorResponse {
  code?: number;
  message?: string;
}

interface DiscordGuildRoleSummary {
  id?: string;
  name?: string;
}

const DISCORD_LINKED_ROLE_NAME = 'discord linked';
const MINECRAFT_LINKED_ROLE_NAME = 'minecraft linked';
const MAPLE_PLUS_ROLE_NAME = 'maple+';
const roleLookupCache = new Map<
  string,
  {
    discordLinkedRoleId: string | null;
    minecraftLinkedRoleId: string | null;
    maplePlusRoleId: string | null;
    expiresAt: number;
  }
>();

function toBoolFlag(val: unknown): boolean {
  return val === true || val === 1 || val === '1';
}

export function clearDiscordRoleCache(): void {
  roleLookupCache.clear();
}

export function buildDiscordAuthorizeUrl(
  config: ServerConfig,
  params: {state: string; codeChallenge: string; redirectUri: string},
): string {
  if (!config.discord.clientId) {
    throw new Error('Discord OAuth is not configured.');
  }

  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', config.discord.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', 'identify guilds.join');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'consent');
  return url.toString();
}

export async function exchangeDiscordCodeForIdentity(
  config: ServerConfig,
  params: {code: string; codeVerifier: string; redirectUri: string},
): Promise<DiscordUserProfile> {
  if (!config.discord.clientId || !config.discord.clientSecret) {
    throw new Error('Discord OAuth credentials are not configured on this server.');
  }

  const body = new URLSearchParams({
    client_id: config.discord.clientId,
    client_secret: config.discord.clientSecret,
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });

  const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as DiscordTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description || tokenData.error || 'Discord token exchange failed.',
    );
  }

  const grantedScopes = (tokenData.scope ?? '')
    .split(/\s+/)
    .map((scope) => scope.trim())
    .filter(Boolean);

  const meRes = await fetch('https://discord.com/api/users/@me', {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
    },
    signal: AbortSignal.timeout(10000),
  });

  const meData = (await meRes.json().catch(() => ({}))) as DiscordApiMeResponse;
  if (!meRes.ok || !meData.id || !meData.username) {
    throw new Error('Failed to fetch authenticated Discord user profile.');
  }

  let avatarUrl: string | null = null;
  if (meData.avatar) {
    const ext = meData.avatar.startsWith('a_') ? 'gif' : 'png';
    avatarUrl = `https://cdn.discordapp.com/avatars/${encodeURIComponent(meData.id)}/${encodeURIComponent(meData.avatar)}.${ext}?size=128`;
  } else {
    const idx = Number((BigInt(meData.id) >> 22n) % 6n);
    avatarUrl = `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
  }

  return {
    discordUserId: meData.id,
    username: meData.username,
    globalName: (meData.global_name && meData.global_name.trim()) || meData.username,
    avatarUrl,
    accessToken: tokenData.access_token,
    grantedScopes,
  };
}

export async function checkDiscordGuildMember(
  config: ServerConfig,
  discordUserId: string,
  fetchImpl: typeof fetch = fetch,
  options: {timeoutMs?: number} = {},
): Promise<DiscordMembershipLookupResult> {
  if (!config.discord.botToken || !config.discord.guildId || !discordUserId) {
    return 'unknown';
  }

  try {
    const endpoint = `https://discord.com/api/v10/guilds/${encodeURIComponent(
      config.discord.guildId,
    )}/members/${encodeURIComponent(discordUserId)}`;

    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bot ${config.discord.botToken}`,
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });

    if (res.status === 200) return 'member';
    if (res.status === 404) return 'not_member';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function joinMapleDiscordGuild(
  config: ServerConfig,
  params: {
    discordUserId: string;
    accessToken?: string;
    grantedScopes?: string[];
  },
  fetchImpl: typeof fetch = fetch,
): Promise<DiscordGuildJoinOutcome> {
  const hasExplicitScopes = Array.isArray(params.grantedScopes) && params.grantedScopes.length > 0;
  const hasGuildsJoinScope = hasExplicitScopes
    ? params.grantedScopes!.includes('guilds.join')
    : Boolean(params.accessToken);

  if (!hasGuildsJoinScope || !params.accessToken) {
    return {
      status: 'authorization_required',
      guildsJoinAuthorized: false,
      guildMemberVerified: false,
      notice:
        'Discord account linked. Explicit guilds.join authorization is required before adding you to the official Maple Discord server.',
      error: null,
    };
  }

  if (!config.discord.botToken || !config.discord.guildId) {
    return {
      status: 'failed',
      guildsJoinAuthorized: true,
      guildMemberVerified: false,
      notice:
        'Discord account linked, but automatic server joining is not configured on the server right now. You can retry after server setup is complete.',
      error: 'Missing DISCORD_BOT_TOKEN or DISCORD_GUILD_ID server configuration.',
    };
  }

  try {
    const endpoint = `https://discord.com/api/v10/guilds/${encodeURIComponent(
      config.discord.guildId,
    )}/members/${encodeURIComponent(params.discordUserId)}`;

    // Supply only access_token so Discord Membership Screening rules are strictly respected.
    const res = await fetchImpl(endpoint, {
      method: 'PUT',
      headers: {
        Authorization: `Bot ${config.discord.botToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        access_token: params.accessToken,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (res.status === 201) {
      return {
        status: 'joined',
        guildsJoinAuthorized: true,
        guildMemberVerified: true,
        notice: 'Discord account linked and added to the official Maple Discord server.',
        error: null,
      };
    }

    if (res.status === 204) {
      return {
        status: 'already_member',
        guildsJoinAuthorized: true,
        guildMemberVerified: true,
        notice: 'Discord account linked. You are already a member of the official Maple Discord server.',
        error: null,
      };
    }

    const errData = (await res.json().catch(() => ({}))) as DiscordApiErrorResponse;

    if (res.status === 401) {
      const invalidUserToken = errData.code === 50025;
      return {
        status: invalidUserToken ? 'authorization_required' : 'failed',
        guildsJoinAuthorized: !invalidUserToken,
        guildMemberVerified: false,
        notice: invalidUserToken
          ? 'Discord account linked, but your authorization token expired or was invalid. Please authorize again.'
          : 'Discord account linked, but the Maple server bot could not authenticate with Discord.',
        error: invalidUserToken
          ? 'Discord OAuth access token expired or invalid. Authorize again to join.'
          : 'Discord bot authentication failed (check DISCORD_BOT_TOKEN belongs to the same Discord app).',
      };
    }

    if (res.status === 403) {
      return {
        status: 'failed',
        guildsJoinAuthorized: true,
        guildMemberVerified: false,
        notice:
          'Discord account linked, but the Maple Discord server add could not be completed. Retry or check Discord server limits.',
        error:
          'Bot lacks CREATE_INSTANT_INVITE permission in the Maple Discord server or Discord rejected the guild add.',
      };
    }

    if (res.status === 404) {
      return {
        status: 'failed',
        guildsJoinAuthorized: true,
        guildMemberVerified: false,
        notice: 'Discord account linked, but the target Maple Discord server could not be reached.',
        error: 'Target Maple Discord server not found or the bot is not currently in the server.',
      };
    }

    const safeReason =
      typeof errData.message === 'string' && errData.message.trim()
        ? `Discord API returned HTTP ${res.status}: ${errData.message.trim()}`
        : `Discord API returned HTTP ${res.status}.`;

    return {
      status: 'failed',
      guildsJoinAuthorized: true,
      guildMemberVerified: false,
      notice:
        'Discord account linked, but joining the official Maple Discord server failed. You can retry anytime.',
      error: safeReason,
    };
  } catch (err) {
    const safeMsg = err instanceof Error && err.name === 'TimeoutError'
      ? 'Discord API timed out while adding you to the server.'
      : 'Could not reach Discord API to add you to the official Maple Discord server.';

    return {
      status: 'failed',
      guildsJoinAuthorized: true,
      guildMemberVerified: false,
      notice:
        'Discord account linked, but joining the official Maple Discord server failed. You can retry anytime.',
      error: safeMsg,
    };
  }
}

export async function resolveMapleDiscordRoleIds(
  config: ServerConfig,
  fetchImpl: typeof fetch = fetch,
  options: {timeoutMs?: number} = {},
): Promise<{
  discordLinkedRoleId: string | null;
  minecraftLinkedRoleId: string | null;
  maplePlusRoleId: string | null;
}> {
  let discordLinkedRoleId = config.discord.discordLinkedRoleId;
  let minecraftLinkedRoleId = config.discord.minecraftLinkedRoleId;
  let maplePlusRoleId = config.discord.maplePlusRoleId;

  if (discordLinkedRoleId && minecraftLinkedRoleId && maplePlusRoleId) {
    return {discordLinkedRoleId, minecraftLinkedRoleId, maplePlusRoleId};
  }

  if (!config.discord.botToken || !config.discord.guildId) {
    return {discordLinkedRoleId, minecraftLinkedRoleId, maplePlusRoleId};
  }

  const cacheKey = `${config.discord.guildId}:${config.discord.clientId ?? 'default'}`;
  const isCustomFetch = fetchImpl !== fetch;
  const cached = !isCustomFetch ? roleLookupCache.get(cacheKey) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return {
      discordLinkedRoleId: discordLinkedRoleId ?? cached.discordLinkedRoleId,
      minecraftLinkedRoleId: minecraftLinkedRoleId ?? cached.minecraftLinkedRoleId,
      maplePlusRoleId: maplePlusRoleId ?? cached.maplePlusRoleId,
    };
  }

  try {
    const endpoint = `https://discord.com/api/v10/guilds/${encodeURIComponent(
      config.discord.guildId,
    )}/roles`;
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bot ${config.discord.botToken}`,
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });

    if (!res.ok) {
      console.warn(
        `[Maple Discord] Failed to list guild roles for ${config.discord.guildId} (HTTP ${res.status}).`,
      );
      return {discordLinkedRoleId, minecraftLinkedRoleId, maplePlusRoleId};
    }

    const roles = (await res.json().catch(() => null)) as unknown;
    if (!Array.isArray(roles)) {
      return {discordLinkedRoleId, minecraftLinkedRoleId, maplePlusRoleId};
    }

    let discoveredDiscordRoleId: string | null = null;
    let discoveredMinecraftRoleId: string | null = null;
    let discoveredMaplePlusRoleId: string | null = null;

    for (const item of roles) {
      const role = item as DiscordGuildRoleSummary;
      if (typeof role?.id !== 'string' || typeof role?.name !== 'string') continue;
      const lower = role.name.trim().toLowerCase();
      if (lower === DISCORD_LINKED_ROLE_NAME && !discoveredDiscordRoleId) {
        discoveredDiscordRoleId = role.id;
      } else if (lower === MINECRAFT_LINKED_ROLE_NAME && !discoveredMinecraftRoleId) {
        discoveredMinecraftRoleId = role.id;
      } else if (lower === MAPLE_PLUS_ROLE_NAME && !discoveredMaplePlusRoleId) {
        discoveredMaplePlusRoleId = role.id;
      }
    }

    if (!isCustomFetch) {
      roleLookupCache.set(cacheKey, {
        discordLinkedRoleId: discoveredDiscordRoleId,
        minecraftLinkedRoleId: discoveredMinecraftRoleId,
        maplePlusRoleId: discoveredMaplePlusRoleId,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
    }

    return {
      discordLinkedRoleId: discordLinkedRoleId ?? discoveredDiscordRoleId,
      minecraftLinkedRoleId: minecraftLinkedRoleId ?? discoveredMinecraftRoleId,
      maplePlusRoleId: maplePlusRoleId ?? discoveredMaplePlusRoleId,
    };
  } catch (err) {
    console.warn(
      `[Maple Discord] Error listing guild roles for ${config.discord.guildId}: ${
        err instanceof Error ? err.message : 'unknown error'
      }`,
    );
    return {discordLinkedRoleId, minecraftLinkedRoleId, maplePlusRoleId};
  }
}

export async function setDiscordGuildMemberRole(
  config: ServerConfig,
  params: {
    discordUserId: string;
    roleId: string;
    action: 'add' | 'remove';
  },
  fetchImpl: typeof fetch = fetch,
  options: {timeoutMs?: number} = {},
): Promise<{ok: true} | {ok: false; reason: string}> {
  if (!config.discord.botToken || !config.discord.guildId) {
    return {ok: false, reason: 'Discord bot token or guild ID is not configured.'};
  }
  if (!params.discordUserId || !params.roleId) {
    return {ok: false, reason: 'Missing Discord user ID or role ID.'};
  }

  try {
    const endpoint = `https://discord.com/api/v10/guilds/${encodeURIComponent(
      config.discord.guildId,
    )}/members/${encodeURIComponent(params.discordUserId)}/roles/${encodeURIComponent(
      params.roleId,
    )}`;

    const res = await fetchImpl(endpoint, {
      method: params.action === 'add' ? 'PUT' : 'DELETE',
      headers: {
        Authorization: `Bot ${config.discord.botToken}`,
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });

    if (res.status === 200 || res.status === 204 || (params.action === 'remove' && res.status === 404)) {
      return {ok: true};
    }

    const errData = (await res.json().catch(() => ({}))) as DiscordApiErrorResponse;
    const message =
      typeof errData.message === 'string' && errData.message.trim()
        ? errData.message.trim()
        : `HTTP ${res.status}`;
    return {
      ok: false,
      reason: `Discord role ${params.action} failed (${message}).`,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      ok: false,
      reason: isTimeout
        ? `Discord API timed out while trying to ${params.action} role.`
        : `Could not reach Discord API to ${params.action} role.`,
    };
  }
}

export async function removeMapleDiscordRoles(
  config: ServerConfig,
  params: {
    discordUserId: string;
    removeDiscordLinked: boolean;
    removeMinecraftLinked: boolean;
    removeMaplePlus?: boolean;
    fetchImpl?: typeof fetch;
  },
): Promise<{errors: string[]}> {
  if (!config.discord.botToken || !config.discord.guildId || !params.discordUserId) {
    return {errors: []};
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const roleIds = await resolveMapleDiscordRoleIds(config, fetchImpl);
  const errors: string[] = [];

  if (params.removeDiscordLinked && roleIds.discordLinkedRoleId) {
    const res = await setDiscordGuildMemberRole(
      config,
      {
        discordUserId: params.discordUserId,
        roleId: roleIds.discordLinkedRoleId,
        action: 'remove',
      },
      fetchImpl,
    );
    if (!res.ok) errors.push(res.reason);
  }

  if (params.removeMinecraftLinked && roleIds.minecraftLinkedRoleId) {
    const res = await setDiscordGuildMemberRole(
      config,
      {
        discordUserId: params.discordUserId,
        roleId: roleIds.minecraftLinkedRoleId,
        action: 'remove',
      },
      fetchImpl,
    );
    if (!res.ok) errors.push(res.reason);
  }

  if (params.removeMaplePlus && roleIds.maplePlusRoleId) {
    const res = await setDiscordGuildMemberRole(
      config,
      {
        discordUserId: params.discordUserId,
        roleId: roleIds.maplePlusRoleId,
        action: 'remove',
      },
      fetchImpl,
    );
    if (!res.ok) errors.push(res.reason);
  }

  return {errors};
}

export async function syncMapleDiscordRoles(
  db: MapleDatabase,
  config: ServerConfig,
  userId: string,
  options: {fetchImpl?: typeof fetch; timeoutMs?: number} = {},
): Promise<DiscordRoleSyncOutcome> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const deadlineAt =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? Date.now() + options.timeoutMs
      : null;
  const getRemainingTimeoutMs = (): number | undefined =>
    deadlineAt !== null ? Math.max(1, deadlineAt - Date.now()) : undefined;
  const isBudgetExhausted = (): boolean => deadlineAt !== null && deadlineAt - Date.now() <= 50;
  const outcome: DiscordRoleSyncOutcome = {
    attempted: false,
    discordLinkedAssigned: false,
    minecraftLinkedAssigned: false,
    maplePlusAssigned: false,
    errors: [],
  };

  if (!config.discord.botToken || !config.discord.guildId) {
    console.warn(
      '[Maple Discord] Skipping role sync: DISCORD_BOT_TOKEN or DISCORD_GUILD_ID is not configured.',
    );
    return outcome;
  }

  const discordLink = await db.queryOne<{
    discord_user_id: string;
    guild_member_verified: number | boolean;
  }>(
    `SELECT discord_user_id, guild_member_verified FROM linked_discord_identities WHERE user_id = $1`,
    [userId],
  );
  if (!discordLink) {
    return outcome;
  }

  let isMember = toBoolFlag(discordLink.guild_member_verified);
  if (!isMember) {
    if (isBudgetExhausted()) {
      outcome.errors.push('Discord API timed out before checking server membership.');
      return outcome;
    }
    const liveStatus = await checkDiscordGuildMember(config, discordLink.discord_user_id, fetchImpl, {
      timeoutMs: getRemainingTimeoutMs(),
    });
    if (liveStatus === 'member') {
      isMember = true;
      const nowIso = new Date().toISOString();
      await db.execute(
        `UPDATE linked_discord_identities
         SET guild_member_verified = 1,
             guild_join_status = CASE WHEN guild_join_status = 'joined' THEN 'joined' ELSE 'already_member' END,
             guild_join_updated_at = $1,
             updated_at = $1
         WHERE user_id = $2`,
        [nowIso, userId],
      );
    }
  }

  if (!isMember) {
    return outcome;
  }

  const mcLink = await db.queryOne<{
    minecraft_uuid: string;
    ownership_verified: number | boolean;
  }>(
    `SELECT minecraft_uuid, ownership_verified FROM linked_minecraft_identities WHERE user_id = $1`,
    [userId],
  );
  const minecraftOwnershipVerified = Boolean(mcLink && toBoolFlag(mcLink.ownership_verified));

  let maplePlusActive = false;
  if (minecraftOwnershipVerified && mcLink?.minecraft_uuid) {
    const mcEnt = await db.queryOne<{
      maple_plus: number | boolean;
      maple_plus_expires_at: string | null;
    }>(
      `SELECT maple_plus, maple_plus_expires_at FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [normalizeMinecraftUuid(mcLink.minecraft_uuid)],
    );
    const hasMaplePlusFlag = Boolean(mcEnt && toBoolFlag(mcEnt.maple_plus));
    maplePlusActive = Boolean(
      hasMaplePlusFlag &&
        (!mcEnt?.maple_plus_expires_at || Date.parse(mcEnt.maple_plus_expires_at) > Date.now()),
    );
  }

  const needsRoleLookup = !(
    config.discord.discordLinkedRoleId &&
    config.discord.minecraftLinkedRoleId &&
    config.discord.maplePlusRoleId
  );
  if (needsRoleLookup && isBudgetExhausted()) {
    outcome.errors.push('Discord API timed out while fetching server roles.');
    return outcome;
  }

  const roleIds = await resolveMapleDiscordRoleIds(config, fetchImpl, {
    timeoutMs: getRemainingTimeoutMs(),
  });
  outcome.attempted = Boolean(
    roleIds.discordLinkedRoleId || roleIds.minecraftLinkedRoleId || roleIds.maplePlusRoleId,
  );
  if (!outcome.attempted) {
    if (isBudgetExhausted()) {
      outcome.errors.push('Discord API timed out while fetching server roles.');
      return outcome;
    }
    console.warn(
      `[Maple Discord] No matching roles found in guild ${config.discord.guildId}. Create roles named "Discord Linked", "Minecraft Linked", and "Maple+" or set DISCORD_LINKED_ROLE_ID / DISCORD_MINECRAFT_LINKED_ROLE_ID / DISCORD_MAPLE_PLUS_ROLE_ID.`,
    );
    return outcome;
  }

  if (isBudgetExhausted()) {
    outcome.errors.push('Discord API timed out before assigning server roles.');
    return outcome;
  }

  const roleAssignTimeoutMs = getRemainingTimeoutMs();
  const tasks: Promise<void>[] = [];

  if (roleIds.discordLinkedRoleId) {
    tasks.push(
      setDiscordGuildMemberRole(
        config,
        {
          discordUserId: discordLink.discord_user_id,
          roleId: roleIds.discordLinkedRoleId,
          action: 'add',
        },
        fetchImpl,
        {timeoutMs: roleAssignTimeoutMs},
      ).then((res) => {
        if (res.ok) {
          outcome.discordLinkedAssigned = true;
        } else {
          outcome.errors.push(res.reason);
        }
      }),
    );
  }

  if (roleIds.minecraftLinkedRoleId) {
    tasks.push(
      setDiscordGuildMemberRole(
        config,
        {
          discordUserId: discordLink.discord_user_id,
          roleId: roleIds.minecraftLinkedRoleId,
          action: minecraftOwnershipVerified ? 'add' : 'remove',
        },
        fetchImpl,
        {timeoutMs: roleAssignTimeoutMs},
      ).then((res) => {
        if (res.ok) {
          if (minecraftOwnershipVerified) {
            outcome.minecraftLinkedAssigned = true;
          }
        } else {
          outcome.errors.push(res.reason);
        }
      }),
    );
  }

  if (roleIds.maplePlusRoleId) {
    tasks.push(
      setDiscordGuildMemberRole(
        config,
        {
          discordUserId: discordLink.discord_user_id,
          roleId: roleIds.maplePlusRoleId,
          action: maplePlusActive ? 'add' : 'remove',
        },
        fetchImpl,
        {timeoutMs: roleAssignTimeoutMs},
      ).then((res) => {
        if (res.ok) {
          if (maplePlusActive) {
            outcome.maplePlusAssigned = true;
          }
        } else {
          outcome.errors.push(res.reason);
        }
      }),
    );
  }

  await Promise.all(tasks);

  if (outcome.errors.length > 0) {
    console.warn(
      `[Maple Discord] Role sync errors for guild ${config.discord.guildId} user ${discordLink.discord_user_id}: ${outcome.errors.join(' | ')}`,
    );
  }

  return outcome;
}

export async function syncMapleDiscordRolesByMinecraftUuid(
  db: MapleDatabase,
  config: ServerConfig,
  minecraftUuid: string,
  options: {fetchImpl?: typeof fetch} = {},
): Promise<DiscordRoleSyncOutcome> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const mcLink = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM linked_minecraft_identities WHERE minecraft_uuid = $1 AND ownership_verified = 1`,
    [normUuid],
  );
  if (!mcLink) {
    return {
      attempted: false,
      discordLinkedAssigned: false,
      minecraftLinkedAssigned: false,
      maplePlusAssigned: false,
      errors: [],
    };
  }
  return syncMapleDiscordRoles(db, config, mcLink.user_id, options);
}

