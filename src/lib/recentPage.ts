import type {ParsedRoute} from './router';
import {getMainSiteAbsoluteUrl} from './surface';

export interface RecentPageEntry {
  label: string;
  url: string;
}

const STORAGE_KEY = 'maple_recent_page_v1';

export function resolveRouteLabel(route: ParsedRoute): string | null {
  switch (route.page) {
    case 'home':
      return 'Home';
    case 'dashboard':
      return 'Dashboard';
    case 'team':
      return 'Team';
    case 'account':
      return 'Account';
    case 'uninstall_feedback':
      return 'Feedback';
    case 'shards':
      return 'Shards';
    case 'store':
      return 'Store';
    case 'support':
      return 'Support';
    default:
      return null;
  }
}

export function recordRecentMainPage(route: ParsedRoute, url: string): void {
  if (typeof window === 'undefined') return;
  if (route.page === 'store' || route.page === 'support' || route.page === 'shards') {
    return;
  }
  const label = resolveRouteLabel(route);
  if (!label) return;
  try {
    const entry: RecentPageEntry = {label, url};
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage errors in private mode.
  }
}

export function readRecentPage(fallbackLabel = 'Home', fallbackUrl?: string): RecentPageEntry {
  const defaultUrl = fallbackUrl ?? getMainSiteAbsoluteUrl('/');
  if (typeof window === 'undefined') {
    return {label: fallbackLabel, url: defaultUrl};
  }
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RecentPageEntry>;
      if (typeof parsed.label === 'string' && parsed.label.trim() && typeof parsed.url === 'string' && parsed.url.trim()) {
        return {label: parsed.label.trim(), url: parsed.url.trim()};
      }
    }
  } catch {
    // Ignore parse errors.
  }

  try {
    if (document.referrer) {
      const ref = new URL(document.referrer);
      const path = ref.pathname.toLowerCase();
      if (ref.hostname === window.location.hostname || ref.hostname.endsWith('mapleclient.net')) {
        if (path.startsWith('/dashboard')) return {label: 'Dashboard', url: ref.href};
        if (path.startsWith('/team')) return {label: 'Team', url: ref.href};
        if (path.startsWith('/account')) return {label: 'Account', url: ref.href};
        if (path.startsWith('/feedback')) return {label: 'Feedback', url: ref.href};
        if (path.startsWith('/store') || ref.hostname.startsWith('store.')) return {label: 'Store', url: ref.href};
        if (path.startsWith('/support') || ref.hostname.startsWith('support.')) return {label: 'Support', url: ref.href};
        return {label: 'Home', url: ref.href};
      }
    }
  } catch {
    // Ignore malformed referrer.
  }

  return {label: fallbackLabel, url: defaultUrl};
}
