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

  const staticFallback = thumbnailUrl || previewImageUrl || '';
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
    if (typeof window !== 'undefined') {
      const rect = node.getBoundingClientRect();
      if (rect.top < window.innerHeight + 600 && rect.bottom > -600) {
        setInView(true);
        setEverEnteredView(true);
      }
    }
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
      {rootMargin: '600px 0px', threshold: 0.01},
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
      try {
        loaded = await loadCapeTextureImage(candidates, {
          signal: controller.signal,
          retries: 0,
          timeoutMs: 8000,
        });
      } catch (err) {
        if (!disposed && !controller.signal.aborted) {
          console.warn(
            `[Maple Store] Card cape preview failed for "${name}" (${id}):`,
            formatCapeLoadDiagnostic(err),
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
      className="relative flex h-full w-full items-center justify-center [perspective:760px]"
    >
      {/* Long angled diagonal studio cast shadow extending down-right from cape base */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-[49%] top-[66%] h-[36%] w-[44%] origin-top-left [transform:rotate(-20deg)_skewX(38deg)] bg-gradient-to-b from-black/20 via-black/10 to-transparent blur-[6px] transition-all duration-300 group-hover:opacity-85"
      />
      {/* Tight contact shadow directly beneath the cape base */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[9%] left-[52%] h-2.5 w-[28%] -translate-x-1/2 rotate-[12deg] rounded-full bg-black/26 blur-[5px] transition-all duration-300 group-hover:w-[32%] group-hover:bg-black/20"
      />

      {/* Immediate static thumbnail when available */}
      {!canvasReady && !loadFailed && staticFallback && (
        <StoreProductImage
          src={staticFallback}
          alt={name}
          pixelated={true}
          className="relative z-[2] h-[68%] max-h-36 w-auto translate-y-[5%] object-contain [transform:rotateY(26deg)_rotateX(8deg)_rotateZ(7deg)] drop-shadow-[14px_12px_18px_rgba(0,0,0,0.26)] transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-[1.04]"
        />
      )}

      {/* Lightweight CSS-3D isometric tilted pixelated cape slab matching studio angle */}
      <div
        className={`relative z-[2] aspect-[10/16] h-[68%] max-h-40 w-auto translate-y-[5%] transition-all duration-250 ease-out [transform-style:preserve-3d] [transform:rotateY(26deg)_rotateX(8deg)_rotateZ(7deg)] group-hover:-translate-y-0.5 group-hover:[transform:rotateY(20deg)_rotateX(6deg)_rotateZ(5deg)_scale(1.04)] ${
          canvasReady && !loadFailed ? 'opacity-100' : 'pointer-events-none absolute opacity-0'
        }`}
      >
        {/* Crisp 3D right-side thickness edge */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -right-[8px] w-[8px] origin-left bg-[#1A1A1E] [transform:rotateY(90deg)]"
        />
        {/* Subtle top thickness edge */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-[6px] h-[6px] origin-bottom bg-[#2B2B32] [transform:rotateX(90deg)]"
        />
        <canvas
          ref={canvasRef}
          aria-label={`${name}${isAnimated ? ' animated cape preview' : ' cape preview'}`}
          className="block h-full w-full rounded-[2px] border border-black/15 bg-[#121216] shadow-[8px_12px_20px_rgba(0,0,0,0.22)] [image-rendering:pixelated]"
        />
        {/* Soft studio sheen */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[2px] bg-gradient-to-tr from-black/12 via-transparent to-white/14"
        />
      </div>
    </div>
  );
}
