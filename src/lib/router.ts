export type PageRoute = 'home' | 'store' | 'account' | 'support' | 'staff';

export type AccountSubPage = 'overview' | 'wallet' | 'minecraft' | 'discord' | 'security';

export interface ParsedRoute {
  page: PageRoute;
  accountTab: AccountSubPage;
  hash: string;
}

const VALID_ACCOUNT_TABS: AccountSubPage[] = [
  'overview',
  'wallet',
  'minecraft',
  'discord',
  'security',
];

export function isShardsLegacyPath(pathname = window.location.pathname): boolean {
  const cleanPath = pathname.replace(/\/+$/, '').toLowerCase();
  return cleanPath === '/shards' || cleanPath === '/canopy';
}

export function parseLocation(
  pathname = window.location.pathname,
  hash = window.location.hash,
): ParsedRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);

  if (segments.length === 0) {
    return {page: 'home', accountTab: 'overview', hash};
  }

  const root = segments[0].toLowerCase();
  if (root === 'store' || root === 'shop') {
    return {page: 'store', accountTab: 'overview', hash};
  }

  if (root === 'support') {
    return {page: 'support', accountTab: 'overview', hash};
  }

  if (root === 'staff' || root === 'admin') {
    return {page: 'staff', accountTab: 'overview', hash};
  }

  if (root === 'account') {
    const sub = segments[1]?.toLowerCase() as AccountSubPage | undefined;
    const accountTab = sub && VALID_ACCOUNT_TABS.includes(sub) ? sub : 'overview';
    return {page: 'account', accountTab, hash};
  }

  return {page: 'home', accountTab: 'overview', hash};
}

export function buildPath(page: PageRoute, accountTab: AccountSubPage = 'overview'): string {
  if (page === 'home') return '/';
  if (page === 'store') return '/store';
  if (page === 'support') return '/support';
  if (page === 'staff') return '/staff';
  return accountTab === 'overview' ? '/account' : `/account/${accountTab}`;
}
