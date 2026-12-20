export type PageRoute =
  | 'home'
  | 'store'
  | 'shards'
  | 'account'
  | 'support'
  | 'staff'
  | 'launcher_handoff'
  | 'uninstall_feedback';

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

export function normalizeSafeReturnTo(rawReturnTo: string | null | undefined): string | null {
  if (!rawReturnTo) return null;
  const trimmed = rawReturnTo.trim();
  if (!trimmed || trimmed.startsWith('//') || /[\r\n\0\\]/.test(trimmed)) {
    return null;
  }
  if (trimmed === '/support' || trimmed.startsWith('/support/')) {
    return trimmed;
  }
  if (trimmed === '/store' || trimmed === '/shards' || trimmed === 'maple-plus') {
    return trimmed;
  }
  if (
    trimmed === '/auth/launcher-handoff' ||
    trimmed.startsWith('/auth/launcher-handoff?') ||
    trimmed.startsWith('/auth/launcher-handoff/')
  ) {
    const qIdx = trimmed.indexOf('?');
    const pathOnly = (qIdx >= 0 ? trimmed.slice(0, qIdx) : trimmed).replace(/\/+$/, '');
    if (pathOnly !== '/auth/launcher-handoff') {
      return null;
    }
    return qIdx >= 0 ? `/auth/launcher-handoff${trimmed.slice(qIdx)}` : '/auth/launcher-handoff';
  }
  return null;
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
  if (root === 'auth' && segments[1]?.toLowerCase() === 'launcher-handoff') {
    return {page: 'launcher_handoff', accountTab: 'overview', supportView: 'home', hash};
  }

  if (root === 'store' || root === 'shop') {
    return {page: 'store', accountTab: 'overview', supportView: 'home', hash};
  }

  if (root === 'shards' || root === 'canopy') {
    return {page: 'shards', accountTab: 'overview', supportView: 'home', hash};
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

  if (root === 'feedback' && segments[1]?.toLowerCase() === 'uninstall') {
    return {page: 'uninstall_feedback', accountTab: 'overview', supportView: 'home', hash};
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
  if (page === 'shards') return '/shards';
  if (page === 'launcher_handoff') return '/auth/launcher-handoff';
  if (page === 'support') {
    const cleaned = supportSubPath.replace(/^\/+/, '');
    return cleaned ? `/support/${cleaned}` : '/support';
  }
  if (page === 'staff') return '/staff';
  if (page === 'uninstall_feedback') return '/feedback/uninstall';
  return accountTab === 'overview' ? '/account' : `/account/${accountTab}`;
}
