import type {StoreCatalogResponse, StoreCosmeticItem} from '../types/platform';

export interface PublicStoreCosmeticsPayload {
  cosmetics: StoreCosmeticItem[];
  enabled: boolean;
}

const PUBLIC_CACHE_TTL_MS = 30_000;
let cachedCosmetics: {expiresAt: number; data: PublicStoreCosmeticsPayload} | null = null;
let inflightCosmetics: Promise<PublicStoreCosmeticsPayload | null> | null = null;

let cachedCatalog: {expiresAt: number; data: StoreCatalogResponse} | null = null;
let inflightCatalog: Promise<StoreCatalogResponse | null> | null = null;

const cachedDetailByKey = new Map<string, {expiresAt: number; data: StoreCosmeticItem}>();
const inflightDetailByKey = new Map<string, Promise<{ok: true; cosmetic: StoreCosmeticItem} | {ok: false; status: number}>>();

/**
 * Deduplicates and briefly caches the strictly public cosmetics summary catalog
 * (no user account, ownership, or private data is ever included in this response).
 */
export async function fetchPublicStoreCosmeticsSummary(
  options: {forceRefresh?: boolean} = {},
): Promise<PublicStoreCosmeticsPayload | null> {
  if (!options.forceRefresh && cachedCosmetics && cachedCosmetics.expiresAt > Date.now()) {
    return cachedCosmetics.data;
  }
  if (!options.forceRefresh && inflightCosmetics) {
    return inflightCosmetics;
  }

  const req = fetch('/api/v1/store/cosmetics?summary=true', {credentials: 'include'})
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as {
        cosmetics?: StoreCosmeticItem[];
        enabled?: boolean;
      };
      const data: PublicStoreCosmeticsPayload = {
        enabled: json.enabled !== false,
        cosmetics: Array.isArray(json.cosmetics) ? json.cosmetics : [],
      };
      cachedCosmetics = {expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS, data};
      for (const item of data.cosmetics) {
        const exp = Date.now() + PUBLIC_CACHE_TTL_MS;
        cachedDetailByKey.set(item.id, {expiresAt: exp, data: item});
        cachedDetailByKey.set(item.slug, {expiresAt: exp, data: item});
      }
      return data;
    })
    .catch(() => null)
    .finally(() => {
      inflightCosmetics = null;
    });

  inflightCosmetics = req;
  return req;
}

/**
 * Deduplicates and briefly caches the public store catalog (bundles, purchasable badges,
 * and Tebex checkout availability).
 */
export async function fetchPublicStoreCatalog(
  options: {forceRefresh?: boolean} = {},
): Promise<StoreCatalogResponse | null> {
  if (!options.forceRefresh && cachedCatalog && cachedCatalog.expiresAt > Date.now()) {
    return cachedCatalog.data;
  }
  if (!options.forceRefresh && inflightCatalog) {
    return inflightCatalog;
  }

  const req = fetch('/api/v1/store/catalog', {credentials: 'include'})
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as StoreCatalogResponse;
      if (typeof json.tebexCheckoutConfigured !== 'boolean') return null;
      cachedCatalog = {expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS, data: json};
      return json;
    })
    .catch(() => null)
    .finally(() => {
      inflightCatalog = null;
    });

  inflightCatalog = req;
  return req;
}

/**
 * Fetches a single published cosmetic by id or slug, reusing cache entries
 * populated by the catalog list when `includeModel` is not requested.
 */
export async function fetchPublicStoreCosmeticDetail(
  idOrSlug: string,
  options: {forceRefresh?: boolean; includeModel?: boolean} = {},
): Promise<{ok: true; cosmetic: StoreCosmeticItem} | {ok: false; status: number}> {
  const key = idOrSlug.trim();
  if (!key) return {ok: false, status: 400};
  const includeModel = Boolean(options.includeModel);
  const cacheKey = includeModel ? `${key}::model` : key;

  if (!options.forceRefresh) {
    const cached = cachedDetailByKey.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      if (!includeModel || cached.data.bbmodel) {
        return {ok: true, cosmetic: cached.data};
      }
    }
    const inflight = inflightDetailByKey.get(cacheKey);
    if (inflight) return inflight;
  }

  const query = includeModel ? '?includeModel=true' : '';
  const req = fetch(`/api/v1/store/cosmetics/${encodeURIComponent(key)}${query}`, {
    credentials: 'include',
  })
    .then(async (res) => {
      if (!res.ok) return {ok: false as const, status: res.status};
      const json = (await res.json()) as {cosmetic?: StoreCosmeticItem};
      if (!json.cosmetic) return {ok: false as const, status: 404};
      const exp = Date.now() + PUBLIC_CACHE_TTL_MS;
      const suffix = includeModel ? '::model' : '';
      cachedDetailByKey.set(`${json.cosmetic.id}${suffix}`, {expiresAt: exp, data: json.cosmetic});
      cachedDetailByKey.set(`${json.cosmetic.slug}${suffix}`, {expiresAt: exp, data: json.cosmetic});
      return {ok: true as const, cosmetic: json.cosmetic};
    })
    .catch(() => ({ok: false as const, status: 0}))
    .finally(() => {
      inflightDetailByKey.delete(cacheKey);
    });

  inflightDetailByKey.set(cacheKey, req);
  return req;
}

export function clearPublicStoreCosmeticsCache(): void {
  cachedCosmetics = null;
  inflightCosmetics = null;
  cachedCatalog = null;
  inflightCatalog = null;
  cachedDetailByKey.clear();
  inflightDetailByKey.clear();
}
