import {useEffect, useRef} from 'react';
import {
  createSnowPhysicsState,
  DEFAULT_SNOW_PHYSICS_CONFIG,
  stepSnowPhysics,
  syncSnowLedges,
  type PointerSample,
  type SnowLedgeSpec,
} from '../../lib/snowPhysics';
import {createSnowSpriteBank, renderSnowballOverlay} from '../../lib/snowSprites';

interface Flake {
  x: number;
  y: number;
  radius: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  opacity: number;
  layer: 0 | 1 | 2 | 3;
  crystalVariant: 0 | 1 | 2;
  angle: number;
  spin: number;
  tumblePhase: number;
  tumbleSpeed: number;
  glintPhase: number;
  glintSpeed: number;
  hasGlint: boolean;
}

const FRAME_INTERVAL_MS = 16;
const MAX_DPR = 2;
const MAX_ACTIVE_LEDGES = 22;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

const LEDGE_SELECTOR =
  '.maple-widget-snow-cap, [data-snow-ledge="true"], button[class*="bg-[#E25303]"], a[class*="bg-[#E25303]"]';

let liveSnowCapMounts = 0;

function acquireLiveSnowCapsClass(): () => void {
  liveSnowCapMounts += 1;
  document.documentElement.classList.add('maple-live-snow-caps');
  return () => {
    liveSnowCapMounts = Math.max(0, liveSnowCapMounts - 1);
    if (liveSnowCapMounts === 0) {
      document.documentElement.classList.remove('maple-live-snow-caps');
    }
  };
}

export interface DashboardSnowLayerProps {
  intensity?: 'light' | 'subtle';
}

export function DashboardSnowLayer({intensity = 'light'}: DashboardSnowLayerProps = {}) {
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const bgCanvas = bgCanvasRef.current;
    const fxCanvas = fxCanvasRef.current;
    if (!bgCanvas || !fxCanvas) return;
    if (prefersReducedMotion()) return;
    if (document.documentElement.getAttribute('data-a11y-high-contrast') === 'true') return;

    const bgCtx = bgCanvas.getContext('2d', {alpha: true});
    const fxCtx = fxCanvas.getContext('2d', {alpha: true});
    if (!bgCtx || !fxCtx) return;

    const releaseCapsClass = acquireLiveSnowCapsClass();

    const isSubtle = intensity === 'subtle';
    const physicsConfig = isSubtle
      ? {
          ...DEFAULT_SNOW_PHYSICS_CONFIG,
          maxSnowballs: 10,
          maxBallRadius: 28,
        }
      : DEFAULT_SNOW_PHYSICS_CONFIG;

    let width = window.innerWidth || 1440;
    let height = window.innerHeight || 900;
    let flakes: Flake[] = [];
    let isDark = document.documentElement.classList.contains('dark');
    let sprites = createSnowSpriteBank(isDark);
    const physics = createSnowPhysicsState();

    const elementIds = new WeakMap<Element, string>();
    let nextElementId = 1;
    const getElementId = (el: Element): string => {
      let id = elementIds.get(el);
      if (!id) {
        id = `maple-ledge-${nextElementId}`;
        nextElementId += 1;
        elementIds.set(el, id);
      }
      return id;
    };

    const collectVisibleLedges = () => {
      const nodes = document.querySelectorAll(LEDGE_SELECTOR);
      const specs: SnowLedgeSpec[] = [];

      for (let i = 0; i < nodes.length; i += 1) {
        if (specs.length >= MAX_ACTIVE_LEDGES) break;
        const el = nodes[i] as HTMLElement;
        if (el.closest('header, [role="dialog"], .maple-no-snow')) continue;

        const isButton = el.tagName === 'BUTTON' || el.tagName === 'A';
        if (isButton && el.closest('nav')) continue;

        const rect = el.getBoundingClientRect();
        if (rect.width < 72 || rect.height < 28) continue;
        if (rect.bottom < 0 || rect.top > height + 40 || rect.right < 0 || rect.left > width) {
          continue;
        }
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          continue;
        }

        const maxDepth = isButton ? 9.5 : 13.5;
        const inset = Math.min(16, Math.max(10, Math.round(rect.width * 0.03)));

        specs.push({
          id: getElementId(el),
          x: rect.left,
          y: rect.top,
          width: rect.width,
          maxDepth,
          insetLeft: inset,
          insetRight: inset,
          initialDusting: isButton ? 3.8 : 5.2,
        });
      }

      syncSnowLedges(physics, specs);
    };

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

    const buildFlakes = () => {
      const count = isSubtle
        ? Math.max(28, Math.min(54, Math.round((width * height) / 25000)))
        : Math.max(66, Math.min(126, Math.round((width * height) / 12400)));
      const opacityScale = isSubtle ? 0.74 : 0.94;
      const next: Flake[] = [];
      for (let i = 0; i < count; i += 1) {
        const roll = Math.random();
        const layer: 0 | 1 | 2 | 3 =
          roll < 0.44 ? 0 : roll < 0.74 ? 1 : roll < 0.94 ? 2 : 3;
        const crystalVariant = (Math.floor(Math.random() * 3) % 3) as 0 | 1 | 2;
        const radius =
          layer === 0
            ? 1.5 + Math.random() * 1.3
            : layer === 1
              ? 2.7 + Math.random() * 2.1
              : layer === 2
                ? 6 + Math.random() * 4.8
                : 12 + Math.random() * 10;
        const baseOpacity =
          layer === 0
            ? 0.34 + Math.random() * 0.3
            : layer === 1
              ? 0.52 + Math.random() * 0.32
              : layer === 2
                ? 0.68 + Math.random() * 0.26
                : 0.3 + Math.random() * 0.2;
        next.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          vy:
            layer === 0
              ? 13 + Math.random() * 10
              : layer === 1
                ? 23 + Math.random() * 15
                : layer === 2
                  ? 33 + Math.random() * 20
                  : 44 + Math.random() * 22,
          swayAmp:
            layer === 0
              ? 7 + Math.random() * 9
              : layer === 1
                ? 13 + Math.random() * 13
                : layer === 2
                  ? 19 + Math.random() * 16
                  : 24 + Math.random() * 18,
          swayFreq: 0.28 + Math.random() * 0.54,
          phase: Math.random() * Math.PI * 2,
          opacity: baseOpacity * opacityScale,
          layer,
          crystalVariant,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * (layer === 2 ? 0.54 : 0.22),
          tumblePhase: Math.random() * Math.PI * 2,
          tumbleSpeed: 0.45 + Math.random() * 0.72,
          glintPhase: Math.random() * Math.PI * 2,
          glintSpeed: 1.4 + Math.random() * 1.7,
          hasGlint: layer === 2 && Math.random() < 0.36,
        });
      }
      next.sort((a, b) => a.layer - b.layer);
      flakes = next;
    };

    const resize = () => {
      const nextW = Math.max(320, Math.round(window.innerWidth || 1440));
      const nextH = Math.max(360, Math.round(window.innerHeight || 900));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      width = nextW;
      height = nextH;

      bgCanvas.width = Math.round(width * dpr);
      bgCanvas.height = Math.round(height * dpr);
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      fxCanvas.width = Math.round(width * dpr);
      fxCanvas.height = Math.round(height * dpr);
      fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (flakes.length === 0) {
        buildFlakes();
      } else {
        for (const f of flakes) {
          if (f.x > width + 32) f.x = Math.random() * width;
          if (f.y > height + 32) f.y = Math.random() * height;
        }
      }
      collectVisibleLedges();
    };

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

    let ledgeSyncPending = false;
    const scheduleLedgeSync = () => {
      if (ledgeSyncPending) return;
      ledgeSyncPending = true;
      window.requestAnimationFrame(() => {
        ledgeSyncPending = false;
        collectVisibleLedges();
      });
    };

    resize();
    window.addEventListener('resize', resize, {passive: true});
    window.addEventListener('scroll', scheduleLedgeSync, {passive: true, capture: true});
    window.addEventListener('pointermove', handlePointerMove, {passive: true});
    document.addEventListener('pointerleave', handlePointerLeave, {passive: true});
    window.addEventListener('blur', handlePointerLeave, {passive: true});

    const domObserver = new MutationObserver(scheduleLedgeSync);
    domObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });

    const themeObserver = new MutationObserver(() => {
      const nextDark = document.documentElement.classList.contains('dark');
      if (nextDark !== isDark) {
        isDark = nextDark;
        sprites = createSnowSpriteBank(isDark);
      }
    });
    themeObserver.observe(document.documentElement, {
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
      if (deltaMs < FRAME_INTERVAL_MS) return;

      const dt = Math.min(0.05, Math.max(0.001, deltaMs / 1000));
      lastDrawMs = nowMs;
      elapsed += dt;

      if (nowMs - lastLedgePollMs > 180) {
        lastLedgePollMs = nowMs;
        collectVisibleLedges();
      }

      if (nowMs - lastPointerMs > 36) {
        const decay = Math.pow(0.002, dt);
        pointer.vx *= decay;
        pointer.vy *= decay;
        if (Math.hypot(pointer.vx, pointer.vy) < 4) {
          pointer.vx = 0;
          pointer.vy = 0;
        }
      }

      const globalWind =
        Math.sin(elapsed * 0.19) * 14 +
        Math.sin(elapsed * 0.075 + 1.1) * 9 +
        Math.sin(elapsed * 0.43) * 4;

      bgCtx.clearRect(0, 0, width, height);
      const {powder, mid, orb, crystals, glint} = sprites;
      const pointerSpeed = Math.hypot(pointer.vx, pointer.vy);
      const wakeRadius = 110;

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        const depthFactor = 0.35 + f.layer * 0.32;
        const bob = Math.sin(elapsed * f.swayFreq * 0.7 + f.phase) * 3.5;

        f.y += (f.vy + bob * 0.25) * dt;
        f.x +=
          (globalWind * depthFactor +
            Math.sin(elapsed * f.swayFreq + f.phase) * f.swayAmp * 0.48) *
          dt;

        if (pointer.inside && f.layer !== 3 && pointerSpeed > 30) {
          const dx = f.x - pointer.x;
          const dy = f.y - pointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist < wakeRadius && dist > 1) {
            const falloff = 1 - dist / wakeRadius;
            f.x += (pointer.vx * 0.08 + (dx / dist) * 28) * falloff * dt;
            f.y += (pointer.vy * 0.05 + (dy / dist) * 14) * falloff * dt;
          }
        }

        const pad = f.radius * 2.2 + 16;
        if (f.y > height + pad) {
          f.y = -pad;
          f.x = Math.random() * width;
        }
        if (f.x > width + pad) f.x = -pad;
        if (f.x < -pad) f.x = width + pad;
      }

      const stepRes = stepSnowPhysics(physics, pointer, width, height, dt, flakes, physicsConfig);
      if (stepRes.absorbedFlakeIndices.length > 0) {
        for (let k = 0; k < stepRes.absorbedFlakeIndices.length; k += 1) {
          const f = flakes[stepRes.absorbedFlakeIndices[k]];
          if (f) {
            f.y = -(f.radius * 2.2 + 16 + Math.random() * 40);
            f.x = Math.random() * width;
          }
        }
      }

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        if (f.layer === 2) {
          f.angle += f.spin * dt;
          f.tumblePhase += f.tumbleSpeed * dt;
          const flutterScaleX = 0.78 + 0.22 * Math.cos(f.tumblePhase);
          const drawSize = f.radius * 2.35;
          const half = drawSize * 0.5;
          const sprite = crystals[f.crystalVariant];

          bgCtx.globalAlpha = f.opacity;
          bgCtx.save();
          bgCtx.translate(f.x, f.y);
          bgCtx.rotate(f.angle);
          bgCtx.scale(flutterScaleX, 1);
          bgCtx.drawImage(sprite, -half, -half, drawSize, drawSize);
          bgCtx.restore();

          if (f.hasGlint) {
            const twinkle = Math.max(0, Math.sin(elapsed * f.glintSpeed + f.glintPhase));
            const glintAlpha = twinkle * twinkle * twinkle * 0.78 * f.opacity;
            if (glintAlpha > 0.08) {
              const gSize = f.radius * 1.45;
              bgCtx.globalAlpha = glintAlpha;
              bgCtx.drawImage(glint, f.x - gSize * 0.5, f.y - gSize * 0.5, gSize, gSize);
            }
          }
        } else if (f.layer === 3) {
          const drawSize = f.radius * 2.4;
          const half = drawSize * 0.5;
          bgCtx.globalAlpha = f.opacity;
          bgCtx.drawImage(orb, f.x - half, f.y - half, drawSize, drawSize);
        } else {
          const sprite = f.layer === 0 ? powder : mid;
          const drawSize = f.radius * 2.4;
          const half = drawSize * 0.5;
          bgCtx.globalAlpha = f.opacity;
          bgCtx.drawImage(sprite, f.x - half, f.y - half, drawSize, drawSize);
        }
      }
      bgCtx.globalAlpha = 1;

      renderSnowballOverlay(fxCtx, physics, sprites, isDark, elapsed, width, height, true);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      releaseCapsClass();
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', scheduleLedgeSync, {capture: true});
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
      domObserver.disconnect();
      themeObserver.disconnect();
    };
  }, [intensity]);

  return (
    <>
      <div
        aria-hidden="true"
        className="maple-snow-layer pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.42),transparent_58%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(148,197,255,0.12),transparent_60%)]" />
        <canvas ref={bgCanvasRef} className="relative block h-full w-full" />
      </div>
      <canvas
        ref={fxCanvasRef}
        aria-hidden="true"
        className="maple-snowball-layer pointer-events-none fixed inset-0 z-[25] block h-full w-full overflow-hidden"
      />
    </>
  );
}
