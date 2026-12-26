const HOSTNAME_PATTERN =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?$/i;
const IPV4_PATTERN =
  /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?::\d{1,5})?$/;

/**
 * Extracts and validates a public Minecraft server host[:port] from a raw string.
 * Rejects protocols with credentials, paths, query strings, or unsafe characters.
 */
export function normalizeServerAddressHost(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value) return null;

  // Strip optional minecraft:// or http(s):// prefix if pasted from a link
  value = value.replace(/^(?:minecraft|https?):\/\//i, '');
  // Drop trailing slash only (reject paths/queries/fragments to keep host strict)
  value = value.replace(/\/$/, '');
  if (/[/?#@\s\\]/.test(value)) return null;

  // Validate port range if present
  const colonIdx = value.lastIndexOf(':');
  if (colonIdx !== -1) {
    const portStr = value.slice(colonIdx + 1);
    const port = Number(portStr);
    if (!/^\d{1,5}$/.test(portStr) || !Number.isInteger(port) || port < 1 || port > 65535) {
      return null;
    }
  }

  if (HOSTNAME_PATTERN.test(value) || IPV4_PATTERN.test(value)) {
    return value.toLowerCase();
  }
  return null;
}

/**
 * Validates an explicit partner/server logo URL (allows https://, http://, or site-relative /path).
 */
export function sanitizeExplicitLogoUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export interface ResolvedServerLogo {
  src: string;
  isPixelFavicon: boolean;
  host: string | null;
}

/**
 * Resolves the best logo URL for a Minecraft server:
 * 1) Explicit validated logo URL (partner server logo_url)
 * 2) Live Minecraft server favicon via mcsrvstat.us icon API using server address
 */
export function resolveServerLogo(input: {
  logoUrl?: string | null;
  serverAddress?: string | null;
  serverName?: string | null;
}): ResolvedServerLogo | null {
  const explicit = sanitizeExplicitLogoUrl(input.logoUrl);
  const host =
    normalizeServerAddressHost(input.serverAddress) ??
    normalizeServerAddressHost(input.serverName);

  if (explicit) {
    return {src: explicit, isPixelFavicon: false, host};
  }

  if (host) {
    return {
      src: `https://api.mcsrvstat.us/icon/${encodeURIComponent(host)}`,
      isPixelFavicon: true,
      host,
    };
  }

  return null;
}

/**
 * Builds a clean 1–2 character monogram for fallback badges when a server logo cannot load.
 */
export function getServerMonogram(label: string | null | undefined): string {
  if (typeof label !== 'string') return 'MC';
  const cleaned = label
    .trim()
    .replace(/^(?:play|mc|join|eu|na|us|asia)\./i, '')
    .replace(/\.[a-z]{2,}$/i, '')
    .trim();
  if (!cleaned) return 'MC';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}
