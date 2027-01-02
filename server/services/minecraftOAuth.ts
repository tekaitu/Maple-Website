import crypto from 'node:crypto';
import {normalizeMicrosoftScope} from '../config/env.ts';
import type {ServerConfig} from '../config/env.ts';

export const MSA_CONSUMERS_TENANT_ID = '9188040d-6c67-4c5b-b112-36a304b66dad';
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const DEFAULT_CLOCK_SKEW_SECONDS = 60;
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MicrosoftJwk {
  kty: string;
  use?: string;
  kid?: string;
  alg?: string;
  n?: string;
  e?: string;
  x5c?: string[];
  [key: string]: unknown;
}

export interface MicrosoftJwksDocument {
  keys: MicrosoftJwk[];
}

export interface VerifiedMicrosoftIdToken {
  /** Stable Microsoft identity claim (oid preferred, fallback sub; NEVER email). */
  subject: string;
  sub: string;
  oid: string | null;
  tid: string;
  iss: string;
  aud: string;
  exp: number;
  nbf: number | null;
  iat: number;
  nonce: string | null;
  /** Display-only label (never used for identity mapping or authorization). */
  label: string | null;
}

export interface VerifyMicrosoftIdTokenOptions {
  clientId: string;
  tenantId: string;
  expectedNonceHash?: string | null;
  requireNonce?: boolean;
  clockSkewSeconds?: number;
  nowEpochSeconds?: number;
  fetchImpl?: typeof fetch;
  jwksOverride?: MicrosoftJwksDocument;
  bypassCache?: boolean;
}

interface CachedJwks {
  fetchedAt: number;
  jwksUri: string;
  keys: MicrosoftJwk[];
}

const jwksCache = new Map<string, CachedJwks>();

export function clearMicrosoftJwksCache(): void {
  jwksCache.clear();
}

export interface MicrosoftIdentityTokenResult {
  microsoftSubject: string | null;
  microsoftLabel: string | null;
  accessToken: string;
  idTokenVerified: boolean;
  verifiedClaims: VerifiedMicrosoftIdToken | null;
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
  idTokenVerified?: boolean;
  verifiedClaims?: VerifiedMicrosoftIdToken | null;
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

function sha256HexLocal(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function parseJsonBase64Url<T>(segment: string): T {
  const decoded = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(decoded) as T;
}

function isTrustedMicrosoftIssuer(iss: string, tid: string, configuredTenant: string): boolean {
  const tenantNorm = configuredTenant.trim().toLowerCase() || 'consumers';
  const tidNorm = tid.trim().toLowerCase();
  if (!GUID_PATTERN.test(tidNorm)) {
    return false;
  }

  const expectedIssuer = `https://login.microsoftonline.com/${tidNorm}/v2.0`;
  if (iss !== expectedIssuer) {
    return false;
  }

  if (tenantNorm === 'consumers') {
    return tidNorm === MSA_CONSUMERS_TENANT_ID;
  }
  if (tenantNorm === 'organizations') {
    return tidNorm !== MSA_CONSUMERS_TENANT_ID;
  }
  if (tenantNorm === 'common') {
    return true;
  }
  return tidNorm === tenantNorm;
}

async function fetchMicrosoftJwks(
  tenantId: string,
  fetchImpl: typeof fetch,
  bypassCache = false,
): Promise<MicrosoftJwk[]> {
  const tenantKey = (tenantId.trim().toLowerCase() || 'consumers');
  const cached = jwksCache.get(tenantKey);
  if (!bypassCache && cached && Date.now() - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.keys;
  }

  const encodedTenant = encodeURIComponent(tenantId.trim() || 'consumers');
  const discoveryUrl = `https://login.microsoftonline.com/${encodedTenant}/v2.0/.well-known/openid-configuration`;
  const discoveryRes = await fetchImpl(discoveryUrl, {
    headers: {Accept: 'application/json'},
    signal: AbortSignal.timeout(10000),
  });
  if (!discoveryRes.ok) {
    throw new Error(`Microsoft OpenID discovery failed (${discoveryRes.status}).`);
  }
  const discovery = (await discoveryRes.json()) as {jwks_uri?: string; issuer?: string};
  const discIssuer = typeof discovery.issuer === 'string' ? discovery.issuer.trim() : '';
  if (!discIssuer) {
    throw new Error('Microsoft OpenID discovery omitted the issuer field.');
  }
  const discIssuerTenantMatch = discIssuer.match(
    /^https:\/\/login\.microsoftonline\.com\/([^/]+)\/v2\.0$/,
  );
  const tenantNorm = tenantId.trim().toLowerCase() || 'consumers';
  if (!discIssuerTenantMatch) {
    throw new Error('Microsoft OpenID discovery returned an untrusted issuer.');
  }
  const discTid = discIssuerTenantMatch[1].toLowerCase();
  const isExpectedDiscTenant =
    tenantNorm === 'consumers'
      ? discTid === MSA_CONSUMERS_TENANT_ID
      : GUID_PATTERN.test(tenantNorm)
        ? discTid === tenantNorm
        : discTid === tenantNorm || discTid === '{tenantid}' || GUID_PATTERN.test(discTid);
  if (!isExpectedDiscTenant) {
    throw new Error('Microsoft OpenID discovery issuer does not match configured tenant.');
  }
  const jwksUri = typeof discovery.jwks_uri === 'string' ? discovery.jwks_uri.trim() : '';
  let parsedJwksUrl: URL;
  try {
    parsedJwksUrl = new URL(jwksUri);
  } catch {
    throw new Error('Microsoft OpenID discovery returned an invalid jwks_uri.');
  }
  if (
    parsedJwksUrl.protocol !== 'https:' ||
    parsedJwksUrl.hostname.toLowerCase() !== 'login.microsoftonline.com' ||
    parsedJwksUrl.username !== '' ||
    parsedJwksUrl.password !== '' ||
    (parsedJwksUrl.port !== '' && parsedJwksUrl.port !== '443')
  ) {
    throw new Error('Microsoft OpenID discovery returned an untrusted JWKS host.');
  }

  const jwksRes = await fetchImpl(parsedJwksUrl.toString(), {
    headers: {Accept: 'application/json'},
    signal: AbortSignal.timeout(10000),
  });
  if (!jwksRes.ok) {
    throw new Error(`Microsoft JWKS download failed (${jwksRes.status}).`);
  }
  const doc = (await jwksRes.json()) as MicrosoftJwksDocument;
  if (!doc || !Array.isArray(doc.keys) || doc.keys.length === 0) {
    throw new Error('Microsoft JWKS response contained no signing keys.');
  }

  jwksCache.set(tenantKey, {
    fetchedAt: Date.now(),
    jwksUri: parsedJwksUrl.toString(),
    keys: doc.keys,
  });
  return doc.keys;
}

/**
 * Cryptographically verifies a Microsoft Entra / MSA v2.0 OpenID Connect id_token
 * using trusted JWKS, RS256 signature verification, issuer, audience, expiration,
 * not-before, issued-at, and constant-time nonce validation.
 */
export async function verifyMicrosoftIdToken(
  idToken: string,
  options: VerifyMicrosoftIdTokenOptions,
): Promise<VerifiedMicrosoftIdToken> {
  const token = idToken.trim();
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error('Microsoft ID token is malformed (expected 3 JWT segments).');
  }

  let header: {alg?: unknown; kid?: unknown; typ?: unknown};
  let payload: Record<string, unknown>;
  try {
    header = parseJsonBase64Url<{alg?: unknown; kid?: unknown; typ?: unknown}>(parts[0]);
    payload = parseJsonBase64Url<Record<string, unknown>>(parts[1]);
  } catch {
    throw new Error('Microsoft ID token header or payload could not be decoded.');
  }

  if (header.alg !== 'RS256') {
    throw new Error(`Microsoft ID token uses unsupported signing algorithm: ${String(header.alg)}.`);
  }
  if (typeof header.kid !== 'string' || !header.kid.trim()) {
    throw new Error('Microsoft ID token is missing required key identifier (kid).');
  }
  const kid = header.kid.trim();

  const fetchImpl = options.fetchImpl ?? fetch;
  let keys: MicrosoftJwk[];
  if (options.jwksOverride) {
    keys = options.jwksOverride.keys;
  } else {
    keys = await fetchMicrosoftJwks(options.tenantId, fetchImpl, options.bypassCache);
  }

  let matchingKey = keys.find((k) => k.kid === kid && k.kty === 'RSA' && (!k.use || k.use === 'sig'));
  // Handle key rotation cleanly once by bypassing cache on unknown kid.
  if (!matchingKey && !options.jwksOverride && !options.bypassCache) {
    keys = await fetchMicrosoftJwks(options.tenantId, fetchImpl, true);
    matchingKey = keys.find((k) => k.kid === kid && k.kty === 'RSA' && (!k.use || k.use === 'sig'));
  }
  if (!matchingKey) {
    throw new Error('Microsoft ID token signing key (kid) was not found in trusted JWKS.');
  }

  let publicKey: crypto.KeyObject;
  try {
    publicKey = crypto.createPublicKey({
      key: matchingKey as crypto.JsonWebKeyInput['key'],
      format: 'jwk',
    });
  } catch {
    throw new Error('Microsoft JWKS key could not be loaded as an RSA public key.');
  }

  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii');
  let signatureBytes: Buffer;
  try {
    signatureBytes = Buffer.from(parts[2], 'base64url');
  } catch {
    throw new Error('Microsoft ID token signature is not valid base64url.');
  }

  const signatureValid = crypto.verify('RSA-SHA256', signingInput, publicKey, signatureBytes);
  if (!signatureValid) {
    throw new Error('Microsoft ID token cryptographic signature verification failed.');
  }

  const nowEpoch = options.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const skew = options.clockSkewSeconds ?? DEFAULT_CLOCK_SKEW_SECONDS;

  const clientId = options.clientId.trim();
  const audClaim = payload.aud;
  const audMatches =
    typeof audClaim === 'string'
      ? audClaim === clientId
      : Array.isArray(audClaim) && audClaim.length === 1 && audClaim[0] === clientId;
  if (!clientId || !audMatches) {
    throw new Error('Microsoft ID token audience (aud) does not match this application.');
  }

  const iss = typeof payload.iss === 'string' ? payload.iss.trim() : '';
  const tid = typeof payload.tid === 'string' ? payload.tid.trim() : '';
  if (!iss || !tid || !isTrustedMicrosoftIssuer(iss, tid, options.tenantId)) {
    throw new Error('Microsoft ID token issuer (iss) or tenant (tid) is not trusted.');
  }

  const exp = typeof payload.exp === 'number' ? payload.exp : Number.NaN;
  if (!Number.isFinite(exp) || exp + skew <= nowEpoch) {
    throw new Error('Microsoft ID token has expired.');
  }

  const iat = typeof payload.iat === 'number' ? payload.iat : Number.NaN;
  if (!Number.isFinite(iat) || iat - skew > nowEpoch) {
    throw new Error('Microsoft ID token issued-at (iat) claim is invalid.');
  }

  let nbf: number | null = null;
  if (payload.nbf !== undefined && payload.nbf !== null) {
    const parsedNbf = typeof payload.nbf === 'number' ? payload.nbf : Number.NaN;
    if (!Number.isFinite(parsedNbf) || parsedNbf - skew > nowEpoch) {
      throw new Error('Microsoft ID token is not yet valid (nbf).');
    }
    nbf = parsedNbf;
  }

  const nonceClaim = typeof payload.nonce === 'string' ? payload.nonce : null;
  if (options.expectedNonceHash || options.requireNonce) {
    if (!options.expectedNonceHash) {
      throw new Error('Missing expected OIDC nonce for Microsoft ID token verification.');
    }
    if (!nonceClaim) {
      throw new Error('Microsoft ID token is missing required nonce claim.');
    }
    const expectedBuf = Buffer.from(options.expectedNonceHash, 'hex');
    const actualBuf = Buffer.from(sha256HexLocal(nonceClaim), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new Error('Microsoft ID token nonce mismatch (possible replay attack).');
    }
  }

  const sub = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : null;
  const oid = typeof payload.oid === 'string' && payload.oid.trim() ? payload.oid.trim() : null;
  if (!sub && !oid) {
    throw new Error('Microsoft ID token is missing stable identity claims (oid/sub).');
  }

  // Use stable non-email Microsoft identity claim (never email or preferred_username).
  const stableSubject = oid ?? sub!;
  const label =
    (typeof payload.preferred_username === 'string' && payload.preferred_username.trim()) ||
    (typeof payload.name === 'string' && payload.name.trim()) ||
    (typeof payload.email === 'string' && payload.email.trim()) ||
    null;

  return {
    subject: stableSubject,
    sub: sub ?? oid!,
    oid,
    tid,
    iss,
    aud: clientId,
    exp,
    nbf,
    iat,
    nonce: nonceClaim,
    label,
  };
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
  params: {
    state: string;
    codeChallenge: string;
    redirectUri: string;
    nonce?: string;
    prompt?: 'select_account' | 'login';
  },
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
  if (params.nonce) {
    url.searchParams.set('nonce', params.nonce);
  }
  url.searchParams.set('prompt', params.prompt === 'login' ? 'login' : 'select_account');
  return url.toString();
}

export async function exchangeMicrosoftCodeForToken(
  config: ServerConfig,
  params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    expectedNonceHash?: string | null;
    requireVerifiedIdToken?: boolean;
    fetchImpl?: typeof fetch;
    jwksOverride?: MicrosoftJwksDocument;
  },
): Promise<MicrosoftIdentityTokenResult> {
  if (!config.microsoft.clientId || !config.microsoft.clientSecret) {
    throw new Error('Microsoft OAuth credentials are not configured on this server.');
  }

  const fetchImpl = params.fetchImpl ?? fetch;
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

  const msRes = await fetchImpl(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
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
        `Microsoft OAuth rejected the configured scope "${scope}" for tenant "${rawTenant}" (AADSTS70011). Use "openid XboxLive.signin" (or add "XboxLive.offline_access" if refresh tokens are required) with MICROSOFT_TENANT_ID=consumers for personal Xbox Live accounts.`,
      );
    }
    throw new Error(rawDesc || 'Microsoft token exchange failed.');
  }

  const mustVerifyIdToken = Boolean(params.requireVerifiedIdToken || params.expectedNonceHash);
  if (msData.id_token) {
    // Always cryptographically verify id_token when present — never fall back on failure.
    const verified = await verifyMicrosoftIdToken(msData.id_token, {
      clientId,
      tenantId: rawTenant,
      expectedNonceHash: params.expectedNonceHash ?? null,
      requireNonce: Boolean(params.expectedNonceHash),
      fetchImpl,
      jwksOverride: params.jwksOverride,
    });
    return {
      microsoftSubject: verified.subject,
      microsoftLabel: verified.label,
      accessToken: msData.access_token,
      idTokenVerified: true,
      verifiedClaims: verified,
    };
  }

  if (mustVerifyIdToken) {
    throw new Error('Microsoft OAuth token response did not include a signed OpenID Connect id_token.');
  }

  const rawUserId =
    typeof msData.user_id === 'string' && msData.user_id.trim() ? msData.user_id.trim() : null;
  return {
    microsoftSubject: rawUserId ? `msa:${rawUserId}` : null,
    microsoftLabel: null,
    accessToken: msData.access_token,
    idTokenVerified: false,
    verifiedClaims: null,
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
  fetchImpl: typeof fetch = fetch,
): Promise<{outcome: MinecraftVerificationOutcome; xblUhs: string | null}> {
  // 1. Xbox Live user authentication
  const xblRes = await fetchImpl('https://user.auth.xboxlive.com/user/authenticate', {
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
  const xstsRes = await fetchImpl('https://xsts.auth.xboxlive.com/xsts/authorize', {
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
  const mcAuthRes = await fetchImpl('https://api.minecraftservices.com/authentication/login_with_xbox', {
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
  const outcome = await verifyMinecraftAccessTokenWithMojang(mcAuthData.access_token, fetchImpl);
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
  params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    expectedNonceHash?: string | null;
    requireVerifiedIdToken?: boolean;
    fetchImpl?: typeof fetch;
    jwksOverride?: MicrosoftJwksDocument;
  },
): Promise<MicrosoftAuthOutcome> {
  const msIdentity = await exchangeMicrosoftCodeForToken(config, {
    code: params.code,
    codeVerifier: params.codeVerifier,
    redirectUri: params.redirectUri,
    expectedNonceHash: params.expectedNonceHash,
    requireVerifiedIdToken: params.requireVerifiedIdToken ?? Boolean(params.expectedNonceHash),
    fetchImpl: params.fetchImpl,
    jwksOverride: params.jwksOverride,
  });
  const {outcome: minecraft, xblUhs} = await verifyMinecraftJavaOwnershipWithContext(
    msIdentity.accessToken,
    params.fetchImpl,
  );
  // Only fall back to xblUhs/mc UUID when strict ID token verification was not requested.
  const resolvedSubject = msIdentity.idTokenVerified
    ? msIdentity.microsoftSubject
    : msIdentity.microsoftSubject ??
      (xblUhs ? `xbl:${xblUhs}` : null) ??
      (minecraft.ok ? `mc:${minecraft.profile.minecraftUuid}` : null);

  if (!resolvedSubject) {
    throw new Error(
      !minecraft.ok
        ? minecraft.reason
        : 'Microsoft identity subject missing from verified OIDC token response.',
    );
  }

  const resolvedLabel =
    msIdentity.microsoftLabel ??
    (minecraft.ok ? minecraft.profile.username : 'Microsoft Account');

  return {
    microsoftSubject: resolvedSubject,
    microsoftLabel: resolvedLabel,
    minecraft,
    idTokenVerified: msIdentity.idTokenVerified,
    verifiedClaims: msIdentity.verifiedClaims,
  };
}

export async function verifyMicrosoftAndMinecraftJava(
  config: ServerConfig,
  params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    expectedNonceHash?: string | null;
    requireVerifiedIdToken?: boolean;
    fetchImpl?: typeof fetch;
    jwksOverride?: MicrosoftJwksDocument;
  },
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
