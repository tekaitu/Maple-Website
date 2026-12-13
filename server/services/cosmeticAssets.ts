import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {SqlExecutor} from '../db/client.ts';
import {
  parseAndValidateBbmodel,
  SUPPORTED_COSMETIC_MODEL_FORMATS,
  type CosmeticTextureAssetDto,
  type NormalizedBbmodel,
  type StoreCosmeticDto,
  type SupportedCosmeticModelFormat,
} from '../../shared/bbmodel.ts';

export {SUPPORTED_COSMETIC_MODEL_FORMATS};

export interface CosmeticAssetMetadataDto {
  modelFormat: SupportedCosmeticModelFormat;
  assetVersion: string;
  modelUrl: string;
  modelSha256: string;
  textureUrl: string | null;
  textureSha256: string | null;
  previewImageUrl: string | null;
  previewUrl: string | null;
  textures: CosmeticTextureAssetDto[];
}

export interface DecodedTextureBinary {
  buffer: Buffer;
  contentType: string;
  byteLength: number;
  sha256: string;
}

const TEXTURE_DATA_URI_RE =
  /^data:(image\/(?:png|jpeg|jpg|webp|gif|bmp))(?:;[a-z0-9_.-]+=[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i;

export function decodeDataUriTexture(source: string | null | undefined): DecodedTextureBinary | null {
  if (!source || typeof source !== 'string') return null;
  const trimmed = source.trim();
  const match = TEXTURE_DATA_URI_RE.exec(trimmed);
  if (!match) return null;

  const rawMime = match[1].toLowerCase();
  const contentType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const base64Body = match[2].replace(/\s+/g, '');
  if (!base64Body) return null;

  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) return null;

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    buffer,
    contentType,
    byteLength: buffer.length,
    sha256,
  };
}

export function resolveAssetBaseUrl(
  configOrUrl?: Pick<ServerConfig, 'appUrl' | 'assetCdnUrl'> | string | null,
): string {
  if (!configOrUrl) return '';
  if (typeof configOrUrl === 'string') {
    return configOrUrl.trim().replace(/\/+$/, '');
  }
  const candidate = configOrUrl.assetCdnUrl || configOrUrl.appUrl || '';
  return candidate.trim().replace(/\/+$/, '');
}

export function resolveApprovedAssetCdnHosts(
  config: Pick<ServerConfig, 'appUrl' | 'assetCdnUrl' | 'approvedAssetCdnHosts'>,
): string[] {
  const hosts = new Set<string>(['mapleclient.net', 'www.mapleclient.net', 'cdn.mapleclient.net']);
  for (const h of config.approvedAssetCdnHosts ?? []) {
    const clean = h.trim().toLowerCase();
    if (clean) hosts.add(clean);
  }
  for (const rawUrl of [config.appUrl, config.assetCdnUrl]) {
    if (!rawUrl) continue;
    try {
      const hostname = new URL(rawUrl).hostname.toLowerCase();
      if (hostname) hosts.add(hostname);
    } catch {
      // ignore invalid URL
    }
  }
  return Array.from(hosts);
}

export function serializeBbmodelAsset(model: NormalizedBbmodel): {
  json: string;
  sha256: string;
  assetVersion: string;
} {
  const json = JSON.stringify(model);
  const sha256 = crypto.createHash('sha256').update(json, 'utf8').digest('hex');
  return {
    json,
    sha256,
    assetVersion: sha256.slice(0, 12),
  };
}

export function buildCosmeticAssetMetadata(
  cosmetic: {id: string; bbmodel: NormalizedBbmodel; previewImageData?: string | null},
  assetBaseUrl = '',
): CosmeticAssetMetadataDto {
  const base = assetBaseUrl.trim().replace(/\/+$/, '');
  const encodedId = encodeURIComponent(cosmetic.id);
  const {sha256: modelSha256, assetVersion} = serializeBbmodelAsset(cosmetic.bbmodel);
  const modelUrl = `${base}/api/v1/client/cosmetics/${encodedId}/model?v=${assetVersion}`;

  const textures: CosmeticTextureAssetDto[] = [];
  for (let i = 0; i < cosmetic.bbmodel.textures.length; i += 1) {
    const tex = cosmetic.bbmodel.textures[i];
    const decoded = decodeDataUriTexture(tex?.source);
    if (!decoded) continue;
    const versionTag = decoded.sha256.slice(0, 12);
    textures.push({
      index: i,
      id: tex?.id !== undefined ? String(tex.id) : String(i),
      name: tex?.name?.trim() || `texture_${i}.png`,
      contentType: decoded.contentType,
      byteLength: decoded.byteLength,
      sha256: decoded.sha256,
      url: `${base}/api/v1/client/cosmetics/${encodedId}/textures/${i}?v=${versionTag}`,
      width: typeof tex?.width === 'number' && Number.isFinite(tex.width) ? tex.width : null,
      height: typeof tex?.height === 'number' && Number.isFinite(tex.height) ? tex.height : null,
    });
  }

  let previewImageUrl: string | null = null;
  if (cosmetic.previewImageData) {
    const decodedPreview = decodeDataUriTexture(cosmetic.previewImageData);
    if (decodedPreview) {
      previewImageUrl = `${base}/api/v1/client/cosmetics/${encodedId}/preview?v=${decodedPreview.sha256.slice(0, 12)}`;
    }
  }

  return {
    modelFormat: 'bbmodel',
    assetVersion,
    modelUrl,
    modelSha256,
    textureUrl: textures[0]?.url ?? null,
    textureSha256: textures[0]?.sha256 ?? null,
    previewImageUrl,
    previewUrl: previewImageUrl,
    textures,
  };
}

export function attachCosmeticAssets(
  cosmetic: StoreCosmeticDto,
  assetBaseUrl = '',
): StoreCosmeticDto {
  const meta = buildCosmeticAssetMetadata(cosmetic, assetBaseUrl);
  return {
    ...cosmetic,
    ...meta,
  };
}

export async function resolveCatalogCosmeticAssetMap(
  db: SqlExecutor,
  assetBaseUrl = '',
): Promise<Map<string, CosmeticAssetMetadataDto>> {
  const out = new Map<string, CosmeticAssetMetadataDto>();
  let rows: {id: string; slug: string; bbmodel_json: string; preview_image_data?: string | null}[] = [];
  try {
    rows = await db.queryAll<{id: string; slug: string; bbmodel_json: string; preview_image_data?: string | null}>(
      `SELECT id, slug, bbmodel_json, preview_image_data FROM store_cosmetic_catalog`,
    );
  } catch {
    return out;
  }

  for (const row of rows) {
    try {
      const parsed = parseAndValidateBbmodel(row.bbmodel_json);
      if (!parsed.ok) continue;
      const meta = buildCosmeticAssetMetadata(
        {id: row.id, bbmodel: parsed.model, previewImageData: row.preview_image_data},
        assetBaseUrl,
      );
      out.set(row.id, meta);
      if (row.slug) {
        out.set(row.slug, meta);
      }
    } catch {
      // skip malformed row
    }
  }
  return out;
}

export function resolveOwnedCosmeticTextureUrl(
  storedTextureUrl: string | null | undefined,
  assetMeta: CosmeticAssetMetadataDto | undefined,
): string | null {
  if (assetMeta?.textureUrl) {
    return assetMeta.textureUrl;
  }
  if (storedTextureUrl && /^https?:\/\//i.test(storedTextureUrl.trim())) {
    return storedTextureUrl.trim();
  }
  if (storedTextureUrl && storedTextureUrl.trim().startsWith('/api/')) {
    return storedTextureUrl.trim();
  }
  return null;
}
