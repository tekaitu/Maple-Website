export type PageRoute = 'home' | 'shards' | 'account';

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
  if (root === 'shards' || root === 'canopy') {
    return {page: 'shards', accountTab: 'overview', hash};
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
  if (page === 'account') {
    return accountTab === 'overview' ? '/account' : `/account/${accountTab}`;
  }
  return '/shards';
}
