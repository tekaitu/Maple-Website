export const THEME_STORAGE_KEY = 'maple_theme_v1';
export const THEME_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 365; // 1 year

export type ThemePreference = 'dark' | 'light';

/**
 * Returns the shared parent cookie domain when running on mapleclient.net or any
 * of its subdomains so dark/light mode follows users seamlessly across the main
 * site, store, support, and staff panel. Returns null on localhost/preview hosts.
 */
export function resolveThemeCookieDomain(hostname: string): string | null {
  const clean = hostname.trim().toLowerCase().replace(/:\d+$/, '');
  if (!clean) return null;
  if (clean === 'mapleclient.net' || clean.endsWith('.mapleclient.net')) {
    return '.mapleclient.net';
  }
  return null;
}

export function parseThemePreferenceFromCookie(cookieString: string): ThemePreference | null {
  if (!cookieString) return null;
  const parts = cookieString.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex < 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key !== THEME_STORAGE_KEY) continue;
    const raw = part.slice(eqIndex + 1).trim().toLowerCase();
    if (raw === 'dark' || raw === 'light') return raw;
  }
  return null;
}

export function resolveInitialTheme(input: {
  cookieString?: string | null;
  localStorageValue?: string | null;
  hasDarkClass?: boolean;
}): boolean {
  const fromCookie = parseThemePreferenceFromCookie(input.cookieString ?? '');
  if (fromCookie !== null) return fromCookie === 'dark';

  const fromStorage = (input.localStorageValue ?? '').trim().toLowerCase();
  if (fromStorage === 'dark') return true;
  if (fromStorage === 'light') return false;

  return Boolean(input.hasDarkClass);
}

export function buildThemeCookieString(
  preference: ThemePreference,
  hostname: string,
  protocol: string,
): string {
  const segments = [
    `${THEME_STORAGE_KEY}=${preference}`,
    'Path=/',
    `Max-Age=${THEME_COOKIE_MAX_AGE_SEC}`,
    'SameSite=Lax',
  ];
  const domain = resolveThemeCookieDomain(hostname);
  if (domain) {
    segments.push(`Domain=${domain}`);
  }
  if (protocol === 'https:') {
    segments.push('Secure');
  }
  return segments.join('; ');
}

export function readCurrentThemePreference(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  let storageValue: string | null = null;
  try {
    storageValue = window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    storageValue = null;
  }
  return resolveInitialTheme({
    cookieString: document.cookie,
    localStorageValue: storageValue,
    hasDarkClass: document.documentElement.classList.contains('dark'),
  });
}

export function persistThemePreference(isDark: boolean): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const preference: ThemePreference = isDark ? 'dark' : 'light';
  document.documentElement.classList.toggle('dark', isDark);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Ignore storage write errors in restricted browsing modes
  }
  try {
    document.cookie = buildThemeCookieString(
      preference,
      window.location.hostname,
      window.location.protocol,
    );
  } catch {
    // Ignore cookie write errors in restricted browsing modes
  }
}
