import {
  buildMainSitePageUrl,
  buildPanelPageUrl,
  buildStorePageUrl,
  buildSupportPageUrl,
  DEFAULT_MAIN_SITE_URL,
  DEFAULT_PANEL_URL,
  DEFAULT_STORE_URL,
  DEFAULT_SUPPORT_URL,
  isAllowedMapleHostname,
  isLocalDevHostname,
  type MapleSurface,
  normalizeBaseUrl,
  parseHostList,
  resolveMapleSurface,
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

export function getConfiguredPanelBaseUrl(): string {
  return normalizeBaseUrl(readViteEnv('VITE_PANEL_URL'), DEFAULT_PANEL_URL);
}

export function getConfiguredSupportBaseUrl(): string {
  return normalizeBaseUrl(readViteEnv('VITE_SUPPORT_URL'), DEFAULT_SUPPORT_URL);
}

export function getConfiguredMainSiteBaseUrl(): string {
  return normalizeBaseUrl(readViteEnv('VITE_MAIN_SITE_URL'), DEFAULT_MAIN_SITE_URL);
}

export function getConfiguredExtraStoreHosts(): string[] {
  return parseHostList(readViteEnv('VITE_STORE_HOSTS'));
}

export function getConfiguredExtraPanelHosts(): string[] {
  return parseHostList(readViteEnv('VITE_PANEL_HOSTS'));
}

export function getConfiguredExtraSupportHosts(): string[] {
  return parseHostList(readViteEnv('VITE_SUPPORT_HOSTS'));
}

export function getCurrentMapleSurface(): MapleSurface {
  if (typeof window === 'undefined') return 'main';
  const params = new URLSearchParams(window.location.search);
  const allowLocal = isDevBuild || isLocalDevHostname(window.location.hostname);
  const surfaceHint = allowLocal ? params.get('surface')?.toLowerCase() ?? null : null;
  return resolveMapleSurface(window.location.hostname, {
    storeUrl: getConfiguredStoreBaseUrl(),
    extraStoreHosts: getConfiguredExtraStoreHosts(),
    panelUrl: getConfiguredPanelBaseUrl(),
    extraPanelHosts: getConfiguredExtraPanelHosts(),
    supportUrl: getConfiguredSupportBaseUrl(),
    extraSupportHosts: getConfiguredExtraSupportHosts(),
    includeLocalDev: allowLocal,
    surfaceHint,
  });
}

export function isCurrentSurfaceStore(): boolean {
  return getCurrentMapleSurface() === 'store';
}

export function isCurrentSurfacePanel(): boolean {
  return getCurrentMapleSurface() === 'panel';
}

export function isCurrentSurfaceSupport(): boolean {
  return getCurrentMapleSurface() === 'support';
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
      panelUrl: getConfiguredPanelBaseUrl(),
      extraPanelHosts: getConfiguredExtraPanelHosts(),
      supportUrl: getConfiguredSupportBaseUrl(),
      extraSupportHosts: getConfiguredExtraSupportHosts(),
      isProduction: !allowLocal,
    });
  } catch {
    return false;
  }
}

export function getStoreAbsoluteUrl(subPath = '/'): string {
  return buildStorePageUrl(getConfiguredStoreBaseUrl(), subPath);
}

export function getPanelAbsoluteUrl(subPath = '/'): string {
  return buildPanelPageUrl(getConfiguredPanelBaseUrl(), subPath);
}

export function getSupportAbsoluteUrl(subPath = '/'): string {
  return buildSupportPageUrl(getConfiguredSupportBaseUrl(), subPath);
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

export function getPanelAccountSignInUrl(returnPathOnPanel = '/'): string {
  const safeReturn = returnPathOnPanel.startsWith('/') ? returnPathOnPanel : '/';
  if (typeof window !== 'undefined' && isLocalDevHostname(window.location.hostname)) {
    return `/account?returnTo=${encodeURIComponent(safeReturn)}`;
  }
  const returnAbs = buildPanelPageUrl(window.location.origin, safeReturn);
  return getMainSiteAbsoluteUrl(`/account?returnTo=${encodeURIComponent(returnAbs)}`);
}

export function getSupportAccountSignInUrl(returnPathOnSupport = '/'): string {
  const safeReturn = returnPathOnSupport.startsWith('/') ? returnPathOnSupport : '/';
  if (typeof window !== 'undefined' && isLocalDevHostname(window.location.hostname)) {
    return `/account?returnTo=${encodeURIComponent(safeReturn)}`;
  }
  const returnAbs = buildSupportPageUrl(window.location.origin, safeReturn);
  return getMainSiteAbsoluteUrl(`/account?returnTo=${encodeURIComponent(returnAbs)}`);
}

export function openMaplePlusSection(
  navigate: (page: 'maple_plus') => void,
  options: {isSupportSurface?: boolean; isPanelSurface?: boolean} = {},
): void {
  if (options.isSupportSurface || options.isPanelSurface) {
    window.location.assign(getStoreAbsoluteUrl('/maple-plus'));
    return;
  }
  navigate('maple_plus');
}

