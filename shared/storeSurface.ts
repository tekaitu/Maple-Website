import type {CosmeticCategory} from './bbmodel.ts';

export const DEFAULT_MAIN_SITE_URL = 'https://mapleclient.net';
export const DEFAULT_STORE_URL = 'https://store.mapleclient.net';
export const DEFAULT_STORE_HOSTS = ['store.mapleclient.net'] as const;
export const DEFAULT_PANEL_URL = 'https://panel.mapleclient.net';
export const DEFAULT_PANEL_HOSTS = ['panel.mapleclient.net'] as const;
export const DEFAULT_SUPPORT_URL = 'https://support.mapleclient.net';
export const DEFAULT_SUPPORT_HOSTS = ['support.mapleclient.net'] as const;
export const DEFAULT_MAIN_SITE_HOSTS = ['mapleclient.net', 'www.mapleclient.net'] as const;

export type MapleSurface = 'main' | 'store' | 'panel' | 'support';

export type StoreCategorySlug =
  | 'all'
  | CosmeticCategory
  | 'auras'
  | 'bandanas'
  | 'swords'
  | 'shields'
  | 'emotes'
  | 'bundles'
  | 'badges';

const VALID_STORE_CATEGORIES = new Set<string>([
  'all',
  'cloaks',
  'wings',
  'auras',
  'bandanas',
  'hats',
  'back_items',
  'swords',
  'shields',
  'emotes',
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
    host === 'panel.localhost' ||
    host === 'support.localhost' ||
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

export function buildPanelHostSet(options: {
  panelUrl?: string | null;
  extraPanelHosts?: string[] | null;
  includeLocalDev?: boolean;
} = {}): Set<string> {
  const hosts = new Set<string>(DEFAULT_PANEL_HOSTS);
  if (options.panelUrl) {
    const parsedHost = extractHostname(options.panelUrl);
    if (parsedHost && !DEFAULT_MAIN_SITE_HOSTS.includes(parsedHost as 'mapleclient.net' | 'www.mapleclient.net')) {
      hosts.add(parsedHost);
    }
  }
  for (const extra of options.extraPanelHosts ?? []) {
    const clean = extractHostname(extra);
    if (clean) hosts.add(clean);
  }
  if (options.includeLocalDev) {
    hosts.add('panel.localhost');
  }
  return hosts;
}

export function isPanelHostname(
  rawHost: string | null | undefined,
  options: {
    panelUrl?: string | null;
    extraPanelHosts?: string[] | null;
    includeLocalDev?: boolean;
    surfaceHint?: string | null;
  } = {},
): boolean {
  const hostname = extractHostname(rawHost);
  if (options.includeLocalDev && options.surfaceHint === 'panel') {
    return true;
  }
  if (!hostname) return false;
  const panelHosts = buildPanelHostSet(options);
  return panelHosts.has(hostname);
}

export function buildSupportHostSet(options: {
  supportUrl?: string | null;
  extraSupportHosts?: string[] | null;
  includeLocalDev?: boolean;
} = {}): Set<string> {
  const hosts = new Set<string>(DEFAULT_SUPPORT_HOSTS);
  if (options.supportUrl) {
    const parsedHost = extractHostname(options.supportUrl);
    if (parsedHost && !DEFAULT_MAIN_SITE_HOSTS.includes(parsedHost as 'mapleclient.net' | 'www.mapleclient.net')) {
      hosts.add(parsedHost);
    }
  }
  for (const extra of options.extraSupportHosts ?? []) {
    const clean = extractHostname(extra);
    if (clean) hosts.add(clean);
  }
  if (options.includeLocalDev) {
    hosts.add('support.localhost');
  }
  return hosts;
}

export function isSupportHostname(
  rawHost: string | null | undefined,
  options: {
    supportUrl?: string | null;
    extraSupportHosts?: string[] | null;
    includeLocalDev?: boolean;
    surfaceHint?: string | null;
  } = {},
): boolean {
  const hostname = extractHostname(rawHost);
  if (options.includeLocalDev && options.surfaceHint === 'support') {
    return true;
  }
  if (!hostname) return false;
  const supportHosts = buildSupportHostSet(options);
  return supportHosts.has(hostname);
}

export function resolveMapleSurface(
  rawHost: string | null | undefined,
  options: {
    storeUrl?: string | null;
    extraStoreHosts?: string[] | null;
    panelUrl?: string | null;
    extraPanelHosts?: string[] | null;
    supportUrl?: string | null;
    extraSupportHosts?: string[] | null;
    includeLocalDev?: boolean;
    surfaceHint?: string | null;
  } = {},
): MapleSurface {
  if (options.includeLocalDev && options.surfaceHint) {
    const hint = options.surfaceHint.trim().toLowerCase();
    if (hint === 'store' || hint === 'panel' || hint === 'support' || hint === 'main') {
      return hint;
    }
  }
  if (isPanelHostname(rawHost, {
    panelUrl: options.panelUrl,
    extraPanelHosts: options.extraPanelHosts,
    includeLocalDev: options.includeLocalDev,
  })) {
    return 'panel';
  }
  if (isSupportHostname(rawHost, {
    supportUrl: options.supportUrl,
    extraSupportHosts: options.extraSupportHosts,
    includeLocalDev: options.includeLocalDev,
  })) {
    return 'support';
  }
  if (isStoreHostname(rawHost, {
    storeUrl: options.storeUrl,
    extraStoreHosts: options.extraStoreHosts,
    includeLocalDev: options.includeLocalDev,
  })) {
    return 'store';
  }
  return 'main';
}

export function buildAllowedOriginHostSet(options: {
  appUrl?: string | null;
  storeUrl?: string | null;
  extraStoreHosts?: string[] | null;
  panelUrl?: string | null;
  extraPanelHosts?: string[] | null;
  supportUrl?: string | null;
  extraSupportHosts?: string[] | null;
} = {}): Set<string> {
  const allowed = new Set<string>([
    ...DEFAULT_MAIN_SITE_HOSTS,
    ...DEFAULT_STORE_HOSTS,
    ...DEFAULT_PANEL_HOSTS,
    ...DEFAULT_SUPPORT_HOSTS,
  ]);
  for (const candidateUrl of [options.appUrl, options.storeUrl, options.panelUrl, options.supportUrl]) {
    if (candidateUrl) {
      const host = extractHostname(candidateUrl);
      if (host) allowed.add(host);
    }
  }
  for (const extraList of [options.extraStoreHosts, options.extraPanelHosts, options.extraSupportHosts]) {
    for (const extra of extraList ?? []) {
      const clean = extractHostname(extra);
      if (clean) allowed.add(clean);
    }
  }
  return allowed;
}

export function isAllowedMapleHostname(
  rawHost: string | null | undefined,
  options: {
    appUrl?: string | null;
    storeUrl?: string | null;
    extraStoreHosts?: string[] | null;
    panelUrl?: string | null;
    extraPanelHosts?: string[] | null;
    supportUrl?: string | null;
    extraSupportHosts?: string[] | null;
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
  if (normalized === 'capes' || normalized === 'cloak') return 'cloaks';
  if (normalized === 'headwear') return 'hats';
  if (normalized === 'back' || normalized === 'backitems' || normalized === 'bodywear') {
    return 'back_items';
  }
  if (normalized === 'weapon' || normalized === 'weapons') return 'swords';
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
    p.startsWith('/api/webhooks/tebex/') ||
    p === '/api/v1/partnerships' ||
    p.startsWith('/api/v1/partnerships/')
  );
}

/**
 * Backend API namespaces that must NOT be exposed on the Staff Panel domain.
 * Keeps /api/v1/staff/*, /api/v1/support/*, /api/v1/auth/*, /api/v1/store/*, /api/v1/feedback/* available.
 */
export function isBlockedPanelApiPath(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return (
    p === '/api/v1/discord/bot' ||
    p.startsWith('/api/v1/discord/bot/') ||
    p === '/api/v1/client' ||
    p.startsWith('/api/v1/client/') ||
    p === '/api/v1/launcher' ||
    p.startsWith('/api/v1/launcher/') ||
    p === '/api/webhooks/tebex' ||
    p.startsWith('/api/webhooks/tebex/')
  );
}

/**
 * Backend API namespaces that must NEVER be exposed on the Support Center domain.
 * Keeps /api/v1/support/*, /api/v1/auth/*, and /api/health available.
 */
export function isBlockedSupportApiPath(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return (
    p === '/api/v1/staff' ||
    p.startsWith('/api/v1/staff/') ||
    p === '/api/v1/discord/bot' ||
    p.startsWith('/api/v1/discord/bot/') ||
    p === '/api/v1/feedback' ||
    p.startsWith('/api/v1/feedback/') ||
    p === '/api/v1/client' ||
    p.startsWith('/api/v1/client/') ||
    p === '/api/v1/launcher' ||
    p.startsWith('/api/v1/launcher/') ||
    p === '/api/webhooks/tebex' ||
    p.startsWith('/api/webhooks/tebex/') ||
    p === '/api/v1/partnerships' ||
    p.startsWith('/api/v1/partnerships/')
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

export function classifyPanelDomainPagePath(
  pathname: string,
): 'allow' | 'not_found' | 'redirect_main' | 'redirect_store' | 'redirect_support' {
  const clean = (pathname.replace(/\/+$/, '') || '/').toLowerCase();
  const root = clean.split('/').filter(Boolean)[0] ?? '';

  if (!root || root === 'staff' || root === 'panel' || root === 'admin' || root === 'account' || root === 'partnerships') {
    return 'allow';
  }
  if (
    root === 'store' ||
    root === 'shop' ||
    root === 'shards' ||
    root === 'canopy' ||
    root === 'maple-plus' ||
    root === 'mapleplus'
  ) {
    return 'redirect_store';
  }
  if (root === 'support') {
    return 'redirect_support';
  }
  if (root === 'feedback' || root === 'auth') {
    return 'redirect_main';
  }
  return 'not_found';
}

export function classifySupportDomainPagePath(
  pathname: string,
): 'allow' | 'not_found' | 'redirect_main' | 'redirect_store' | 'redirect_panel' {
  const clean = (pathname.replace(/\/+$/, '') || '/').toLowerCase();
  const root = clean.split('/').filter(Boolean)[0] ?? '';

  if (
    !root ||
    root === 'support' ||
    root === 'requests' ||
    root === 'articles' ||
    root === 'agent' ||
    root === 'admin' ||
    root === 'account'
  ) {
    return 'allow';
  }
  if (root === 'staff' || root === 'panel') {
    return 'not_found';
  }
  if (
    root === 'store' ||
    root === 'shop' ||
    root === 'shards' ||
    root === 'canopy' ||
    root === 'maple-plus' ||
    root === 'mapleplus'
  ) {
    return 'redirect_store';
  }
  if (root === 'feedback' || root === 'auth') {
    return 'redirect_main';
  }
  return 'not_found';
}

export function buildStorePageUrl(
  baseUrl: string,
  subPath = '/',
): string {
  const cleanBase = normalizeBaseUrl(baseUrl, DEFAULT_STORE_URL);
  const cleanPath = subPath.startsWith('/') ? subPath : `/${subPath}`;
  return `${cleanBase}${cleanPath}`;
}

export function buildPanelPageUrl(
  baseUrl: string,
  subPath = '/',
): string {
  const cleanBase = normalizeBaseUrl(baseUrl, DEFAULT_PANEL_URL);
  const cleanPath = subPath.startsWith('/') ? subPath : `/${subPath}`;
  return `${cleanBase}${cleanPath}`;
}

export function buildSupportPageUrl(
  baseUrl: string,
  subPath = '/',
): string {
  const cleanBase = normalizeBaseUrl(baseUrl, DEFAULT_SUPPORT_URL);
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
  } else if (seg0 === 'maple-plus' || seg0 === 'mapleplus') {
    targetPath = '/maple-plus';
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

/**
 * Maps legacy main-site /panel, /staff, and /admin routes (plus query params)
 * to their canonical URL on the dedicated Staff Panel domain.
 */
export function resolveOldPanelRedirectUrl(
  pathname: string,
  search = '',
  panelBaseUrl = DEFAULT_PANEL_URL,
): string | null {
  if (!pathname || /[\r\n\0\\]/.test(pathname)) return null;
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const root = (segments[0] ?? '').toLowerCase();
  if (root !== 'panel' && root !== 'staff' && root !== 'admin') {
    return null;
  }

  const base = normalizeBaseUrl(panelBaseUrl, DEFAULT_PANEL_URL);
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const safeRest = segments
    .slice(1)
    .map((part) => normalizeSafeSlug(part))
    .filter((p): p is string => Boolean(p));
  const targetPath = safeRest.length > 0 ? `/${safeRest.map(encodeURIComponent).join('/')}` : '/';
  const queryString = params.toString();
  return `${base}${targetPath}${queryString ? `?${queryString}` : ''}`;
}

/**
 * Maps legacy main-site /support routes (plus deep links and query params)
 * to their canonical URL on the dedicated Support Center domain.
 */
export function resolveOldSupportRedirectUrl(
  pathname: string,
  search = '',
  supportBaseUrl = DEFAULT_SUPPORT_URL,
): string | null {
  if (!pathname || /[\r\n\0\\]/.test(pathname)) return null;
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const root = (segments[0] ?? '').toLowerCase();
  if (root !== 'support') {
    return null;
  }

  const base = normalizeBaseUrl(supportBaseUrl, DEFAULT_SUPPORT_URL);
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const safeRest = segments
    .slice(1)
    .map((part) => normalizeSafeSlug(part))
    .filter((p): p is string => Boolean(p));
  const targetPath = safeRest.length > 0 ? `/${safeRest.map(encodeURIComponent).join('/')}` : '/';
  const queryString = params.toString();
  return `${base}${targetPath}${queryString ? `?${queryString}` : ''}`;
}
