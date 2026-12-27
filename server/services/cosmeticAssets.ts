import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {SqlExecutor} from '../db/client.ts';
import {
  parseAndValidateBbmodel,
  SUPPORTED_COSMETIC_MODEL_FORMATS,
  type CosmeticAnimationMetadataDto,
  type CosmeticStorageBackend,
  type CosmeticTextureAssetDto,
  type NormalizedBbmodel,
  type StoreCosmeticDto,
  type SupportedCosmeticModelFormat,
} from '../../shared/bbmodel.ts';
import {
  buildCosmeticModelKey,
  buildCosmeticPreviewKey,
  buildCosmeticTextureKey,
  buildCosmeticThumbnailKey,
  R2_IMMUTABLE_CACHE_CONTROL,
  type R2StorageClient,
} from './r2Storage.ts';
import {
  CAPE_MAX_FILE_BYTES,
  CAPE_MAX_FRAMES,
  CAPE_MAX_FRAME_TIME_MS,
  CAPE_MIN_FRAME_TIME_MS,
  computeCapeFps,
  detectCapeFrameLayout,
  GIF_UNSUPPORTED_CAPE_REASON,
  isGifBytes,
  isGifDataUri,
  validateCapePngBytes,
  type ValidatedCapePngResult,
} from '../../shared/cape.ts';
import {
  convertGifToCapeSpriteSheet,
  GIF_CAPE_MAX_INPUT_BYTES,
} from '../../shared/gifCape.ts';

export {SUPPORTED_COSMETIC_MODEL_FORMATS};

export interface CosmeticAssetMetadataDto {
  modelFormat: SupportedCosmeticModelFormat;
  assetVersion: string;
  modelUrl: string;
  modelSha256: string;
  modelStorageKey: string | null;
  textureUrl: string | null;
  textureSha256: string | null;
  previewImageUrl: string | null;
  previewUrl: string | null;
  thumbnailUrl: string | null;
  thumbnailSha256: string | null;
  isAnimated: boolean;
  animationSpriteUrl: string | null;
  animationSpriteSha256: string | null;
  animationMetadata: CosmeticAnimationMetadataDto | null;
  storageBackend: CosmeticStorageBackend;
  r2SyncedAtIso: string | null;
  textures: CosmeticTextureAssetDto[];
}

export interface StoredAssetMetadataRow {
  storage_backend?: string | null;
  model_storage_key?: string | null;
  model_url?: string | null;
  model_sha256?: string | null;
  model_byte_length?: number | null;
  asset_version?: string | null;
  primary_texture_storage_key?: string | null;
  primary_texture_url?: string | null;
  primary_texture_sha256?: string | null;
  primary_texture_content_type?: string | null;
  primary_texture_byte_length?: number | null;
  textures_manifest_json?: string | null;
  preview_storage_key?: string | null;
  preview_url?: string | null;
  preview_sha256?: string | null;
  thumbnail_storage_key?: string | null;
  thumbnail_url?: string | null;
  thumbnail_sha256?: string | null;
  is_animated?: number | boolean | null;
  animation_sprite_storage_key?: string | null;
  animation_sprite_url?: string | null;
  animation_sprite_sha256?: string | null;
  animation_metadata_json?: string | null;
  r2_synced_at?: string | null;
}

export interface DecodedTextureBinary {
  buffer: Buffer;
  contentType: string;
  byteLength: number;
  sha256: string;
}

export interface UploadedCosmeticR2Result {
  storageBackend: CosmeticStorageBackend;
  modelStorageKey: string | null;
  modelUrl: string | null;
  modelSha256: string;
  modelByteLength: number;
  assetVersion: string;
  primaryTextureStorageKey: string | null;
  primaryTextureUrl: string | null;
  primaryTextureSha256: string | null;
  primaryTextureContentType: string | null;
  primaryTextureByteLength: number | null;
  texturesManifestJson: string;
  previewStorageKey: string | null;
  previewUrl: string | null;
  previewSha256: string | null;
  thumbnailStorageKey: string | null;
  thumbnailUrl: string | null;
  thumbnailSha256: string | null;
  isAnimated: boolean;
  animationSpriteStorageKey: string | null;
  animationSpriteUrl: string | null;
  animationSpriteSha256: string | null;
  animationMetadataJson: string | null;
  r2SyncedAt: string | null;
  uploadedCount: number;
  uploadedKeys: string[];
  reusedKeys: string[];
  failedKeys: string[];
  warnings: string[];
}

export const MAX_COSMETIC_MODEL_BYTES = 8 * 1024 * 1024;
export const MAX_COSMETIC_TEXTURE_BYTES = 3 * 1024 * 1024;
export const MAX_COSMETIC_PREVIEW_BYTES = 3 * 1024 * 1024;
export const MAX_COSMETIC_THUMBNAIL_BYTES = 1 * 1024 * 1024;

export const TEXTURE_ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
]);
export const PREVIEW_ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
export const THUMBNAIL_ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const TEXTURE_DATA_URI_RE =
  /^data:(image\/(?:png|jpeg|jpg|webp|gif|bmp))(?:;[a-z0-9_.-]+=[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i;

// Lightweight short-TTL in-process cache for catalog asset metadata maps.
// Eliminates repeated full-table BBModel reads/parses on /auth/me, launcher snapshots, and mod lookups.
const ASSET_MAP_CACHE_TTL_MS = 30_000;
const assetMapCacheByDb = new WeakMap<
  object,
  Map<string, {expiresAt: number; map: Map<string, CosmeticAssetMetadataDto>}>
>();

export function invalidateCosmeticAssetCache(db?: object): void {
  if (db) assetMapCacheByDb.delete(db);
}

export function hasValidImageMagicBytes(buffer: Buffer, contentType: string): boolean {
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/gif') {
    if (buffer.length < 6) return false;
    const header = buffer.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'image/bmp') {
    return buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d;
  }
  return false;
}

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

export function validateDecodedImageUpload(
  source: string | null | undefined,
  options: {
    allowedMimeTypes: ReadonlySet<string>;
    maxBytes: number;
    maxChars?: number;
    label: string;
  },
): {ok: true; decoded: DecodedTextureBinary} | {ok: false; error: string} {
  if (!source || typeof source !== 'string' || !source.trim()) {
    return {ok: false, error: `${options.label} must be a valid base64 image data URI.`};
  }
  const trimmed = source.trim();
  if (options.maxChars && trimmed.length > options.maxChars) {
    return {ok: false, error: `${options.label} exceeds the maximum allowed payload size.`};
  }
  const decoded = decodeDataUriTexture(trimmed);
  if (!decoded) {
    return {ok: false, error: `${options.label} must be a valid base64 image data URI.`};
  }
  if (!options.allowedMimeTypes.has(decoded.contentType)) {
    return {
      ok: false,
      error: `${options.label} file type (${decoded.contentType}) is not allowed.`,
    };
  }
  if (decoded.byteLength > options.maxBytes) {
    const maxMb = Math.round((options.maxBytes / (1024 * 1024)) * 10) / 10;
    return {
      ok: false,
      error: `${options.label} exceeds the maximum size of ${maxMb} MB.`,
    };
  }
  if (!hasValidImageMagicBytes(decoded.buffer, decoded.contentType)) {
    return {
      ok: false,
      error: `${options.label} content does not match its declared ${decoded.contentType} image format.`,
    };
  }
  return {ok: true, decoded};
}

export function readImageDimensions(
  buffer: Buffer,
  contentType: string,
): {width: number; height: number} | null {
  if (contentType === 'image/png' && buffer.length >= 24) {
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      if (width > 0 && height > 0) return {width, height};
    }
  }
  if (contentType === 'image/gif' && buffer.length >= 10) {
    const header = buffer.subarray(0, 6).toString('ascii');
    if (header === 'GIF87a' || header === 'GIF89a') {
      const width = buffer.readUInt16LE(6);
      const height = buffer.readUInt16LE(8);
      if (width > 0 && height > 0) return {width, height};
    }
  }
  return null;
}

export function validateCapePngUploadDataUri(
  source: string | null | undefined,
  options?: {
    filename?: string | null;
    mode?: 'auto' | 'static' | 'animated';
    animationMetadata?: Partial<CosmeticAnimationMetadataDto> | null;
    label?: string;
  },
):
  | {ok: true; decoded: DecodedTextureBinary; cape: ValidatedCapePngResult}
  | {ok: false; error: string} {
  const label = options?.label ?? 'Cape PNG';
  if (!source || typeof source !== 'string' || !source.trim()) {
    return {ok: false, error: `${label} must be a valid base64 PNG data URI.`};
  }
  const trimmed = source.trim();
  if (isGifDataUri(trimmed)) {
    return {ok: false, error: GIF_UNSUPPORTED_CAPE_REASON};
  }
  const baseCheck = validateDecodedImageUpload(trimmed, {
    allowedMimeTypes: new Set(['image/png']),
    maxBytes: CAPE_MAX_FILE_BYTES,
    maxChars: 4_500_000,
    label,
  });
  if (!baseCheck.ok) {
    // Give a helpful explicit message if the caller sent a GIF under a wrong MIME label.
    const raw = decodeDataUriTexture(trimmed);
    if (raw && isGifBytes(raw.buffer)) {
      return {ok: false, error: GIF_UNSUPPORTED_CAPE_REASON};
    }
    return baseCheck;
  }
  const capeCheck = validateCapePngBytes({
    bytes: baseCheck.decoded.buffer,
    contentType: baseCheck.decoded.contentType,
    filename: options?.filename ?? null,
    mode: options?.mode ?? 'auto',
    animationMetadata: options?.animationMetadata ?? null,
  });
  if (!capeCheck.ok) {
    return {ok: false, error: capeCheck.error};
  }
  return {ok: true, decoded: baseCheck.decoded, cape: capeCheck};
}

export interface PreparedCapeUploadResult {
  ok: true;
  convertedFromGif: boolean;
  pngDataUri: string;
  textureFilename: string;
  decoded: DecodedTextureBinary;
  cape: ValidatedCapePngResult;
  warnings: string[];
}

function sanitizeFrameDelaysMs(raw: unknown, expectedCount: number): number[] | undefined {
  if (!Array.isArray(raw) || raw.length !== expectedCount) return undefined;
  const cleaned: number[] = [];
  for (const val of raw) {
    const n = Number(val);
    if (!Number.isFinite(n)) return undefined;
    cleaned.push(Math.max(CAPE_MIN_FRAME_TIME_MS, Math.min(CAPE_MAX_FRAME_TIME_MS, Math.round(n))));
  }
  return cleaned;
}

/**
 * Prepares a cape upload (static PNG, animated vertical PNG sprite sheet, OR animated/static GIF).
 * GIF uploads are authoritatively decoded and converted into a lossless 8-bit RGBA vertical PNG
 * sprite sheet; the original GIF binary is discarded to avoid duplicate storage.
 */
export function prepareCapeUploadDataUri(
  source: string | null | undefined,
  options?: {
    filename?: string | null;
    mode?: 'auto' | 'static' | 'animated';
    animationMetadata?: Partial<CosmeticAnimationMetadataDto> | null;
    label?: string;
  },
): PreparedCapeUploadResult | {ok: false; error: string} {
  const label = options?.label ?? 'Cape file';
  if (!source || typeof source !== 'string' || !source.trim()) {
    return {ok: false, error: `${label} must be a valid base64 PNG or GIF data URI.`};
  }
  const trimmed = source.trim();
  const decodedRaw = decodeDataUriTexture(trimmed);
  const rawName = (options?.filename ?? '').trim();
  const looksLikeGif =
    isGifDataUri(trimmed) ||
    rawName.toLowerCase().endsWith('.gif') ||
    Boolean(decodedRaw && isGifBytes(decodedRaw.buffer));

  if (looksLikeGif) {
    const gifCheck = validateDecodedImageUpload(trimmed, {
      allowedMimeTypes: new Set(['image/gif', 'image/png']),
      maxBytes: GIF_CAPE_MAX_INPUT_BYTES,
      maxChars: 4_500_000,
      label: 'Cape GIF',
    });
    // Note: if MIME was spoofed as image/png but bytes are GIF, decode directly for conversion.
    const gifBytes = gifCheck.ok ? gifCheck.decoded.buffer : decodedRaw?.buffer ?? null;
    if (!gifBytes || !isGifBytes(gifBytes)) {
      return {
        ok: false,
        error: gifCheck.ok
          ? 'Invalid GIF file signature. Expected GIF87a or GIF89a.'
          : gifCheck.error,
      };
    }
    if (gifBytes.byteLength > GIF_CAPE_MAX_INPUT_BYTES) {
      const maxMb = Math.round((GIF_CAPE_MAX_INPUT_BYTES / (1024 * 1024)) * 10) / 10;
      return {ok: false, error: `GIF cape exceeds the maximum input file size of ${maxMb} MB.`};
    }

    const converted = convertGifToCapeSpriteSheet(gifBytes, {
      overrideFrameTimeMs: options?.animationMetadata?.frameTimeMs ?? null,
      overrideLoop: options?.animationMetadata?.loop,
    });
    if (!converted.ok) {
      return {ok: false, error: converted.error};
    }

    const pngBuffer = Buffer.from(
      converted.pngBytes.buffer,
      converted.pngBytes.byteOffset,
      converted.pngBytes.byteLength,
    );
    const pngSha256 = crypto.createHash('sha256').update(pngBuffer).digest('hex');
    const convertedFilename = rawName
      ? rawName.replace(/\.gif$/i, '.png').slice(0, 120)
      : 'cape-converted.png';

    return {
      ok: true,
      convertedFromGif: true,
      pngDataUri: converted.pngDataUri,
      textureFilename: convertedFilename.toLowerCase().endsWith('.png')
        ? convertedFilename
        : `${convertedFilename}.png`,
      decoded: {
        buffer: pngBuffer,
        contentType: 'image/png',
        byteLength: pngBuffer.byteLength,
        sha256: pngSha256,
      },
      cape: {
        ok: true,
        format: converted.isAnimated ? 'animated_png_vertical' : 'static_png',
        isAnimated: converted.isAnimated,
        width: converted.width,
        height: converted.height,
        frameWidth: converted.frameWidth,
        frameHeight: converted.frameHeight,
        frameCount: converted.frameCount,
        frameTimeMs: converted.frameTimeMs,
        fps: computeCapeFps(converted.frameTimeMs),
        loop: converted.loop,
        hasAlpha: converted.hasAlpha,
        byteLength: converted.outputPngBytes,
        animationMetadata: converted.animationMetadata,
        warnings: converted.warnings,
      },
      warnings: converted.warnings,
    };
  }

  const pngRes = validateCapePngUploadDataUri(trimmed, options);
  if (!pngRes.ok) return pngRes;
  return {
    ok: true,
    convertedFromGif: false,
    pngDataUri: trimmed,
    textureFilename: rawName || 'cape.png',
    decoded: pngRes.decoded,
    cape: pngRes.cape,
    warnings: pngRes.cape.warnings,
  };
}

export function detectAnimatedTexture(
  decoded: DecodedTextureBinary,
  category?: string,
  explicitMetadata?: CosmeticAnimationMetadataDto | null,
): {animated: boolean; metadata: CosmeticAnimationMetadataDto | null} {
  if (
    explicitMetadata &&
    Number.isFinite(explicitMetadata.frameWidth) &&
    Number.isFinite(explicitMetadata.frameHeight) &&
    Number.isFinite(explicitMetadata.frameCount) &&
    explicitMetadata.frameCount >= 2
  ) {
    const safeFrameCount = Math.max(2, Math.min(CAPE_MAX_FRAMES, Math.round(explicitMetadata.frameCount)));
    const safeFrameTimeMs = Math.max(
      CAPE_MIN_FRAME_TIME_MS,
      Math.min(CAPE_MAX_FRAME_TIME_MS, Math.round(explicitMetadata.frameTimeMs || 100)),
    );
    const frameDelaysMs = sanitizeFrameDelaysMs(explicitMetadata.frameDelaysMs, safeFrameCount);
    return {
      animated: true,
      metadata: {
        frameWidth: Math.max(1, Math.round(explicitMetadata.frameWidth)),
        frameHeight: Math.max(1, Math.round(explicitMetadata.frameHeight)),
        frameCount: safeFrameCount,
        frameTimeMs: safeFrameTimeMs,
        ...(frameDelaysMs ? {frameDelaysMs} : {}),
        loop: explicitMetadata.loop !== false,
      },
    };
  }

  const dims = readImageDimensions(decoded.buffer, decoded.contentType);

  // Capes strictly use PNG (static or vertical PNG sprite sheet).
  if (category === 'cloaks') {
    if (decoded.contentType === 'image/png' && dims) {
      const detected = detectCapeFrameLayout(dims.width, dims.height);
      if (detected?.isAnimated) {
        return {
          animated: true,
          metadata: {
            frameWidth: detected.frameWidth,
            frameHeight: detected.frameHeight,
            frameCount: detected.frameCount,
            frameTimeMs: 100,
            loop: true,
          },
        };
      }
    }
    return {animated: false, metadata: null};
  }

  // Legacy non-cape GIF fallback (kept read-only for existing non-cape assets).
  if (decoded.contentType === 'image/gif') {
    return {
      animated: true,
      metadata: {
        frameWidth: dims?.width ?? 64,
        frameHeight: dims?.height ?? 32,
        frameCount: 2,
        frameTimeMs: 100,
        loop: true,
      },
    };
  }

  // Non-cape square-frame vertical sprite sheet heuristic (height >= 2*width).
  if (dims && dims.width > 0 && dims.height >= dims.width * 2 && dims.height % dims.width === 0) {
    const frameCount = Math.floor(dims.height / dims.width);
    if (frameCount >= 2 && frameCount <= CAPE_MAX_FRAMES) {
      return {
        animated: true,
        metadata: {
          frameWidth: dims.width,
          frameHeight: dims.width,
          frameCount,
          frameTimeMs: 100,
          loop: true,
        },
      };
    }
  }

  return {animated: false, metadata: null};
}

function normalizeStorageBackend(raw: string | null | undefined): CosmeticStorageBackend {
  if (raw === 'r2' || raw === 'hybrid') return raw;
  return 'database';
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function parseAnimationMetadataJson(raw: string | null | undefined): CosmeticAnimationMetadataDto | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CosmeticAnimationMetadataDto>;
    if (
      typeof parsed.frameWidth === 'number' &&
      typeof parsed.frameHeight === 'number' &&
      typeof parsed.frameCount === 'number' &&
      parsed.frameCount >= 2
    ) {
      const safeCount = Math.round(parsed.frameCount);
      const frameDelaysMs = sanitizeFrameDelaysMs(parsed.frameDelaysMs, safeCount);
      return {
        frameWidth: parsed.frameWidth,
        frameHeight: parsed.frameHeight,
        frameCount: safeCount,
        frameTimeMs: typeof parsed.frameTimeMs === 'number' && parsed.frameTimeMs > 0 ? parsed.frameTimeMs : 100,
        ...(frameDelaysMs ? {frameDelaysMs} : {}),
        loop: parsed.loop !== false,
      };
    }
  } catch {
    // ignore malformed json
  }
  return null;
}

function parseTexturesManifestJson(raw: string | null | undefined): CosmeticTextureAssetDto[] | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is CosmeticTextureAssetDto =>
          Boolean(item && typeof item === 'object' && typeof (item as CosmeticTextureAssetDto).sha256 === 'string'),
      );
    }
  } catch {
    // ignore malformed json
  }
  return null;
}

const KNOWN_ASSET_CDN_ONLY_HOSTS = new Set<string>(['assets.mapleclient.net']);

function normalizeOriginUrl(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\/+$/, '');
}

function isCdnOnlyHostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return KNOWN_ASSET_CDN_ONLY_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Checks whether a stored URL is a genuine external object URL (e.g. R2)
 * and NOT a misrouted `/api/...` proxy path that accidentally inherited a CDN host.
 */
export function isValidExternalR2AssetUrl(
  rawUrl: string | null | undefined,
): rawUrl is string {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname.startsWith('/api/')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Sanitizes a base URL used exclusively to construct `/api/v1/client/cosmetics/...`
 * proxy paths. Refuses CDN-only hosts (such as `assets.mapleclient.net`) and falls
 * back to relative same-origin paths (`''`) if no website origin is supplied.
 */
function resolveApiProxyBaseUrl(rawBase: string | null | undefined): string {
  const clean = normalizeOriginUrl(rawBase);
  if (!clean) return '';
  if (isCdnOnlyHostUrl(clean)) return '';
  return clean;
}

/**
 * Returns the canonical website origin (`APP_URL`) used for API proxy paths.
 * Never returns `MAPLE_ASSET_CDN_URL` so `/api/...` routes are never placed on R2.
 */
export function resolveApiAssetBaseUrl(
  configOrUrl?: Pick<ServerConfig, 'appUrl' | 'assetCdnUrl' | 'r2'> | string | null,
): string {
  if (!configOrUrl) return '';
  if (typeof configOrUrl === 'string') {
    return resolveApiProxyBaseUrl(configOrUrl);
  }
  const candidate = normalizeOriginUrl(configOrUrl.appUrl);
  if (!candidate) return '';
  const r2Host = (() => {
    try {
      return configOrUrl.r2?.publicBaseUrl ? new URL(configOrUrl.r2.publicBaseUrl).hostname.toLowerCase() : null;
    } catch {
      return null;
    }
  })();
  try {
    const appHost = new URL(candidate).hostname.toLowerCase();
    if (KNOWN_ASSET_CDN_ONLY_HOSTS.has(appHost) || (r2Host && appHost === r2Host)) {
      return '';
    }
  } catch {
    return '';
  }
  return candidate;
}

/**
 * Returns the public asset CDN base URL (`MAPLE_ASSET_CDN_URL` or R2 public URL),
 * falling back to `APP_URL` when no CDN origin is configured.
 * Use ONLY for actual public R2 object delivery / descriptors — never for `/api/...` routes.
 */
export function resolveAssetCdnBaseUrl(
  configOrUrl?: Pick<ServerConfig, 'appUrl' | 'assetCdnUrl' | 'r2'> | string | null,
): string {
  if (!configOrUrl) return '';
  if (typeof configOrUrl === 'string') {
    return normalizeOriginUrl(configOrUrl);
  }
  return normalizeOriginUrl(
    configOrUrl.assetCdnUrl || configOrUrl.r2?.publicBaseUrl || configOrUrl.appUrl || '',
  );
}

/**
 * Resolves the base URL for API proxy asset paths.
 * Always uses the canonical website origin (`APP_URL`) — never `MAPLE_ASSET_CDN_URL`.
 */
export function resolveAssetBaseUrl(
  configOrUrl?: Pick<ServerConfig, 'appUrl' | 'assetCdnUrl' | 'r2'> | string | null,
): string {
  return resolveApiAssetBaseUrl(configOrUrl);
}

export function resolveApprovedAssetCdnHosts(
  config: Pick<ServerConfig, 'appUrl' | 'assetCdnUrl' | 'approvedAssetCdnHosts' | 'r2'>,
): string[] {
  const hosts = new Set<string>(['mapleclient.net', 'www.mapleclient.net', 'cdn.mapleclient.net']);
  for (const h of config.approvedAssetCdnHosts ?? []) {
    const clean = h.trim().toLowerCase();
    if (clean) hosts.add(clean);
  }
  for (const rawUrl of [config.appUrl, config.assetCdnUrl, config.r2?.publicBaseUrl]) {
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
  byteLength: number;
  assetVersion: string;
} {
  const json = JSON.stringify(model);
  const byteLength = Buffer.byteLength(json, 'utf8');
  const sha256 = crypto.createHash('sha256').update(json, 'utf8').digest('hex');
  return {
    json,
    sha256,
    byteLength,
    assetVersion: sha256.slice(0, 12),
  };
}

export function buildCosmeticAssetMetadata(
  cosmetic: {
    id: string;
    category?: string;
    isPublished?: boolean;
    bbmodel: NormalizedBbmodel;
    previewImageData?: string | null;
    storedMeta?: StoredAssetMetadataRow | null;
  },
  assetBaseUrl = '',
): CosmeticAssetMetadataDto {
  const base = resolveApiProxyBaseUrl(assetBaseUrl);
  const encodedId = encodeURIComponent(cosmetic.id);
  const stored = cosmetic.storedMeta ?? null;
  const isPublished = cosmetic.isPublished !== false;

  const {sha256: computedModelSha, assetVersion: computedVersion} = serializeBbmodelAsset(cosmetic.bbmodel);
  const modelSha256 = stored?.model_sha256 || computedModelSha;
  const assetVersion = stored?.asset_version || computedVersion;
  const useExternalR2Urls = isPublished && isValidExternalR2AssetUrl(stored?.model_url);

  const modelUrl = useExternalR2Urls
    ? stored!.model_url!.trim()
    : `${base}/api/v1/client/cosmetics/${encodedId}/model?v=${assetVersion}`;

  const storedAnimMeta = parseAnimationMetadataJson(stored?.animation_metadata_json);
  let detectedAnimated = toBool(stored?.is_animated);
  let resolvedAnimMeta: CosmeticAnimationMetadataDto | null = storedAnimMeta;

  const storedTextures = isPublished ? parseTexturesManifestJson(stored?.textures_manifest_json) : null;
  let textures: CosmeticTextureAssetDto[];
  if (storedTextures && storedTextures.length > 0) {
    textures = storedTextures.map((tex) => ({
      ...tex,
      url: isValidExternalR2AssetUrl(tex.url)
        ? tex.url.trim()
        : `${base}/api/v1/client/cosmetics/${encodedId}/textures/${tex.index}?v=${tex.sha256.slice(0, 12)}`,
    }));
  } else {
    textures = [];
    for (let i = 0; i < cosmetic.bbmodel.textures.length; i += 1) {
      const tex = cosmetic.bbmodel.textures[i];
      const decoded = decodeDataUriTexture(tex?.source);
      if (!decoded) continue;
      const versionTag = decoded.sha256.slice(0, 12);
      const dims = readImageDimensions(decoded.buffer, decoded.contentType);
      const anim = detectAnimatedTexture(decoded, cosmetic.category, i === 0 ? storedAnimMeta : null);
      if (anim.animated && !detectedAnimated) {
        detectedAnimated = true;
        resolvedAnimMeta = anim.metadata;
      }
      textures.push({
        index: i,
        id: tex?.id !== undefined ? String(tex.id) : String(i),
        name: tex?.name?.trim() || `texture_${i}.png`,
        contentType: decoded.contentType,
        byteLength: decoded.byteLength,
        sha256: decoded.sha256,
        url: `${base}/api/v1/client/cosmetics/${encodedId}/textures/${i}?v=${versionTag}`,
        storageKey: null,
        animated: anim.animated,
        width:
          typeof tex?.width === 'number' && Number.isFinite(tex.width)
            ? tex.width
            : dims?.width ?? null,
        height:
          typeof tex?.height === 'number' && Number.isFinite(tex.height)
            ? tex.height
            : dims?.height ?? null,
      });
    }
  }

  let previewImageUrl: string | null = null;
  if (isPublished && isValidExternalR2AssetUrl(stored?.preview_url)) {
    previewImageUrl = stored!.preview_url!.trim();
  } else if (cosmetic.previewImageData) {
    const decodedPreview = decodeDataUriTexture(cosmetic.previewImageData);
    if (decodedPreview) {
      previewImageUrl = `${base}/api/v1/client/cosmetics/${encodedId}/preview?v=${decodedPreview.sha256.slice(0, 12)}`;
    }
  }

  const thumbnailSha256 = stored?.thumbnail_sha256 || stored?.preview_sha256 || null;
  let thumbnailUrl: string | null = null;
  if (isPublished && isValidExternalR2AssetUrl(stored?.thumbnail_url)) {
    thumbnailUrl = stored!.thumbnail_url!.trim();
  } else if (previewImageUrl) {
    thumbnailUrl = previewImageUrl;
  }

  const animationSpriteUrl =
    isPublished && isValidExternalR2AssetUrl(stored?.animation_sprite_url)
      ? stored!.animation_sprite_url!.trim()
      : detectedAnimated && textures[0]?.url
        ? `${base}/api/v1/client/cosmetics/${encodedId}/sprite?v=${(stored?.animation_sprite_sha256 || textures[0].sha256).slice(0, 12)}`
        : null;

  return {
    modelFormat: 'bbmodel',
    assetVersion,
    modelUrl,
    modelSha256,
    modelStorageKey: stored?.model_storage_key ?? null,
    textureUrl: textures[0]?.url ?? null,
    textureSha256: textures[0]?.sha256 ?? null,
    previewImageUrl,
    previewUrl: previewImageUrl,
    thumbnailUrl,
    thumbnailSha256,
    isAnimated: detectedAnimated,
    animationSpriteUrl,
    animationSpriteSha256: stored?.animation_sprite_sha256 ?? (detectedAnimated ? textures[0]?.sha256 ?? null : null),
    animationMetadata: resolvedAnimMeta,
    storageBackend: normalizeStorageBackend(stored?.storage_backend),
    r2SyncedAtIso: stored?.r2_synced_at ?? null,
    textures,
  };
}

export function buildCosmeticAssetMetadataFromStoredRow(
  row: StoredAssetMetadataRow & {id: string; is_published?: number | boolean | null},
  assetBaseUrl = '',
): CosmeticAssetMetadataDto | null {
  if (!row.model_sha256 || !row.asset_version) return null;
  const base = resolveApiProxyBaseUrl(assetBaseUrl);
  const encodedId = encodeURIComponent(row.id);
  const isPublished = toBool(row.is_published ?? true);
  const useR2 = isPublished && isValidExternalR2AssetUrl(row.model_url);
  const modelUrl = useR2
    ? row.model_url!.trim()
    : `${base}/api/v1/client/cosmetics/${encodedId}/model?v=${row.asset_version}`;

  const parsedManifest = parseTexturesManifestJson(row.textures_manifest_json) ?? [];
  const textures = parsedManifest.map((tex) => ({
    ...tex,
    url:
      isPublished && isValidExternalR2AssetUrl(tex.url)
        ? tex.url.trim()
        : `${base}/api/v1/client/cosmetics/${encodedId}/textures/${tex.index}?v=${tex.sha256.slice(0, 12)}`,
  }));

  const primaryTextureUrl =
    isPublished && isValidExternalR2AssetUrl(row.primary_texture_url)
      ? row.primary_texture_url!.trim()
      : textures[0]?.url ??
        (row.primary_texture_sha256
          ? `${base}/api/v1/client/cosmetics/${encodedId}/textures/0?v=${row.primary_texture_sha256.slice(0, 12)}`
          : null);

  const previewImageUrl =
    isPublished && isValidExternalR2AssetUrl(row.preview_url)
      ? row.preview_url!.trim()
      : row.preview_sha256
        ? `${base}/api/v1/client/cosmetics/${encodedId}/preview?v=${row.preview_sha256.slice(0, 12)}`
        : null;

  const thumbnailUrl =
    isPublished && isValidExternalR2AssetUrl(row.thumbnail_url)
      ? row.thumbnail_url!.trim()
      : previewImageUrl;

  const isAnimated = toBool(row.is_animated);
  const animationSpriteUrl =
    isPublished && isValidExternalR2AssetUrl(row.animation_sprite_url)
      ? row.animation_sprite_url!.trim()
      : isAnimated && row.animation_sprite_sha256
        ? `${base}/api/v1/client/cosmetics/${encodedId}/sprite?v=${row.animation_sprite_sha256.slice(0, 12)}`
        : null;

  return {
    modelFormat: 'bbmodel',
    assetVersion: row.asset_version,
    modelUrl,
    modelSha256: row.model_sha256,
    modelStorageKey: row.model_storage_key ?? null,
    textureUrl: primaryTextureUrl,
    textureSha256: row.primary_texture_sha256 ?? textures[0]?.sha256 ?? null,
    previewImageUrl,
    previewUrl: previewImageUrl,
    thumbnailUrl,
    thumbnailSha256: row.thumbnail_sha256 ?? row.preview_sha256 ?? null,
    isAnimated,
    animationSpriteUrl,
    animationSpriteSha256: row.animation_sprite_sha256 ?? null,
    animationMetadata: parseAnimationMetadataJson(row.animation_metadata_json),
    storageBackend: normalizeStorageBackend(row.storage_backend),
    r2SyncedAtIso: row.r2_synced_at ?? null,
    textures,
  };
}

export interface ExistingR2AssetEntry {
  url: string | null;
  sha256?: string | null;
}

export async function cleanupUploadedR2Keys(
  r2: R2StorageClient | null | undefined,
  uploadedKeys: readonly string[],
  protectedExistingKeys?: ReadonlySet<string>,
): Promise<{deletedKeys: string[]; failedDeleteKeys: string[]}> {
  if (!r2?.configured || uploadedKeys.length === 0) {
    return {deletedKeys: [], failedDeleteKeys: []};
  }
  const uniqueTargets = Array.from(
    new Set(uploadedKeys.filter((k) => Boolean(k) && !protectedExistingKeys?.has(k))),
  );
  if (uniqueTargets.length === 0) {
    return {deletedKeys: [], failedDeleteKeys: []};
  }
  const results = await Promise.allSettled(uniqueTargets.map((key) => r2.deleteObject(key)));
  const deletedKeys: string[] = [];
  const failedDeleteKeys: string[] = [];
  for (let i = 0; i < uniqueTargets.length; i += 1) {
    const outcome = results[i];
    if (outcome.status === 'fulfilled' && outcome.value.ok) {
      deletedKeys.push(uniqueTargets[i]);
    } else {
      failedDeleteKeys.push(uniqueTargets[i]);
    }
  }
  return {deletedKeys, failedDeleteKeys};
}

export async function uploadCosmeticAssetsToR2(
  r2: R2StorageClient | null | undefined,
  params: {
    cosmeticId: string;
    category: string;
    isPublished: boolean;
    bbmodel: NormalizedBbmodel;
    previewImageData?: string | null;
    thumbnailImageData?: string | null;
    animationMetadata?: CosmeticAnimationMetadataDto | null;
    disableAutoAnimation?: boolean;
    assetBaseUrl?: string;
    existingAssets?: ReadonlyMap<string, ExistingR2AssetEntry>;
    preserveExistingThumbnail?: {
      storageKey: string | null;
      url: string | null;
      sha256: string | null;
    } | null;
  },
): Promise<UploadedCosmeticR2Result> {
  const {json: modelJson, sha256: modelSha256, byteLength: modelByteLength, assetVersion} =
    serializeBbmodelAsset(params.bbmodel);
  const base = resolveApiProxyBaseUrl(params.assetBaseUrl);
  const encodedId = encodeURIComponent(params.cosmeticId);

  const canUploadPublicR2 = Boolean(params.isPublished && r2?.configured);
  const existingAssets = params.existingAssets;
  const uploadedKeys: string[] = [];
  const reusedKeys: string[] = [];
  const failedKeys: string[] = [];
  const warnings: string[] = [];
  let uploadedCount = 0;
  let reusedCount = 0;

  // 1. Model file (.bbmodel JSON)
  let modelStorageKey: string | null = null;
  let modelUrl: string | null = null;
  if (canUploadPublicR2 && r2) {
    const key = buildCosmeticModelKey(params.cosmeticId, assetVersion);
    const existing = existingAssets?.get(key);
    if (existing && (!existing.sha256 || existing.sha256 === modelSha256)) {
      modelStorageKey = key;
      modelUrl = existing.url ?? r2.getPublicUrl(key);
      reusedKeys.push(key);
      reusedCount += 1;
    } else {
      const putModel = await r2.putObject({
        key,
        body: modelJson,
        contentType: 'application/json; charset=utf-8',
        cacheControl: R2_IMMUTABLE_CACHE_CONTROL,
        sha256Hex: modelSha256,
        metadata: {
          'cosmetic-id': params.cosmeticId,
          'asset-version': assetVersion,
        },
      });
      if (putModel.ok) {
        modelStorageKey = putModel.key;
        modelUrl = putModel.url;
        uploadedKeys.push(putModel.key);
        uploadedCount += 1;
      } else {
        failedKeys.push(key);
        warnings.push(putModel.error);
      }
    }
  }

  // 2. Textures & animated cape sprite sheets
  const textures: CosmeticTextureAssetDto[] = [];
  let isAnimated = false;
  let animationMetadata: CosmeticAnimationMetadataDto | null = null;
  let animationSpriteStorageKey: string | null = null;
  let animationSpriteUrl: string | null = null;
  let animationSpriteSha256: string | null = null;
  let textureUploadAttempted = 0;
  let textureUploadSucceeded = 0;

  for (let i = 0; i < params.bbmodel.textures.length; i += 1) {
    const tex = params.bbmodel.textures[i];
    const decoded = decodeDataUriTexture(tex?.source);
    if (!decoded) continue;

    const versionTag = decoded.sha256.slice(0, 12);
    const dims = readImageDimensions(decoded.buffer, decoded.contentType);
    const anim = params.disableAutoAnimation
      ? {animated: false, metadata: null}
      : detectAnimatedTexture(
          decoded,
          params.category,
          i === 0 ? params.animationMetadata : null,
        );
    if (anim.animated && !isAnimated) {
      isAnimated = true;
      animationMetadata = anim.metadata;
      animationSpriteSha256 = decoded.sha256;
    }

    let storageKey: string | null = null;
    let url = `${base}/api/v1/client/cosmetics/${encodedId}/textures/${i}?v=${versionTag}`;

    if (canUploadPublicR2 && r2) {
      textureUploadAttempted += 1;
      const key = buildCosmeticTextureKey(
        params.cosmeticId,
        i,
        versionTag,
        decoded.contentType,
        anim.animated,
      );
      const existing = existingAssets?.get(key);
      if (existing && (!existing.sha256 || existing.sha256 === decoded.sha256)) {
        storageKey = key;
        const resolvedUrl = existing.url ?? r2.getPublicUrl(key);
        if (resolvedUrl) url = resolvedUrl;
        reusedKeys.push(key);
        reusedCount += 1;
        textureUploadSucceeded += 1;
        if (anim.animated && !animationSpriteStorageKey) {
          animationSpriteStorageKey = key;
          animationSpriteUrl = resolvedUrl;
        }
      } else {
        const putTex = await r2.putObject({
          key,
          body: decoded.buffer,
          contentType: decoded.contentType,
          cacheControl: R2_IMMUTABLE_CACHE_CONTROL,
          sha256Hex: decoded.sha256,
          metadata: {
            'cosmetic-id': params.cosmeticId,
            'texture-index': String(i),
            animated: anim.animated ? 'true' : 'false',
          },
        });
        if (putTex.ok) {
          storageKey = putTex.key;
          if (putTex.url) url = putTex.url;
          uploadedKeys.push(putTex.key);
          textureUploadSucceeded += 1;
          uploadedCount += 1;
          if (anim.animated && !animationSpriteStorageKey) {
            animationSpriteStorageKey = putTex.key;
            animationSpriteUrl = putTex.url;
          }
        } else {
          failedKeys.push(key);
          warnings.push(putTex.error);
        }
      }
    }

    textures.push({
      index: i,
      id: tex?.id !== undefined ? String(tex.id) : String(i),
      name: tex?.name?.trim() || `texture_${i}.png`,
      contentType: decoded.contentType,
      byteLength: decoded.byteLength,
      sha256: decoded.sha256,
      url,
      storageKey,
      animated: anim.animated,
      width:
        typeof tex?.width === 'number' && Number.isFinite(tex.width)
          ? tex.width
          : dims?.width ?? null,
      height:
        typeof tex?.height === 'number' && Number.isFinite(tex.height)
          ? tex.height
          : dims?.height ?? null,
    });
  }

  // 3. Preview image (static store render)
  let previewStorageKey: string | null = null;
  let previewUrl: string | null = null;
  let previewSha256: string | null = null;
  let previewFailed = false;
  if (params.previewImageData) {
    const decodedPreview = decodeDataUriTexture(params.previewImageData);
    if (decodedPreview) {
      previewSha256 = decodedPreview.sha256;
      const versionTag = decodedPreview.sha256.slice(0, 12);
      if (canUploadPublicR2 && r2) {
        const key = buildCosmeticPreviewKey(params.cosmeticId, versionTag, decodedPreview.contentType);
        const existing = existingAssets?.get(key);
        if (existing && (!existing.sha256 || existing.sha256 === decodedPreview.sha256)) {
          previewStorageKey = key;
          previewUrl = existing.url ?? r2.getPublicUrl(key);
          reusedKeys.push(key);
          reusedCount += 1;
        } else {
          const putPrev = await r2.putObject({
            key,
            body: decodedPreview.buffer,
            contentType: decodedPreview.contentType,
            cacheControl: R2_IMMUTABLE_CACHE_CONTROL,
            sha256Hex: decodedPreview.sha256,
            metadata: {'cosmetic-id': params.cosmeticId, role: 'preview'},
          });
          if (putPrev.ok) {
            previewStorageKey = putPrev.key;
            previewUrl = putPrev.url;
            uploadedKeys.push(putPrev.key);
            uploadedCount += 1;
          } else {
            previewFailed = true;
            failedKeys.push(key);
            warnings.push(putPrev.error);
          }
        }
      }
    }
  }

  // 4. Dedicated optimized thumbnail (falls back to preview image if not separately provided)
  let thumbnailStorageKey: string | null = null;
  let thumbnailUrl: string | null = null;
  let thumbnailSha256: string | null = null;
  if (params.thumbnailImageData) {
    const decodedThumb = decodeDataUriTexture(params.thumbnailImageData);
    if (decodedThumb) {
      thumbnailSha256 = decodedThumb.sha256;
      const versionTag = decodedThumb.sha256.slice(0, 12);
      if (canUploadPublicR2 && r2) {
        const key = buildCosmeticThumbnailKey(params.cosmeticId, versionTag, decodedThumb.contentType);
        const existing = existingAssets?.get(key);
        if (existing && (!existing.sha256 || existing.sha256 === decodedThumb.sha256)) {
          thumbnailStorageKey = key;
          thumbnailUrl = existing.url ?? r2.getPublicUrl(key);
          reusedKeys.push(key);
          reusedCount += 1;
        } else {
          const putThumb = await r2.putObject({
            key,
            body: decodedThumb.buffer,
            contentType: decodedThumb.contentType,
            cacheControl: R2_IMMUTABLE_CACHE_CONTROL,
            sha256Hex: decodedThumb.sha256,
            metadata: {'cosmetic-id': params.cosmeticId, role: 'thumbnail'},
          });
          if (putThumb.ok) {
            thumbnailStorageKey = putThumb.key;
            thumbnailUrl = putThumb.url;
            uploadedKeys.push(putThumb.key);
            uploadedCount += 1;
          } else {
            failedKeys.push(key);
            warnings.push(putThumb.error);
          }
        }
      }
    }
  } else if (
    params.thumbnailImageData === undefined &&
    params.preserveExistingThumbnail &&
    (params.preserveExistingThumbnail.storageKey ||
      params.preserveExistingThumbnail.url ||
      params.preserveExistingThumbnail.sha256)
  ) {
    // Preserve saved custom/auto-generated thumbnail when metadata, publish state,
    // or animation settings change without uploading a replacement thumbnail.
    thumbnailStorageKey = params.preserveExistingThumbnail.storageKey;
    thumbnailUrl =
      params.preserveExistingThumbnail.url &&
      isValidExternalR2AssetUrl(params.preserveExistingThumbnail.url)
        ? params.preserveExistingThumbnail.url
        : null;
    thumbnailSha256 = params.preserveExistingThumbnail.sha256;
  } else if (previewStorageKey || previewSha256) {
    thumbnailStorageKey = previewStorageKey;
    thumbnailUrl = previewUrl;
    thumbnailSha256 = previewSha256;
  }

  const totalR2SyncedCount = uploadedCount + reusedCount;
  const allSucceeded =
    canUploadPublicR2 &&
    Boolean(modelStorageKey) &&
    textureUploadSucceeded === textureUploadAttempted &&
    !previewFailed &&
    failedKeys.length === 0;
  const storageBackend: CosmeticStorageBackend = allSucceeded
    ? 'r2'
    : totalR2SyncedCount > 0
      ? 'hybrid'
      : 'database';

  const primary = textures[0] ?? null;

  return {
    storageBackend,
    modelStorageKey,
    modelUrl,
    modelSha256,
    modelByteLength,
    assetVersion,
    primaryTextureStorageKey: primary?.storageKey ?? null,
    primaryTextureUrl: primary?.url && isValidExternalR2AssetUrl(primary.url) ? primary.url : null,
    primaryTextureSha256: primary?.sha256 ?? null,
    primaryTextureContentType: primary?.contentType ?? null,
    primaryTextureByteLength: primary?.byteLength ?? null,
    texturesManifestJson: JSON.stringify(textures),
    previewStorageKey,
    previewUrl,
    previewSha256,
    thumbnailStorageKey,
    thumbnailUrl,
    thumbnailSha256,
    isAnimated,
    animationSpriteStorageKey,
    animationSpriteUrl,
    animationSpriteSha256,
    animationMetadataJson: animationMetadata ? JSON.stringify(animationMetadata) : null,
    r2SyncedAt: totalR2SyncedCount > 0 ? new Date().toISOString() : null,
    uploadedCount,
    uploadedKeys,
    reusedKeys,
    failedKeys,
    warnings,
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
  const cacheKey = assetBaseUrl.trim().replace(/\/+$/, '');
  let dbAssetMap = assetMapCacheByDb.get(db);
  if (!dbAssetMap) {
    dbAssetMap = new Map();
    assetMapCacheByDb.set(db, dbAssetMap);
  }
  const cached = dbAssetMap.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.map;
  }

  const out = new Map<string, CosmeticAssetMetadataDto>();
  type LightCatalogRow = StoredAssetMetadataRow &
    Record<string, unknown> & {
      id: string;
      slug: string;
      category?: string | null;
      is_published?: number | boolean | null;
    };

  let lightRows: LightCatalogRow[] = [];
  let hasR2MetadataCols = true;
  try {
    lightRows = await db.queryAll<LightCatalogRow>(
      `SELECT id, slug, category, is_published,
              storage_backend, model_storage_key, model_url, model_sha256, asset_version,
              primary_texture_url, primary_texture_sha256, textures_manifest_json,
              preview_url, preview_sha256, thumbnail_url, thumbnail_sha256,
              is_animated, animation_sprite_url, animation_sprite_sha256,
              animation_metadata_json, r2_synced_at
       FROM store_cosmetic_catalog`,
    );
  } catch {
    hasR2MetadataCols = false;
  }

  const legacyFallbackIds: string[] = [];
  if (hasR2MetadataCols) {
    for (const row of lightRows) {
      const fromStored = buildCosmeticAssetMetadataFromStoredRow(row, cacheKey);
      if (fromStored) {
        out.set(row.id, fromStored);
        if (row.slug) out.set(row.slug, fromStored);
      } else {
        legacyFallbackIds.push(row.id);
      }
    }
  }

  // Only read heavy bbmodel_json / preview_image_data blobs for rows that lack precomputed metadata.
  if (!hasR2MetadataCols || legacyFallbackIds.length > 0) {
    try {
      let legacyRows: {id: string; slug: string; category?: string; is_published?: number | boolean; bbmodel_json: string; preview_image_data?: string | null}[] = [];
      if (!hasR2MetadataCols) {
        legacyRows = await db.queryAll(
          `SELECT id, slug, category, is_published, bbmodel_json, preview_image_data FROM store_cosmetic_catalog`,
        );
      } else {
        const placeholders = legacyFallbackIds.map((_, i) => `$${i + 1}`).join(', ');
        legacyRows = await db.queryAll(
          `SELECT id, slug, category, is_published, bbmodel_json, preview_image_data
           FROM store_cosmetic_catalog
           WHERE id IN (${placeholders})`,
          legacyFallbackIds,
        );
      }
      for (const row of legacyRows) {
        try {
          const parsed = parseAndValidateBbmodel(row.bbmodel_json);
          if (!parsed.ok) continue;
          const meta = buildCosmeticAssetMetadata(
            {
              id: row.id,
              category: row.category,
              isPublished: toBool(row.is_published ?? true),
              bbmodel: parsed.model,
              previewImageData: row.preview_image_data,
            },
            cacheKey,
          );
          out.set(row.id, meta);
          if (row.slug) out.set(row.slug, meta);
        } catch {
          // skip malformed row
        }
      }
    } catch {
      return out;
    }
  }

  dbAssetMap.set(cacheKey, {
    expiresAt: Date.now() + ASSET_MAP_CACHE_TTL_MS,
    map: out,
  });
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
