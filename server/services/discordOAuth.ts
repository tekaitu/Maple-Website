import type {ServerConfig} from '../config/env.ts';

export type DiscordGuildJoinStatus =
  | 'joined'
  | 'already_member'
  | 'authorization_required'
  | 'failed';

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

export async function joinMapleDiscordGuild(
  config: ServerConfig,
  params: {
    discordUserId: string;
    accessToken?: string;
    grantedScopes?: string[];
  },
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
    const res = await fetch(endpoint, {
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
