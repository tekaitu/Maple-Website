import {RefObject, useEffect, useRef} from 'react';
import {
  ACTIVE_SEASONAL_THEME,
  getSeasonalThemeSpec,
  type SeasonalThemeId,
} from '../../../shared/seasonalTheme';
import {
  createSnowDriftState,
  depositSnowAt,
  relaxSnowDrift,
  sampleSnowHeight,
  shakeSnowLoose,
  type SnowDriftState,
} from '../../../shared/snowAccumulation';

export interface ButtonSnowfallProps {
  /** Ref to the button element that snow falls onto and gathers across. */
  targetRef: RefObject<HTMLElement | null>;
  /** Seasonal theme palette. Renders nothing when the active season has no particles. */
  season?: SeasonalThemeId;
  /** Maximum pile height (CSS px) gathered along the button's top edge. */
  maxDepthPx?: number;
  /** Subtle corner inset (CSS px) where snow tapers cleanly to zero on rounded corners. */
  cornerInsetPx?: number;
  /** Optional class override on the outer canvas container. */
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
}

interface PuffParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
}

const SKY_PAD_PX = 42;
const SIDE_PAD_PX = 20;
const BOTTOM_PAD_PX = 20;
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

function createSoftFlakeSprite(size: number, coreRgb: string, accentRgb: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const grad = g.createRadialGradient(mid, mid, size * 0.05, mid, mid, mid);
  grad.addColorStop(0, `rgba(${coreRgb}, 1)`);
  grad.addColorStop(0.5, `rgba(${accentRgb}, 0.65)`);
  grad.addColorStop(1, `rgba(${accentRgb}, 0)`);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(mid, mid, mid, 0, Math.PI * 2);
  g.fill();
  return c;
}

function createCrystalSprite(size: number, coreRgb: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const arm = mid * 0.78;
  g.translate(mid, mid);
  g.lineCap = 'round';
  g.strokeStyle = `rgba(${coreRgb}, 0.92)`;
  g.lineWidth = size * 0.05;
  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -arm);
    g.moveTo(0, -arm * 0.56);
    g.lineTo(-arm * 0.25, -arm * 0.75);
    g.moveTo(0, -arm * 0.56);
    g.lineTo(arm * 0.25, -arm * 0.75);
    g.stroke();
    g.restore();
  }
  return c;
}

/**
 * Renders live snowfall directly above a featured button so snowflakes visibly
 * land on its top edge and gather into soft, organic, corner-tapered snow drifts.
 * Clicking the button softly shakes loose a small puff of settled snow.
 *
 * Mount as a sibling of `targetRef` inside a `relative inline-flex` wrapper so
 * the button itself stays free of clipping or backdrop-blur compositing glitches.
 */
export function ButtonSnowfall({
  targetRef,
  season = ACTIVE_SEASONAL_THEME,
  maxDepthPx = 8.5,
  cornerInsetPx = 14,
  className = '',
}: ButtonSnowfallProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const spec = getSeasonalThemeSpec(season);
    if (!spec.particles || isHighContrast()) return;

    const canvas = canvasRef.current;
    const target = targetRef.current;
    if (!canvas || !target) return;
    const ctx = canvas.getContext('2d', {alpha: true});
    if (!ctx) return;

    const palette = spec.particles;
    const flakeSprite = createSoftFlakeSprite(32, palette.coreRgb, palette.darkAccentRgb);
    const crystalSprite = palette.hasCrystals
      ? createCrystalSprite(40, palette.coreRgb)
      : null;

    let btnWidth = Math.max(120, Math.round(target.getBoundingClientRect().width || 288));
    let canvasWidth = btnWidth + SIDE_PAD_PX * 2;
    const canvasHeight = SKY_PAD_PX + BOTTOM_PAD_PX;
    // Where the button's top outer border line sits inside the canvas coordinate space.
    const surfaceTopY = SKY_PAD_PX;

    let drift: SnowDriftState = createSnowDriftState(btnWidth, {
      binWidth: 4,
      maxDepth: maxDepthPx,
      cornerInsetPx,
      initialDusting: 1.9,
    });

    const flakes: FallingFlake[] = [];
    const puffs: PuffParticle[] = [];

    const spawnFlake = (randomY: boolean): FallingFlake => {
      const isCrystal = Boolean(crystalSprite && Math.random() < 0.2);
      const radius = isCrystal ? 3.2 + Math.random() * 1.9 : 1.15 + Math.random() * 1.95;
      return {
        x: Math.random() * canvasWidth,
        y: randomY ? Math.random() * (surfaceTopY - 4) : -radius * 2 - Math.random() * 14,
        radius,
        vy: (isCrystal ? 22 + Math.random() * 12 : 18 + Math.random() * 20) * palette.speedScale,
        swayAmp: (isCrystal ? 7 + Math.random() * 6 : 5 + Math.random() * 7) * palette.windScale,
        swayFreq: 0.7 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        opacity: isCrystal ? 0.52 + Math.random() * 0.28 : 0.45 + Math.random() * 0.42,
        isCrystal,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.8,
      };
    };

    const seedFlakes = () => {
      flakes.length = 0;
      const count = Math.max(18, Math.min(30, Math.round(btnWidth / 11)));
      for (let i = 0; i < count; i += 1) {
        flakes.push(spawnFlake(true));
      }
    };

    const syncSize = () => {
      const nextBtnWidth = Math.max(120, Math.round(target.getBoundingClientRect().width || 288));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const sizeChanged = Math.abs(nextBtnWidth - btnWidth) > 2;
      btnWidth = nextBtnWidth;
      canvasWidth = btnWidth + SIDE_PAD_PX * 2;
      canvas.width = Math.round(canvasWidth * dpr);
      canvas.height = Math.round(canvasHeight * dpr);
      canvas.style.width = `${canvasWidth}px`;
      canvas.style.height = `${canvasHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (sizeChanged) {
        drift = createSnowDriftState(btnWidth, {
          binWidth: 4,
          maxDepth: maxDepthPx,
          cornerInsetPx,
          initialDusting: 1.9,
        });
        seedFlakes();
      }
    };

    const drawDrift = () => {
      const {heights} = drift;
      const len = heights.length;
      if (len < 3) return;

      // Seat the base flush inside the flat top rim (inset from rounded-xl corners so zero overhang).
      ctx.save();
      ctx.beginPath();
      const seatInset = Math.max(7, Math.min(cornerInsetPx * 0.72, 11));
      const baseLeftX = SIDE_PAD_PX + seatInset;
      const baseRightX = SIDE_PAD_PX + btnWidth - seatInset;
      const baseSeatY = surfaceTopY + 1.2;

      ctx.moveTo(baseLeftX, baseSeatY);
      for (let i = 0; i < len - 1; i += 1) {
        const x0 = SIDE_PAD_PX + seatInset + (i / (len - 1)) * (btnWidth - seatInset * 2);
        const y0 = surfaceTopY - heights[i] + 0.8;
        const x1 = SIDE_PAD_PX + seatInset + ((i + 1) / (len - 1)) * (btnWidth - seatInset * 2);
        const y1 = surfaceTopY - heights[i + 1] + 0.8;
        const midX = (x0 + x1) * 0.5;
        const midY = (y0 + y1) * 0.5;
        ctx.quadraticCurveTo(x0, y0, midX, midY);
      }
      ctx.lineTo(baseRightX, baseSeatY);
      ctx.closePath();

      const rimGrad = ctx.createLinearGradient(0, surfaceTopY - maxDepthPx, 0, baseSeatY + 1);
      rimGrad.addColorStop(0, '#FFFFFF');
      rimGrad.addColorStop(0.68, '#EEF5FC');
      rimGrad.addColorStop(1, '#C5D8EC');
      ctx.fillStyle = rimGrad;
      ctx.fill();

      // Crisp soft sunlit crest along the upper contour of the accumulated pile
      ctx.beginPath();
      for (let i = 1; i < len - 2; i += 1) {
        if (heights[i] < 0.8) continue;
        const x0 = SIDE_PAD_PX + seatInset + (i / (len - 1)) * (btnWidth - seatInset * 2);
        const y0 = surfaceTopY - heights[i] + 1.1;
        const x1 = SIDE_PAD_PX + seatInset + ((i + 1) / (len - 1)) * (btnWidth - seatInset * 2);
        const y1 = surfaceTopY - heights[i + 1] + 1.1;
        const midX = (x0 + x1) * 0.5;
        const midY = (y0 + y1) * 0.5;
        if (i === 1 || heights[i - 1] < 0.8) {
          ctx.moveTo(x0, y0);
        } else {
          ctx.quadraticCurveTo(x0, y0, midX, midY);
        }
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 1.05;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    };

    syncSize();
    seedFlakes();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    resizeObserver?.observe(target);
    window.addEventListener('resize', syncSize, {passive: true});

    const reduceMotion = isMotionDisabled();

    // Static clean dusting when reduced motion is enabled.
    if (reduceMotion) {
      ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      drift = createSnowDriftState(btnWidth, {
        binWidth: 4,
        maxDepth: maxDepthPx,
        cornerInsetPx,
        initialDusting: 4.8,
      });
      drawDrift();
      return () => {
        resizeObserver?.disconnect();
        window.removeEventListener('resize', syncSize);
      };
    }

    const handleButtonPress = () => {
      const removed = shakeSnowLoose(drift, 0.52);
      if (removed < 2) return;
      const puffCount = Math.min(18, Math.max(6, Math.round(removed / 5)));
      for (let i = 0; i < puffCount; i += 1) {
        const localX = cornerInsetPx + Math.random() * Math.max(20, btnWidth - cornerInsetPx * 2);
        const h = sampleSnowHeight(drift, localX);
        puffs.push({
          x: SIDE_PAD_PX + localX,
          y: surfaceTopY - h,
          vx: (Math.random() - 0.5) * 44,
          vy: -14 - Math.random() * 28,
          radius: 1.0 + Math.random() * 1.6,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.45,
        });
      }
    };
    target.addEventListener('pointerdown', handleButtonPress);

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

      relaxSnowDrift(drift, dt, {diffuseRate: 2.0, compactRate: 0.008});

      ctx.clearRect(0, 0, canvasWidth, canvasHeight);

      // Update & draw snowflakes falling onto the button rim.
      const breeze = Math.sin(elapsed * 0.55) * 5.5 * palette.windScale;
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.vy * dt;
        f.x += (breeze + Math.sin(elapsed * f.swayFreq + f.phase) * f.swayAmp) * dt;

        // Soft fade-in at top of sky band and fade-out at left/right edges so no hard canvas clip shows.
        const topFade = Math.min(1, Math.max(0, (f.y + 2) / 26));
        const edgeDist = Math.min(f.x, canvasWidth - f.x);
        const sideFade = Math.min(1, Math.max(0, edgeDist / 18));

        const localX = f.x - SIDE_PAD_PX;
        const overButton = localX >= cornerInsetPx * 0.4 && localX <= btnWidth - cornerInsetPx * 0.4;

        if (overButton) {
          const surfaceY = surfaceTopY - sampleSnowHeight(drift, localX);
          if (f.y + f.radius * 0.4 >= surfaceY) {
            // Snow landed directly on the button — deposit into the drift heightmap!
            const amount = f.isCrystal ? 0.95 : 0.42 + f.radius * 0.19;
            depositSnowAt(drift, localX, amount, f.isCrystal ? 14 : 10);

            // Tiny soft settling dust puff
            if (puffs.length < 40) {
              puffs.push({
                x: f.x,
                y: surfaceY,
                vx: (Math.random() - 0.5) * 14,
                vy: -4 - Math.random() * 8,
                radius: 0.8 + Math.random() * 0.8,
                life: 0,
                maxLife: 0.28 + Math.random() * 0.18,
              });
            }

            flakes[i] = spawnFlake(false);
            continue;
          }
        } else if (f.y > canvasHeight + 6) {
          flakes[i] = spawnFlake(false);
          continue;
        }

        if (f.x < -10) f.x = canvasWidth + 6;
        if (f.x > canvasWidth + 10) f.x = -6;

        const alpha = f.opacity * topFade * sideFade;
        if (alpha <= 0.02) continue;
        ctx.globalAlpha = alpha;

        const drawSize = f.radius * 2.4;
        const half = drawSize * 0.5;
        if (f.isCrystal && crystalSprite) {
          f.angle += f.spin * dt;
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.angle);
          ctx.drawImage(crystalSprite, -half, -half, drawSize, drawSize);
          ctx.restore();
        } else {
          ctx.drawImage(flakeSprite, f.x - half, f.y - half, drawSize, drawSize);
        }
      }

      // Draw settled & softly spreading snowbank gathered on the button's top edge.
      ctx.globalAlpha = 1;
      drawDrift();

      // Draw settling micro-puffs & click-shed flakes.
      for (let i = puffs.length - 1; i >= 0; i -= 1) {
        const p = puffs[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          puffs.splice(i, 1);
          continue;
        }
        p.vy += 42 * dt; // subtle gravity
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const t = 1 - p.life / p.maxLife;
        ctx.globalAlpha = t * 0.85;
        const sz = p.radius * 2.2;
        ctx.drawImage(flakeSprite, p.x - sz * 0.5, p.y - sz * 0.5, sz, sz);
      }
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      target.removeEventListener('pointerdown', handleButtonPress);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', syncSize);
    };
  }, [targetRef, season, maxDepthPx, cornerInsetPx]);

  if (!getSeasonalThemeSpec(season).particles) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute -top-[42px] -left-[20px] z-20 select-none ${className}`}
    />
  );
}
