import type {NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import {
  DEFAULT_MAIN_SITE_HOSTS,
  DEFAULT_PANEL_HOSTS,
  DEFAULT_STORE_HOSTS,
  DEFAULT_SUPPORT_HOSTS,
  extractHostname,
  isAllowedMapleHostname,
  isPanelHostname,
  isStoreHostname,
  isSupportHostname,
} from '../../shared/storeSurface.ts';

export const SESSION_COOKIE_NAME = 'maple_session';
export const OAUTH_BIND_COOKIE_NAME = 'maple_oauth_bind';

const SHARED_SESSION_HOSTS = new Set<string>([
  ...DEFAULT_MAIN_SITE_HOSTS,
  ...DEFAULT_STORE_HOSTS,
  ...DEFAULT_PANEL_HOSTS,
  ...DEFAULT_SUPPORT_HOSTS,
]);

export function getRequestHostname(req: Request): string {
  const forwardedHost = req.headers['x-forwarded-host'];
  const rawHost =
    typeof forwardedHost === 'string' && forwardedHost.trim()
      ? forwardedHost.split(',')[0].trim()
      : req.headers.host ?? '';
  return extractHostname(rawHost);
}

export function isStoreRequest(req: Request, config: ServerConfig): boolean {
  const hostname = getRequestHostname(req);
  const surfaceHint =
    !config.isProduction && typeof req.headers['x-maple-surface'] === 'string'
      ? req.headers['x-maple-surface'].trim().toLowerCase()
      : null;
  return isStoreHostname(hostname, {
    storeUrl: config.storeUrl,
    extraStoreHosts: config.storeHosts,
    includeLocalDev: !config.isProduction,
    surfaceHint,
  });
}

export function isPanelRequest(req: Request, config: ServerConfig): boolean {
  const hostname = getRequestHostname(req);
  const surfaceHint =
    !config.isProduction && typeof req.headers['x-maple-surface'] === 'string'
      ? req.headers['x-maple-surface'].trim().toLowerCase()
      : null;
  return isPanelHostname(hostname, {
    panelUrl: config.panelUrl,
    extraPanelHosts: config.panelHosts,
    includeLocalDev: !config.isProduction,
    surfaceHint,
  });
}

export function isSupportRequest(req: Request, config: ServerConfig): boolean {
  const hostname = getRequestHostname(req);
  const surfaceHint =
    !config.isProduction && typeof req.headers['x-maple-surface'] === 'string'
      ? req.headers['x-maple-surface'].trim().toLowerCase()
      : null;
  return isSupportHostname(hostname, {
    supportUrl: config.supportUrl,
    extraSupportHosts: config.supportHosts,
    includeLocalDev: !config.isProduction,
    surfaceHint,
  });
}

function getCookieDomain(req: Request, cookieName: string, config?: ServerConfig): string | undefined {
  // Keep temporary OAuth binding cookie strictly host-only (never shared across subdomains).
  if (cookieName === OAUTH_BIND_COOKIE_NAME) {
    return undefined;
  }
  const hostname = getRequestHostname(req);
  if (SHARED_SESSION_HOSTS.has(hostname)) {
    return 'mapleclient.net';
  }
  const configuredSubdomainMatch =
    config?.storeHosts?.includes(hostname) ||
    config?.panelHosts?.includes(hostname) ||
    config?.supportHosts?.includes(hostname);
  if (configuredSubdomainMatch && hostname.endsWith('.mapleclient.net')) {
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
  const isLocalPlainHost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === 'store.localhost' ||
    hostname === 'panel.localhost' ||
    hostname === 'support.localhost';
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
  const domain = getCookieDomain(req, name, config);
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
  const domain = getCookieDomain(req, name, config);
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
  const forwardedHost = req.headers['x-forwarded-host'];
  const rawHost = (
    typeof forwardedHost === 'string' && forwardedHost.trim()
      ? forwardedHost.split(',')[0].trim()
      : typeof req.headers.host === 'string'
        ? req.headers.host.trim()
        : ''
  );
  if (!rawHost || !SAFE_HOST_HEADER_RE.test(rawHost)) {
    return config.appUrl;
  }

  if (
    isAllowedMapleHostname(rawHost, {
      appUrl: config.appUrl,
      storeUrl: config.storeUrl,
      extraStoreHosts: config.storeHosts,
      panelUrl: config.panelUrl,
      extraPanelHosts: config.panelHosts,
      supportUrl: config.supportUrl,
      extraSupportHosts: config.supportHosts,
      isProduction: config.isProduction,
    })
  ) {
    const proto = isHttpsContext(req, config) ? 'https' : 'http';
    return `${proto}://${rawHost}`;
  }

  return config.appUrl;
}

export function isOriginAllowed(originOrReferer: string, req: Request, config: ServerConfig): boolean {
  try {
    const parsed = new URL(originOrReferer);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const reqHost = (req.headers.host ?? '').toLowerCase();
    const candidateHost = parsed.host.toLowerCase();
    if (reqHost && candidateHost === reqHost) return true;

    const appOrigin = new URL(config.appUrl).origin;
    if (parsed.origin === appOrigin) return true;

    for (const configuredUrl of [config.storeUrl, config.panelUrl, config.supportUrl]) {
      if (configuredUrl) {
        try {
          if (parsed.origin === new URL(configuredUrl).origin) return true;
        } catch {
          // ignore invalid configured URL
        }
      }
    }

    // Only allow HTTPS in production for cross-origin Maple hosts.
    if (config.isProduction && parsed.protocol !== 'https:') {
      return false;
    }

    return isAllowedMapleHostname(parsed.hostname, {
      appUrl: config.appUrl,
      storeUrl: config.storeUrl,
      extraStoreHosts: config.storeHosts,
      panelUrl: config.panelUrl,
      extraPanelHosts: config.panelHosts,
      supportUrl: config.supportUrl,
      extraSupportHosts: config.supportHosts,
      isProduction: config.isProduction,
    });
  } catch {
    return false;
  }
}

export function createCorsMiddleware(config: ServerConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.trim()) {
      if (isOriginAllowed(origin, req, config)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader(
          'Access-Control-Allow-Methods',
          'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        );
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, X-Requested-With, X-Maple-Embedded, X-Maple-Surface',
        );
        if (req.method.toUpperCase() === 'OPTIONS') {
          res.status(204).end();
          return;
        }
      } else if (req.method.toUpperCase() === 'OPTIONS') {
        res.status(403).end();
        return;
      }
    }
    next();
  };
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
