export type LinkPreviewRouteKey =
  | 'home'
  | 'store'
  | 'shards'
  | 'support'
  | 'support_new'
  | 'support_tickets'
  | 'support_article'
  | 'support_agent'
  | 'support_admin'
  | 'account'
  | 'staff'
  | 'launcher_handoff'
  | 'team'
  | 'uninstall_feedback';

export interface LinkPreviewRouteTemplate {
  title: string;
  description: string;
  canonicalPath: string;
  imagePath: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  imageType: string;
  robots: string;
}

const EMBED_IMAGE_PATH = '/assets/aistudio/86a5e91d-9650-4226-97d3-b42be2e7fdf5_afe7b161.png';
const EMBED_IMAGE_ALT = 'Maple Client white maple leaf emblem on a warm orange gradient background';
const EMBED_IMAGE_WIDTH = 1254;
const EMBED_IMAGE_HEIGHT = 1254;
const EMBED_IMAGE_TYPE = 'image/png';

/**
 * Editable template controlling how Maple Client links appear when pasted
 * in chat apps (Discord, Slack, WhatsApp, iMessage, Telegram, X/Twitter).
 * Keep every field aligned with features currently live on the website.
 */
export const LINK_PREVIEW_TEMPLATE = {
  siteName: 'Maple Client',
  themeColor: '#E25303',
  twitterCard: 'summary_large_image' as const,
  defaultOrigin: 'https://mapleclient.net',
  defaultImage: {
    path: EMBED_IMAGE_PATH,
    alt: EMBED_IMAGE_ALT,
    width: EMBED_IMAGE_WIDTH,
    height: EMBED_IMAGE_HEIGHT,
    type: EMBED_IMAGE_TYPE,
  },
  routes: {
    home: {
      title: 'Maple Client — Pure FPS Minecraft Client',
      description:
        'Open-source Minecraft Java client built for pure FPS, modular HUD overlays, and launcher profiles across versions 1.8.9–1.21.4+.',
      canonicalPath: '/',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'index, follow',
    },
    store: {
      title: 'Maple Store — Cosmetics & Capes',
      description:
        'Browse published Maple Client cosmetics, animated capes, and bundles with interactive 3D previews.',
      canonicalPath: '/store',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'index, follow',
    },
    shards: {
      title: "Maple Leaf's — Virtual Currency Bundles",
      description:
        "Purchase Maple Leaf's virtual currency bundles for Maple Client cosmetics, delivered directly to your verified Minecraft UUID.",
      canonicalPath: '/shards',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'index, follow',
    },
    support: {
      title: 'Maple Support — Help Center & Knowledge Base',
      description:
        'Browse Maple Client Help Center guides, search Knowledge Base articles, and submit or track your player support tickets.',
      canonicalPath: '/support',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'index, follow',
    },
    support_new: {
      title: 'Submit a Request — Maple Support',
      description:
        'Open a support ticket with the Maple Client team for launcher help, account linking, or store questions.',
      canonicalPath: '/support/requests/new',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'index, follow',
    },
    support_tickets: {
      title: 'My Requests — Maple Support',
      description:
        'View and reply to your active Maple Client support requests and ticket updates.',
      canonicalPath: '/support/requests',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'noindex, nofollow',
    },
    support_article: {
      title: 'Knowledge Base — Maple Support',
      description:
        'Read official Maple Client Knowledge Base guides for installation, HUD configuration, and account setup.',
      canonicalPath: '/support',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'index, follow',
    },
    support_agent: {
      title: 'Maple Support — Help Center',
      description:
        'Browse Maple Client Help Center guides, search Knowledge Base articles, and submit or track your player support tickets.',
      canonicalPath: '/support',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'noindex, nofollow',
    },
    support_admin: {
      title: 'Maple Support — Help Center',
      description:
        'Browse Maple Client Help Center guides, search Knowledge Base articles, and submit or track your player support tickets.',
      canonicalPath: '/support',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'noindex, nofollow',
    },
    account: {
      title: 'Maple Account — Link Minecraft & Discord',
      description:
        "Sign in with Email or Microsoft, link your Minecraft Java and Discord profiles, and manage your Maple Leaf's wallet balance.",
      canonicalPath: '/account',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'index, follow',
    },
    staff: {
      title: 'Maple Client — Pure FPS Minecraft Client',
      description:
        'Open-source Minecraft Java client built for pure FPS, modular HUD overlays, and launcher profiles across versions 1.8.9–1.21.4+.',
      canonicalPath: '/',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'noindex, nofollow',
    },
    launcher_handoff: {
      title: 'Authorize Maple Launcher — Maple Client',
      description:
        'Review your verified Maple Account and authorize Maple Launcher via secure PKCE handoff.',
      canonicalPath: '/auth/launcher-handoff',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'noindex, nofollow',
    },
    team: {
      title: 'Team — Maple Client Staff',
      description:
        'Meet the owners, developers, admins, QA team, and staff who keep Maple Client running smoothly.',
      canonicalPath: '/team',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'index, follow',
    },
    uninstall_feedback: {
      title: 'Feedback — Maple Client',
      description:
        'Share optional anonymous feedback to help us improve Maple Client performance, stability, and features.',
      canonicalPath: '/feedback/uninstall',
      imagePath: EMBED_IMAGE_PATH,
      imageAlt: EMBED_IMAGE_ALT,
      imageWidth: EMBED_IMAGE_WIDTH,
      imageHeight: EMBED_IMAGE_HEIGHT,
      imageType: EMBED_IMAGE_TYPE,
      robots: 'noindex, nofollow',
    },
  },
};

export function resolveLinkPreviewForPath(
  pathname: string,
  options: {
    isStoreSurface?: boolean;
    isPanelSurface?: boolean;
    isSupportSurface?: boolean;
  } = {},
): LinkPreviewRouteTemplate & {
  routeKey: LinkPreviewRouteKey;
} {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const root = segments[0]?.toLowerCase() ?? '';

  if (options.isPanelSurface) {
    if (
      root === 'store' ||
      root === 'shop' ||
      root === 'shards' ||
      root === 'canopy' ||
      root === 'feedback'
    ) {
      return {
        routeKey: 'staff',
        ...LINK_PREVIEW_TEMPLATE.routes.staff,
        title: 'Page Not Found — Maple Panel',
        canonicalPath: '/',
        robots: 'noindex, nofollow',
      };
    }
    return {
      routeKey: 'staff',
      ...LINK_PREVIEW_TEMPLATE.routes.staff,
      title: 'Maple Panel — Staff Console',
      description: 'Internal staff administration and moderation workspace for Maple Client.',
      canonicalPath: '/',
      robots: 'noindex, nofollow',
    };
  }

  if (options.isSupportSurface) {
    if (root === 'staff' || root === 'panel') {
      return {
        routeKey: 'support',
        ...LINK_PREVIEW_TEMPLATE.routes.support,
        title: 'Page Not Found — Maple Support',
        canonicalPath: '/',
        robots: 'noindex, nofollow',
      };
    }
    const normalizedSegments = root === 'support' ? segments.slice(1) : segments;
    const seg0 = normalizedSegments[0]?.toLowerCase() ?? '';
    const seg1 = normalizedSegments[1]?.toLowerCase() ?? '';
    if (seg0 === 'requests') {
      if (seg1 === 'new') {
        return {
          routeKey: 'support_new',
          ...LINK_PREVIEW_TEMPLATE.routes.support_new,
          canonicalPath: '/requests/new',
        };
      }
      return {
        routeKey: 'support_tickets',
        ...LINK_PREVIEW_TEMPLATE.routes.support_tickets,
        canonicalPath: '/requests',
      };
    }
    if (seg0 === 'articles' && seg1) {
      return {
        routeKey: 'support_article',
        ...LINK_PREVIEW_TEMPLATE.routes.support_article,
        canonicalPath: `/articles/${normalizedSegments[1]}`,
      };
    }
    if (seg0 === 'agent') {
      return {
        routeKey: 'support_agent',
        ...LINK_PREVIEW_TEMPLATE.routes.support_agent,
        canonicalPath: '/',
      };
    }
    if (seg0 === 'admin') {
      return {
        routeKey: 'support_admin',
        ...LINK_PREVIEW_TEMPLATE.routes.support_admin,
        canonicalPath: '/',
      };
    }
    return {
      routeKey: 'support',
      ...LINK_PREVIEW_TEMPLATE.routes.support,
      canonicalPath: '/',
    };
  }

  if (options.isStoreSurface) {
    if (root === 'staff' || root === 'admin' || (root === 'support' && (segments[1]?.toLowerCase() === 'agent' || segments[1]?.toLowerCase() === 'admin'))) {
      return {
        routeKey: 'store',
        ...LINK_PREVIEW_TEMPLATE.routes.store,
        title: 'Page Not Found — Maple Store',
        canonicalPath: '/',
        robots: 'noindex, nofollow',
      };
    }
    if (root === 'category' && segments[1]) {
      const label = segments[1].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      return {
        routeKey: 'store',
        ...LINK_PREVIEW_TEMPLATE.routes.store,
        title: `${label} — Maple Store`,
        canonicalPath: cleanPath,
      };
    }
    if ((root === 'item' || root === 'items' || root === 'product' || root === 'capes') && segments[1]) {
      const label = segments[1].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      return {
        routeKey: 'store',
        ...LINK_PREVIEW_TEMPLATE.routes.store,
        title: `${label} — Maple Store`,
        canonicalPath: cleanPath,
      };
    }
    if (root === 'shards' || root === 'canopy') {
      return {
        routeKey: 'shards',
        ...LINK_PREVIEW_TEMPLATE.routes.shards,
        title: "Shards (Maple Leaf's) — Maple Store",
        canonicalPath: '/shards',
      };
    }
    if (root === 'checkout') {
      return {
        routeKey: 'store',
        ...LINK_PREVIEW_TEMPLATE.routes.store,
        title: 'Checkout Status — Maple Store',
        canonicalPath: '/',
        robots: 'noindex, nofollow',
      };
    }
    return {
      routeKey: 'store',
      ...LINK_PREVIEW_TEMPLATE.routes.store,
      canonicalPath: '/',
    };
  }

  if (root === 'store' || root === 'shop') {
    return {
      routeKey: 'store',
      ...LINK_PREVIEW_TEMPLATE.routes.store,
      canonicalPath: cleanPath === '/shop' ? '/store' : cleanPath,
    };
  }

  if (root === 'shards' || root === 'canopy') {
    return {routeKey: 'shards', ...LINK_PREVIEW_TEMPLATE.routes.shards};
  }

  if (root === 'support') {
    const seg1 = segments[1]?.toLowerCase() ?? '';
    const seg2 = segments[2]?.toLowerCase() ?? '';
    if (seg1 === 'requests') {
      if (seg2 === 'new') {
        return {routeKey: 'support_new', ...LINK_PREVIEW_TEMPLATE.routes.support_new};
      }
      return {routeKey: 'support_tickets', ...LINK_PREVIEW_TEMPLATE.routes.support_tickets};
    }
    if (seg1 === 'articles' && seg2) {
      return {
        routeKey: 'support_article',
        ...LINK_PREVIEW_TEMPLATE.routes.support_article,
        canonicalPath: cleanPath,
      };
    }
    if (seg1 === 'agent') {
      return {routeKey: 'support_agent', ...LINK_PREVIEW_TEMPLATE.routes.support_agent};
    }
    if (seg1 === 'admin') {
      return {routeKey: 'support_admin', ...LINK_PREVIEW_TEMPLATE.routes.support_admin};
    }
    return {routeKey: 'support', ...LINK_PREVIEW_TEMPLATE.routes.support};
  }

  if (root === 'account') {
    return {routeKey: 'account', ...LINK_PREVIEW_TEMPLATE.routes.account};
  }

  if (root === 'auth' && segments[1]?.toLowerCase() === 'launcher-handoff') {
    return {routeKey: 'launcher_handoff', ...LINK_PREVIEW_TEMPLATE.routes.launcher_handoff};
  }

  if (root === 'staff' || root === 'admin') {
    return {routeKey: 'staff', ...LINK_PREVIEW_TEMPLATE.routes.staff};
  }

  if (root === 'team' || root === 'staff-team') {
    return {routeKey: 'team', ...LINK_PREVIEW_TEMPLATE.routes.team};
  }

  if (root === 'feedback' && segments[1]?.toLowerCase() === 'uninstall') {
    return {routeKey: 'uninstall_feedback', ...LINK_PREVIEW_TEMPLATE.routes.uninstall_feedback};
  }

  return {routeKey: 'home', ...LINK_PREVIEW_TEMPLATE.routes.home};
}
