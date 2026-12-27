import type {Request} from 'express';
import {
  LINK_PREVIEW_TEMPLATE,
  resolveLinkPreviewForPath,
} from '../../src/config/linkPreview.ts';
import {
  isAllowedMapleHostname,
  isLocalDevHostname,
  resolveMapleSurface,
} from '../../shared/storeSurface.ts';
import type {MapleDatabase} from '../db/client.ts';
import {lookupPublicOgPlayer} from '../routes/ogRoutes.ts';
import {getStoreCosmeticSummaryByIdOrSlug} from '../services/cosmeticsRepo.ts';

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const SAFE_HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

function resolveRequestOrigin(req: Request, fallbackOrigin: string): string {
  const rawHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]
      : undefined) ?? req.get('host');
  const rawProto =
    (typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0]
      : undefined) ?? req.protocol;

  const cleanHost = rawHost?.trim() ?? '';
  if (!cleanHost || !SAFE_HOST_RE.test(cleanHost)) {
    return fallbackOrigin.replace(/\/+$/, '');
  }

  const hostLower = cleanHost.toLowerCase();
  const hostname = hostLower.split(':')[0];
  let fallbackHost = '';
  try {
    fallbackHost = new URL(fallbackOrigin).host.toLowerCase();
  } catch {
    // ignore invalid fallbackOrigin
  }

  const isLocalHost = isLocalDevHostname(hostname);
  const isOfficialHost =
    isAllowedMapleHostname(hostname, {isProduction: true}) ||
    (fallbackHost !== '' && hostLower === fallbackHost);

  if (!isOfficialHost && !isLocalHost) {
    return fallbackOrigin.replace(/\/+$/, '');
  }

  const proto = rawProto === 'http' || isLocalHost ? (rawProto === 'https' ? 'https' : 'http') : 'https';
  return `${proto}://${cleanHost}`;
}

function replaceMetaByName(html: string, name: string, content: string): string {
  const escaped = escapeHtmlAttr(content);
  const pattern = new RegExp(
    `<meta\\b[^>]*\\bname=["']${name}["'][^>]*>`,
    'i',
  );
  const replacement = `<meta name="${name}" content="${escaped}" />`;
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace('</head>', `    ${replacement}\n  </head>`);
}

function replaceMetaByProperty(html: string, property: string, content: string): string {
  const escaped = escapeHtmlAttr(content);
  const pattern = new RegExp(
    `<meta\\b[^>]*\\bproperty=["']${property}["'][^>]*>`,
    'i',
  );
  const replacement = `<meta property="${property}" content="${escaped}" />`;
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace('</head>', `    ${replacement}\n  </head>`);
}

function replaceCanonicalLink(html: string, href: string): string {
  const escaped = escapeHtmlAttr(href);
  const pattern = /<link\b[^>]*\brel=["']canonical["'][^>]*>/i;
  const replacement = `<link rel="canonical" href="${escaped}" />`;
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace('</head>', `    ${replacement}\n  </head>`);
}

export function injectLinkPreviewIntoHtml(
  html: string,
  req: Request,
  fallbackOrigin = LINK_PREVIEW_TEMPLATE.defaultOrigin,
): string {
  const origin = resolveRequestOrigin(req, fallbackOrigin);
  const surface = resolveMapleSurface(origin);
  const isStoreSurface = surface === 'store';
  const isPanelSurface = surface === 'panel';
  const isSupportSurface = surface === 'support';
  const preview = resolveLinkPreviewForPath(req.path, {
    isStoreSurface,
    isPanelSurface,
    isSupportSurface,
  });
  const canonicalUrl = `${origin}${preview.canonicalPath}`;
  const imageUrl = `${origin}${preview.imagePath}`;
  const siteName = isStoreSurface
    ? 'Maple Store'
    : isPanelSurface
      ? 'Maple Panel'
      : isSupportSurface
        ? 'Maple Support'
        : LINK_PREVIEW_TEMPLATE.siteName;

  let result = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtmlAttr(preview.title)}</title>`,
  );

  result = replaceMetaByName(result, 'description', preview.description);
  result = replaceMetaByName(result, 'robots', preview.robots);
  result = replaceMetaByName(result, 'theme-color', LINK_PREVIEW_TEMPLATE.themeColor);
  result = replaceCanonicalLink(result, canonicalUrl);

  result = replaceMetaByProperty(result, 'og:type', 'website');
  result = replaceMetaByProperty(result, 'og:site_name', siteName);
  result = replaceMetaByProperty(result, 'og:url', canonicalUrl);
  result = replaceMetaByProperty(result, 'og:title', preview.title);
  result = replaceMetaByProperty(result, 'og:description', preview.description);
  result = replaceMetaByProperty(result, 'og:image', imageUrl);
  if (imageUrl.startsWith('https://')) {
    result = replaceMetaByProperty(result, 'og:image:secure_url', imageUrl);
  } else {
    result = result.replace(/\s*<meta\b[^>]*\bproperty=["']og:image:secure_url["'][^>]*>/gi, '');
  }
  result = replaceMetaByProperty(result, 'og:image:type', preview.imageType);
  result = replaceMetaByProperty(result, 'og:image:width', String(preview.imageWidth));
  result = replaceMetaByProperty(result, 'og:image:height', String(preview.imageHeight));
  result = replaceMetaByProperty(result, 'og:image:alt', preview.imageAlt);

  result = replaceMetaByName(result, 'twitter:card', LINK_PREVIEW_TEMPLATE.twitterCard);
  result = replaceMetaByName(result, 'twitter:title', preview.title);
  result = replaceMetaByName(result, 'twitter:description', preview.description);
  result = replaceMetaByName(result, 'twitter:image', imageUrl);
  result = replaceMetaByName(result, 'twitter:image:alt', preview.imageAlt);

  const jsonLd = JSON.stringify(
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: LINK_PREVIEW_TEMPLATE.siteName,
      url: `${origin}/`,
      image: `${origin}${LINK_PREVIEW_TEMPLATE.defaultImage.path}`,
      applicationCategory: 'GameApplication',
      operatingSystem: 'Windows 10, Windows 11',
      description: LINK_PREVIEW_TEMPLATE.routes.home.description,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    },
    null,
    6,
  ).replace(/</g, '\\u003c');

  result = result.replace(
    /<script type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json">\n${jsonLd}\n    </script>`,
  );

  return result;
}

const RESERVED_ACCOUNT_TABS = new Set([
  'overview',
  'security',
  'wallet',
  'minecraft',
  'discord',
  'connections',
  'settings',
  'profile',
  'rewards',
  'shards',
  'skins',
  'cosmetics',
  'transactions',
  'social',
  'badges',
  'emotes',
  'textures',
]);

const COSMETIC_CATEGORY_LABEL_MAP: Record<string, string> = {
  cloaks: 'Cape',
  wings: 'Wings',
  hats: 'Hat',
  back_items: 'Back Item',
  nametags: 'Nametag',
  pets: 'Pet',
  other: 'Cosmetic',
};

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

function matchCosmeticSlugFromRequest(req: Request): string | null {
  const clean = req.path.replace(/\/+$/, '');
  const segments = clean.split('/').filter(Boolean);
  if (segments.length >= 2) {
    const s0 = segments[0].toLowerCase();
    const s1 = segments[1].toLowerCase();
    if (s0 === 'item' || s0 === 'items' || s0 === 'product' || s0 === 'capes') {
      return safeDecodeSegment(segments[1]) || null;
    }
    if (
      s0 === 'store' &&
      segments.length >= 3 &&
      (s1 === 'item' || s1 === 'items' || s1 === 'product' || s1 === 'capes')
    ) {
      return safeDecodeSegment(segments[2]) || null;
    }
  }
  const qItem = req.query?.item ?? req.query?.cosmetic;
  if (typeof qItem === 'string' && qItem.trim()) {
    return safeDecodeSegment(qItem) || null;
  }
  return null;
}

function matchPlayerHandleFromRequest(req: Request): string | null {
  const clean = req.path.replace(/\/+$/, '');
  const segments = clean.split('/').filter(Boolean);
  if (segments.length >= 2) {
    const s0 = segments[0].toLowerCase();
    const candidate = safeDecodeSegment(segments[1]);
    if (s0 === 'u' || s0 === 'player' || s0 === 'profile') {
      return candidate || null;
    }
    if (s0 === 'account' && candidate && !RESERVED_ACCOUNT_TABS.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  if (clean === '/account' || clean === '/dashboard/profile') {
    const qp = req.query?.player;
    if (typeof qp === 'string' && qp.trim()) {
      return qp.trim();
    }
  }
  return null;
}

function applyDynamicOgMeta(
  html: string,
  origin: string,
  meta: {
    title: string;
    description: string;
    canonicalPath: string;
    imageUrl: string;
    imageAlt: string;
    imageWidth: number;
    imageHeight: number;
    imageType: string;
    siteName: string;
  },
): string {
  const canonicalUrl = `${origin}${meta.canonicalPath}`;
  let result = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtmlAttr(meta.title)}</title>`,
  );
  result = replaceMetaByName(result, 'description', meta.description);
  result = replaceMetaByName(result, 'robots', 'index, follow');
  result = replaceMetaByName(result, 'theme-color', LINK_PREVIEW_TEMPLATE.themeColor);
  result = replaceCanonicalLink(result, canonicalUrl);

  result = replaceMetaByProperty(result, 'og:type', 'website');
  result = replaceMetaByProperty(result, 'og:site_name', meta.siteName);
  result = replaceMetaByProperty(result, 'og:url', canonicalUrl);
  result = replaceMetaByProperty(result, 'og:title', meta.title);
  result = replaceMetaByProperty(result, 'og:description', meta.description);
  result = replaceMetaByProperty(result, 'og:image', meta.imageUrl);
  if (meta.imageUrl.startsWith('https://')) {
    result = replaceMetaByProperty(result, 'og:image:secure_url', meta.imageUrl);
  } else {
    result = result.replace(/\s*<meta\b[^>]*\bproperty=["']og:image:secure_url["'][^>]*>/gi, '');
  }
  result = replaceMetaByProperty(result, 'og:image:type', meta.imageType);
  result = replaceMetaByProperty(result, 'og:image:width', String(meta.imageWidth));
  result = replaceMetaByProperty(result, 'og:image:height', String(meta.imageHeight));
  result = replaceMetaByProperty(result, 'og:image:alt', meta.imageAlt);

  result = replaceMetaByName(result, 'twitter:card', LINK_PREVIEW_TEMPLATE.twitterCard);
  result = replaceMetaByName(result, 'twitter:title', meta.title);
  result = replaceMetaByName(result, 'twitter:description', meta.description);
  result = replaceMetaByName(result, 'twitter:image', meta.imageUrl);
  result = replaceMetaByName(result, 'twitter:image:alt', meta.imageAlt);
  return result;
}

export async function injectLinkPreviewIntoHtmlAsync(
  html: string,
  req: Request,
  fallbackOrigin = LINK_PREVIEW_TEMPLATE.defaultOrigin,
  db?: MapleDatabase,
): Promise<string> {
  const baseHtml = injectLinkPreviewIntoHtml(html, req, fallbackOrigin);
  if (!db) return baseHtml;

  const origin = resolveRequestOrigin(req, fallbackOrigin);
  const surface = resolveMapleSurface(origin);
  const siteName =
    surface === 'store'
      ? 'Maple Store'
      : surface === 'panel'
        ? 'Maple Panel'
        : surface === 'support'
          ? 'Maple Support'
          : LINK_PREVIEW_TEMPLATE.siteName;

  const cosmeticSlug = matchCosmeticSlugFromRequest(req);
  if (cosmeticSlug) {
    try {
      const cosmetic = await getStoreCosmeticSummaryByIdOrSlug(db, cosmeticSlug);
      if (cosmetic) {
        const categoryLabel = COSMETIC_CATEGORY_LABEL_MAP[cosmetic.category] ?? 'Cosmetic';
        const pricePart =
          cosmetic.priceShards > 0
            ? `${cosmetic.priceShards.toLocaleString()} Shards`
            : cosmetic.priceUsdCents && cosmetic.priceUsdCents > 0
              ? `$${(cosmetic.priceUsdCents / 100).toFixed(2)}`
              : 'Free';
        const rawDesc = typeof cosmetic.description === 'string' ? cosmetic.description.trim() : '';
        const description =
          rawDesc && rawDesc.length > 0
            ? rawDesc.slice(0, 180)
            : `${cosmetic.name} — ${cosmetic.isAnimated ? 'Animated ' : ''}${categoryLabel} available on Maple Store (${pricePart}).`;
        const imageKey = encodeURIComponent(cosmetic.slug || cosmetic.id);
        return applyDynamicOgMeta(baseHtml, origin, {
          title: `${cosmetic.name} — Maple Store`,
          description,
          canonicalPath: req.path,
          imageUrl: `${origin}/api/v1/og/cosmetic/${imageKey}.png`,
          imageAlt: `${cosmetic.name} — ${categoryLabel} on Maple Store`,
          imageWidth: 1200,
          imageHeight: 630,
          imageType: 'image/png',
          siteName: 'Maple Store',
        });
      }
    } catch {
      // fall through to default metadata
    }
  }

  const playerHandle = matchPlayerHandleFromRequest(req);
  if (playerHandle) {
    try {
      const player = await lookupPublicOgPlayer(db, playerHandle);
      if (player) {
        const mcPart = player.mcUsername ? ` (${player.mcUsername})` : '';
        const imageKey = encodeURIComponent(playerHandle);
        return applyDynamicOgMeta(baseHtml, origin, {
          title: `${player.displayName} — Maple Client Profile`,
          description: `View ${player.displayName}${mcPart} · ${player.rankLabel} on Maple Client.`,
          canonicalPath: req.path,
          imageUrl: `${origin}/api/v1/og/player/${imageKey}.png`,
          imageAlt: `${player.displayName} — ${player.rankLabel} on Maple Client`,
          imageWidth: 1200,
          imageHeight: 630,
          imageType: 'image/png',
          siteName,
        });
      }
    } catch {
      // fall through to default metadata
    }
  }

  return baseHtml;
}
