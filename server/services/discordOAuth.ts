import type {ServerConfig} from '../config/env.ts';

export interface DiscordUserProfile {
  discordUserId: string;
  username: string;
  globalName: string;
  avatarUrl: string | null;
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
  url.searchParams.set('scope', 'identify');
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
  };
}
