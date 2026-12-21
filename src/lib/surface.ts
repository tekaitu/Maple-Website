import {
  buildMainSitePageUrl,
  buildStorePageUrl,
  DEFAULT_MAIN_SITE_URL,
  DEFAULT_STORE_URL,
  isAllowedMapleHostname,
  isLocalDevHostname,
  isStoreHostname,
  normalizeBaseUrl,
  parseHostList,
} from '../../shared/storeSurface';

const envMeta = (import.meta as unknown as {env?: Record<string, string | boolean | undefined>}).env ?? {};

function readViteEnv(key: string): string | null {
  const val = envMeta[key];
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

const isDevBuild = Boolean(envMeta.DEV);

export function getConfiguredStoreBaseUrl(): string {
  return normalizeBaseUrl(readViteEnv('VITE_STORE_URL'), DEFAULT_STORE_URL);
}

export function getConfiguredMainSiteBaseUrl(): string {
  return normalizeBaseUrl(readViteEnv('VITE_MAIN_SITE_URL'), DEFAULT_MAIN_SITE_URL);
}

export function getConfiguredExtraStoreHosts(): string[] {
  return parseHostList(readViteEnv('VITE_STORE_HOSTS'));
}

export function isCurrentSurfaceStore(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const surfaceHint =
    (isDevBuild || isLocalDevHostname(window.location.hostname))
      ? params.get('surface')?.toLowerCase() ?? null
      : null;
  return isStoreHostname(window.location.hostname, {
    storeUrl: getConfiguredStoreBaseUrl(),
    extraStoreHosts: getConfiguredExtraStoreHosts(),
    includeLocalDev: isDevBuild || isLocalDevHostname(window.location.hostname),
    surfaceHint,
  });
}

export function isAllowedCrossSubdomainOrigin(origin: string): boolean {
  if (typeof window !== 'undefined' && origin === window.location.origin) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const allowLocal = isDevBuild || (typeof window !== 'undefined' && isLocalDevHostname(window.location.hostname));
    if (!allowLocal && parsed.protocol !== 'https:') return false;
    return isAllowedMapleHostname(parsed.hostname, {
      appUrl: getConfiguredMainSiteBaseUrl(),
      storeUrl: getConfiguredStoreBaseUrl(),
      extraStoreHosts: getConfiguredExtraStoreHosts(),
      isProduction: !allowLocal,
    });
  } catch {
    return false;
  }
}

export function getStoreAbsoluteUrl(subPath = '/'): string {
  return buildStorePageUrl(getConfiguredStoreBaseUrl(), subPath);
}

export function getMainSiteAbsoluteUrl(subPath = '/'): string {
  return buildMainSitePageUrl(getConfiguredMainSiteBaseUrl(), subPath);
}

export function getStoreAccountSignInUrl(returnPathOnStore: string): string {
  const safeReturn = returnPathOnStore.startsWith('/') ? returnPathOnStore : '/';
  if (typeof window !== 'undefined' && isLocalDevHostname(window.location.hostname)) {
    return `/account?returnTo=${encodeURIComponent(safeReturn)}`;
  }
  const returnAbs = buildStorePageUrl(window.location.origin, safeReturn);
  return getMainSiteAbsoluteUrl(`/account?returnTo=${encodeURIComponent(returnAbs)}`);
}
