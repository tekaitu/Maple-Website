import {GifReader} from 'omggif';
import {encode as encodePng} from 'fast-png';
import type {CosmeticAnimationMetadataDto} from './bbmodel.ts';
import {
  CAPE_DEFAULT_FRAME_TIME_MS,
  CAPE_MAX_FILE_BYTES,
  CAPE_MAX_FRAMES,
  CAPE_MAX_FRAME_TIME_MS,
  CAPE_MAX_TOTAL_HEIGHT_PX,
  CAPE_MIN_FRAME_HEIGHT_PX,
  CAPE_MIN_FRAME_TIME_MS,
  CAPE_MIN_FRAME_WIDTH_PX,
  computeCapeFps,
  isGifBytes,
  isValidCapeFrameRatio,
} from './cape.ts';

export const GIF_CAPE_MAX_INPUT_BYTES = 3 * 1024 * 1024; // 3 MB input GIF limit
export const GIF_CAPE_MAX_FRAME_WIDTH_PX = 1024;
export const GIF_CAPE_MAX_FRAME_HEIGHT_PX = 1024;
export const GIF_CAPE_MAX_TOTAL_HEIGHT_PX = CAPE_MAX_TOTAL_HEIGHT_PX; // 8192 px
export const GIF_CAPE_MAX_FRAMES = CAPE_MAX_FRAMES; // 128 frames
export const GIF_CAPE_MAX_DECODED_BYTES = 32 * 1024 * 1024; // 32 MB decoded RGBA safety budget
export const GIF_CAPE_MAX_OUTPUT_PNG_BYTES = CAPE_MAX_FILE_BYTES; // 3 MB encoded PNG limit

export interface ConvertedGifCapeResult {
  ok: true;
  pngBytes: Uint8Array;
  pngDataUri: string;
  width: number; // sprite sheet width (= frameWidth)
  height: number; // sprite sheet total height (= frameHeight * frameCount)
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  frameTimeMs: number;
  frameDelaysMs: number[];
  hasVariableTiming: boolean;
  fps: number;
  loop: boolean;
  hasAlpha: boolean;
  isAnimated: boolean;
  decodedBytes: number;
  inputBytes: number;
  outputPngBytes: number;
  animationMetadata: CosmeticAnimationMetadataDto | null;
  warnings: string[];
}

export interface ConvertedGifCapeError {
  ok: false;
  error: string;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  // Fast native path in Node.js; chunked safe fallback for browsers.
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function clearFrameRect(
  rgba: Uint8Array,
  canvasWidth: number,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const xEnd = Math.min(canvasWidth, x + w);
  const yStart = Math.max(0, y);
  const yEnd = y + h;
  for (let row = yStart; row < yEnd; row += 1) {
    const rowStart = (row * canvasWidth + Math.max(0, x)) * 4;
    const rowEnd = (row * canvasWidth + xEnd) * 4;
    if (rowEnd > rowStart && rowEnd <= rgba.length) {
      rgba.fill(0, rowStart, rowEnd);
    }
  }
}

function restoreFrameRect(
  target: Uint8Array,
  snapshot: Uint8Array,
  canvasWidth: number,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const xStart = Math.max(0, x);
  const xEnd = Math.min(canvasWidth, x + w);
  const yStart = Math.max(0, y);
  const yEnd = y + h;
  for (let row = yStart; row < yEnd; row += 1) {
    const rowStart = (row * canvasWidth + xStart) * 4;
    const rowEnd = (row * canvasWidth + xEnd) * 4;
    if (rowEnd > rowStart && rowEnd <= target.length) {
      target.set(snapshot.subarray(rowStart, rowEnd), rowStart);
    }
  }
}

/**
 * Decodes an animated or static GIF (GIF87a / GIF89a) into a lossless vertical 8-bit RGBA PNG
 * sprite sheet compatible with Minecraft and the Maple Client / Fabric cape animation contract.
 *
 * Fully handles:
 * - GIF frame bounding boxes & compositing
 * - All disposal methods (0: unspecified, 1: do not dispose, 2: restore to transparent background, 3: restore to previous)
 * - Transparency & interlacing (via omggif LZW decoder)
 * - Exact per-frame delays preserved in `animationMetadata.frameDelaysMs` plus average `frameTimeMs`
 * - Strict input size, frame count, pixel dimension, decoded memory, and output PNG size guards
 */
export function convertGifToCapeSpriteSheet(
  gifBytes: Uint8Array,
  options?: {
    overrideFrameTimeMs?: number | null;
    overrideLoop?: boolean;
  },
): ConvertedGifCapeResult | ConvertedGifCapeError {
  if (!(gifBytes instanceof Uint8Array) || gifBytes.byteLength === 0) {
    return {ok: false, error: 'GIF cape file is empty.'};
  }
  if (gifBytes.byteLength > GIF_CAPE_MAX_INPUT_BYTES) {
    const maxMb = Math.round((GIF_CAPE_MAX_INPUT_BYTES / (1024 * 1024)) * 10) / 10;
    return {
      ok: false,
      error: `GIF cape exceeds the maximum input file size of ${maxMb} MB.`,
    };
  }
  if (!isGifBytes(gifBytes)) {
    return {ok: false, error: 'Invalid GIF file signature. Expected GIF87a or GIF89a.'};
  }

  let reader: GifReader;
  try {
    // omggif expects a Buffer/number-array compatible Uint8Array.
    reader = new GifReader(gifBytes as unknown as Buffer);
  } catch (err) {
    return {
      ok: false,
      error: `Failed to parse GIF header: ${err instanceof Error ? err.message : 'malformed file'}.`,
    };
  }

  const frameWidth = reader.width;
  const frameHeight = reader.height;
  const frameCount = reader.numFrames();
  const warnings: string[] = [];

  if (!Number.isInteger(frameWidth) || !Number.isInteger(frameHeight) || frameWidth <= 0 || frameHeight <= 0) {
    return {ok: false, error: 'GIF logical screen dimensions are invalid.'};
  }
  if (frameWidth < CAPE_MIN_FRAME_WIDTH_PX || frameHeight < CAPE_MIN_FRAME_HEIGHT_PX) {
    return {
      ok: false,
      error: `GIF cape is too small (${frameWidth}x${frameHeight}px). Minimum size is 64x32 (or 22x17 minimal).`,
    };
  }
  if (frameWidth > GIF_CAPE_MAX_FRAME_WIDTH_PX || frameHeight > GIF_CAPE_MAX_FRAME_HEIGHT_PX) {
    return {
      ok: false,
      error: `GIF frame dimensions (${frameWidth}x${frameHeight}px) exceed the maximum allowed ${GIF_CAPE_MAX_FRAME_WIDTH_PX}x${GIF_CAPE_MAX_FRAME_HEIGHT_PX}px.`,
    };
  }
  if (!isValidCapeFrameRatio(frameWidth, frameHeight)) {
    return {
      ok: false,
      error: `GIF cape dimensions (${frameWidth}x${frameHeight}px) must match a standard 2:1 Minecraft cape ratio (e.g. 64x32, 128x64, 256x128, 512x256), 22x17, or square.`,
    };
  }
  if (frameWidth === frameHeight) {
    warnings.push(
      `Square GIF cape canvas (${frameWidth}x${frameHeight}px) detected. Standard Minecraft capes use a 2:1 canvas (e.g. 64x32).`,
    );
  }
  if (frameCount < 1) {
    return {ok: false, error: 'GIF contains no decodable frames.'};
  }
  if (frameCount > GIF_CAPE_MAX_FRAMES) {
    return {
      ok: false,
      error: `GIF contains ${frameCount} frames, exceeding the maximum allowed ${GIF_CAPE_MAX_FRAMES} frames for cape sprite sheets.`,
    };
  }

  const totalHeight = frameHeight * frameCount;
  if (totalHeight > GIF_CAPE_MAX_TOTAL_HEIGHT_PX) {
    return {
      ok: false,
      error: `Converted PNG sprite sheet height (${totalHeight}px for ${frameCount} frames) exceeds the maximum allowed ${GIF_CAPE_MAX_TOTAL_HEIGHT_PX}px.`,
    };
  }

  const frameBytes = frameWidth * frameHeight * 4;
  const decodedBytes = frameBytes * frameCount;
  if (decodedBytes > GIF_CAPE_MAX_DECODED_BYTES) {
    const usedMb = Math.round((decodedBytes / (1024 * 1024)) * 10) / 10;
    const maxMb = Math.round((GIF_CAPE_MAX_DECODED_BYTES / (1024 * 1024)) * 10) / 10;
    return {
      ok: false,
      error: `GIF would expand to ${usedMb} MB of decoded RGBA frames, exceeding the ${maxMb} MB safety limit. Reduce frame count or resolution.`,
    };
  }

  const overrideMsRaw = options?.overrideFrameTimeMs;
  const hasValidOverrideMs =
    typeof overrideMsRaw === 'number' &&
    Number.isFinite(overrideMsRaw) &&
    overrideMsRaw >= CAPE_MIN_FRAME_TIME_MS &&
    overrideMsRaw <= CAPE_MAX_FRAME_TIME_MS;

  const spriteRgba = new Uint8Array(decodedBytes);
  const canvas = new Uint8Array(frameBytes); // Starts fully transparent (0,0,0,0).
  const frameDelaysMs: number[] = [];
  let normalizedZeroDelay = false;

  for (let i = 0; i < frameCount; i += 1) {
    let info: ReturnType<GifReader['frameInfo']>;
    try {
      info = reader.frameInfo(i);
    } catch (err) {
      return {
        ok: false,
        error: `Failed to read GIF frame #${i} metadata: ${err instanceof Error ? err.message : 'corrupt frame'}.`,
      };
    }

    if (
      info.x < 0 ||
      info.y < 0 ||
      info.width <= 0 ||
      info.height <= 0 ||
      info.x + info.width > frameWidth ||
      info.y + info.height > frameHeight
    ) {
      return {
        ok: false,
        error: `GIF frame #${i} bounding box (${info.x},${info.y} ${info.width}x${info.height}) exceeds canvas (${frameWidth}x${frameHeight}).`,
      };
    }

    // Save canvas checkpoint before drawing if this frame requires Disposal Method 3 (restore to previous).
    const prevSnapshot = info.disposal === 3 ? canvas.slice() : null;

    try {
      reader.decodeAndBlitFrameRGBA(i, canvas);
    } catch (err) {
      return {
        ok: false,
        error: `Failed to decode GIF frame #${i}: ${err instanceof Error ? err.message : 'corrupt LZW data'}.`,
      };
    }

    // Copy fully composited frame into its vertical slice in the output sprite sheet.
    spriteRgba.set(canvas, i * frameBytes);

    // Record exact frame delay (GIF stores delays in 10ms centiseconds).
    const rawDelayMs = Math.max(0, Math.round((info.delay ?? 0) * 10));
    let effectiveDelayMs = rawDelayMs;
    if (effectiveDelayMs < 20) {
      effectiveDelayMs = CAPE_DEFAULT_FRAME_TIME_MS;
      normalizedZeroDelay = true;
    } else if (effectiveDelayMs > CAPE_MAX_FRAME_TIME_MS) {
      effectiveDelayMs = CAPE_MAX_FRAME_TIME_MS;
    }
    frameDelaysMs.push(hasValidOverrideMs ? Math.round(overrideMsRaw!) : effectiveDelayMs);

    // Apply GIF89a disposal method after rendering frame i, preparing canvas for frame i + 1.
    if (info.disposal === 2) {
      clearFrameRect(canvas, frameWidth, info.x, info.y, info.width, info.height);
    } else if (info.disposal === 3 && prevSnapshot) {
      restoreFrameRect(canvas, prevSnapshot, frameWidth, info.x, info.y, info.width, info.height);
    }
  }

  if (normalizedZeroDelay && !hasValidOverrideMs) {
    warnings.push(
      'One or more GIF frames had a 0ms/10ms delay and were normalized to 100ms per standard browser GIF playback rules.',
    );
  }

  // Scan alpha channel across all composited pixels.
  let hasAlpha = false;
  for (let p = 3; p < spriteRgba.length; p += 4) {
    if (spriteRgba[p] < 255) {
      hasAlpha = true;
      break;
    }
  }

  const firstDelay = frameDelaysMs[0] ?? CAPE_DEFAULT_FRAME_TIME_MS;
  const hasVariableTiming = frameDelaysMs.some((d) => d !== firstDelay);
  const avgFrameTimeMs = Math.max(
    CAPE_MIN_FRAME_TIME_MS,
    Math.min(
      CAPE_MAX_FRAME_TIME_MS,
      Math.round(frameDelaysMs.reduce((sum, d) => sum + d, 0) / frameDelaysMs.length),
    ),
  );

  // Encode lossless 8-bit RGBA PNG vertical sprite sheet via fast-png.
  let pngBytes: Uint8Array;
  try {
    pngBytes = encodePng({
      width: frameWidth,
      height: totalHeight,
      data: spriteRgba,
      channels: 4,
      depth: 8,
    });
  } catch (err) {
    return {
      ok: false,
      error: `Failed to encode PNG sprite sheet: ${err instanceof Error ? err.message : 'encoder error'}.`,
    };
  }

  if (pngBytes.byteLength > GIF_CAPE_MAX_OUTPUT_PNG_BYTES) {
    const outMb = Math.round((pngBytes.byteLength / (1024 * 1024)) * 10) / 10;
    const maxMb = Math.round((GIF_CAPE_MAX_OUTPUT_PNG_BYTES / (1024 * 1024)) * 10) / 10;
    return {
      ok: false,
      error: `Converted PNG sprite sheet (${outMb} MB) exceeds the ${maxMb} MB maximum asset size. Reduce frame count or dimensions.`,
    };
  }

  const gifLoop = reader.loopCount();
  const loop =
    options?.overrideLoop !== undefined
      ? options.overrideLoop
      : gifLoop === null || gifLoop === 0;

  const isAnimated = frameCount >= 2;
  const animationMetadata: CosmeticAnimationMetadataDto | null = isAnimated
    ? {
        frameWidth,
        frameHeight,
        frameCount,
        frameTimeMs: avgFrameTimeMs,
        frameDelaysMs,
        loop,
      }
    : null;

  if (hasVariableTiming && !hasValidOverrideMs) {
    warnings.push(
      `Variable GIF frame delays preserved in animationMetadata.frameDelaysMs (average ${avgFrameTimeMs}ms / ${computeCapeFps(avgFrameTimeMs)} FPS).`,
    );
  }

  const pngDataUri = `data:image/png;base64,${uint8ArrayToBase64(pngBytes)}`;

  return {
    ok: true,
    pngBytes,
    pngDataUri,
    width: frameWidth,
    height: totalHeight,
    frameWidth,
    frameHeight,
    frameCount,
    frameTimeMs: avgFrameTimeMs,
    frameDelaysMs,
    hasVariableTiming,
    fps: computeCapeFps(avgFrameTimeMs),
    loop,
    hasAlpha,
    isAnimated,
    decodedBytes,
    inputBytes: gifBytes.byteLength,
    outputPngBytes: pngBytes.byteLength,
    animationMetadata,
    warnings,
  };
}
