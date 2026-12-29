import {useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';
import {
  ACTIVE_SEASONAL_THEME,
  getSeasonalThemeSpec,
  type SeasonalThemeId,
} from '../../../shared/seasonalTheme';
import {
  createSnowPhysicsState,
  DEFAULT_SNOW_PHYSICS_CONFIG,
  stepSnowPhysics,
  syncSnowLedges,
  type PointerSample,
  type SnowLedgeSpec,
} from '../../lib/snowPhysics';
import {createSnowSpriteBank, renderSnowballOverlay} from '../../lib/snowSprites';

export interface SeasonalParticlesProps {
  season?: SeasonalThemeId;
  density?: 'subtle' | 'light' | 'medium';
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
  layer: number;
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

export function SeasonalParticles({
  season = ACTIVE_SEASONAL_THEME,
  density = 'light',
  surface = 'auto',
  className = '',
}: SeasonalParticlesProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const spec = getSeasonalThemeSpec(season);
    if (!spec.particles) return;
    if (isMotionDisabled()) return;

    const container = containerRef.current;
    const canvas = canvasRef.current;
    const fxCanvas = fxCanvasRef.current;
    if (!container || !canvas || !fxCanvas) return;
    const ctx = canvas.getContext('2d', {alpha: true});
    const fxCtx = fxCanvas.getContext('2d', {alpha: true});
    if (!ctx || !fxCtx) return;

    const palette = spec.particles;
    const interactiveSnow = season === 'winter' && palette.hasCrystals;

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
    let snowSprites = interactiveSnow ? createSnowSpriteBank(isDark) : null;

    const physics = createSnowPhysicsState();
    const physicsConfig = {
      ...DEFAULT_SNOW_PHYSICS_CONFIG,
      maxSnowballs: 8,
      maxBallRadius: 28,
    };

    const pointer: PointerSample = {
      x: -1000,
      y: -1000,
      vx: 0,
      vy: 0,
      active: false,
      inside: false,
    };
    const wakePointer = {x: -1000, y: -1000, inside: false};
    let lastPointerX = -1000;
    let lastPointerY = -1000;
    let lastPointerMs = 0;

    let width = 800;
    let height = 500;
    let vpWidth = window.innerWidth || 1440;
    let vpHeight = window.innerHeight || 900;
    let particles: Particle[] = [];
    const elIds = new WeakMap<Element, string>();
    let nextElId = 1;
    const getElId = (el: Element): string => {
      let id = elIds.get(el);
      if (!id) {
        id = `sec-ledge-${nextElId}`;
        nextElId += 1;
        elIds.set(el, id);
      }
      return id;
    };

    const trackedEls = new Set<HTMLElement>();
    const syncLocalLedges = () => {
      if (!interactiveSnow) return;
      const parentSection = container.parentElement;
      if (!parentSection) return;
      const nodes = parentSection.querySelectorAll('.maple-widget-snow-cap');
      const specs: SnowLedgeSpec[] = [];
      for (let i = 0; i < Math.min(nodes.length, 10); i += 1) {
        const el = nodes[i] as HTMLElement;
        el.dataset.liveSnowCap = 'true';
        trackedEls.add(el);
        const r = el.getBoundingClientRect();
        if (r.width < 72 || r.height < 28) continue;
        if (r.bottom < 0 || r.top > vpHeight + 40) continue;
        const inset = Math.min(14, Math.max(8, Math.round(r.width * 0.04)));
        specs.push({
          id: getElId(el),
          x: r.left,
          y: r.top,
          width: r.width,
          maxDepth: 11.5,
          insetLeft: inset,
          insetRight: inset,
          initialDusting: 4.5,
        });
      }
      syncSnowLedges(physics, specs);
    };

    const buildParticles = () => {
      const isCompact = width < 640;
      const areaDivisor =
        density === 'subtle' ? 38000 : density === 'medium' ? 18000 : 24000;
      const maxCap =
        density === 'subtle'
          ? isCompact ? 14 : 28
          : density === 'medium'
            ? isCompact ? 28 : 54
            : isCompact ? 22 : 46;
      const minCap = density === 'subtle' ? 10 : 16;
      const count = Math.max(minCap, Math.min(maxCap, Math.round((width * height) / areaDivisor)));

      const next: Particle[] = [];
      for (let i = 0; i < count; i += 1) {
        const isCrystal = Boolean(palette.hasCrystals && Math.random() < 0.28);
        const radius = isCrystal ? 5.2 + Math.random() * 4.8 : 1.4 + Math.random() * 2.6;
        next.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          vy: (isCrystal ? 20 + Math.random() * 14 : 12 + Math.random() * 18) * palette.speedScale,
          swayAmp: (isCrystal ? 12 + Math.random() * 11 : 7 + Math.random() * 11) * palette.windScale,
          swayFreq: 0.26 + Math.random() * 0.48,
          phase: Math.random() * Math.PI * 2,
          baseOpacity: isCrystal ? 0.34 + Math.random() * 0.32 : 0.26 + Math.random() * 0.36,
          fadeFreq: 0.35 + Math.random() * 0.65,
          fadePhase: Math.random() * Math.PI * 2,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 0.46,
          isCrystal,
          layer: isCrystal ? 2 : 1,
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

      vpWidth = Math.max(320, Math.round(window.innerWidth || 1440));
      vpHeight = Math.max(360, Math.round(window.innerHeight || 900));
      fxCanvas.width = Math.round(vpWidth * dpr);
      fxCanvas.height = Math.round(vpHeight * dpr);
      fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (particles.length === 0) {
        buildParticles();
      } else {
        for (const p of particles) {
          if (p.x > width + 16) p.x = Math.random() * width;
          if (p.y > height + 16) p.y = Math.random() * height;
        }
      }
      syncLocalLedges();
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!interactiveSnow) return;
      const rect = container.getBoundingClientRect();
      wakePointer.x = e.clientX - rect.left;
      wakePointer.y = e.clientY - rect.top;
      wakePointer.inside =
        wakePointer.x >= 0 &&
        wakePointer.x <= rect.width &&
        wakePointer.y >= 0 &&
        wakePointer.y <= rect.height;

      const x = e.clientX;
      const y = e.clientY;
      const now = performance.now();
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
      wakePointer.inside = false;
      pointer.vx = 0;
      pointer.vy = 0;
    };

    resize();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(container);
    window.addEventListener('resize', resize, {passive: true});
    if (interactiveSnow) {
      window.addEventListener('pointermove', handlePointerMove, {passive: true});
      document.addEventListener('pointerleave', handlePointerLeave, {passive: true});
      window.addEventListener('blur', handlePointerLeave, {passive: true});
    }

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
              if (interactiveSnow) {
                snowSprites = createSnowSpriteBank(isDark);
              }
            }
          })
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    let rafId = 0;
    let lastDrawMs = performance.now();
    let lastLedgePollMs = lastDrawMs;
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

      if (interactiveSnow && nowMs - lastLedgePollMs > 250) {
        lastLedgePollMs = nowMs;
        syncLocalLedges();
      }

      if (interactiveSnow && nowMs - lastPointerMs > 36) {
        const decay = Math.pow(0.002, dt);
        pointer.vx *= decay;
        pointer.vy *= decay;
        if (Math.hypot(pointer.vx, pointer.vy) < 4) {
          pointer.vx = 0;
          pointer.vy = 0;
        }
      }

      const breeze =
        (Math.sin(elapsed * 0.21) * 9 + Math.sin(elapsed * 0.08 + 1.3) * 5) *
        palette.windScale;
      const pointerSpeed = Math.hypot(pointer.vx, pointer.vy);
      const wakeRadius = 100;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.y += p.vy * dt;
        p.x += (breeze + Math.sin(elapsed * p.swayFreq + p.phase) * p.swayAmp) * dt;

        if (interactiveSnow && wakePointer.inside && pointerSpeed > 30) {
          const dx = p.x - wakePointer.x;
          const dy = p.y - wakePointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist < wakeRadius && dist > 1) {
            const falloff = 1 - dist / wakeRadius;
            p.x += (pointer.vx * 0.08 + (dx / dist) * 26) * falloff * dt;
            p.y += (pointer.vy * 0.05 + (dy / dist) * 14) * falloff * dt;
          }
        }

        const pad = p.radius * 2 + 12;
        if (p.y > height + pad) {
          p.y = -pad;
          p.x = Math.random() * width;
        }
        if (p.x > width + pad) p.x = -pad;
        if (p.x < -pad) p.x = width + pad;
      }

      if (interactiveSnow && snowSprites && physics.ledges.size > 0) {
        const containerRect = container.getBoundingClientRect();
        const vpFlakes = particles.map((p) => ({
          x: p.x + containerRect.left,
          y: p.y + containerRect.top,
          radius: p.radius,
          layer: p.layer,
        }));
        const stepRes = stepSnowPhysics(
          physics,
          pointer,
          vpWidth,
          vpHeight,
          dt,
          vpFlakes,
          physicsConfig,
        );
        if (stepRes.absorbedFlakeIndices.length > 0) {
          for (let k = 0; k < stepRes.absorbedFlakeIndices.length; k += 1) {
            const p = particles[stepRes.absorbedFlakeIndices[k]];
            if (p) {
              p.y = -(p.radius * 2 + 14 + Math.random() * 30);
              p.x = Math.random() * width;
            }
          }
        }
      }

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const fadePulse = 0.72 + 0.28 * Math.sin(elapsed * p.fadeFreq + p.fadePhase);
        ctx.globalAlpha = p.baseOpacity * fadePulse;

        const drawSize = p.radius * 2.25;
        const half = drawSize * 0.5;

        if (p.isCrystal && snowSprites) {
          p.angle += p.spin * dt;
          const crystalSprite = snowSprites.crystals[i % snowSprites.crystals.length];
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.drawImage(crystalSprite, -half, -half, drawSize, drawSize);
          ctx.restore();
        } else {
          const sprite = snowSprites ? snowSprites.powder : dotSprite;
          ctx.drawImage(sprite, p.x - half, p.y - half, drawSize, drawSize);
        }
      }
      ctx.globalAlpha = 1;

      if (interactiveSnow && snowSprites && (physics.ledges.size > 0 || physics.balls.length > 0 || physics.chunks.length > 0 || physics.puffs.length > 0)) {
        renderSnowballOverlay(fxCtx, physics, snowSprites, isDark, elapsed, vpWidth, vpHeight, true);
      } else {
        fxCtx.clearRect(0, 0, vpWidth, vpHeight);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      for (const el of trackedEls) {
        delete el.dataset.liveSnowCap;
      }
      trackedEls.clear();
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
      themeObserver?.disconnect();
    };
  }, [season, density, surface]);

  if (!getSeasonalThemeSpec(season).particles) return null;

  return (
    <>
      <div
        ref={containerRef}
        aria-hidden="true"
        className={`maple-seasonal-snow pointer-events-none absolute inset-0 z-0 overflow-hidden ${className}`}
      >
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
      {typeof document !== 'undefined' &&
        createPortal(
          <canvas
            ref={fxCanvasRef}
            aria-hidden="true"
            className="maple-snowball-layer pointer-events-none fixed inset-0 z-[25] block h-full w-full overflow-hidden"
          />,
          document.body,
        )}
    </>
  );
}
