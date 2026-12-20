import type {StoreCosmeticItem} from '../types/platform';

export interface PublicStoreCosmeticsPayload {
  cosmetics: StoreCosmeticItem[];
  enabled: boolean;
}

const PUBLIC_COSMETICS_TTL_MS = 30_000;
let cachedPayload: {expiresAt: number; data: PublicStoreCosmeticsPayload} | null = null;
let inflightRequest: Promise<PublicStoreCosmeticsPayload | null> | null = null;

/**
 * Deduplicates and briefly caches the strictly public cosmetics summary catalog
 * (no user account, ownership, or private data is ever included in this response).
 */
export async function fetchPublicStoreCosmeticsSummary(
  options: {forceRefresh?: boolean} = {},
): Promise<PublicStoreCosmeticsPayload | null> {
  if (!options.forceRefresh && cachedPayload && cachedPayload.expiresAt > Date.now()) {
    return cachedPayload.data;
  }
  if (!options.forceRefresh && inflightRequest) {
    return inflightRequest;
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
      cachedPayload = {expiresAt: Date.now() + PUBLIC_COSMETICS_TTL_MS, data};
      return data;
    })
    .catch(() => null)
    .finally(() => {
      inflightRequest = null;
    });

  inflightRequest = req;
  return req;
}

export function clearPublicStoreCosmeticsCache(): void {
  cachedPayload = null;
  inflightRequest = null;
}
