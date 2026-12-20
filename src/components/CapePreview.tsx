import {useEffect, useRef, useState} from 'react';
import {computeCapeUvRect} from '../../shared/cape.ts';
import type {CosmeticAnimationMetadataDto} from '../../shared/bbmodel.ts';

export type CapePreviewFace = 'back' | 'front' | 'sheet';

interface CapePreviewProps {
  src: string;
  alt: string;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  face?: CapePreviewFace;
  playing?: boolean;
  showTransparencyGrid?: boolean;
  className?: string;
  canvasClassName?: string;
  onFrameChange?: (frameIndex: number, frameCount: number) => void;
  onLoadInfo?: (info: {naturalWidth: number; naturalHeight: number}) => void;
  onError?: () => void;
}

export function CapePreview({
  src,
  alt,
  animationMetadata = null,
  face = 'back',
  playing = true,
  showTransparencyGrid = true,
  className = '',
  canvasClassName = '',
  onFrameChange,
  onLoadInfo,
  onError,
}: CapePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  const isAnimated = Boolean(
    animationMetadata &&
      animationMetadata.frameCount >= 2 &&
      animationMetadata.frameWidth > 0 &&
      animationMetadata.frameHeight > 0,
  );

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      setStatus('ready');
      onLoadInfo?.({naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight});
    };
    img.onerror = () => {
      if (cancelled) return;
      imgRef.current = null;
      setStatus('error');
      onError?.();
    };
    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [src, onError, onLoadInfo]);

  useEffect(() => {
    if (status !== 'ready') return;
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const texW = img.naturalWidth;
    const texH = img.naturalHeight;
    if (texW <= 0 || texH <= 0) return;

    const frameW = isAnimated && animationMetadata ? Math.min(animationMetadata.frameWidth, texW) : texW;
    const frameH =
      isAnimated && animationMetadata ? Math.min(animationMetadata.frameHeight, texH) : texH;
    const frameCount =
      isAnimated && animationMetadata
        ? Math.max(1, Math.min(animationMetadata.frameCount, Math.floor(texH / frameH) || 1))
        : 1;
    const frameTimeMs = Math.max(16, animationMetadata?.frameTimeMs ?? 100);
    const shouldLoop = animationMetadata?.loop !== false;

    const uv = computeCapeUvRect(frameW, frameH, face);
    // Crisp integer-friendly canvas resolution preserving exact aspect ratio.
    const targetLongSide = face === 'sheet' ? 320 : 256;
    const aspect = uv.sw > 0 && uv.sh > 0 ? uv.sw / uv.sh : 10 / 16;
    if (aspect >= 1) {
      canvas.width = targetLongSide;
      canvas.height = Math.max(1, Math.round(targetLongSide / aspect));
    } else {
      canvas.height = targetLongSide;
      canvas.width = Math.max(1, Math.round(targetLongSide * aspect));
    }

    const drawFrame = (frameIndex: number) => {
      const clamped = Math.max(0, Math.min(frameCount - 1, frameIndex));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        img,
        uv.sx,
        clamped * frameH + uv.sy,
        uv.sw,
        uv.sh,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    };

    drawFrame(0);
    onFrameChange?.(0, frameCount);

    if (frameCount <= 1 || !playing) return;

    let rafId = 0;
    let startTime = performance.now();
    let lastFrame = 0;
    const delays =
      isAnimated &&
      animationMetadata?.frameDelaysMs &&
      animationMetadata.frameDelaysMs.length === frameCount
        ? animationMetadata.frameDelaysMs.map((d) => Math.max(16, d))
        : null;
    const totalCycleMs = delays ? delays.reduce((sum, d) => sum + d, 0) : frameCount * frameTimeMs;

    const resolveFrameAt = (elapsedMs: number): {idx: number; ended: boolean} => {
      if (!shouldLoop && elapsedMs >= totalCycleMs) {
        return {idx: frameCount - 1, ended: true};
      }
      const pos = shouldLoop ? elapsedMs % totalCycleMs : elapsedMs;
      if (!delays) {
        return {idx: Math.min(frameCount - 1, Math.floor(pos / frameTimeMs)), ended: false};
      }
      let acc = 0;
      for (let i = 0; i < delays.length; i += 1) {
        acc += delays[i];
        if (pos < acc) {
          return {idx: i, ended: false};
        }
      }
      return {idx: frameCount - 1, ended: false};
    };

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const {idx: nextIdx, ended} = resolveFrameAt(elapsed);
      if (nextIdx !== lastFrame) {
        lastFrame = nextIdx;
        drawFrame(nextIdx);
        onFrameChange?.(nextIdx, frameCount);
      }
      if (ended) return;
      rafId = requestAnimationFrame(tick);
    };

    startTime = performance.now();
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [status, isAnimated, animationMetadata, face, playing, onFrameChange]);

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden ${
        showTransparencyGrid
          ? 'bg-[#1a1a1e] bg-[conic-gradient(#242429_90deg,transparent_90deg_180deg,#242429_180deg_270deg,transparent_270deg)] bg-[length:14px_14px]'
          : 'bg-[#141416]'
      } ${className}`}
      role="img"
      aria-label={alt}
    >
      <canvas
        ref={canvasRef}
        className={`max-h-full max-w-full object-contain [image-rendering:pixelated] transition-opacity duration-150 ${
          status === 'ready' ? 'opacity-100' : 'opacity-0'
        } ${canvasClassName}`}
      />
      {status === 'loading' && (
        <span className="absolute text-[10px] font-medium text-[#8C8C94]">Loading cape…</span>
      )}
      {status === 'error' && (
        <span className="absolute px-2 text-center text-[10px] text-[#E68A6E]">
          Unable to load cape preview
        </span>
      )}
    </div>
  );
}

/**
 * Generates a compact static PNG thumbnail of Frame 0's visible Minecraft cape back face
 * right in the browser so Storefront grids never have to download full multi-MB sprite sheets.
 */
export async function renderCapeFrameZeroThumbnailDataUri(
  pngDataUri: string,
  frameWidth: number,
  frameHeight: number,
  outHeight = 256,
): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const uv = computeCapeUvRect(frameWidth, frameHeight, 'back');
        const outW = Math.max(1, Math.round(outHeight * (uv.sw / uv.sh)));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, outW, outHeight);
        ctx.drawImage(img, uv.sx, uv.sy, uv.sw, uv.sh, 0, 0, outW, outHeight);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = pngDataUri;
  });
}
