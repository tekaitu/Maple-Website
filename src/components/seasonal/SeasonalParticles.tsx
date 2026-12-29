import {useEffect, useRef} from 'react';
import {
  ACTIVE_SEASONAL_THEME,
  getSeasonalThemeSpec,
  type SeasonalThemeId,
} from '../../../shared/seasonalTheme';

export interface SeasonalParticlesProps {
  /** Seasonal palette controlling particle colors, wind, and sprite shapes. */
  season?: SeasonalThemeId;
  /** Ambient density preset — automatically scaled down further on mobile viewports. */
  density?: 'subtle' | 'light' | 'medium';
  /** Surface tone beneath the particles for crisp, restrained contrast. */
  surface?: 'dark' | 'light' | 'auto';
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  radius: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  baseOpacity: number;
  fadeFreq: number;
  fadePhase: number;
  angle: number;
  spin: number;
  isCrystal: boolean;
}

const FRAME_MIN_INTERVAL_MS = 16;
const MAX_DPR = 2;

function isMotionDisabled(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  if (document.documentElement.getAttribute('data-a11y-high-contrast') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function createSoftDotSprite(
  size: number,
  coreRgb: string,
  accentRgb: string,
  rimRgb: string,
  darkMode: boolean,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const grad = g.createRadialGradient(mid, mid, size * 0.04, mid, mid, mid);
  if (darkMode) {
    grad.addColorStop(0, `rgba(${coreRgb}, 0.98)`);
    grad.addColorStop(0.45, `rgba(${accentRgb}, 0.65)`);
    grad.addColorStop(1, `rgba(${accentRgb}, 0)`);
  } else {
    grad.addColorStop(0, `rgba(${coreRgb}, 0.95)`);
    grad.addColorStop(0.55, `rgba(${coreRgb}, 0.72)`);
    grad.addColorStop(0.84, `rgba(${rimRgb}, 0.25)`);
    grad.addColorStop(1, `rgba(${rimRgb}, 0)`);
  }
  g.fillStyle = grad;
  g.beginPath();
  g.arc(mid, mid, mid, 0, Math.PI * 2);
  g.fill();
  return c;
}

function createCrystalSprite(
  size: number,
  coreRgb: string,
  accentRgb: string,
  darkMode: boolean,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const arm = mid * 0.78;
  g.translate(mid, mid);
  g.lineCap = 'round';
  g.strokeStyle = darkMode ? `rgba(${coreRgb}, 0.9)` : `rgba(${coreRgb}, 0.92)`;
  g.shadowColor = darkMode ? `rgba(${accentRgb}, 0.45)` : 'rgba(110, 142, 184, 0.45)';
  g.shadowBlur = size * 0.08;
  g.lineWidth = size * 0.038;

  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -arm);
    g.moveTo(0, -arm * 0.56);
    g.lineTo(-arm * 0.26, -arm * 0.76);
    g.moveTo(0, -arm * 0.56);
    g.lineTo(arm * 0.26, -arm * 0.76);
    g.stroke();
    g.restore();
  }
  return c;
}

/**
 * Reusable, lightweight ambient falling particle field scoped cleanly to its parent
 * section (`relative overflow-hidden`). Uses cached sprites and delta-driven Canvas
 * drawing with zero React re-renders per frame, pauses automatically when hidden, and
 * disables itself cleanly for reduced-motion or high-contrast users.
 */
export function SeasonalParticles({
  season = ACTIVE_SEASONAL_THEME,
  density = 'light',
  surface = 'auto',
  className = '',
}: SeasonalParticlesProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const spec = getSeasonalThemeSpec(season);
    if (!spec.particles) return;
    if (isMotionDisabled()) return;

    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d', {alpha: true});
    if (!ctx) return;

    const palette = spec.particles;

    const resolveIsDark = () => {
      if (surface === 'dark') return true;
      if (surface === 'light') return false;
      return document.documentElement.classList.contains('dark');
    };

    let isDark = resolveIsDark();
    let dotSprite = createSoftDotSprite(
      40,
      palette.coreRgb,
      palette.darkAccentRgb,
      palette.lightRimRgb,
      isDark,
    );
    let crystalSprite = palette.hasCrystals
      ? createCrystalSprite(56, palette.coreRgb, palette.darkAccentRgb, isDark)
      : null;

    let width = 800;
    let height = 500;
    let particles: Particle[] = [];

    const buildParticles = () => {
      const isCompact = width < 640;
      const areaDivisor =
        density === 'subtle' ? 42000 : density === 'medium' ? 20000 : 28000;
      const maxCap =
        density === 'subtle'
          ? isCompact ? 12 : 22
          : density === 'medium'
            ? isCompact ? 24 : 46
            : isCompact ? 18 : 34;
      const minCap = density === 'subtle' ? 8 : 12;
      const count = Math.max(minCap, Math.min(maxCap, Math.round((width * height) / areaDivisor)));

      const next: Particle[] = [];
      for (let i = 0; i < count; i += 1) {
        const isCrystal = Boolean(palette.hasCrystals && Math.random() < 0.24);
        const radius = isCrystal
          ? 4.6 + Math.random() * 4.4
          : 1.2 + Math.random() * 2.5;
        next.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          vy: (isCrystal ? 18 + Math.random() * 14 : 11 + Math.random() * 19) * palette.speedScale,
          swayAmp: (isCrystal ? 12 + Math.random() * 10 : 7 + Math.random() * 11) * palette.windScale,
          swayFreq: 0.26 + Math.random() * 0.48,
          phase: Math.random() * Math.PI * 2,
          baseOpacity: isCrystal
            ? 0.26 + Math.random() * 0.28
            : 0.19 + Math.random() * 0.36,
          fadeFreq: 0.35 + Math.random() * 0.65,
          fadePhase: Math.random() * Math.PI * 2,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 0.42,
          isCrystal,
        });
      }
      particles = next;
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const nextW = Math.max(120, Math.round(rect.width));
      const nextH = Math.max(120, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      width = nextW;
      height = nextH;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (particles.length === 0) {
        buildParticles();
      } else {
        for (const p of particles) {
          if (p.x > width + 16) p.x = Math.random() * width;
          if (p.y > height + 16) p.y = Math.random() * height;
        }
      }
    };

    resize();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(container);
    window.addEventListener('resize', resize, {passive: true});

    const themeObserver =
      surface === 'auto'
        ? new MutationObserver(() => {
            const nextDark = resolveIsDark();
            if (nextDark !== isDark) {
              isDark = nextDark;
              dotSprite = createSoftDotSprite(
                40,
                palette.coreRgb,
                palette.darkAccentRgb,
                palette.lightRimRgb,
                isDark,
              );
              crystalSprite = palette.hasCrystals
                ? createCrystalSprite(56, palette.coreRgb, palette.darkAccentRgb, isDark)
                : null;
            }
          })
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    let rafId = 0;
    let lastDrawMs = performance.now();
    let elapsed = 0;
    let disposed = false;

    const tick = (nowMs: number) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(tick);

      if (document.hidden) {
        lastDrawMs = nowMs;
        return;
      }

      const deltaMs = nowMs - lastDrawMs;
      if (deltaMs < FRAME_MIN_INTERVAL_MS) return;

      const dt = Math.min(0.05, Math.max(0.001, deltaMs / 1000));
      lastDrawMs = nowMs;
      elapsed += dt;

      const breeze =
        (Math.sin(elapsed * 0.21) * 9 + Math.sin(elapsed * 0.08 + 1.3) * 5) *
        palette.windScale;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.y += p.vy * dt;
        p.x += (breeze + Math.sin(elapsed * p.swayFreq + p.phase) * p.swayAmp) * dt;

        const pad = p.radius * 2 + 12;
        if (p.y > height + pad) {
          p.y = -pad;
          p.x = Math.random() * width;
        }
        if (p.x > width + pad) p.x = -pad;
        if (p.x < -pad) p.x = width + pad;

        const fadePulse = 0.72 + 0.28 * Math.sin(elapsed * p.fadeFreq + p.fadePhase);
        ctx.globalAlpha = p.baseOpacity * fadePulse;

        const drawSize = p.radius * 2.2;
        const half = drawSize * 0.5;

        if (p.isCrystal && crystalSprite) {
          p.angle += p.spin * dt;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.drawImage(crystalSprite, -half, -half, drawSize, drawSize);
          ctx.restore();
        } else {
          ctx.drawImage(dotSprite, p.x - half, p.y - half, drawSize, drawSize);
        }
      }
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      themeObserver?.disconnect();
    };
  }, [season, density, surface]);

  if (!getSeasonalThemeSpec(season).particles) return null;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${className}`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
