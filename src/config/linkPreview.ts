export type LinkPreviewRouteKey =
  | 'home'
  | 'store'
  | 'support'
  | 'support_new'
  | 'support_tickets'
  | 'support_article'
  | 'support_agent'
  | 'support_admin'
  | 'account'
  | 'staff';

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
    path: '/assets/aistudio/2026-12-08_17.45.52_6776e8bd.png',
    alt: 'Maple Client clean HUD and module menu showing FPS, Ping, Armor Status, Keystrokes, and Hitboxes',
    width: 1440,
    height: 900,
    type: 'image/png',
  },
  routes: {
    home: {
      title: 'Maple Client — Pure FPS Minecraft Client',
      description:
        'Open-source Minecraft Java client built for pure FPS, modular HUD overlays, and launcher profiles across versions 1.8.9–1.21.4+.',
      canonicalPath: '/',
      imagePath: '/assets/aistudio/2026-12-08_17.45.52_6776e8bd.png',
      imageAlt:
        'Maple Client clean HUD and module menu showing FPS, Ping, Armor Status, Keystrokes, and Hitboxes',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'index, follow',
    },
    store: {
      title: "Maple Store — Cosmetics Preview & Maple Leaf's",
      description:
        "Preview upcoming Maple Client cloaks, wings, and nametags, browse Maple Leaf's bundles, and explore Maple+ membership perks.",
      canonicalPath: '/store',
      imagePath: '/assets/aistudio/2026-12-08_17.45.52_6776e8bd.png',
      imageAlt:
        'Maple Client HUD and cosmetics preview for upcoming cloaks, wings, and Maple+ perks',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'index, follow',
    },
    support: {
      title: 'Maple Support — Help Center & Knowledge Base',
      description:
        'Browse Maple Client Help Center guides, search Knowledge Base articles, and submit or track your player support tickets.',
      canonicalPath: '/support',
      imagePath: '/assets/aistudio/image_ce167d97.png',
      imageAlt: 'Maple Client interface and Help Center support portal',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'index, follow',
    },
    support_new: {
      title: 'Submit a Request — Maple Support',
      description:
        'Open a support ticket with the Maple Client team for launcher help, account linking, or store questions.',
      canonicalPath: '/support/requests/new',
      imagePath: '/assets/aistudio/image_ce167d97.png',
      imageAlt: 'Maple Client support ticket submission portal',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'index, follow',
    },
    support_tickets: {
      title: 'My Tickets — Maple Support',
      description:
        'View and reply to your active Maple Client support requests and ticket updates.',
      canonicalPath: '/support/requests',
      imagePath: '/assets/aistudio/image_ce167d97.png',
      imageAlt: 'Maple Client support tickets portal',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'noindex, nofollow',
    },
    support_article: {
      title: 'Knowledge Base — Maple Support',
      description:
        'Read official Maple Client Knowledge Base guides for installation, HUD configuration, and account setup.',
      canonicalPath: '/support',
      imagePath: '/assets/aistudio/image_ce167d97.png',
      imageAlt: 'Maple Client Help Center Knowledge Base guide',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'index, follow',
    },
    support_agent: {
      title: 'Maple Support — Help Center',
      description:
        'Browse Maple Client Help Center guides, search Knowledge Base articles, and submit or track your player support tickets.',
      canonicalPath: '/support',
      imagePath: '/assets/aistudio/2026-12-08_17.45.52_6776e8bd.png',
      imageAlt: 'Maple Client clean HUD and module menu',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'noindex, nofollow',
    },
    support_admin: {
      title: 'Maple Support — Help Center',
      description:
        'Browse Maple Client Help Center guides, search Knowledge Base articles, and submit or track your player support tickets.',
      canonicalPath: '/support',
      imagePath: '/assets/aistudio/2026-12-08_17.45.52_6776e8bd.png',
      imageAlt: 'Maple Client clean HUD and module menu',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'noindex, nofollow',
    },
    account: {
      title: 'Maple Account — Link Minecraft & Discord',
      description:
        "Sign in with Email or Microsoft, link your Minecraft Java and Discord profiles, and manage your Maple Leaf's wallet balance.",
      canonicalPath: '/account',
      imagePath: '/assets/aistudio/image_ce167d97.png',
      imageAlt: 'Maple Account portal for linking Minecraft Java and Discord',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'index, follow',
    },
    staff: {
      title: 'Maple Client — Pure FPS Minecraft Client',
      description:
        'Open-source Minecraft Java client built for pure FPS, modular HUD overlays, and launcher profiles across versions 1.8.9–1.21.4+.',
      canonicalPath: '/',
      imagePath: '/assets/aistudio/2026-12-08_17.45.52_6776e8bd.png',
      imageAlt: 'Maple Client clean HUD and module menu',
      imageWidth: 1440,
      imageHeight: 900,
      imageType: 'image/png',
      robots: 'noindex, nofollow',
    },
  },
};

export function resolveLinkPreviewForPath(pathname: string): LinkPreviewRouteTemplate & {
  routeKey: LinkPreviewRouteKey;
} {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const root = segments[0]?.toLowerCase() ?? '';

  if (root === 'store' || root === 'shop') {
    return {routeKey: 'store', ...LINK_PREVIEW_TEMPLATE.routes.store};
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

  if (root === 'staff' || root === 'admin') {
    return {routeKey: 'staff', ...LINK_PREVIEW_TEMPLATE.routes.staff};
  }

  return {routeKey: 'home', ...LINK_PREVIEW_TEMPLATE.routes.home};
}
