import type {NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';

export const SESSION_COOKIE_NAME = 'maple_session';
export const OAUTH_BIND_COOKIE_NAME = 'maple_oauth_bind';

export function isHttpsContext(req: Request, config: ServerConfig): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https') {
    return true;
  }
  const host = req.headers.host ?? '';
  const isLocalPlainHost =
    host.startsWith('localhost:') ||
    host === 'localhost' ||
    host.startsWith('127.0.0.1:') ||
    host === '127.0.0.1';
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
    maxAgeSeconds?: number;
    expiresDate?: Date;
    path?: string;
  },
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path ?? '/'}`);
  if (options.httpOnly) parts.push('HttpOnly');
  if (options.maxAgeSeconds !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`);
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
  const header = serializeCookie(name, value, {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'None' : 'Lax',
    partitioned: https,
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
  const header = serializeCookie(name, '', {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'None' : 'Lax',
    partitioned: https,
    maxAgeSeconds: 0,
    expiresDate: new Date(0),
    path: '/',
  });
  appendSetCookie(res, header);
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
      parsed.hostname.endsWith('.vercel.app') ||
      parsed.hostname.endsWith('.run.app') ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1'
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
