import type {CosmeticCategory} from './bbmodel.ts';

export const DEFAULT_MAIN_SITE_URL = 'https://mapleclient.net';
export const DEFAULT_STORE_URL = 'https://store.mapleclient.net';
export const DEFAULT_STORE_HOSTS = ['store.mapleclient.net'] as const;
export const DEFAULT_MAIN_SITE_HOSTS = ['mapleclient.net', 'www.mapleclient.net'] as const;

export type StoreCategorySlug = 'all' | CosmeticCategory | 'bundles' | 'badges';

const VALID_STORE_CATEGORIES = new Set<string>([
  'all',
  'cloaks',
  'wings',
  'hats',
  'back_items',
  'nametags',
  'pets',
  'other',
  'bundles',
  'badges',
]);

export function extractHostname(rawHostOrUrl: string | null | undefined): string {
  if (!rawHostOrUrl) return '';
  const trimmed = rawHostOrUrl.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://')) {
      return new URL(trimmed).hostname.toLowerCase();
    }
  } catch {
    return '';
  }
  const first = trimmed.split(',')[0].trim();
  if (first.startsWith('[')) {
    const closeIdx = first.indexOf(']');
    return closeIdx > 0 ? first.slice(0, closeIdx + 1) : first;
  }
  return first.split(':')[0].trim();
}

export function normalizeBaseUrl(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return fallback;
  }
}

export function parseHostList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const hosts = new Set<string>();
  for (const part of raw.split(',')) {
    const host = extractHostname(part);
    if (host) hosts.add(host);
  }
  return Array.from(hosts);
}

export function isLocalDevHostname(hostname: string): boolean {
  const host = extractHostname(hostname);
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === 'store.localhost' ||
    host === '::1' ||
    host === '[::1]'
  );
}

export function buildStoreHostSet(options: {
  storeUrl?: string | null;
  extraStoreHosts?: string[] | null;
  includeLocalDev?: boolean;
} = {}): Set<string> {
  const hosts = new Set<string>(DEFAULT_STORE_HOSTS);
  if (options.storeUrl) {
    const parsedHost = extractHostname(options.storeUrl);
    if (parsedHost && !DEFAULT_MAIN_SITE_HOSTS.includes(parsedHost as 'mapleclient.net' | 'www.mapleclient.net')) {
      hosts.add(parsedHost);
    }
  }
  for (const extra of options.extraStoreHosts ?? []) {
    const clean = extractHostname(extra);
    if (clean) hosts.add(clean);
  }
  if (options.includeLocalDev) {
    hosts.add('store.localhost');
  }
  return hosts;
}

export function isStoreHostname(
  rawHost: string | null | undefined,
  options: {
    storeUrl?: string | null;
    extraStoreHosts?: string[] | null;
    includeLocalDev?: boolean;
    surfaceHint?: string | null;
  } = {},
): boolean {
  const hostname = extractHostname(rawHost);
  if (options.includeLocalDev && options.surfaceHint === 'store') {
    return true;
  }
  if (!hostname) return false;
  const storeHosts = buildStoreHostSet(options);
  return storeHosts.has(hostname);
}

export function buildAllowedOriginHostSet(options: {
  appUrl?: string | null;
  storeUrl?: string | null;
  extraStoreHosts?: string[] | null;
} = {}): Set<string> {
  const allowed = new Set<string>([...DEFAULT_MAIN_SITE_HOSTS, ...DEFAULT_STORE_HOSTS]);
  if (options.appUrl) {
    const appHost = extractHostname(options.appUrl);
    if (appHost) allowed.add(appHost);
  }
  if (options.storeUrl) {
    const storeHost = extractHostname(options.storeUrl);
    if (storeHost) allowed.add(storeHost);
  }
  for (const extra of options.extraStoreHosts ?? []) {
    const clean = extractHostname(extra);
    if (clean) allowed.add(clean);
  }
  return allowed;
}

export function isAllowedMapleHostname(
  rawHost: string | null | undefined,
  options: {
    appUrl?: string | null;
    storeUrl?: string | null;
    extraStoreHosts?: string[] | null;
    isProduction?: boolean;
  } = {},
): boolean {
  const hostname = extractHostname(rawHost);
  if (!hostname) return false;
  const allowed = buildAllowedOriginHostSet(options);
  if (allowed.has(hostname)) return true;
  if (!options.isProduction && isLocalDevHostname(hostname)) return true;
  return false;
}

export function normalizeStoreCategorySlug(raw: string | null | undefined): StoreCategorySlug {
  if (!raw) return 'all';
  const normalized = raw.trim().toLowerCase().replace(/-/g, '_');
  if (normalized === 'capes') return 'cloaks';
  if (normalized === 'back' || normalized === 'backitems') return 'back_items';
  return VALID_STORE_CATEGORIES.has(normalized) ? (normalized as StoreCategorySlug) : 'all';
}

export function storeCategoryToUrlSlug(category: StoreCategorySlug): string {
  if (category === 'cloaks') return 'capes';
  if (category === 'back_items') return 'back-items';
  return category;
}

export function normalizeSafeSlug(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const decoded = (() => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  })()
    .trim();
  if (!decoded || decoded.length > 96 || !/^[a-zA-Z0-9._-]+$/.test(decoded)) {
    return null;
  }
  return decoded;
}

/**
 * Backend API namespaces that must NEVER be exposed on the public Store domain.
 */
export function isBlockedStoreApiPath(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return (
    p === '/api/v1/staff' ||
    p.startsWith('/api/v1/staff/') ||
    p === '/api/v1/support/agent' ||
    p.startsWith('/api/v1/support/agent/') ||
    p === '/api/v1/support/admin' ||
    p.startsWith('/api/v1/support/admin/') ||
    p === '/api/v1/discord/bot' ||
    p.startsWith('/api/v1/discord/bot/') ||
    p === '/api/v1/feedback' ||
    p.startsWith('/api/v1/feedback/') ||
    p === '/api/v1/client' ||
    p.startsWith('/api/v1/client/') ||
    p === '/api/v1/launcher' ||
    p.startsWith('/api/v1/launcher/') ||
    p === '/api/webhooks/tebex' ||
    p.startsWith('/api/webhooks/tebex/')
  );
}

/**
 * Frontend routes that do not belong on the dedicated Store domain.
 * Staff/Admin routes return 404 (never exposed); non-Store product pages redirect to main site.
 */
export function classifyStoreDomainPagePath(
  pathname: string,
): 'allow' | 'not_found' | 'redirect_main' {
  const clean = (pathname.replace(/\/+$/, '') || '/').toLowerCase();
  const root = clean.split('/').filter(Boolean)[0] ?? '';

  if (root === 'staff' || root === 'admin') {
    return 'not_found';
  }
  if (root === 'support') {
    const sub = clean.split('/').filter(Boolean)[1] ?? '';
    if (sub === 'agent' || sub === 'admin') return 'not_found';
    return 'redirect_main';
  }
  if (root === 'canopy' || root === 'feedback' || root === 'auth') {
    return 'redirect_main';
  }
  return 'allow';
}

export function buildStorePageUrl(
  baseUrl: string,
  subPath = '/',
): string {
  const cleanBase = normalizeBaseUrl(baseUrl, DEFAULT_STORE_URL);
  const cleanPath = subPath.startsWith('/') ? subPath : `/${subPath}`;
  return `${cleanBase}${cleanPath}`;
}

export function buildMainSitePageUrl(
  baseUrl: string,
  subPath = '/',
): string {
  const cleanBase = normalizeBaseUrl(baseUrl, DEFAULT_MAIN_SITE_URL);
  const cleanPath = subPath.startsWith('/') ? subPath : `/${subPath}`;
  return `${cleanBase}${cleanPath}`;
}

/**
 * Maps legacy main-site /store and /shop routes (plus query params) to their
 * canonical URL on the dedicated Store domain. Returns null for non-Store paths.
 */
export function resolveOldStoreRedirectUrl(
  pathname: string,
  search = '',
  storeBaseUrl = DEFAULT_STORE_URL,
): string | null {
  if (!pathname || /[\r\n\0\\]/.test(pathname)) return null;
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const root = (segments[0] ?? '').toLowerCase();
  if (root !== 'store' && root !== 'shop') {
    return null;
  }

  const base = normalizeBaseUrl(storeBaseUrl, DEFAULT_STORE_URL);
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rest = segments.slice(1);
  const seg0 = (rest[0] ?? '').toLowerCase();
  const seg1 = rest[1] ?? '';

  let targetPath = '/';
  if (rest.length === 0) {
    const checkoutState = params.get('checkout')?.toLowerCase();
    if (checkoutState === 'returned' || checkoutState === 'return' || checkoutState === 'success') {
      targetPath = '/checkout/return';
      params.delete('checkout');
    } else if (
      checkoutState === 'cancelled' ||
      checkoutState === 'cancel' ||
      checkoutState === 'canceled'
    ) {
      targetPath = '/checkout/cancelled';
      params.delete('checkout');
    } else {
      targetPath = '/';
    }
  } else if (seg0 === 'shards' || seg0 === 'canopy') {
    targetPath = '/shards';
  } else if (seg0 === 'category' && seg1) {
    const slug = normalizeSafeSlug(seg1);
    targetPath = slug ? `/category/${encodeURIComponent(slug)}` : '/';
  } else if (
    (seg0 === 'item' || seg0 === 'items' || seg0 === 'product') &&
    seg1
  ) {
    const slug = normalizeSafeSlug(seg1);
    targetPath = slug ? `/item/${encodeURIComponent(slug)}` : '/';
  } else if (seg0 === 'capes') {
    if (seg1) {
      const slug = normalizeSafeSlug(seg1);
      targetPath = slug ? `/item/${encodeURIComponent(slug)}` : '/category/capes';
    } else {
      targetPath = '/category/capes';
    }
  } else if (seg0 === 'checkout') {
    const sub = seg1.toLowerCase();
    if (sub === 'return' || sub === 'returned' || sub === 'success') {
      targetPath = '/checkout/return';
    } else if (sub === 'cancel' || sub === 'cancelled' || sub === 'canceled') {
      targetPath = '/checkout/cancelled';
    } else {
      targetPath = '/';
    }
  } else {
    const safeRest = rest.map((part) => normalizeSafeSlug(part)).filter((p): p is string => Boolean(p));
    targetPath = safeRest.length > 0 ? `/${safeRest.map(encodeURIComponent).join('/')}` : '/';
  }

  const queryString = params.toString();
  return `${base}${targetPath}${queryString ? `?${queryString}` : ''}`;
}
