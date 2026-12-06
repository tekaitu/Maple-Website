export type PageRoute = 'home' | 'store' | 'account' | 'support' | 'staff';

export type AccountSubPage = 'overview' | 'wallet' | 'minecraft' | 'discord' | 'security';

export type SupportSubView =
  | 'home'
  | 'new_request'
  | 'my_requests'
  | 'request_detail'
  | 'article'
  | 'agent'
  | 'admin';

export interface ParsedRoute {
  page: PageRoute;
  accountTab: AccountSubPage;
  supportView: SupportSubView;
  supportTicketId?: string;
  supportArticleSlug?: string;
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
    return {page: 'home', accountTab: 'overview', supportView: 'home', hash};
  }

  const root = segments[0].toLowerCase();
  if (root === 'store' || root === 'shop') {
    return {page: 'store', accountTab: 'overview', supportView: 'home', hash};
  }

  if (root === 'support') {
    const seg1 = segments[1]?.toLowerCase() ?? '';
    const seg2 = segments[2] ?? '';
    if (seg1 === 'requests') {
      if (seg2.toLowerCase() === 'new') {
        return {page: 'support', accountTab: 'overview', supportView: 'new_request', hash};
      }
      if (seg2) {
        return {
          page: 'support',
          accountTab: 'overview',
          supportView: 'request_detail',
          supportTicketId: decodeURIComponent(seg2),
          hash,
        };
      }
      return {page: 'support', accountTab: 'overview', supportView: 'my_requests', hash};
    }
    if (seg1 === 'articles' && seg2) {
      return {
        page: 'support',
        accountTab: 'overview',
        supportView: 'article',
        supportArticleSlug: decodeURIComponent(seg2),
        hash,
      };
    }
    if (seg1 === 'agent') {
      return {page: 'support', accountTab: 'overview', supportView: 'agent', hash};
    }
    if (seg1 === 'admin') {
      return {page: 'support', accountTab: 'overview', supportView: 'admin', hash};
    }
    return {page: 'support', accountTab: 'overview', supportView: 'home', hash};
  }

  if (root === 'staff' || root === 'admin') {
    return {page: 'staff', accountTab: 'overview', supportView: 'home', hash};
  }

  if (root === 'account') {
    const sub = segments[1]?.toLowerCase() as AccountSubPage | undefined;
    const accountTab = sub && VALID_ACCOUNT_TABS.includes(sub) ? sub : 'overview';
    return {page: 'account', accountTab, supportView: 'home', hash};
  }

  return {page: 'home', accountTab: 'overview', supportView: 'home', hash};
}

export function buildPath(
  page: PageRoute,
  accountTab: AccountSubPage = 'overview',
  supportSubPath = '',
): string {
  if (page === 'home') return '/';
  if (page === 'store') return '/store';
  if (page === 'support') {
    const cleaned = supportSubPath.replace(/^\/+/, '');
    return cleaned ? `/support/${cleaned}` : '/support';
  }
  if (page === 'staff') return '/staff';
  return accountTab === 'overview' ? '/account' : `/account/${accountTab}`;
}

export function parseInternalTargetPath(rawPath: string): {
  page: PageRoute;
  accountTab: AccountSubPage;
  hash: string;
} {
  const safe = rawPath.startsWith('/') && !rawPath.startsWith('//') ? rawPath : '/store';
  const hashIdx = safe.indexOf('#');
  const pathname = hashIdx >= 0 ? safe.slice(0, hashIdx) || '/' : safe;
  const hash = hashIdx >= 0 ? safe.slice(hashIdx) : '';
  const parsed = parseLocation(pathname, hash);
  return {
    page: parsed.page,
    accountTab: parsed.accountTab,
    hash: parsed.hash,
  };
}
