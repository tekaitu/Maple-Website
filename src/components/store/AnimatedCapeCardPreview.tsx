import {useEffect, useRef, useState} from 'react';
import type {CosmeticAnimationMetadataDto} from '../../../shared/bbmodel';
import {computeCapeUvRect} from '../../../shared/cape';
import {
  buildStableAnimationKey,
  computeCapeFrameAtTime,
  formatCapeLoadDiagnostic,
  loadCapeTextureImage,
  resolveCapeFrameConfig,
  resolveStoreCapePreviewSources,
  type CapeImageLoadResult,
} from '../../lib/capeLoader';
import {StoreProductImage} from './StoreProductImage';

export interface AnimatedCapeCardPreviewProps {
  id: string;
  slug: string;
  name: string;
  isAnimated?: boolean;
  textureUrl?: string | null;
  animationSpriteUrl?: string | null;
  thumbnailUrl?: string | null;
  previewImageUrl?: string | null;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
}

/**
 * Lightweight animated cape preview for Store product cards.
 * Uses a single 2D <canvas> with CSS 3D perspective & shading (zero WebGL contexts)
 * so entire catalogs stay smooth without hitting browser WebGL context limits.
 * Automatically pauses when off-screen, tab-hidden, or under prefers-reduced-motion.
 */
export function AnimatedCapeCardPreview({
  id,
  slug,
  name,
  isAnimated,
  textureUrl,
  animationSpriteUrl,
  thumbnailUrl,
  previewImageUrl,
  animationMetadata,
}: AnimatedCapeCardPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState(false);
  const [everEnteredView, setEverEnteredView] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const staticFallback = thumbnailUrl || previewImageUrl || (!isAnimated ? textureUrl || '' : '');
  const animKey = buildStableAnimationKey(animationMetadata);

  const resolvedSources = resolveStoreCapePreviewSources({
    id,
    slug,
    isPublished: true,
    isAnimated,
    animationSpriteUrl,
    textureUrl,
    thumbnailUrl,
    previewImageUrl,
  });
  const primarySrc = resolvedSources.src;
  const fallbackKey = resolvedSources.fallbackSrcs.join('|');

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      setEverEnteredView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        const visible = Boolean(entry?.isIntersecting);
        setInView(visible);
        if (visible) {
          setEverEnteredView(true);
        }
      },
      {rootMargin: '180px 0px', threshold: 0.01},
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setCanvasReady(false);
    setLoadFailed(false);
  }, [primarySrc, fallbackKey, animKey]);

  useEffect(() => {
    if (!everEnteredView || !primarySrc) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const controller = new AbortController();
    let loaded: CapeImageLoadResult | null = null;
    let rafId: number | null = null;
    let disposed = false;

    const fallbacks = fallbackKey ? fallbackKey.split('|').filter(Boolean) : [];
    const candidates = [primarySrc, ...fallbacks];

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const startRender = async () => {
      let lastErr: unknown = null;
      for (const candidate of candidates) {
        if (disposed || controller.signal.aborted) return;
        try {
          loaded = await loadCapeTextureImage(candidate, {
            signal: controller.signal,
            retries: 1,
            timeoutMs: 12000,
          });
          break;
        } catch (err) {
          lastErr = err;
          if (controller.signal.aborted || disposed) return;
        }
      }

      if (!loaded) {
        if (!disposed) {
          console.warn(
            `[Maple Store] Card cape preview failed for "${name}" (${id}):`,
            formatCapeLoadDiagnostic(lastErr),
          );
          setLoadFailed(true);
        }
        return;
      }

      if (disposed) {
        loaded.dispose();
        return;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        loaded.dispose();
        setLoadFailed(true);
        return;
      }

      const frameCfg = resolveCapeFrameConfig(
        loaded.naturalWidth,
        loaded.naturalHeight,
        animationMetadata,
      );
      const backUv = computeCapeUvRect(frameCfg.frameWidth, frameCfg.frameHeight, 'back');

      // Render at crisp integer multiple of native Minecraft cape face (10x16)
      const renderScale = Math.max(8, Math.min(20, Math.round(160 / Math.max(10, backUv.sw))));
      const targetW = Math.max(10, Math.round(backUv.sw * renderScale));
      const targetH = Math.max(16, Math.round(backUv.sh * renderScale));
      canvas.width = targetW;
      canvas.height = targetH;

      let lastDrawnFrame = -1;
      const drawFrame = (idx: number) => {
        if (idx === lastDrawnFrame) return;
        lastDrawnFrame = idx;
        const clamped = Math.max(0, Math.min(frameCfg.frameCount - 1, idx));
        const sy = clamped * frameCfg.frameHeight + backUv.sy;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(
          loaded!.image,
          backUv.sx,
          sy,
          backUv.sw,
          backUv.sh,
          0,
          0,
          targetW,
          targetH,
        );
      };

      drawFrame(0);
      setCanvasReady(true);

      // Static capes or reduced motion stay cleanly on Frame 0
      if (!frameCfg.isAnimated || prefersReducedMotion) {
        return;
      }

      const startTime = performance.now();
      let pausedOffsetMs = 0;
      let pauseStartedAt: number | null = null;

      const tick = (now: number) => {
        if (disposed) return;
        if (document.hidden || !containerIsVisibleRef.current) {
          if (pauseStartedAt === null) pauseStartedAt = now;
          rafId = null;
          return;
        }
        if (pauseStartedAt !== null) {
          pausedOffsetMs += now - pauseStartedAt;
          pauseStartedAt = null;
        }
        const elapsed = Math.max(0, now - startTime - pausedOffsetMs);
        const {idx, ended} = computeCapeFrameAtTime(frameCfg, elapsed);
        drawFrame(idx);
        if (!ended) {
          rafId = window.requestAnimationFrame(tick);
        }
      };

      const resumeIfNeeded = () => {
        if (disposed || rafId !== null) return;
        if (!document.hidden && containerIsVisibleRef.current) {
          rafId = window.requestAnimationFrame(tick);
        }
      };

      const onVisibilityChange = () => {
        if (document.hidden) {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
          }
          if (pauseStartedAt === null) pauseStartedAt = performance.now();
        } else {
          resumeIfNeeded();
        }
      };

      document.addEventListener('visibilitychange', onVisibilityChange);
      containerRef.current?.addEventListener('maple:visibility', resumeIfNeeded);
      resumeIfNeeded();

      cleanupListeners = () => {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        containerRef.current?.removeEventListener('maple:visibility', resumeIfNeeded);
      };
    };

    let cleanupListeners: (() => void) | null = null;
    void startRender();

    return () => {
      disposed = true;
      controller.abort();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (cleanupListeners) {
        cleanupListeners();
      }
      if (loaded) {
        loaded.dispose();
        loaded = null;
      }
    };
  }, [everEnteredView, primarySrc, fallbackKey, animKey, id, name, animationMetadata]);

  const containerIsVisibleRef = useRef(inView);
  useEffect(() => {
    containerIsVisibleRef.current = inView;
    if (inView) {
      containerRef.current?.dispatchEvent(new Event('maple:visibility'));
    }
  }, [inView]);

  return (
    <div
      ref={containerRef}
      className="relative flex h-full w-full items-center justify-center [perspective:700px]"
    >
      {/* Immediate static thumbnail (zero layout shift, fallback on error) */}
      {(!canvasReady || loadFailed) && (
        <StoreProductImage
          src={staticFallback}
          alt={name}
          pixelated={true}
          fallbackIcon="box"
          fallbackLabel={name}
          className="h-[82%] max-h-52 w-auto object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.55)] transition-transform duration-300 group-hover:scale-105"
        />
      )}

      {/* Lightweight CSS-3D tilted pixelated animated cape canvas */}
      <div
        className={`relative aspect-[10/16] h-[84%] max-h-56 w-auto transition-all duration-300 [transform-style:preserve-3d] [transform:rotateY(-16deg)_rotateX(5deg)] group-hover:[transform:rotateY(-6deg)_rotateX(2deg)_scale(1.06)] ${
          canvasReady && !loadFailed ? 'opacity-100' : 'pointer-events-none absolute opacity-0'
        }`}
      >
        {/* Subtle side-edge depth illusion for 3D cape thickness */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -right-[5px] w-[5px] origin-left bg-[#0C0C10] [transform:rotateY(90deg)]"
        />
        <canvas
          ref={canvasRef}
          aria-label={`${name}${isAnimated ? ' animated cape preview' : ' cape preview'}`}
          className="block h-full w-full rounded-[2px] border border-white/15 bg-[#121216] shadow-[14px_18px_32px_rgba(0,0,0,0.62)] [image-rendering:pixelated]"
        />
        {/* Soft fabric sheen */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[2px] bg-gradient-to-tr from-black/25 via-transparent to-white/10"
        />
      </div>
    </div>
  );
}
