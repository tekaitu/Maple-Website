import {normalizeMicrosoftScope} from '../config/env.ts';
import type {ServerConfig} from '../config/env.ts';

export interface MicrosoftIdentityTokenResult {
  microsoftSubject: string | null;
  microsoftLabel: string | null;
  accessToken: string;
}

export interface VerifiedMinecraftProfile {
  minecraftUuid: string;
  username: string;
  skinUrl: string;
  skinVariant: 'classic' | 'slim';
}

export interface VerifiedMinecraftIdentity {
  microsoftSubject: string;
  minecraftUuid: string;
  username: string;
  skinUrl: string;
  skinVariant: 'classic' | 'slim';
}

export type MinecraftVerificationOutcome =
  | {ok: true; profile: VerifiedMinecraftProfile}
  | {ok: false; reason: string};

export interface MicrosoftAuthOutcome {
  microsoftSubject: string;
  microsoftLabel: string;
  minecraft: MinecraftVerificationOutcome;
}

interface MsTokenResponse {
  access_token?: string;
  id_token?: string;
  user_id?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface XboxAuthResponse {
  Token?: string;
  DisplayClaims?: {
    xui?: {uhs?: string}[];
  };
  XErr?: number;
}

interface MinecraftAuthResponse {
  access_token?: string;
}

interface MinecraftSkinItem {
  state?: string;
  url?: string;
  variant?: string;
}

interface MinecraftProfileResponse {
  id?: string;
  name?: string;
  skins?: MinecraftSkinItem[];
  error?: string;
  errorMessage?: string;
}

function decodeJwtClaims(idToken: string | undefined): {sub: string | null; label: string | null} {
  if (!idToken) return {sub: null, label: null};
  const parts = idToken.split('.');
  if (parts.length < 2) return {sub: null, label: null};
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      oid?: string;
      sub?: string;
      preferred_username?: string;
      email?: string;
      name?: string;
    };
    return {
      sub: payload.sub ?? payload.oid ?? null,
      label: payload.preferred_username ?? payload.email ?? payload.name ?? null,
    };
  } catch {
    return {sub: null, label: null};
  }
}

function formatXboxError(xerr: number | undefined): string {
  switch (xerr) {
    case 2148916233:
      return 'This Microsoft account does not have an Xbox Live profile yet. Sign in to xbox.com once to create one.';
    case 2148916235:
      return 'Xbox Live is unavailable in your account region.';
    case 2148916236:
    case 2148916237:
      return 'Adult verification is required on this Xbox account before signing into Minecraft Services.';
    case 2148916238:
      return 'This is a child Microsoft account and must be added to a Microsoft Family group by an adult.';
    default:
      return xerr ? `Xbox Live authorization failed (code ${xerr}).` : 'Xbox Live authorization failed.';
  }
}

export function buildMicrosoftAuthorizeUrl(
  config: ServerConfig,
  params: {state: string; codeChallenge: string; redirectUri: string},
): string {
  const clientId = config.microsoft.clientId?.trim();
  if (!clientId) {
    throw new Error('Microsoft OAuth is not configured.');
  }

  const tenant = encodeURIComponent((config.microsoft.tenantId || '').trim() || 'consumers');
  const scope = normalizeMicrosoftScope(config.microsoft.scope);
  const url = new URL(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_mode', 'query');
  url.searchParams.set('scope', scope);
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

export async function exchangeMicrosoftCodeForToken(
  config: ServerConfig,
  params: {code: string; codeVerifier: string; redirectUri: string},
): Promise<MicrosoftIdentityTokenResult> {
  if (!config.microsoft.clientId || !config.microsoft.clientSecret) {
    throw new Error('Microsoft OAuth credentials are not configured on this server.');
  }

  const clientId = config.microsoft.clientId.trim();
  const clientSecret = config.microsoft.clientSecret.trim();
  const rawTenant = (config.microsoft.tenantId || '').trim() || 'consumers';
  const tenant = encodeURIComponent(rawTenant);
  const scope = normalizeMicrosoftScope(config.microsoft.scope);
  const tokenBody = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
    scope,
  });

  const msRes = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: tokenBody.toString(),
    signal: AbortSignal.timeout(10000),
  });

  const msData = (await msRes.json().catch(() => ({}))) as MsTokenResponse;
  if (!msRes.ok || !msData.access_token) {
    const rawDesc = msData.error_description || msData.error || '';
    if (
      rawDesc.includes('AADSTS7000215') ||
      (msData.error === 'invalid_client' && rawDesc.toLowerCase().includes('client secret'))
    ) {
      const hint = config.microsoft.secretFormatLooksLikeId
        ? 'The configured MICROSOFT_CLIENT_SECRET matches a GUID Secret ID format rather than a Client Secret Value.'
        : 'Verify MICROSOFT_CLIENT_SECRET holds the unexpired Client Secret Value (not Secret ID) matching this Entra application.';
      throw new Error(
        `Microsoft OAuth rejected the configured client secret (AADSTS7000215) for client ${clientId}. ${hint}`,
      );
    }
    if (rawDesc.includes('AADSTS70011') || msData.error === 'invalid_scope') {
      throw new Error(
        `Microsoft OAuth rejected the configured scope "${scope}" for tenant "${rawTenant}" (AADSTS70011). Use "XboxLive.signin" (or "XboxLive.signin XboxLive.offline_access" if refresh tokens are required) with MICROSOFT_TENANT_ID=consumers for personal Xbox Live accounts.`,
      );
    }
    throw new Error(rawDesc || 'Microsoft token exchange failed.');
  }

  const claims = decodeJwtClaims(msData.id_token);
  const rawUserId = typeof msData.user_id === 'string' && msData.user_id.trim() ? msData.user_id.trim() : null;
  return {
    microsoftSubject: claims.sub ?? (rawUserId ? `msa:${rawUserId}` : null),
    microsoftLabel: claims.label,
    accessToken: msData.access_token,
  };
}

export function normalizeMinecraftUuid(raw: string): string {
  return raw.trim().toLowerCase().replace(/-/g, '');
}

export async function verifyMinecraftAccessTokenWithMojang(
  minecraftAccessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MinecraftVerificationOutcome> {
  const token = minecraftAccessToken.trim();
  if (token.length < 6) {
    return {ok: false, reason: 'A valid Minecraft Services access token is required.'};
  }

  const profileRes = await fetchImpl('https://api.minecraftservices.com/minecraft/profile', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (profileRes.status === 401 || profileRes.status === 403) {
    return {
      ok: false,
      reason: 'Minecraft Services token is invalid or expired. Sign in with Microsoft again.',
    };
  }

  if (profileRes.status === 404) {
    return {
      ok: false,
      reason:
        'This Microsoft account does not own Minecraft: Java Edition (no Mojang Java profile found).',
    };
  }

  const profileData = (await profileRes.json().catch(() => ({}))) as MinecraftProfileResponse;
  const normalizedUuid = profileData.id ? normalizeMinecraftUuid(profileData.id) : '';
  if (!profileRes.ok || !/^[0-9a-f]{32}$/.test(normalizedUuid) || !profileData.name) {
    return {
      ok: false,
      reason:
        profileData.errorMessage || 'Could not verify Minecraft: Java Edition profile ownership.',
    };
  }

  const activeSkin =
    profileData.skins?.find((s) => s.state === 'ACTIVE') ?? profileData.skins?.[0];
  const skinVariant = activeSkin?.variant?.toLowerCase() === 'slim' ? 'slim' : 'classic';
  const skinUrl = `https://mc-heads.net/avatar/${encodeURIComponent(normalizedUuid)}/96`;

  return {
    ok: true,
    profile: {
      minecraftUuid: normalizedUuid,
      username: profileData.name,
      skinUrl,
      skinVariant,
    },
  };
}

async function verifyMinecraftJavaOwnershipWithContext(
  microsoftAccessToken: string,
): Promise<{outcome: MinecraftVerificationOutcome; xblUhs: string | null}> {
  // 1. Xbox Live user authentication
  const xblRes = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      Properties: {
        AuthMethod: 'RPS',
        SiteName: 'user.auth.xboxlive.com',
        RpsTicket: `d=${microsoftAccessToken}`,
      },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT',
    }),
    signal: AbortSignal.timeout(10000),
  });

  const xblData = (await xblRes.json().catch(() => ({}))) as XboxAuthResponse;
  const xblToken = xblData.Token;
  const xblUhs = xblData.DisplayClaims?.xui?.[0]?.uhs ?? null;
  if (!xblRes.ok || !xblToken || !xblUhs) {
    return {
      outcome: {
        ok: false,
        reason: 'Xbox Live authentication failed for this Microsoft account.',
      },
      xblUhs: null,
    };
  }

  // 2. XSTS token for Minecraft Services
  const xstsRes = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      Properties: {
        SandboxId: 'RETAIL',
        UserTokens: [xblToken],
      },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    }),
    signal: AbortSignal.timeout(10000),
  });

  const xstsData = (await xstsRes.json().catch(() => ({}))) as XboxAuthResponse;
  if (!xstsRes.ok || !xstsData.Token) {
    return {
      outcome: {
        ok: false,
        reason: formatXboxError(xstsData.XErr),
      },
      xblUhs,
    };
  }

  const xstsUhs = xstsData.DisplayClaims?.xui?.[0]?.uhs ?? xblUhs;

  // 3. Authenticate with Minecraft Services (requires Mojang Xbox Title approval)
  const mcAuthRes = await fetch('https://api.minecraftservices.com/authentication/login_with_xbox', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      identityToken: `XBL3.0 x=${xstsUhs};${xstsData.Token}`,
    }),
    signal: AbortSignal.timeout(10000),
  });

  const mcAuthData = (await mcAuthRes.json().catch(() => ({}))) as MinecraftAuthResponse;
  if (!mcAuthRes.ok || !mcAuthData.access_token) {
    return {
      outcome: {
        ok: false,
        reason:
          'Minecraft Services authentication unavailable. Verify Mojang API / Xbox Title approval (aka.ms/mce-review) for this Microsoft application.',
      },
      xblUhs: xstsUhs,
    };
  }

  // 4. Verify live Minecraft: Java Edition profile ownership
  const outcome = await verifyMinecraftAccessTokenWithMojang(mcAuthData.access_token);
  return {
    outcome,
    xblUhs: xstsUhs,
  };
}

export async function verifyMinecraftJavaOwnership(
  microsoftAccessToken: string,
): Promise<MinecraftVerificationOutcome> {
  const {outcome} = await verifyMinecraftJavaOwnershipWithContext(microsoftAccessToken);
  return outcome;
}

export async function authenticateMicrosoftAndCheckMinecraft(
  config: ServerConfig,
  params: {code: string; codeVerifier: string; redirectUri: string},
): Promise<MicrosoftAuthOutcome> {
  const msIdentity = await exchangeMicrosoftCodeForToken(config, params);
  const {outcome: minecraft, xblUhs} = await verifyMinecraftJavaOwnershipWithContext(
    msIdentity.accessToken,
  );
  const resolvedSubject =
    msIdentity.microsoftSubject ??
    (xblUhs ? `xbl:${xblUhs}` : null) ??
    (minecraft.ok ? `mc:${minecraft.profile.minecraftUuid}` : null);

  if (!resolvedSubject) {
    throw new Error(
      !minecraft.ok
        ? minecraft.reason
        : 'Microsoft identity subject missing from OAuth token response.',
    );
  }

  const resolvedLabel =
    msIdentity.microsoftLabel ??
    (minecraft.ok ? minecraft.profile.username : 'Microsoft Account');

  return {
    microsoftSubject: resolvedSubject,
    microsoftLabel: resolvedLabel,
    minecraft,
  };
}

export async function verifyMicrosoftAndMinecraftJava(
  config: ServerConfig,
  params: {code: string; codeVerifier: string; redirectUri: string},
): Promise<VerifiedMinecraftIdentity> {
  const outcome = await authenticateMicrosoftAndCheckMinecraft(config, params);
  if (!outcome.minecraft.ok) {
    throw new Error(outcome.minecraft.reason);
  }
  return {
    microsoftSubject: outcome.microsoftSubject,
    minecraftUuid: outcome.minecraft.profile.minecraftUuid,
    username: outcome.minecraft.profile.username,
    skinUrl: outcome.minecraft.profile.skinUrl,
    skinVariant: outcome.minecraft.profile.skinVariant,
  };
}
