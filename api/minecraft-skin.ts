import type {IncomingMessage, ServerResponse} from 'node:http';

interface MojangProfileResponse {
  id: string;
  name: string;
}

interface MojangSessionProperty {
  name: string;
  value: string;
}

interface MojangSessionResponse {
  id: string;
  name: string;
  properties?: MojangSessionProperty[];
}

interface DecodedTexturePayload {
  textures?: {
    SKIN?: {
      url?: string;
      metadata?: {
        model?: 'slim' | 'default';
      };
    };
    CAPE?: {
      url?: string;
    };
  };
}

export interface ResolvedMinecraftSkin {
  username: string;
  uuid: string;
  variant: 'slim' | 'classic';
  textureUrl: string;
  dataUrl: string;
  capeDataUrl: string | null;
}

const MAX_SKIN_IMAGE_BYTES = 1024 * 1024;
const SKIN_MEMORY_CACHE_TTL_MS = 10 * 60 * 1000;
const SKIN_MEMORY_CACHE_MAX = 200;
const TRUSTED_MOJANG_TEXTURE_HOSTS = new Set(['textures.minecraft.net']);

const skinMemoryCache = new Map<string, {expiresAt: number; value: ResolvedMinecraftSkin}>();

function getCachedSkin(key: string): ResolvedMinecraftSkin | null {
  const hit = skinMemoryCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    skinMemoryCache.delete(key);
    return null;
  }
  return hit.value;
}

function setCachedSkin(key: string, value: ResolvedMinecraftSkin): void {
  if (skinMemoryCache.size >= SKIN_MEMORY_CACHE_MAX) {
    const oldestKey = skinMemoryCache.keys().next().value;
    if (oldestKey) skinMemoryCache.delete(oldestKey);
  }
  skinMemoryCache.set(key, {
    expiresAt: Date.now() + SKIN_MEMORY_CACHE_TTL_MS,
    value,
  });
}

export function clearMinecraftSkinServerCache(): void {
  skinMemoryCache.clear();
}

export function sanitizeMojangTextureUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim().replace(/^http:\/\//i, 'https://'));
    if (parsed.protocol !== 'https:') return null;
    if (!TRUSTED_MOJANG_TEXTURE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

class SkinLookupError extends Error {
  status: number;
  constructor(message: string, status = 404) {
    super(message);
    this.status = status;
  }
}

async function fetchPngAsDataUrl(
  url: string,
  timeoutMs = 5000,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetchImpl(url, {signal: AbortSignal.timeout(timeoutMs)});
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('image/')) return null;
    const declaredLength = Number(res.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_SKIN_IMAGE_BYTES) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_SKIN_IMAGE_BYTES) return null;
    // Verify PNG signature bytes
    if (
      bytes.length < 8 ||
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47
    ) {
      return null;
    }
    return `data:image/png;base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

export function normalizeSkinUuid(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(cleaned)) return null;
  return cleaned;
}

export async function resolveMojangSkinByUuid(
  uuid: string,
  options: {includeCape?: boolean; fetchImpl?: typeof fetch; bypassCache?: boolean} = {},
): Promise<ResolvedMinecraftSkin> {
  const cleanUuid = normalizeSkinUuid(uuid);
  if (!cleanUuid) {
    throw new SkinLookupError('Invalid Minecraft UUID', 400);
  }
  const includeCape = options.includeCape !== false;
  const cacheKey = `uuid:${cleanUuid}:cape=${includeCape ? 1 : 0}`;
  const useCache = !options.fetchImpl && !options.bypassCache;
  if (useCache) {
    const cached = getCachedSkin(cacheKey);
    if (cached) return cached;
  }

  const fetchFn = options.fetchImpl ?? fetch;

  const sessionRes = await fetchFn(
    `https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(cleanUuid)}`,
    {signal: AbortSignal.timeout(6000)},
  );
  if (sessionRes.status === 429) {
    throw new SkinLookupError('Mojang rate limit reached. Please wait a moment and try again.', 429);
  }
  if (!sessionRes.ok || sessionRes.status === 204) {
    throw new SkinLookupError(`Mojang session lookup failed (${sessionRes.status})`, 404);
  }

  const session = (await sessionRes.json()) as MojangSessionResponse;
  const texturesProp = session.properties?.find((p) => p.name === 'textures');
  if (!texturesProp) {
    throw new SkinLookupError('No textures property on Mojang profile', 404);
  }

  const decoded = JSON.parse(
    Buffer.from(texturesProp.value, 'base64').toString('utf8'),
  ) as DecodedTexturePayload;

  const httpsSkinUrl = sanitizeMojangTextureUrl(decoded.textures?.SKIN?.url);
  if (!httpsSkinUrl) {
    throw new SkinLookupError('No verified Mojang SKIN URL on profile', 404);
  }

  const rawCapeUrl = includeCape ? sanitizeMojangTextureUrl(decoded.textures?.CAPE?.url) : null;

  const [skinDataUrl, capeDataUrl] = await Promise.all([
    fetchPngAsDataUrl(httpsSkinUrl, 6000, fetchFn),
    includeCape && rawCapeUrl
      ? fetchPngAsDataUrl(rawCapeUrl, 4500, fetchFn)
      : Promise.resolve(null),
  ]);

  if (!skinDataUrl) {
    throw new SkinLookupError('Skin texture download failed', 502);
  }

  const variant = decoded.textures?.SKIN?.metadata?.model === 'slim' ? 'slim' : 'classic';

  const result: ResolvedMinecraftSkin = {
    username: session.name,
    uuid: session.id,
    variant,
    textureUrl: httpsSkinUrl,
    dataUrl: skinDataUrl,
    capeDataUrl,
  };

  if (useCache) {
    setCachedSkin(cacheKey, result);
    setCachedSkin(`user:${session.name.toLowerCase()}:cape=${includeCape ? 1 : 0}`, result);
  }
  return result;
}

export async function resolveMojangSkin(
  username: string,
  options: {includeCape?: boolean; fetchImpl?: typeof fetch; bypassCache?: boolean} = {},
): Promise<ResolvedMinecraftSkin> {
  const cleanName = username.trim();
  if (!/^[a-zA-Z0-9_]{1,16}$/.test(cleanName)) {
    throw new SkinLookupError('Invalid Minecraft username', 400);
  }
  const includeCape = options.includeCape !== false;
  const userCacheKey = `user:${cleanName.toLowerCase()}:cape=${includeCape ? 1 : 0}`;
  const useCache = !options.fetchImpl && !options.bypassCache;
  if (useCache) {
    const cached = getCachedSkin(userCacheKey);
    if (cached) return cached;
  }

  const fetchFn = options.fetchImpl ?? fetch;

  const profileRes = await fetchFn(
    `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(cleanName)}`,
    {signal: AbortSignal.timeout(6000)},
  );
  if (profileRes.status === 429) {
    throw new SkinLookupError('Mojang rate limit reached. Please wait a moment and try again.', 429);
  }
  if (!profileRes.ok || profileRes.status === 204) {
    throw new SkinLookupError(`Player "${cleanName}" was not found on Mojang.`, 404);
  }

  const profile = (await profileRes.json()) as MojangProfileResponse;
  if (!profile?.id) {
    throw new SkinLookupError(`Player "${cleanName}" was not found on Mojang.`, 404);
  }
  return resolveMojangSkinByUuid(profile.id, options);
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const rawUuid = url.searchParams.get('uuid')?.trim() ?? '';
  const rawUsername = url.searchParams.get('username')?.trim() ?? '';
  const includeCapeParam = url.searchParams.get('includeCape');
  const includeCape = includeCapeParam !== '0' && includeCapeParam !== 'false';

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (!rawUuid && !rawUsername) {
    res.statusCode = 400;
    res.end(JSON.stringify({error: 'Provide a valid uuid or username query parameter.'}));
    return;
  }

  try {
    if (rawUuid && !normalizeSkinUuid(rawUuid)) {
      res.statusCode = 400;
      res.end(JSON.stringify({error: 'Invalid Minecraft UUID.'}));
      return;
    }
    if (!rawUuid && !/^[a-zA-Z0-9_]{1,16}$/.test(rawUsername)) {
      res.statusCode = 400;
      res.end(JSON.stringify({error: 'Invalid Minecraft username.'}));
      return;
    }
    const result = rawUuid
      ? await resolveMojangSkinByUuid(rawUuid, {includeCape})
      : await resolveMojangSkin(rawUsername, {includeCape});
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=600');
    res.statusCode = 200;
    res.end(JSON.stringify(result));
  } catch (error) {
    const status = error instanceof SkinLookupError ? error.status : 404;
    res.statusCode = status;
    res.end(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unable to resolve skin',
      }),
    );
  }
}
