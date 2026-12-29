import {RefObject, useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';
import {
  ACTIVE_SEASONAL_THEME,
  getSeasonalThemeSpec,
  type SeasonalThemeId,
} from '../../../shared/seasonalTheme';
import {sampleSnowHeight, shakeSnowLoose} from '../../../shared/snowAccumulation';
import {
  createSnowPhysicsState,
  DEFAULT_SNOW_PHYSICS_CONFIG,
  spawnPuffBurst,
  spawnSnowChunks,
  stepSnowPhysics,
  syncSnowLedges,
  type PointerSample,
} from '../../lib/snowPhysics';
import {createSnowSpriteBank, renderSnowballOverlay} from '../../lib/snowSprites';

export interface ButtonSnowfallProps {
  targetRef: RefObject<HTMLElement | null>;
  season?: SeasonalThemeId;
  maxDepthPx?: number;
  cornerInsetPx?: number;
  className?: string;
}

interface FallingFlake {
  x: number;
  y: number;
  radius: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  opacity: number;
  isCrystal: boolean;
  angle: number;
  spin: number;
  layer: number;
}

const SKY_PAD_PX = 48;
const SIDE_PAD_PX = 24;
const MAX_DPR = 2;

function isMotionDisabled(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function isHighContrast(): boolean {
  if (typeof window === 'undefined') return false;
  return document.documentElement.getAttribute('data-a11y-high-contrast') === 'true';
}

export function ButtonSnowfall({
  targetRef,
  season = ACTIVE_SEASONAL_THEME,
  maxDepthPx = 11.5,
  cornerInsetPx = 12,
  className = '',
}: ButtonSnowfallProps) {
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const spec = getSeasonalThemeSpec(season);
    if (!spec.particles || isHighContrast()) return;

    const canvas = fxCanvasRef.current;
    const target = targetRef.current;
    if (!canvas || !target) return;
    const ctx = canvas.getContext('2d', {alpha: true});
    if (!ctx) return;

    const palette = spec.particles;
    const isDark = true;
    const sprites = createSnowSpriteBank(isDark);
    const physics = createSnowPhysicsState();
    const physicsConfig = {
      ...DEFAULT_SNOW_PHYSICS_CONFIG,
      maxSnowballs: 8,
      maxBallRadius: 30,
      rollBandAbovePx: 28,
      rollBandBelowPx: 20,
      overloadAvgRatio: 0.72,
      overloadPeakRatio: 0.96,
    };

    const LEDGE_ID = 'hero-download-btn';
    let vpWidth = window.innerWidth || 1440;
    let vpHeight = window.innerHeight || 900;
    let btnRect = target.getBoundingClientRect();

    const syncGeometry = () => {
      vpWidth = Math.max(320, Math.round(window.innerWidth || 1440));
      vpHeight = Math.max(360, Math.round(window.innerHeight || 900));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.round(vpWidth * dpr);
      canvas.height = Math.round(vpHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      refreshLedgeRectOnly();
    };

    const refreshLedgeRectOnly = () => {
      btnRect = target.getBoundingClientRect();
      if (btnRect.width >= 60 && btnRect.bottom > -20 && btnRect.top < vpHeight + 20) {
        syncSnowLedges(physics, [
          {
            id: LEDGE_ID,
            x: btnRect.left,
            y: btnRect.top,
            width: btnRect.width,
            maxDepth: maxDepthPx,
            insetLeft: cornerInsetPx,
            insetRight: cornerInsetPx,
            initialDusting: 4.6,
          },
        ]);
      } else {
        syncSnowLedges(physics, []);
      }
    };

    const flakes: FallingFlake[] = [];
    const spawnLocalFlake = (randomY: boolean): FallingFlake => {
      const isCrystal = Boolean(palette.hasCrystals && Math.random() < 0.24);
      const radius = isCrystal ? 3.2 + Math.random() * 2.1 : 1.2 + Math.random() * 2.1;
      const minX = btnRect.left - SIDE_PAD_PX;
      const spanX = btnRect.width + SIDE_PAD_PX * 2;
      return {
        x: minX + Math.random() * Math.max(120, spanX),
        y: randomY
          ? btnRect.top - Math.random() * SKY_PAD_PX
          : btnRect.top - SKY_PAD_PX - Math.random() * 14,
        radius,
        vy: (isCrystal ? 22 + Math.random() * 12 : 18 + Math.random() * 20) * palette.speedScale,
        swayAmp: (isCrystal ? 7 + Math.random() * 6 : 5 + Math.random() * 7) * palette.windScale,
        swayFreq: 0.7 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        opacity: isCrystal ? 0.56 + Math.random() * 0.3 : 0.45 + Math.random() * 0.42,
        isCrystal,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.8,
        layer: isCrystal ? 2 : 1,
      };
    };

    syncGeometry();
    const count = Math.max(18, Math.min(30, Math.round(btnRect.width / 11)));
    for (let i = 0; i < count; i += 1) {
      flakes.push(spawnLocalFlake(true));
    }

    if (isMotionDisabled()) {
      ctx.clearRect(0, 0, vpWidth, vpHeight);
      renderSnowballOverlay(ctx, physics, sprites, isDark, 0, vpWidth, vpHeight, true);
      const onResizeStatic = () => {
        syncGeometry();
        ctx.clearRect(0, 0, vpWidth, vpHeight);
        renderSnowballOverlay(ctx, physics, sprites, isDark, 0, vpWidth, vpHeight, true);
      };
      window.addEventListener('resize', onResizeStatic, {passive: true});
      window.addEventListener('scroll', onResizeStatic, {passive: true});
      return () => {
        window.removeEventListener('resize', onResizeStatic);
        window.removeEventListener('scroll', onResizeStatic);
      };
    }

    const pointer: PointerSample = {
      x: -1000,
      y: -1000,
      vx: 0,
      vy: 0,
      active: false,
      inside: false,
    };
    let lastPointerX = -1000;
    let lastPointerY = -1000;
    let lastPointerMs = 0;

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      const x = e.clientX;
      const y = e.clientY;
      if (pointer.inside && lastPointerMs > 0) {
        const dtSec = Math.max(0.008, Math.min(0.12, (now - lastPointerMs) / 1000));
        const clampedVx = Math.max(-1800, Math.min(1800, (x - lastPointerX) / dtSec));
        const clampedVy = Math.max(-1800, Math.min(1800, (y - lastPointerY) / dtSec));
        pointer.vx = pointer.vx * 0.42 + clampedVx * 0.58;
        pointer.vy = pointer.vy * 0.42 + clampedVy * 0.58;
      } else {
        pointer.vx = 0;
        pointer.vy = 0;
      }
      pointer.x = x;
      pointer.y = y;
      pointer.inside = true;
      pointer.active = true;
      lastPointerX = x;
      lastPointerY = y;
      lastPointerMs = now;
    };

    const handlePointerLeave = () => {
      pointer.inside = false;
      pointer.vx = 0;
      pointer.vy = 0;
    };

    const handleButtonPress = () => {
      const ledge = physics.ledges.get(LEDGE_ID);
      if (!ledge) return;
      const removed = shakeSnowLoose(ledge.drift, 0.38);
      if (removed < 2) return;
      const spanW = Math.max(24, ledge.width - ledge.insetLeft - ledge.insetRight);
      const puffCount = Math.min(14, Math.max(4, Math.round(removed / 6)));
      for (let i = 0; i < puffCount; i += 1) {
        const localX = Math.random() * spanW;
        const h = sampleSnowHeight(ledge.drift, localX);
        spawnPuffBurst(
          physics,
          ledge.x + ledge.insetLeft + localX,
          ledge.y - h,
          (Math.random() - 0.5) * 0.6,
          -1,
          1,
          0.6,
        );
      }
      spawnSnowChunks(
        physics,
        ledge.x + ledge.width * 0.5,
        ledge.y,
        (Math.random() - 0.5) * 60,
        -35,
        Math.min(4, Math.max(1, Math.round(removed / 18))),
        2.2,
        4.2,
      );
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refreshLedgeRectOnly) : null;
    resizeObserver?.observe(target);
    target.addEventListener('pointerdown', handleButtonPress);
    window.addEventListener('resize', syncGeometry, {passive: true});
    window.addEventListener('scroll', refreshLedgeRectOnly, {passive: true});
    window.addEventListener('pointermove', handlePointerMove, {passive: true});
    document.addEventListener('pointerleave', handlePointerLeave, {passive: true});
    window.addEventListener('blur', handlePointerLeave, {passive: true});

    let rafId = 0;
    let lastMs = performance.now();
    let elapsed = 0;
    let disposed = false;

    const tick = (nowMs: number) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(tick);

      if (document.hidden) {
        lastMs = nowMs;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      elapsed += dt;

      if (nowMs - lastPointerMs > 36) {
        const decay = Math.pow(0.002, dt);
        pointer.vx *= decay;
        pointer.vy *= decay;
        if (Math.hypot(pointer.vx, pointer.vy) < 4) {
          pointer.vx = 0;
          pointer.vy = 0;
        }
      }

      const ledge = physics.ledges.get(LEDGE_ID);
      if (ledge) {
        const breeze = Math.sin(elapsed * 0.55) * 5.5 * palette.windScale;
        for (let i = 0; i < flakes.length; i += 1) {
          const f = flakes[i];
          f.y += f.vy * dt;
          f.x += (breeze + Math.sin(elapsed * f.swayFreq + f.phase) * f.swayAmp) * dt;
          if (f.y > btnRect.top + 18 || f.x < btnRect.left - SIDE_PAD_PX - 18 || f.x > btnRect.right + SIDE_PAD_PX + 18) {
            flakes[i] = spawnLocalFlake(false);
          }
        }
      }

      const stepRes = stepSnowPhysics(physics, pointer, vpWidth, vpHeight, dt, flakes, physicsConfig);
      if (stepRes.absorbedFlakeIndices.length > 0) {
        for (let k = 0; k < stepRes.absorbedFlakeIndices.length; k += 1) {
          const idx = stepRes.absorbedFlakeIndices[k];
          flakes[idx] = spawnLocalFlake(false);
        }
      }

      renderSnowballOverlay(ctx, physics, sprites, isDark, elapsed, vpWidth, vpHeight, true);

      if (ledge && btnRect.bottom > 0 && btnRect.top < vpHeight) {
        const skyTop = btnRect.top - SKY_PAD_PX;
        for (let i = 0; i < flakes.length; i += 1) {
          const f = flakes[i];
          const topFade = Math.min(1, Math.max(0, (f.y - skyTop) / 22));
          const sideDist = Math.min(
            f.x - (btnRect.left - SIDE_PAD_PX),
            btnRect.right + SIDE_PAD_PX - f.x,
          );
          const sideFade = Math.min(1, Math.max(0, sideDist / 16));
          const alpha = f.opacity * topFade * sideFade;
          if (alpha <= 0.02) continue;

          ctx.globalAlpha = alpha;
          const drawSize = f.radius * 2.4;
          const half = drawSize * 0.5;
          if (f.isCrystal) {
            f.angle += f.spin * dt;
            ctx.save();
            ctx.translate(f.x, f.y);
            ctx.rotate(f.angle);
            ctx.drawImage(sprites.crystals[i % sprites.crystals.length], -half, -half, drawSize, drawSize);
            ctx.restore();
          } else {
            ctx.drawImage(sprites.powder, f.x - half, f.y - half, drawSize, drawSize);
          }
        }
        ctx.globalAlpha = 1;
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      target.removeEventListener('pointerdown', handleButtonPress);
      window.removeEventListener('resize', syncGeometry);
      window.removeEventListener('scroll', refreshLedgeRectOnly);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
    };
  }, [targetRef, season, maxDepthPx, cornerInsetPx]);

  if (!getSeasonalThemeSpec(season).particles || typeof document === 'undefined') return null;

  return createPortal(
    <canvas
      ref={fxCanvasRef}
      aria-hidden="true"
      className={`maple-snowball-layer pointer-events-none fixed inset-0 z-[25] block h-full w-full overflow-hidden select-none ${className}`}
    />,
    document.body,
  );
}
