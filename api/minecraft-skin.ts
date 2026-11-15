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

async function fetchPngAsDataUrl(url: string, timeoutMs = 5000): Promise<string | null> {
  try {
    const res = await fetch(url, {signal: AbortSignal.timeout(timeoutMs)});
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('image/')) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0) return null;
    return `data:image/png;base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function resolveMojangSkin(username: string): Promise<ResolvedMinecraftSkin> {
  const cleanName = username.trim().replace(/[^a-zA-Z0-9_]/g, '');
  if (!cleanName || cleanName.length > 16) {
    throw new Error('Invalid Minecraft username');
  }

  const profileRes = await fetch(
    `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(cleanName)}`,
    {signal: AbortSignal.timeout(6000)},
  );
  if (!profileRes.ok) {
    throw new Error(`Mojang profile lookup failed (${profileRes.status})`);
  }

  const profile = (await profileRes.json()) as MojangProfileResponse;
  const sessionRes = await fetch(
    `https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(profile.id)}`,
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
  const rawCapeUrl = decoded.textures?.CAPE?.url?.replace(/^http:\/\//i, 'https://') ?? null;

  const [skinDataUrl, capeDataUrl] = await Promise.all([
    fetchPngAsDataUrl(httpsSkinUrl, 6000),
    rawCapeUrl
      ? fetchPngAsDataUrl(rawCapeUrl, 4500)
      : fetchPngAsDataUrl(`http://s.optifine.net/capes/${encodeURIComponent(profile.name)}.png`, 2200),
  ]);

  if (!skinDataUrl) {
    throw new Error('Skin texture download failed');
  }

  const variant = decoded.textures?.SKIN?.metadata?.model === 'slim' ? 'slim' : 'classic';

  return {
    username: profile.name,
    uuid: profile.id,
    variant,
    textureUrl: httpsSkinUrl,
    dataUrl: skinDataUrl,
    capeDataUrl,
  };
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const username = url.searchParams.get('username') ?? 'ovily';

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const result = await resolveMojangSkin(username);
    res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120');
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
