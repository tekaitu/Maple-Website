import {
  classifyStoreDomainPagePath,
  isAllowedMapleHostname,
  normalizeSafeSlug,
  normalizeStoreCategorySlug,
  storeCategoryToUrlSlug,
  type StoreCategorySlug,
} from '../../shared/storeSurface.ts';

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
  storeCategory?: StoreCategorySlug;
  storeItemSlug?: string;
  storeCheckoutState?: 'returned' | 'cancelled';
  storeBlocked?: 'not_found' | 'redirect_main';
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
  if (
    trimmed === '/store' ||
    trimmed.startsWith('/store/') ||
    trimmed.startsWith('/store?') ||
    trimmed === '/shards' ||
    trimmed === 'maple-plus'
  ) {
    return trimmed;
  }
  if (
    trimmed === '/category' ||
    trimmed.startsWith('/category/') ||
    trimmed.startsWith('/item/') ||
    trimmed.startsWith('/items/') ||
    trimmed.startsWith('/capes/')
  ) {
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
  // Allow explicit cross-subdomain return back to the official Maple Store origin only.
  if (trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        isAllowedMapleHostname(parsed.hostname, {isProduction: true})
      ) {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }
  return null;
}

function parseStoreSubSegments(
  segments: string[],
  hash: string,
): ParsedRoute {
  const seg0 = (segments[0] ?? '').toLowerCase();
  const seg1 = segments[1] ?? '';

  if (seg0 === 'category' && seg1) {
    return {
      page: 'store',
      accountTab: 'overview',
      supportView: 'home',
      storeCategory: normalizeStoreCategorySlug(seg1),
      hash,
    };
  }

  if ((seg0 === 'item' || seg0 === 'items' || seg0 === 'product' || seg0 === 'capes') && seg1) {
    const slug = normalizeSafeSlug(seg1);
    if (slug) {
      return {
        page: 'store',
        accountTab: 'overview',
        supportView: 'home',
        storeCategory: seg0 === 'capes' ? 'cloaks' : 'all',
        storeItemSlug: slug,
        hash,
      };
    }
  }

  if (seg0 === 'capes' && !seg1) {
    return {
      page: 'store',
      accountTab: 'overview',
      supportView: 'home',
      storeCategory: 'cloaks',
      hash,
    };
  }

  if (seg0 === 'checkout') {
    const sub = seg1.toLowerCase();
    if (sub === 'return' || sub === 'returned' || sub === 'success') {
      return {
        page: 'store',
        accountTab: 'overview',
        supportView: 'home',
        storeCategory: 'all',
        storeCheckoutState: 'returned',
        hash,
      };
    }
    if (sub === 'cancel' || sub === 'cancelled' || sub === 'canceled') {
      return {
        page: 'store',
        accountTab: 'overview',
        supportView: 'home',
        storeCategory: 'all',
        storeCheckoutState: 'cancelled',
        hash,
      };
    }
  }

  return {
    page: 'store',
    accountTab: 'overview',
    supportView: 'home',
    storeCategory: 'all',
    hash,
  };
}

export function parseLocation(
  pathname = window.location.pathname,
  hash = window.location.hash,
  options: {isStoreSurface?: boolean} = {},
): ParsedRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const isStoreSurface = Boolean(options.isStoreSurface);

  if (isStoreSurface) {
    if (segments.length === 0) {
      return {page: 'store', accountTab: 'overview', supportView: 'home', storeCategory: 'all', hash};
    }

    const root = segments[0].toLowerCase();
    if (root === 'account') {
      const sub = segments[1]?.toLowerCase() as AccountSubPage | undefined;
      const accountTab = sub && VALID_ACCOUNT_TABS.includes(sub) ? sub : 'overview';
      return {page: 'account', accountTab, supportView: 'home', hash};
    }

    if (root === 'shards' || root === 'canopy') {
      return {page: 'shards', accountTab: 'overview', supportView: 'home', hash};
    }

    const classification = classifyStoreDomainPagePath(cleanPath);
    if (classification === 'not_found') {
      return {
        page: 'store',
        accountTab: 'overview',
        supportView: 'home',
        storeCategory: 'all',
        storeBlocked: 'not_found',
        hash,
      };
    }
    if (classification === 'redirect_main') {
      return {
        page: 'store',
        accountTab: 'overview',
        supportView: 'home',
        storeCategory: 'all',
        storeBlocked: 'redirect_main',
        hash,
      };
    }

    if (root === 'store' || root === 'shop') {
      const sub0 = (segments[1] ?? '').toLowerCase();
      if (sub0 === 'shards' || sub0 === 'canopy') {
        return {page: 'shards', accountTab: 'overview', supportView: 'home', hash};
      }
      return parseStoreSubSegments(segments.slice(1), hash);
    }

    const knownRoots = new Set(['category', 'item', 'items', 'product', 'capes', 'checkout']);
    if (!knownRoots.has(root)) {
      return {
        page: 'store',
        accountTab: 'overview',
        supportView: 'home',
        storeCategory: 'all',
        storeBlocked: 'not_found',
        hash,
      };
    }

    return parseStoreSubSegments(segments, hash);
  }

  if (segments.length === 0) {
    return {page: 'home', accountTab: 'overview', supportView: 'home', hash};
  }

  const root = segments[0].toLowerCase();
  if (root === 'auth' && segments[1]?.toLowerCase() === 'launcher-handoff') {
    return {page: 'launcher_handoff', accountTab: 'overview', supportView: 'home', hash};
  }

  if (root === 'store' || root === 'shop') {
    return parseStoreSubSegments(segments.slice(1), hash);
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

export function buildStorePath(
  category: StoreCategorySlug = 'all',
  itemSlug?: string,
  isStoreSurface = false,
): string {
  const prefix = isStoreSurface ? '' : '/store';
  if (itemSlug) {
    const safeSlug = encodeURIComponent(itemSlug.trim());
    return `${prefix}/item/${safeSlug}`;
  }
  if (category && category !== 'all') {
    return `${prefix}/category/${encodeURIComponent(storeCategoryToUrlSlug(category))}`;
  }
  return prefix || '/';
}

export function buildPath(
  page: PageRoute,
  accountTab: AccountSubPage = 'overview',
  supportSubPath = '',
  options: {isStoreSurface?: boolean} = {},
): string {
  if (page === 'home') return options.isStoreSurface ? '/' : '/';
  if (page === 'store') return buildStorePath('all', undefined, Boolean(options.isStoreSurface));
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
