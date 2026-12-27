import {Loader2, RefreshCw} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import type {CosmeticAnimationMetadataDto} from '../../shared/bbmodel.ts';
import {computeCapeUvRect, resolveSafeCapePreviewFace} from '../../shared/cape.ts';
import {
  buildCapeCandidateUrls,
  buildStableAnimationKey,
  CapeLoadError,
  computeCapeFrameAtTime,
  formatCapeLoadDiagnostic,
  loadCapeTextureImage,
  resolveCapeFrameConfig,
} from '../lib/capeLoader.ts';

export type CapePreviewFace = 'back' | 'front' | 'sheet';

interface CapePreviewProps {
  src: string;
  fallbackSrcs?: Array<string | null | undefined>;
  alt: string;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  face?: CapePreviewFace;
  /** Capes are never shown as flat sprite sheets to users/viewers unless explicitly opted in. */
  allowSheet?: boolean;
  playing?: boolean;
  showTransparencyGrid?: boolean;
  showDiagnostics?: boolean;
  className?: string;
  canvasClassName?: string;
  onFrameChange?: (frameIndex: number, frameCount: number) => void;
  onLoadInfo?: (info: {naturalWidth: number; naturalHeight: number}) => void;
  onError?: () => void;
}

export function CapePreview({
  src,
  fallbackSrcs,
  alt,
  animationMetadata = null,
  face = 'back',
  allowSheet = false,
  playing = true,
  showTransparencyGrid = true,
  showDiagnostics = true,
  className = '',
  canvasClassName = '',
  onFrameChange,
  onLoadInfo,
  onError,
}: CapePreviewProps) {
  const effectiveFace = resolveSafeCapePreviewFace(face, allowSheet);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retryCount, setRetryCount] = useState(0);

  // Keep callbacks in refs so parent inline functions never trigger reloads or flicker.
  const onFrameChangeRef = useRef(onFrameChange);
  onFrameChangeRef.current = onFrameChange;
  const onLoadInfoRef = useRef(onLoadInfo);
  onLoadInfoRef.current = onLoadInfo;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const animMetaRef = useRef(animationMetadata);
  animMetaRef.current = animationMetadata;
  const animationKey = buildStableAnimationKey(animationMetadata);

  const candidateUrlsKey = useMemo(
    () => buildCapeCandidateUrls([src, ...(fallbackSrcs ?? [])]).join('\n'),
    [src, fallbackSrcs],
  );

  useEffect(() => {
    const urls = candidateUrlsKey ? candidateUrlsKey.split('\n') : [];
    const ac = new AbortController();
    let disposeImage: (() => void) | null = null;

    setStatus('loading');
    imgRef.current = null;

    if (urls.length === 0) {
      setStatus('error');
      onErrorRef.current?.();
      return () => ac.abort();
    }

    void loadCapeTextureImage(urls, {
      signal: ac.signal,
      retries: 2,
      retryDelayMs: 300,
    })
      .then((result) => {
        if (ac.signal.aborted) {
          result.dispose();
          return;
        }
        disposeImage = result.dispose;
        imgRef.current = result.image;
        setStatus('ready');
        onLoadInfoRef.current?.({
          naturalWidth: result.naturalWidth,
          naturalHeight: result.naturalHeight,
        });
      })
      .catch((err) => {
        if (ac.signal.aborted || (err as Error)?.name === 'AbortError') return;
        if (err instanceof CapeLoadError) {
          console.error('[Maple CapePreview]', {
            alt,
            stage: err.stage,
            url: err.url,
            httpStatus: err.httpStatus,
            contentType: err.contentType,
            message: err.message,
            cause: err.causeMessage,
          });
        } else {
          console.error('[Maple CapePreview]', {
            alt,
            stage: 'unknown',
            error: formatCapeLoadDiagnostic(err),
          });
        }
        imgRef.current = null;
        setStatus('error');
        onErrorRef.current?.();
      });

    return () => {
      ac.abort();
      imgRef.current = null;
      disposeImage?.();
    };
  }, [candidateUrlsKey, retryCount]);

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

    const config = resolveCapeFrameConfig(texW, texH, animMetaRef.current);
    const uv = computeCapeUvRect(config.frameWidth, config.frameHeight, effectiveFace);

    const targetLongSide = effectiveFace === 'sheet' ? 320 : 256;
    const aspect = uv.sw > 0 && uv.sh > 0 ? uv.sw / uv.sh : 10 / 16;
    if (aspect >= 1) {
      canvas.width = targetLongSide;
      canvas.height = Math.max(1, Math.round(targetLongSide / aspect));
    } else {
      canvas.height = targetLongSide;
      canvas.width = Math.max(1, Math.round(targetLongSide * aspect));
    }

    const drawFrame = (frameIndex: number) => {
      const clamped = Math.max(0, Math.min(config.frameCount - 1, frameIndex));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        img,
        uv.sx,
        clamped * config.frameHeight + uv.sy,
        uv.sw,
        uv.sh,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    };

    drawFrame(0);
    onFrameChangeRef.current?.(0, config.frameCount);

    if (config.frameCount <= 1 || !playing) return;

    let rafId = 0;
    const startTime = performance.now();
    let lastFrame = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const {idx: nextIdx, ended} = computeCapeFrameAtTime(config, elapsed);
      if (nextIdx !== lastFrame) {
        lastFrame = nextIdx;
        drawFrame(nextIdx);
        onFrameChangeRef.current?.(nextIdx, config.frameCount);
      }
      if (ended) return;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [status, animationKey, effectiveFace, playing]);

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
        className={`max-h-full max-w-full object-contain [image-rendering:pixelated] transition-opacity duration-200 ${
          status === 'ready' ? 'opacity-100' : 'opacity-0'
        } ${canvasClassName}`}
      />
      {status === 'loading' && (
        <div className="absolute flex flex-col items-center gap-1.5 text-[#A8A4A0]">
          <Loader2 className="h-4 w-4 animate-spin text-[#E25303]" aria-hidden="true" />
          <span className="text-[11px] font-medium">
            {showDiagnostics ? 'Loading cape…' : 'Loading preview…'}
          </span>
        </div>
      )}
      {status === 'error' && (
        <div className="absolute flex flex-col items-center gap-2 px-3 text-center">
          <span className="text-[11px] font-medium text-[#F1A38A]">
            {showDiagnostics ? 'Unable to load cape preview' : "We couldn't load this preview."}
          </span>
          <button
            type="button"
            onClick={() => setRetryCount((n) => n + 1)}
            className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/20"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>Try Again</span>
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Generates a compact static PNG thumbnail of Frame 0's visible Minecraft cape back face
 * right in the browser so Storefront grids never have to download full animated files.
 */
export async function renderCapeFrameZeroThumbnailDataUri(
  pngDataUri: string,
  frameWidth: number,
  frameHeight: number,
  outHeight = 256,
): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!/^data:/i.test(pngDataUri)) {
      img.crossOrigin = 'anonymous';
    }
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
