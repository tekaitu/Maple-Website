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
} from '../../../shared/snowAccumulation';
import {createSnowSpriteBank} from '../../lib/snowSprites';

export interface ButtonSnowfallProps {
  targetRef: RefObject<HTMLElement | null>;
  season?: SeasonalThemeId;
  maxDepthPx?: number;
  cornerInsetPx?: number;
  className?: string;
}

interface LocalFlake {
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

interface MicroPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
}

const SKY_PAD_PX = 36;
const SIDE_PAD_PX = 14;
const DRAPE_PAD_PX = 12;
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
  maxDepthPx = 8.5,
  cornerInsetPx = 12,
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
    const sprites = createSnowSpriteBank(true);

    let btnW = Math.max(80, Math.round(target.offsetWidth || 280));
    let canvasW = btnW + SIDE_PAD_PX * 2;
    let canvasH = SKY_PAD_PX + DRAPE_PAD_PX;
    let drift = createSnowDriftState(Math.max(48, btnW - cornerInsetPx * 2), {
      binWidth: 4,
      maxDepth: maxDepthPx,
      cornerInsetPx: 12,
      initialDusting: 4.2,
    });

    const syncSize = () => {
      const nextW = Math.max(80, Math.round(target.offsetWidth || 280));
      btnW = nextW;
      canvasW = btnW + SIDE_PAD_PX * 2;
      canvasH = SKY_PAD_PX + DRAPE_PAD_PX;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.round(canvasW * dpr);
      canvas.height = Math.round(canvasH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drift = createSnowDriftState(Math.max(48, btnW - cornerInsetPx * 2), {
        binWidth: 4,
        maxDepth: maxDepthPx,
        cornerInsetPx: 12,
        initialDusting: 4.2,
      });
    };

    const drawDrift = () => {
      const {heights} = drift;
      const len = heights.length;
      if (len < 3) return;
      const startX = SIDE_PAD_PX + cornerInsetPx;
      const usableW = Math.max(24, btnW - cornerInsetPx * 2);
      const endX = startX + usableW;
      const edgeY = SKY_PAD_PX;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(startX, edgeY + 0.5);
      for (let i = 0; i < len - 1; i += 1) {
        const x0 = startX + (i / (len - 1)) * usableW;
        const y0 = edgeY - heights[i] + 0.5;
        const x1 = startX + ((i + 1) / (len - 1)) * usableW;
        const y1 = edgeY - heights[i + 1] + 0.5;
        ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
      }
      ctx.lineTo(endX, edgeY + 0.5);
      for (let i = len - 1; i > 0; i -= 1) {
        const t = i / Math.max(1, len - 1);
        const fade = Math.sin(Math.min(1, Math.min(t, 1 - t) * 10) * (Math.PI / 2));
        const depth = Math.min(1, heights[i] / Math.max(3, maxDepthPx * 0.55));
        const drape = 4.5 * depth * (0.58 + 0.42 * Math.sin(i * 0.55)) * fade;
        const x0 = startX + t * usableW;
        const x1 = startX + ((i - 1) / (len - 1)) * usableW;
        ctx.quadraticCurveTo(x0, edgeY + drape, (x0 + x1) * 0.5, edgeY + drape * 0.85);
      }
      ctx.closePath();

      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;

      const grad = ctx.createLinearGradient(0, edgeY - maxDepthPx, 0, edgeY + 5);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.55, '#EDF4FF');
      grad.addColorStop(1, '#B6CEE8');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    };

    syncSize();

    if (isMotionDisabled()) {
      ctx.clearRect(0, 0, canvasW, canvasH);
      drawDrift();
      return;
    }

    const flakes: LocalFlake[] = [];
    const spawnFlake = (randomY: boolean): LocalFlake => {
      const isCrystal = Boolean(palette.hasCrystals && Math.random() < 0.22);
      return {
        x: Math.random() * canvasW,
        y: randomY ? Math.random() * SKY_PAD_PX : -4 - Math.random() * 10,
        radius: isCrystal ? 2.8 + Math.random() * 1.8 : 1.1 + Math.random() * 1.8,
        vy: (isCrystal ? 18 + Math.random() * 10 : 16 + Math.random() * 16) * palette.speedScale,
        swayAmp: (isCrystal ? 6 : 4.5) * palette.windScale,
        swayFreq: 0.7 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
        opacity: isCrystal ? 0.55 + Math.random() * 0.28 : 0.42 + Math.random() * 0.36,
        isCrystal,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.75,
      };
    };

    const count = Math.max(12, Math.min(22, Math.round(btnW / 16)));
    for (let i = 0; i < count; i += 1) {
      flakes.push(spawnFlake(true));
    }

    const puffs: MicroPuff[] = [];
    const handlePress = () => {
      const removed = shakeSnowLoose(drift, 0.35);
      if (removed < 2) return;
      const puffCount = Math.min(10, Math.max(3, Math.round(removed / 8)));
      for (let i = 0; i < puffCount; i += 1) {
        puffs.push({
          x: SIDE_PAD_PX + cornerInsetPx + Math.random() * Math.max(24, btnW - cornerInsetPx * 2),
          y: SKY_PAD_PX - 2,
          vx: (Math.random() - 0.5) * 48,
          vy: -18 - Math.random() * 28,
          radius: 1.5 + Math.random() * 2.2,
          life: 0,
          maxLife: 0.35 + Math.random() * 0.28,
        });
      }
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    ro?.observe(target);
    target.addEventListener('pointerdown', handlePress);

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

      relaxSnowDrift(drift, dt, {diffuseRate: 1.8, compactRate: 0.006});
      const usableStart = SIDE_PAD_PX + cornerInsetPx;
      const usableEnd = SIDE_PAD_PX + btnW - cornerInsetPx;

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.vy * dt;
        f.x += Math.sin(elapsed * f.swayFreq + f.phase) * f.swayAmp * dt;
        if (f.x >= usableStart && f.x <= usableEnd) {
          const surfaceY = SKY_PAD_PX - sampleSnowHeight(drift, f.x - usableStart);
          if (f.y + f.radius * 0.4 >= surfaceY && f.y <= SKY_PAD_PX + 4) {
            depositSnowAt(drift, f.x - usableStart, f.isCrystal ? 0.65 : 0.35, 10);
            flakes[i] = spawnFlake(false);
            continue;
          }
        }
        if (f.y > canvasH || f.x < -10 || f.x > canvasW + 10) {
          flakes[i] = spawnFlake(false);
        }
      }

      ctx.clearRect(0, 0, canvasW, canvasH);
      drawDrift();

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        const topFade = Math.min(1, Math.max(0, f.y / 14));
        const sideDist = Math.min(f.x, canvasW - f.x);
        const sideFade = Math.min(1, Math.max(0, sideDist / 12));
        const alpha = f.opacity * topFade * sideFade;
        if (alpha <= 0.02) continue;

        ctx.globalAlpha = alpha;
        const size = f.radius * 2.4;
        if (f.isCrystal) {
          f.angle += f.spin * dt;
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.angle);
          ctx.drawImage(sprites.crystals[i % sprites.crystals.length], -size * 0.5, -size * 0.5, size, size);
          ctx.restore();
        } else {
          ctx.drawImage(sprites.powder, f.x - size * 0.5, f.y - size * 0.5, size, size);
        }
      }

      for (let i = puffs.length - 1; i >= 0; i -= 1) {
        const p = puffs[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          puffs.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 80 * dt;
        const t = p.life / p.maxLife;
        ctx.globalAlpha = (1 - t) * (1 - t) * 0.8;
        const s = p.radius * 2.8;
        ctx.drawImage(sprites.powder, p.x - s * 0.5, p.y - s * 0.5, s, s);
      }

      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      target.removeEventListener('pointerdown', handlePress);
    };
  }, [targetRef, season, maxDepthPx, cornerInsetPx]);

  if (!getSeasonalThemeSpec(season).particles) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        top: -SKY_PAD_PX,
        left: -SIDE_PAD_PX,
        width: `calc(100% + ${SIDE_PAD_PX * 2}px)`,
        height: `calc(0% + ${SKY_PAD_PX + DRAPE_PAD_PX}px)`,
      }}
      className={`maple-snow-layer pointer-events-none absolute z-10 block overflow-visible select-none ${className}`}
    />
  );
}
