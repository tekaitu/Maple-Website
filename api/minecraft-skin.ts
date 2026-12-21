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

async function fetchPngAsDataUrl(url: string, timeoutMs = 5000): Promise<string | null> {
  try {
    const res = await fetch(url, {signal: AbortSignal.timeout(timeoutMs)});
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('image/')) return null;
    const declaredLength = Number(res.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_SKIN_IMAGE_BYTES) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_SKIN_IMAGE_BYTES) return null;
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
  options: {includeCape?: boolean; fetchImpl?: typeof fetch} = {},
): Promise<ResolvedMinecraftSkin> {
  const cleanUuid = normalizeSkinUuid(uuid);
  if (!cleanUuid) {
    throw new Error('Invalid Minecraft UUID');
  }
  const fetchFn = options.fetchImpl ?? fetch;
  const includeCape = options.includeCape !== false;

  const sessionRes = await fetchFn(
    `https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(cleanUuid)}`,
    {signal: AbortSignal.timeout(6000)},
  );
  if (!sessionRes.ok) {
    throw new Error(`Mojang session lookup failed (${sessionRes.status})`);
  }

  const session = (await sessionRes.json()) as MojangSessionResponse;
  const texturesProp = session.properties?.find((p) => p.name === 'textures');
  if (!texturesProp) {
    throw new Error('No textures property on Mojang profile');
  }

  const decoded = JSON.parse(
    Buffer.from(texturesProp.value, 'base64').toString('utf8'),
  ) as DecodedTexturePayload;
  const rawSkinUrl = decoded.textures?.SKIN?.url;
  if (!rawSkinUrl) {
    throw new Error('No SKIN URL on Mojang profile');
  }

  const httpsSkinUrl = rawSkinUrl.replace(/^http:\/\//i, 'https://');
  const rawCapeUrl = includeCape
    ? (decoded.textures?.CAPE?.url?.replace(/^http:\/\//i, 'https://') ?? null)
    : null;

  const [skinDataUrl, capeDataUrl] = await Promise.all([
    fetchPngAsDataUrl(httpsSkinUrl, 6000),
    includeCape
      ? rawCapeUrl
        ? fetchPngAsDataUrl(rawCapeUrl, 4500)
        : fetchPngAsDataUrl(`http://s.optifine.net/capes/${encodeURIComponent(session.name)}.png`, 2200)
      : Promise.resolve(null),
  ]);

  if (!skinDataUrl) {
    throw new Error('Skin texture download failed');
  }

  const variant = decoded.textures?.SKIN?.metadata?.model === 'slim' ? 'slim' : 'classic';

  return {
    username: session.name,
    uuid: session.id,
    variant,
    textureUrl: httpsSkinUrl,
    dataUrl: skinDataUrl,
    capeDataUrl,
  };
}

export async function resolveMojangSkin(
  username: string,
  options: {includeCape?: boolean; fetchImpl?: typeof fetch} = {},
): Promise<ResolvedMinecraftSkin> {
  const cleanName = username.trim();
  if (!/^[a-zA-Z0-9_]{1,16}$/.test(cleanName)) {
    throw new Error('Invalid Minecraft username');
  }
  const fetchFn = options.fetchImpl ?? fetch;

  const profileRes = await fetchFn(
    `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(cleanName)}`,
    {signal: AbortSignal.timeout(6000)},
  );
  if (!profileRes.ok) {
    throw new Error(`Mojang profile lookup failed (${profileRes.status})`);
  }

  const profile = (await profileRes.json()) as MojangProfileResponse;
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
    res.statusCode = 404;
    res.end(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unable to resolve skin',
      }),
    );
  }
}
