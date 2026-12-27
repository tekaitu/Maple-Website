import type {CosmeticAnimationMetadataDto, NormalizedBbmodel} from './bbmodel.ts';

export const CAPE_MAX_FILE_BYTES = 3 * 1024 * 1024;
export const CAPE_MAX_DIMENSION_PX = 4096;
export const CAPE_MAX_TOTAL_HEIGHT_PX = 8192;
export const CAPE_MAX_FRAMES = 128;
export const CAPE_MIN_FRAME_TIME_MS = 16;
export const CAPE_MAX_FRAME_TIME_MS = 5000;
export const CAPE_DEFAULT_FRAME_TIME_MS = 100;
export const CAPE_MIN_FRAME_WIDTH_PX = 22;
export const CAPE_MIN_FRAME_HEIGHT_PX = 17;

export const GIF_UNSUPPORTED_CAPE_REASON =
  'Raw GIF textures cannot be embedded directly inside .bbmodel files. Use the Cape PNG / GIF uploader so the GIF is automatically converted into a lossless Minecraft-compatible vertical PNG sprite sheet.';

export type CapeUploadFormat = 'static_png' | 'animated_png_vertical';

export interface ParsedPngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  hasAlpha: boolean;
}

export interface ValidatedCapePngResult {
  ok: true;
  format: CapeUploadFormat;
  isAnimated: boolean;
  width: number;
  height: number;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  frameTimeMs: number;
  fps: number;
  loop: boolean;
  hasAlpha: boolean;
  byteLength: number;
  animationMetadata: CosmeticAnimationMetadataDto | null;
  warnings: string[];
}

export interface ValidatedCapePngError {
  ok: false;
  error: string;
}

export interface CapeUvRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readUInt32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
}

export function isGifBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 6) return false;
  const header = readAscii(bytes, 0, 6);
  return header === 'GIF87a' || header === 'GIF89a';
}

export function isGifDataUri(source: string | null | undefined): boolean {
  if (!source || typeof source !== 'string') return false;
  return /^data:image\/gif(?:;[a-z0-9_.-]+=[^;,]+)*;base64,/i.test(source.trim());
}

export function parsePngHeader(bytes: Uint8Array): ParsedPngHeader | null {
  if (bytes.length < 33) return null;
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }

  const ihdrLength = readUInt32BE(bytes, 8);
  const ihdrType = readAscii(bytes, 12, 4);
  if (ihdrType !== 'IHDR' || ihdrLength !== 13) return null;

  const width = readUInt32BE(bytes, 16);
  const height = readUInt32BE(bytes, 20);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  if (!width || !height) return null;

  let hasAlpha = colorType === 4 || colorType === 6;

  // Walk ancillary chunks before IDAT to detect palette/color-key transparency (tRNS).
  if (!hasAlpha) {
    let offset = 8 + 12 + ihdrLength;
    let chunksVisited = 0;
    while (offset + 8 <= bytes.length && chunksVisited < 64) {
      const length = readUInt32BE(bytes, offset);
      const chunkType = readAscii(bytes, offset + 4, 4);
      if (chunkType === 'tRNS') {
        hasAlpha = true;
        break;
      }
      if (chunkType === 'IDAT' || chunkType === 'IEND') {
        break;
      }
      const nextOffset = offset + 12 + length;
      if (nextOffset <= offset || nextOffset > bytes.length) break;
      offset = nextOffset;
      chunksVisited += 1;
    }
  }

  return {width, height, bitDepth, colorType, hasAlpha};
}

export function computeCapeFps(frameTimeMs: number): number {
  const safeMs = Math.max(CAPE_MIN_FRAME_TIME_MS, Math.min(CAPE_MAX_FRAME_TIME_MS, frameTimeMs));
  return Math.round((1000 / safeMs) * 10) / 10;
}

export function isValidCapeFrameRatio(frameWidth: number, frameHeight: number): boolean {
  if (frameWidth === frameHeight * 2) return true;
  if (frameWidth === 22 && frameHeight === 17) return true;
  // Support square-frame legacy vertical strips (e.g. 64x64 frames stacked vertically).
  if (frameWidth === frameHeight && frameWidth >= 32) return true;
  return false;
}

export function detectCapeFrameLayout(
  width: number,
  height: number,
): {
  isAnimated: boolean;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
} | null {
  if (width < CAPE_MIN_FRAME_WIDTH_PX || height < CAPE_MIN_FRAME_HEIGHT_PX) {
    return null;
  }

  // Standard 2:1 animated vertical cape sprite sheet (e.g., 64x64 = 2 frames of 64x32, 64x256 = 8 frames of 64x32).
  if (width % 2 === 0 && width >= 44) {
    const standardFrameHeight = width / 2;
    if (
      standardFrameHeight >= CAPE_MIN_FRAME_HEIGHT_PX &&
      height >= standardFrameHeight * 2 &&
      height % standardFrameHeight === 0
    ) {
      const frameCount = height / standardFrameHeight;
      if (frameCount >= 2 && frameCount <= CAPE_MAX_FRAMES) {
        return {
          isAnimated: true,
          frameWidth: width,
          frameHeight: standardFrameHeight,
          frameCount,
        };
      }
    }
    // Standard 2:1 static cape (e.g., 64x32, 128x64, 256x128, 512x256).
    if (height === standardFrameHeight) {
      return {
        isAnimated: false,
        frameWidth: width,
        frameHeight: height,
        frameCount: 1,
      };
    }
  }

  // Exact minimal static cape texture (22x17).
  if (width === 22 && height === 17) {
    return {
      isAnimated: false,
      frameWidth: 22,
      frameHeight: 17,
      frameCount: 1,
    };
  }

  // Square-frame vertical sprite sheet fallback (e.g., 64x128, 128x512).
  if (width >= 32 && height >= width * 2 && height % width === 0) {
    const frameCount = height / width;
    if (frameCount >= 2 && frameCount <= CAPE_MAX_FRAMES) {
      return {
        isAnimated: true,
        frameWidth: width,
        frameHeight: width,
        frameCount,
      };
    }
  }

  return null;
}

export function validateCapeFrameTimeMs(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return CAPE_DEFAULT_FRAME_TIME_MS;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  if (rounded < CAPE_MIN_FRAME_TIME_MS || rounded > CAPE_MAX_FRAME_TIME_MS) return null;
  return rounded;
}

export function validateCapePngBytes(params: {
  bytes: Uint8Array;
  contentType?: string | null;
  filename?: string | null;
  mode?: 'auto' | 'static' | 'animated';
  animationMetadata?: Partial<CosmeticAnimationMetadataDto> | null;
}): ValidatedCapePngResult | ValidatedCapePngError {
  const mime = (params.contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const lowerName = (params.filename ?? '').trim().toLowerCase();

  if (mime === 'image/gif' || lowerName.endsWith('.gif') || isGifBytes(params.bytes)) {
    return {ok: false, error: GIF_UNSUPPORTED_CAPE_REASON};
  }

  if (mime && mime !== 'image/png') {
    return {
      ok: false,
      error: `Cape uploads must be PNG files (received ${mime}). Use a static 2:1 PNG or an animated vertical PNG sprite sheet.`,
    };
  }

  if (params.bytes.byteLength === 0) {
    return {ok: false, error: 'Cape PNG file is empty.'};
  }

  if (params.bytes.byteLength > CAPE_MAX_FILE_BYTES) {
    const maxMb = Math.round((CAPE_MAX_FILE_BYTES / (1024 * 1024)) * 10) / 10;
    return {
      ok: false,
      error: `Cape PNG exceeds the maximum allowed file size of ${maxMb} MB.`,
    };
  }

  const header = parsePngHeader(params.bytes);
  if (!header) {
    return {
      ok: false,
      error: 'Invalid PNG cape file. File signature or IHDR header could not be parsed.',
    };
  }

  if (header.width > CAPE_MAX_DIMENSION_PX) {
    return {
      ok: false,
      error: `Cape PNG width (${header.width}px) exceeds the maximum allowed width of ${CAPE_MAX_DIMENSION_PX}px.`,
    };
  }

  if (header.height > CAPE_MAX_TOTAL_HEIGHT_PX) {
    return {
      ok: false,
      error: `Cape PNG height (${header.height}px) exceeds the maximum allowed height of ${CAPE_MAX_TOTAL_HEIGHT_PX}px.`,
    };
  }

  if (header.width < CAPE_MIN_FRAME_WIDTH_PX || header.height < CAPE_MIN_FRAME_HEIGHT_PX) {
    return {
      ok: false,
      error: `Cape PNG is too small (${header.width}x${header.height}). Minimum standard size is 64x32 (or 22x17 minimal).`,
    };
  }

  const mode = params.mode ?? 'auto';
  const explicit = params.animationMetadata ?? null;
  const hasExplicitFrameDims =
    explicit !== null &&
    (explicit.frameWidth !== undefined ||
      explicit.frameHeight !== undefined ||
      explicit.frameCount !== undefined);

  const frameTimeMs = validateCapeFrameTimeMs(explicit?.frameTimeMs);
  if (frameTimeMs === null) {
    return {
      ok: false,
      error: `Animation frame duration must be between ${CAPE_MIN_FRAME_TIME_MS}ms and ${CAPE_MAX_FRAME_TIME_MS}ms.`,
    };
  }
  const loop = explicit?.loop !== false;
  const warnings: string[] = [];

  if (mode === 'static') {
    if (!isValidCapeFrameRatio(header.width, header.height)) {
      return {
        ok: false,
        error: `Static cape dimensions (${header.width}x${header.height}) must match a standard 2:1 Minecraft cape ratio (e.g. 64x32, 128x64, 256x128, 512x256) or 22x17.`,
      };
    }
    if (header.width === header.height) {
      warnings.push(
        `Square cape canvas (${header.width}x${header.height}) detected. Standard Minecraft capes use a 2:1 canvas (e.g. 64x32).`,
      );
    }
    return {
      ok: true,
      format: 'static_png',
      isAnimated: false,
      width: header.width,
      height: header.height,
      frameWidth: header.width,
      frameHeight: header.height,
      frameCount: 1,
      frameTimeMs: CAPE_DEFAULT_FRAME_TIME_MS,
      fps: computeCapeFps(CAPE_DEFAULT_FRAME_TIME_MS),
      loop: false,
      hasAlpha: header.hasAlpha,
      byteLength: params.bytes.byteLength,
      animationMetadata: null,
      warnings,
    };
  }

  if (mode === 'animated' || (hasExplicitFrameDims && Number(explicit?.frameCount ?? 0) >= 2)) {
    const detected = detectCapeFrameLayout(header.width, header.height);
    const frameWidth = Math.round(Number(explicit?.frameWidth ?? detected?.frameWidth ?? header.width));
    const frameHeight = Math.round(
      Number(explicit?.frameHeight ?? detected?.frameHeight ?? header.width / 2),
    );
    const frameCount = Math.round(
      Number(
        explicit?.frameCount ??
          (frameHeight > 0 ? header.height / frameHeight : detected?.frameCount ?? 0),
      ),
    );

    if (
      !Number.isFinite(frameWidth) ||
      !Number.isFinite(frameHeight) ||
      !Number.isFinite(frameCount) ||
      frameWidth < CAPE_MIN_FRAME_WIDTH_PX ||
      frameHeight < CAPE_MIN_FRAME_HEIGHT_PX
    ) {
      return {
        ok: false,
        error: `Animated cape frame dimensions must be integers of at least ${CAPE_MIN_FRAME_WIDTH_PX}x${CAPE_MIN_FRAME_HEIGHT_PX}px.`,
      };
    }

    if (frameWidth > CAPE_MAX_DIMENSION_PX || frameHeight > CAPE_MAX_DIMENSION_PX) {
      return {
        ok: false,
        error: `Animated cape frame size (${frameWidth}x${frameHeight}) exceeds ${CAPE_MAX_DIMENSION_PX}px.`,
      };
    }

    if (frameCount < 2 || frameCount > CAPE_MAX_FRAMES) {
      return {
        ok: false,
        error: `Animated cape frame count (${frameCount}) must be between 2 and ${CAPE_MAX_FRAMES} frames.`,
      };
    }

    if (header.width !== frameWidth) {
      return {
        ok: false,
        error: `Animated cape sprite sheets must use a vertical frame strip: image width (${header.width}px) must equal frame width (${frameWidth}px).`,
      };
    }

    if (header.height !== frameHeight * frameCount) {
      return {
        ok: false,
        error: `Animated cape height (${header.height}px) must equal frameHeight × frameCount (${frameHeight} × ${frameCount} = ${frameHeight * frameCount}px).`,
      };
    }

    if (!isValidCapeFrameRatio(frameWidth, frameHeight)) {
      return {
        ok: false,
        error: `Animated cape frame ratio (${frameWidth}x${frameHeight}) must be 2:1 (e.g. 64x32, 128x64, 256x128), 22x17, or square.`,
      };
    }

    if (frameWidth === frameHeight) {
      warnings.push(
        `Square animation frames (${frameWidth}x${frameHeight}) detected. Standard Minecraft capes use 2:1 frames (e.g. 64x32).`,
      );
    }

    const animationMetadata: CosmeticAnimationMetadataDto = {
      frameWidth,
      frameHeight,
      frameCount,
      frameTimeMs,
      loop,
    };

    return {
      ok: true,
      format: 'animated_png_vertical',
      isAnimated: true,
      width: header.width,
      height: header.height,
      frameWidth,
      frameHeight,
      frameCount,
      frameTimeMs,
      fps: computeCapeFps(frameTimeMs),
      loop,
      hasAlpha: header.hasAlpha,
      byteLength: params.bytes.byteLength,
      animationMetadata,
      warnings,
    };
  }

  // Auto mode: detect static 2:1 cape or vertical animated sprite sheet.
  const detected = detectCapeFrameLayout(header.width, header.height);
  if (!detected) {
    return {
      ok: false,
      error: `Unsupported cape dimensions (${header.width}x${header.height}). Upload a static 2:1 PNG cape (e.g. 64x32, 128x64, 256x128, 512x256) or a vertical animated PNG sprite sheet with stacked 2:1 frames (e.g. 64x128 = 4 frames, 64x256 = 8 frames).`,
    };
  }

  if (detected.isAnimated) {
    if (detected.frameWidth === detected.frameHeight) {
      warnings.push(
        `Square animation frames (${detected.frameWidth}x${detected.frameHeight}) detected. Standard Minecraft capes use 2:1 frames (e.g. 64x32).`,
      );
    }
    return {
      ok: true,
      format: 'animated_png_vertical',
      isAnimated: true,
      width: header.width,
      height: header.height,
      frameWidth: detected.frameWidth,
      frameHeight: detected.frameHeight,
      frameCount: detected.frameCount,
      frameTimeMs,
      fps: computeCapeFps(frameTimeMs),
      loop,
      hasAlpha: header.hasAlpha,
      byteLength: params.bytes.byteLength,
      animationMetadata: {
        frameWidth: detected.frameWidth,
        frameHeight: detected.frameHeight,
        frameCount: detected.frameCount,
        frameTimeMs,
        loop,
      },
      warnings,
    };
  }

  return {
    ok: true,
    format: 'static_png',
    isAnimated: false,
    width: header.width,
    height: header.height,
    frameWidth: detected.frameWidth,
    frameHeight: detected.frameHeight,
    frameCount: 1,
    frameTimeMs: CAPE_DEFAULT_FRAME_TIME_MS,
    fps: computeCapeFps(CAPE_DEFAULT_FRAME_TIME_MS),
    loop: false,
    hasAlpha: header.hasAlpha,
    byteLength: params.bytes.byteLength,
    animationMetadata: null,
    warnings,
  };
}

export function computeCapeUvRect(
  textureWidth: number,
  frameHeight: number,
  face: 'back' | 'front' | 'sheet',
): CapeUvRect {
  if (face === 'sheet') {
    return {sx: 0, sy: 0, sw: textureWidth, sh: frameHeight};
  }

  // Exact minimal 22x17 texture layout (same UV without trailing padding)
  const scaleX = textureWidth === 22 && frameHeight === 17 ? 1 : textureWidth / 64;
  const scaleY = textureWidth === 22 && frameHeight === 17 ? 1 : frameHeight / 32;

  // For square 64x64 legacy cape sheets, Minecraft still places cape UV in top-left 64x32 region.
  const effectiveScaleY =
    textureWidth === frameHeight && textureWidth >= 32 ? frameHeight / 64 : scaleY;

  if (face === 'front') {
    return {
      sx: 12 * scaleX,
      sy: 1 * effectiveScaleY,
      sw: 10 * scaleX,
      sh: 16 * effectiveScaleY,
    };
  }

  // Default: outer visible back face of Minecraft cape
  return {
    sx: 1 * scaleX,
    sy: 1 * effectiveScaleY,
    sw: 10 * scaleX,
    sh: 16 * effectiveScaleY,
  };
}

export interface CapeTextureUvLayout {
  texW: number;
  texH: number;
}

/**
 * Resolves the normalized UV coordinate space dimensions for a Minecraft 10×16×1 cape mesh.
 * - Standard 2:1 capes (64×32, 128×64, 256×128, 512×256) map to 64×32 so HD textures keep full resolution.
 * - Minimal 22×17 textures map directly to 22×17 with no padding.
 * - Square legacy sheets (64×64, 128×128, etc.) keep the cape UV inside the top-left 64×32 quadrant.
 */
export function resolveCapeUvLayout(
  frameWidth: number,
  frameHeight: number,
): CapeTextureUvLayout {
  if (frameWidth === 22 && frameHeight === 17) {
    return {texW: 22, texH: 17};
  }
  if (frameWidth === frameHeight && frameWidth >= 32) {
    return {texW: 64, texH: 64};
  }
  return {texW: 64, texH: 32};
}

export function buildCanonicalCapeBbmodel(params: {
  name: string;
  pngDataUri: string;
  frameWidth: number;
  frameHeight: number;
  animated?: boolean;
  textureName?: string;
}): NormalizedBbmodel {
  const safeName = params.name.trim().slice(0, 80) || 'Maple Cape';
  const texName = (params.textureName ?? `${safeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.png`)
    .trim()
    .slice(0, 120);

  // Standard Minecraft 64x32 cape UV space (also scales cleanly to 128x64, 256x128, 512x256, 22x17).
  const isMinimal = params.frameWidth === 22 && params.frameHeight === 17;
  const resW = isMinimal ? 22 : params.frameWidth;
  const resH = isMinimal ? 17 : params.frameHeight;
  const sx = isMinimal ? 1 : resW / 64;
  const sy =
    isMinimal ? 1 : params.frameWidth === params.frameHeight ? resH / 64 : resH / 32;

  const uv = (x1: number, y1: number, x2: number, y2: number): [number, number, number, number] => [
    x1 * sx,
    y1 * sy,
    x2 * sx,
    y2 * sy,
  ];

  return {
    meta: {
      format_version: '4.10',
      model_format: 'java_block',
      box_uv: false,
    },
    name: safeName,
    resolution: {
      width: resW,
      height: resH,
    },
    elements: [
      {
        name: 'cape',
        from: [-5, 0, -0.5],
        to: [5, 16, 0.5],
        origin: [0, 16, 0],
        faces: {
          north: {uv: uv(12, 1, 22, 17), texture: 0},
          south: {uv: uv(1, 1, 11, 17), texture: 0},
          east: {uv: uv(0, 1, 1, 17), texture: 0},
          west: {uv: uv(11, 1, 12, 17), texture: 0},
          up: {uv: uv(1, 0, 11, 1), texture: 0},
          down: {uv: uv(11, 0, 21, 1), texture: 0},
        },
      },
    ],
    outliner: [],
    textures: [
      {
        id: '0',
        name: texName,
        source: params.pngDataUri.replace(/\s+/g, ''),
        visible: true,
        width: resW,
        height: resH,
      },
    ],
  };
}

/**
 * Returns true for any cosmetic category/kind representing a Minecraft cape/cloak.
 */
export function isCapeCategory(categoryOrKind: string | null | undefined): boolean {
  const normalized = (categoryOrKind ?? '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized === 'cloaks' ||
    normalized === 'cloak' ||
    normalized === 'capes' ||
    normalized === 'cape' ||
    normalized.includes('cape') ||
    normalized.includes('cloak')
  );
}

/**
 * Resolves the 3D viewer mode. Capes ALWAYS render in 'cape' mode and can NEVER
 * be switched into 'bbmodel' mode, even if a legacy bbmodel object is present.
 */
export function resolveViewerCosmeticMode(params: {
  mode?: 'cape' | 'bbmodel';
  cosmeticCategory?: string | null;
  hasBbmodel?: boolean;
  src?: string | null;
}): 'cape' | 'bbmodel' {
  if (isCapeCategory(params.cosmeticCategory)) {
    return 'cape';
  }
  if (params.mode) {
    return params.mode;
  }
  if (params.cosmeticCategory && params.cosmeticCategory !== 'cloaks') {
    return 'bbmodel';
  }
  if (params.hasBbmodel && !(params.src ?? '').trim()) {
    return 'bbmodel';
  }
  return 'cape';
}

/**
 * Never renders a cape sprite sheet to users/viewers; maps 'sheet' to 'back'
 * unless explicitly opted in.
 */
export function resolveSafeCapePreviewFace(
  face: 'back' | 'front' | 'sheet' | null | undefined,
  allowSheet = false,
): 'back' | 'front' | 'sheet' {
  if (face === 'front') return 'front';
  if (face === 'sheet' && allowSheet) return 'sheet';
  return 'back';
}

