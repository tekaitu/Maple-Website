export interface ParsedPkceHandoffParams {
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  deviceLabel: string;
  state: string | null;
}

export type PkceHandoffValidationResult =
  | {
      ok: true;
      redirectUri: string;
      codeChallenge: string;
      codeChallengeMethod: 'S256';
      deviceLabel: string;
      state: string | null;
      displayTarget: string;
    }
  | {
      ok: false;
      error: string;
    };

export function parsePkceHandoffParams(search: string): ParsedPkceHandoffParams {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  return {
    redirectUri: (params.get('redirect_uri') ?? params.get('redirectUri') ?? '').trim(),
    codeChallenge: (params.get('code_challenge') ?? params.get('codeChallenge') ?? '').trim(),
    codeChallengeMethod:
      (params.get('code_challenge_method') ?? params.get('codeChallengeMethod') ?? 'S256').trim() ||
      'S256',
    deviceLabel:
      (params.get('device_label') ?? params.get('deviceLabel') ?? 'Maple Launcher')
        .trim()
        .slice(0, 80) || 'Maple Launcher',
    state: (params.get('state') ?? '').trim() || null,
  };
}

export function isAllowedLauncherRedirectUri(rawUri: string): boolean {
  if (!rawUri || !rawUri.trim()) return false;
  try {
    const parsed = new URL(rawUri.trim());
    if (
      parsed.protocol === 'maple:' ||
      parsed.protocol === 'maplelauncher:' ||
      parsed.protocol === 'mapleclient:'
    ) {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function validatePkceHandoffRequest(
  params: ParsedPkceHandoffParams,
): PkceHandoffValidationResult {
  if (!params.redirectUri) {
    return {
      ok: false,
      error:
        'Missing launcher redirect_uri parameter. Re-open this sign-in link from inside Maple Launcher.',
    };
  }
  if (!isAllowedLauncherRedirectUri(params.redirectUri)) {
    return {
      ok: false,
      error:
        'Unsupported redirect_uri. Launcher handoff only permits local loopback (127.0.0.1 / localhost) or maplelauncher:// / maple:// callbacks.',
    };
  }
  if (params.codeChallengeMethod !== 'S256') {
    return {
      ok: false,
      error: 'Unsupported code_challenge_method. Only S256 PKCE challenges are accepted.',
    };
  }
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(params.codeChallenge)) {
    return {
      ok: false,
      error:
        'Missing or malformed PKCE code_challenge. Re-open this sign-in link from inside Maple Launcher.',
    };
  }

  let displayTarget = params.redirectUri;
  try {
    const parsed = new URL(params.redirectUri);
    displayTarget =
      parsed.protocol === 'http:'
        ? `${parsed.origin}${parsed.pathname}`
        : `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    displayTarget = params.redirectUri;
  }

  return {
    ok: true,
    redirectUri: params.redirectUri,
    codeChallenge: params.codeChallenge,
    codeChallengeMethod: 'S256',
    deviceLabel: params.deviceLabel,
    state: params.state,
    displayTarget,
  };
}

export function buildLauncherCallbackUrl(
  redirectUri: string,
  code: string,
  state?: string | null,
): string {
  const target = new URL(redirectUri);
  target.searchParams.set('code', code);
  if (state && state.trim()) {
    target.searchParams.set('state', state.trim());
  }
  return target.toString();
}
