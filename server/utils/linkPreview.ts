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
