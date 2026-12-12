import type {NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';

export const SESSION_COOKIE_NAME = 'maple_session';
export const OAUTH_BIND_COOKIE_NAME = 'maple_oauth_bind';

function getRequestHostname(req: Request): string {
  const forwardedHost = req.headers['x-forwarded-host'];
  const rawHost =
    typeof forwardedHost === 'string' && forwardedHost.trim()
      ? forwardedHost.split(',')[0].trim()
      : req.headers.host ?? '';
  return rawHost.split(':')[0].trim().toLowerCase();
}

function getCookieDomain(req: Request): string | undefined {
  const hostname = getRequestHostname(req);
  if (hostname === 'mapleclient.net' || hostname.endsWith('.mapleclient.net')) {
    return 'mapleclient.net';
  }
  return undefined;
}

function isEmbeddedRequest(req: Request): boolean {
  return req.headers['x-maple-embedded'] === '1';
}

export function isHttpsContext(req: Request, config: ServerConfig): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https') {
    return true;
  }
  const hostname = getRequestHostname(req);
  const isLocalPlainHost = hostname === 'localhost' || hostname === '127.0.0.1';
  if (isLocalPlainHost) return false;
  return config.appUrl.startsWith('https://');
}

function serializeCookie(
  name: string,
  value: string,
  options: {
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'None' | 'Lax';
    partitioned?: boolean;
    domain?: string;
    maxAgeSeconds?: number;
    expiresDate?: Date;
    path?: string;
  },
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path ?? '/'}`);
  if (options.domain) parts.push(`Domain=${options.domain}`);
  if (options.httpOnly) parts.push('HttpOnly');
  if (options.maxAgeSeconds !== undefined) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`);
  }
  if (options.expiresDate) parts.push(`Expires=${options.expiresDate.toUTCString()}`);
  parts.push(`SameSite=${options.sameSite}`);
  if (options.secure) parts.push('Secure');
  if (options.secure && options.partitioned) parts.push('Partitioned');
  return parts.join('; ');
}

function appendSetCookie(res: Response, cookieHeader: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieHeader);
    return;
  }
  if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieHeader]);
    return;
  }
  res.setHeader('Set-Cookie', [String(existing), cookieHeader]);
}

export function setAuthCookie(
  req: Request,
  res: Response,
  config: ServerConfig,
  name: string,
  value: string,
  maxAgeSeconds: number,
): void {
  const https = isHttpsContext(req, config);
  const domain = getCookieDomain(req);
  const embedded = isEmbeddedRequest(req);

  if (domain) {
    appendSetCookie(
      res,
      serializeCookie(name, '', {
        httpOnly: true,
        secure: https,
        sameSite: 'Lax',
        maxAgeSeconds: 0,
        expiresDate: new Date(0),
        path: '/',
      }),
    );
  }

  const useCrossSiteNone = embedded && https;
  const usePartitioned = useCrossSiteNone && name === SESSION_COOKIE_NAME;

  const header = serializeCookie(name, value, {
    httpOnly: true,
    secure: https,
    sameSite: useCrossSiteNone ? 'None' : 'Lax',
    partitioned: usePartitioned,
    domain,
    maxAgeSeconds,
    path: '/',
  });
  appendSetCookie(res, header);
}

export function clearAuthCookie(
  req: Request,
  res: Response,
  config: ServerConfig,
  name: string,
): void {
  const https = isHttpsContext(req, config);
  const domain = getCookieDomain(req);
  const embedded = isEmbeddedRequest(req);

  appendSetCookie(
    res,
    serializeCookie(name, '', {
      httpOnly: true,
      secure: https,
      sameSite: 'Lax',
      maxAgeSeconds: 0,
      expiresDate: new Date(0),
      path: '/',
    }),
  );

  if (domain) {
    appendSetCookie(
      res,
      serializeCookie(name, '', {
        httpOnly: true,
        secure: https,
        sameSite: 'Lax',
        domain,
        maxAgeSeconds: 0,
        expiresDate: new Date(0),
        path: '/',
      }),
    );
  }

  if (embedded && https) {
    appendSetCookie(
      res,
      serializeCookie(name, '', {
        httpOnly: true,
        secure: true,
        sameSite: 'None',
        partitioned: name === SESSION_COOKIE_NAME,
        domain,
        maxAgeSeconds: 0,
        expiresDate: new Date(0),
        path: '/',
      }),
    );
  }
}

const SAFE_HOST_HEADER_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

export function resolveTrustedBaseUrl(req: Request, config: ServerConfig): string {
  const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  if (!rawHost || !SAFE_HOST_HEADER_RE.test(rawHost)) {
    return config.appUrl;
  }

  const hostLower = rawHost.toLowerCase();
  const hostname = hostLower.split(':')[0];

  let appHost = '';
  try {
    appHost = new URL(config.appUrl).host.toLowerCase();
  } catch {
    // ignore invalid appUrl
  }

  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
  const isOfficialDomain =
    hostname === 'mapleclient.net' || hostname.endsWith('.mapleclient.net');
  const matchesConfiguredAppHost = Boolean(appHost && hostLower === appHost);

  if (
    matchesConfiguredAppHost ||
    isOfficialDomain ||
    (!config.isProduction && isLocalHost)
  ) {
    const proto = isHttpsContext(req, config) ? 'https' : 'http';
    return `${proto}://${rawHost}`;
  }

  return config.appUrl;
}

function isOriginAllowed(originOrReferer: string, req: Request, config: ServerConfig): boolean {
  try {
    const parsed = new URL(originOrReferer);
    const reqHost = (req.headers.host ?? '').toLowerCase();
    const candidateHost = parsed.host.toLowerCase();
    if (reqHost && candidateHost === reqHost) return true;

    const appOrigin = new URL(config.appUrl).origin;
    if (parsed.origin === appOrigin) return true;

    if (
      parsed.hostname === 'mapleclient.net' ||
      parsed.hostname.endsWith('.mapleclient.net') ||
      (!config.isProduction &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function createCsrfMiddleware(config: ServerConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }

    const origin = req.headers.origin;
    const referer = req.headers.referer;
    if (typeof origin === 'string' && !isOriginAllowed(origin, req, config)) {
      res.status(403).json({error: 'Forbidden: cross-origin request rejected.'});
      return;
    }
    if (!origin && typeof referer === 'string' && !isOriginAllowed(referer, req, config)) {
      res.status(403).json({error: 'Forbidden: untrusted referer rejected.'});
      return;
    }

    const requestedWith = req.headers['x-requested-with'];
    if (requestedWith !== 'maple-web') {
      res.status(403).json({error: 'Missing required CSRF verification header.'});
      return;
    }

    next();
  };
}
