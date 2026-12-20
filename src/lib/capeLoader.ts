import type {CosmeticAnimationMetadataDto} from '../../shared/bbmodel.ts';
import {
  CAPE_DEFAULT_FRAME_TIME_MS,
  CAPE_MAX_FRAMES,
  CAPE_MAX_FRAME_TIME_MS,
  CAPE_MIN_FRAME_TIME_MS,
  detectCapeFrameLayout,
} from '../../shared/cape.ts';

export interface ResolvedCapeFrameConfig {
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  frameTimeMs: number;
  frameDelaysMs: number[] | null;
  totalCycleMs: number;
  loop: boolean;
  isAnimated: boolean;
}

export interface CapeImageLoadResult {
  image: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  sourceUrl: string;
  dispose: () => void;
}

export interface LoadCapeImageOptions {
  signal?: AbortSignal;
  retries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
}

/**
 * Produces a stable primitive key for animation metadata so React effects never
 * reset or flicker when parent components pass fresh inline object literals.
 */
export function buildStableAnimationKey(
  animationMetadata?: CosmeticAnimationMetadataDto | null,
): string {
  if (!animationMetadata) return 'static';
  const delays =
    Array.isArray(animationMetadata.frameDelaysMs) && animationMetadata.frameDelaysMs.length > 0
      ? animationMetadata.frameDelaysMs.map((d) => Math.round(Number(d) || 0)).join(',')
      : '';
  return [
    Math.round(Number(animationMetadata.frameWidth) || 0),
    Math.round(Number(animationMetadata.frameHeight) || 0),
    Math.round(Number(animationMetadata.frameCount) || 1),
    Math.round(Number(animationMetadata.frameTimeMs) || CAPE_DEFAULT_FRAME_TIME_MS),
    animationMetadata.loop === false ? '0' : '1',
    delays,
  ].join('|');
}

function clampFrameTimeMs(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return CAPE_DEFAULT_FRAME_TIME_MS;
  return Math.max(CAPE_MIN_FRAME_TIME_MS, Math.min(CAPE_MAX_FRAME_TIME_MS, Math.round(num)));
}

/**
 * Resolves exact frame slicing geometry and timing for any static PNG cape,
 * animated vertical PNG sprite sheet, or converted GIF cape.
 * Falls back to dimension-based detection if metadata is missing or disagrees
 * with the decoded image dimensions.
 */
export function resolveCapeFrameConfig(
  texW: number,
  texH: number,
  animationMetadata?: CosmeticAnimationMetadataDto | null,
): ResolvedCapeFrameConfig {
  const safeW = Math.max(1, Math.round(texW));
  const safeH = Math.max(1, Math.round(texH));
  const defaultFrameTimeMs = clampFrameTimeMs(animationMetadata?.frameTimeMs);
  const loop = animationMetadata?.loop !== false;

  const detected = detectCapeFrameLayout(safeW, safeH);

  let frameWidth = safeW;
  let frameHeight = safeH;
  let frameCount = 1;

  const metaValidForTexture = Boolean(
    animationMetadata &&
      animationMetadata.frameCount >= 2 &&
      animationMetadata.frameWidth > 0 &&
      animationMetadata.frameHeight > 0 &&
      animationMetadata.frameWidth <= safeW &&
      animationMetadata.frameHeight <= safeH &&
      Math.floor(safeH / animationMetadata.frameHeight) >= 2 &&
      // Require exact width match when metadata claims a vertical strip; otherwise auto-detect.
      animationMetadata.frameWidth === safeW &&
      animationMetadata.frameCount <= Math.floor(safeH / animationMetadata.frameHeight),
  );

  if (metaValidForTexture && animationMetadata) {
    frameWidth = Math.round(animationMetadata.frameWidth);
    frameHeight = Math.round(animationMetadata.frameHeight);
    const maxPossible = Math.max(1, Math.min(CAPE_MAX_FRAMES, Math.floor(safeH / frameHeight)));
    frameCount = Math.max(1, Math.min(Math.round(animationMetadata.frameCount), maxPossible));
  } else if (detected && detected.isAnimated) {
    frameWidth = detected.frameWidth;
    frameHeight = detected.frameHeight;
    frameCount = Math.max(1, Math.min(CAPE_MAX_FRAMES, detected.frameCount));
  } else if (detected) {
    frameWidth = detected.frameWidth;
    frameHeight = detected.frameHeight;
    frameCount = 1;
  }

  let frameDelaysMs: number[] | null = null;
  if (
    frameCount >= 2 &&
    Array.isArray(animationMetadata?.frameDelaysMs) &&
    animationMetadata.frameDelaysMs.length === frameCount
  ) {
    frameDelaysMs = animationMetadata.frameDelaysMs.map((d) => clampFrameTimeMs(d));
  }

  const totalCycleMs = frameDelaysMs
    ? frameDelaysMs.reduce((sum, d) => sum + d, 0)
    : frameCount * defaultFrameTimeMs;

  return {
    frameWidth,
    frameHeight,
    frameCount,
    frameTimeMs: defaultFrameTimeMs,
    frameDelaysMs,
    totalCycleMs: Math.max(defaultFrameTimeMs, totalCycleMs),
    loop,
    isAnimated: frameCount >= 2,
  };
}

/**
 * Pure animation clock helper supporting uniform frame delays and exact
 * per-frame GIF durations, with looping or single-pass hold.
 */
export function computeCapeFrameAtTime(
  config: Pick<
    ResolvedCapeFrameConfig,
    'frameCount' | 'frameTimeMs' | 'frameDelaysMs' | 'totalCycleMs' | 'loop'
  >,
  elapsedMs: number,
): {idx: number; ended: boolean} {
  if (config.frameCount <= 1) {
    return {idx: 0, ended: true};
  }
  const safeElapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const total = Math.max(CAPE_MIN_FRAME_TIME_MS, config.totalCycleMs);

  if (!config.loop && safeElapsed >= total) {
    return {idx: config.frameCount - 1, ended: true};
  }

  const pos = config.loop ? safeElapsed % total : safeElapsed;
  if (!config.frameDelaysMs || config.frameDelaysMs.length !== config.frameCount) {
    const idx = Math.min(config.frameCount - 1, Math.floor(pos / Math.max(1, config.frameTimeMs)));
    return {idx, ended: false};
  }

  let acc = 0;
  for (let i = 0; i < config.frameDelaysMs.length; i += 1) {
    acc += config.frameDelaysMs[i];
    if (pos < acc) {
      return {idx: i, ended: false};
    }
  }
  return {idx: config.frameCount - 1, ended: false};
}

/**
 * Deduplicates and trims candidate cape asset URLs while preserving priority order.
 */
export function buildCapeCandidateUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

const NON_TRANSIENT_HTTP_STATUSES = new Set([400, 401, 403, 404, 410]);
const KNOWN_ASSET_CDN_HOSTS = new Set(['assets.mapleclient.net']);

export interface CapePreviewSourceCandidateInput {
  isPublished?: boolean;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  textureUrl?: string | null;
  thumbnailUrl?: string | null;
  previewImageUrl?: string | null;
  embeddedTextureSource?: string | null;
}

export interface ResolvedCapePreviewSources {
  src: string;
  fallbackSrcs: string[];
}

function isDataImageUri(url: string | null | undefined): boolean {
  return typeof url === 'string' && /^data:image\//i.test(url.trim());
}

function isThumbnailOrPreviewAssetUrl(url: string): boolean {
  if (isDataImageUri(url)) return false;
  try {
    const parsed = new URL(url, 'https://mapleclient.net');
    const path = parsed.pathname.toLowerCase();
    return (
      /\/(?:thumbnail|preview)$/.test(path) ||
      /\/(?:thumbnails|previews)\//.test(path)
    );
  } catch {
    return /\/(?:thumbnail|preview)(?:$|[?#])/i.test(url);
  }
}

function normalizeStaffCapeAssetUrl(
  rawUrl: string | null | undefined,
  options: {isPublished?: boolean; excludedUrls: Set<string>},
): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (isDataImageUri(trimmed)) return trimmed;
  if (options.excludedUrls.has(trimmed)) return null;
  if (isThumbnailOrPreviewAssetUrl(trimmed)) return null;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const isApiPath = parsed.pathname.startsWith('/api/');
    if (isApiPath && KNOWN_ASSET_CDN_HOSTS.has(host)) {
      // Never send /api/... proxy requests to the R2 asset CDN host.
      return null;
    }
    if (isApiPath && options.isPublished === false) {
      // Use a same-origin relative path so the browser always sends the staff session cookie.
      return `${parsed.pathname}${parsed.search}`;
    }
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Resolves full-resolution cape preview candidate URLs for the Staff Panel.
 * - Animated capes try `animationSpriteUrl` first, then fall back to the embedded
 *   `bbmodel.textures[0].source` (and `textureUrl` if distinct).
 * - Static capes use the embedded texture first, then `textureUrl`.
 * - Never falls back to `thumbnailUrl` or `previewImageUrl`.
 * - Rewrites unpublished API proxy paths to same-origin relative URLs so session auth works.
 * - Drops misrouted `/api/...` URLs pointing at `assets.mapleclient.net`.
 */
export function resolveStaffCapePreviewSources(
  input: CapePreviewSourceCandidateInput,
): ResolvedCapePreviewSources {
  const excludedUrls = new Set<string>();
  for (const excluded of [input.thumbnailUrl, input.previewImageUrl]) {
    if (typeof excluded === 'string' && excluded.trim()) {
      excludedUrls.add(excluded.trim());
    }
  }

  const embedded =
    typeof input.embeddedTextureSource === 'string' && isDataImageUri(input.embeddedTextureSource)
      ? input.embeddedTextureSource.trim()
      : null;
  const sprite = input.isAnimated
    ? normalizeStaffCapeAssetUrl(input.animationSpriteUrl, {
        isPublished: input.isPublished,
        excludedUrls,
      })
    : null;
  const texture = normalizeStaffCapeAssetUrl(input.textureUrl, {
    isPublished: input.isPublished,
    excludedUrls,
  });

  const candidates = input.isAnimated
    ? buildCapeCandidateUrls([sprite, embedded, texture])
    : buildCapeCandidateUrls([embedded, texture]);

  return {
    src: candidates[0] ?? '',
    fallbackSrcs: candidates.slice(1),
  };
}

function isDataUri(url: string): boolean {
  return /^data:/i.test(url);
}

function isSameOriginUrl(url: string): boolean {
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  if (typeof window === 'undefined' || !window.location?.origin) return false;
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

function decodeHtmlImage(
  src: string,
  options: {crossOrigin?: 'anonymous'; signal?: AbortSignal},
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    if (options.crossOrigin) {
      img.crossOrigin = options.crossOrigin;
    }

    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      options.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
      img.src = '';
      reject(new DOMException('Aborted', 'AbortError'));
    };

    options.signal?.addEventListener('abort', onAbort, {once: true});

    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      cleanup();
      if (w <= 0 || h <= 0) {
        reject(new Error('Decoded image has invalid dimensions.'));
        return;
      }
      resolve(img);
    };

    img.onerror = () => {
      cleanup();
      reject(new Error('Failed to decode cape image.'));
    };

    img.src = src;
  });
}

/**
 * Loads a cape texture reliably across data URIs, same-origin proxy endpoints,
 * and cross-origin CDNs (e.g. R2).
 *
 * Uses fetch()+Blob object URLs for HTTP(S) assets so that earlier <img> card
 * loads without `crossOrigin="anonymous"` cannot poison the browser CORS cache
 * when the 3D WebGL viewer uploads the texture to the GPU.
 */
export async function loadCapeTextureImage(
  urls: string | Array<string | null | undefined>,
  options: LoadCapeImageOptions = {},
): Promise<CapeImageLoadResult> {
  const candidates = buildCapeCandidateUrls(Array.isArray(urls) ? urls : [urls]);
  if (candidates.length === 0) {
    throw new Error('No cape asset URL was provided.');
  }

  const maxRetries = Math.max(0, options.retries ?? 2);
  const baseRetryDelayMs = Math.max(0, options.retryDelayMs ?? 350);
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 12_000);
  const fetchFn = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  const createUrl =
    options.createObjectUrl ??
    (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL.bind(URL)
      : undefined);
  const revokeUrl =
    options.revokeObjectUrl ??
    (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'
      ? URL.revokeObjectURL.bind(URL)
      : undefined);

  let lastError: unknown = new Error('Unable to load cape preview.');

  for (const url of candidates) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    // Data URIs never need fetch or CORS headers.
    if (isDataUri(url)) {
      try {
        const img = await decodeHtmlImage(url, {signal: options.signal});
        return {
          image: img,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          sourceUrl: url,
          dispose: () => {},
        };
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        lastError = err;
        continue;
      }
    }

    const sameOrigin = isSameOriginUrl(url);

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (options.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      if (attempt > 0) {
        await sleepAbortable(baseRetryDelayMs * attempt, options.signal);
      }

      // Attempt 1: CORS-safe fetch -> Blob -> Object URL (prevents browser CORS-cache poisoning)
      if (fetchFn && createUrl && revokeUrl) {
        const attemptController = new AbortController();
        const timeoutId = globalThis.setTimeout(() => attemptController.abort(), timeoutMs);
        const onParentAbort = () => attemptController.abort();
        options.signal?.addEventListener('abort', onParentAbort, {once: true});

        let objectUrl: string | null = null;
        try {
          const response = await fetchFn(url, {
            method: 'GET',
            mode: sameOrigin ? 'same-origin' : 'cors',
            credentials: sameOrigin ? 'same-origin' : 'omit',
            // On retry, bypass potentially stale/corrupt cached responses without breaking normal cache hits.
            cache: attempt > 0 ? 'reload' : 'default',
            signal: attemptController.signal,
          });

          if (!response.ok) {
            const httpErr = new Error(`Cape asset returned HTTP ${response.status}`) as Error & {
              nonTransient?: boolean;
            };
            if (NON_TRANSIENT_HTTP_STATUSES.has(response.status)) {
              httpErr.nonTransient = true;
            }
            throw httpErr;
          }

          const blob = await response.blob();
          if (!blob || blob.size === 0) {
            throw new Error('Cape asset response was empty.');
          }
          if (blob.type && !blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') {
            throw new Error(`Unexpected cape asset content type: ${blob.type}`);
          }

          objectUrl = createUrl(blob);
          const img = await decodeHtmlImage(objectUrl, {signal: options.signal});
          const createdUrl = objectUrl;
          return {
            image: img,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            sourceUrl: url,
            dispose: () => {
              revokeUrl(createdUrl);
            },
          };
        } catch (err) {
          if (objectUrl) {
            revokeUrl(objectUrl);
            objectUrl = null;
          }
          if (options.signal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }
          lastError = err;
          if ((err as {nonTransient?: boolean})?.nonTransient) {
            break;
          }
        } finally {
          globalThis.clearTimeout(timeoutId);
          options.signal?.removeEventListener('abort', onParentAbort);
        }
      }

      // Attempt fallback: direct Image() load with CORS (useful if fetch is unavailable)
      if (!fetchFn) {
        try {
          const img = await decodeHtmlImage(url, {
            crossOrigin: sameOrigin ? undefined : 'anonymous',
            signal: options.signal,
          });
          return {
            image: img,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            sourceUrl: url,
            dispose: () => {},
          };
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') throw err;
          lastError = err;
        }
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Unable to load cape preview.');
}

const TECHNICAL_LINE_PATTERNS: RegExp[] = [
  /\bsprite\s*sheet\b/i,
  /\buv\s*(?:layout|map|mapping|sheet|rect|coords?)\b/i,
  /\bsha[-_ ]?256\b/i,
  /\bcloudflare\s*r2\b/i,
  /\br2\s+(?:bucket|storage|backend|asset)\b/i,
  /\.bbmodel\b/i,
  /\bblockbench\b/i,
  /\b(?:png|gif)\s*(?:\/|to|->|→)\s*(?:png|gif)\b/i,
  /\bframe\s*(?:count|rate|dimensions?|timing|width|height|delays?)\b/i,
  /\b\d+\s*[x×]\s*\d+\s*(?:px)?\b/i,
  /\b\d+(?:\.\d+)?\s*fps\b/i,
  /\bminecraft\s*uuid\b/i,
  /\b1\.8\.9\s*[-–—]\s*1\.\d+/i,
  /\brenderer\s*version\b/i,
  /\bstorage\s*backend\b/i,
  /\bdatabase\s*(?:blob|table|row)\b/i,
  /\bapi\s*endpoint\b/i,
];

const INLINE_TECHNICAL_PHRASES: Array<[RegExp, string]> = [
  [/\s*\([^)]*(?:sprite\s*sheet|sha[-_ ]?256|uv\s*layout|bbmodel|fps|\d+\s*[x×]\s*\d+|converted\s*gif|png\s*cape)[^)]*\)/gi, ''],
  [/\b(?:vertical\s+)?png\s+sprite\s+sheet\b/gi, 'animation'],
  [/\bconverted\s+from\s+gif\b/gi, ''],
  [/\bsynced\s+(?:directly\s+)?to\s+your\s+verified\s+minecraft\s+uuid\b/gi, 'ready to wear in-game'],
  [/\bverified\s+minecraft\s+uuid\b/gi, 'Minecraft account'],
  [/\bminecraft\s+uuid\b/gi, 'Minecraft account'],
];

/**
 * Strips accidental technical implementation details from customer-facing
 * cosmetic descriptions while preserving clean marketing copy.
 */
export function sanitizeCustomerCosmeticDescription(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const keptLines = raw
    .split(/\r?\n/)
    .map((line) => {
      let cleaned = line.trim();
      if (!cleaned) return '';
      for (const [pattern, replacement] of INLINE_TECHNICAL_PHRASES) {
        cleaned = cleaned.replace(pattern, replacement);
      }
      cleaned = cleaned.replace(/\s{2,}/g, ' ').replace(/\s+([.,;!?])/g, '$1').trim();
      if (!cleaned) return '';
      if (TECHNICAL_LINE_PATTERNS.some((re) => re.test(cleaned))) {
        return '';
      }
      return cleaned;
    })
    .filter(Boolean);

  return keptLines.join(' ').trim();
}
