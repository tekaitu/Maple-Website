import {useEffect, useRef} from 'react';
import {
  createSnowPhysicsState,
  DEFAULT_SNOW_PHYSICS_CONFIG,
  hitTestSnowInteraction,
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
const MAX_FULL_CANVAS_HEIGHT = 3600;
const MAX_CANVAS_AREA_PX = 12_000_000;
const BAND_PAD_PX = 800;
const BAND_SNAP_PX = 400;
const MAX_ACTIVE_LEDGES = 28;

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
  /** Enables press-and-drag snowball rolling & throwing (used only on Store & Dashboard). */
  interactiveSnowballs?: boolean;
}

export function DashboardSnowLayer({
  intensity = 'light',
  interactiveSnowballs = false,
}: DashboardSnowLayerProps = {}) {
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const bgCanvas = bgCanvasRef.current;
    const fxCanvas = fxCanvasRef.current;
    if (!bgCanvas || !fxCanvas) return;
    if (prefersReducedMotion()) return;
    if (document.documentElement.getAttribute('data-a11y-high-contrast') === 'true') return;

    const host = fxCanvas.parentElement;
    if (!host) return;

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

    let vpWidth = window.innerWidth || 1440;
    let vpHeight = window.innerHeight || 900;
    let hostWidth = Math.max(320, Math.round(host.clientWidth || vpWidth));
    let hostHeight = Math.max(360, Math.round(host.scrollHeight || vpHeight));
    let bandTop = 0;
    let bandHeight = hostHeight;
    let fxDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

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

    const getHostOffset = () => {
      const r = host.getBoundingClientRect();
      return {left: r.left, top: r.top, width: r.width, height: r.height};
    };

    const configureFxCanvas = (force = false) => {
      const nextHostW = Math.max(320, Math.round(host.clientWidth || vpWidth));
      const nextHostH = Math.max(360, Math.round(host.scrollHeight || vpHeight));
      const rawDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

      let nextBandTop = 0;
      let nextBandH = nextHostH;
      if (nextHostH > MAX_FULL_CANVAS_HEIGHT) {
        const hostRect = host.getBoundingClientRect();
        const viewTopInHost = Math.max(0, -hostRect.top);
        const viewBottomInHost = Math.min(nextHostH, viewTopInHost + vpHeight);
        const currentSafe =
          !force &&
          nextHostW === hostWidth &&
          viewTopInHost >= bandTop + 180 &&
          viewBottomInHost <= bandTop + bandHeight - 180;
        if (currentSafe) {
          return;
        }
        nextBandTop = Math.max(
          0,
          Math.floor((viewTopInHost - BAND_PAD_PX) / BAND_SNAP_PX) * BAND_SNAP_PX,
        );
        const desiredBottom = Math.min(
          nextHostH,
          Math.ceil((viewBottomInHost + BAND_PAD_PX) / BAND_SNAP_PX) * BAND_SNAP_PX,
        );
        nextBandH = Math.max(vpHeight, Math.min(MAX_FULL_CANVAS_HEIGHT, desiredBottom - nextBandTop));
      }

      const nextDpr = Math.min(
        rawDpr,
        Math.max(1, Math.sqrt(MAX_CANVAS_AREA_PX / Math.max(1, nextHostW * nextBandH))),
      );

      const changed =
        force ||
        nextHostW !== hostWidth ||
        nextHostH !== hostHeight ||
        nextBandTop !== bandTop ||
        nextBandH !== bandHeight ||
        Math.abs(nextDpr - fxDpr) > 0.05;

      hostWidth = nextHostW;
      hostHeight = nextHostH;
      bandTop = nextBandTop;
      bandHeight = nextBandH;
      fxDpr = nextDpr;

      if (changed) {
        fxCanvas.style.top = `${bandTop}px`;
        fxCanvas.style.height = `${bandHeight}px`;
        fxCanvas.width = Math.round(hostWidth * fxDpr);
        fxCanvas.height = Math.round(bandHeight * fxDpr);
        fxCtx.setTransform(fxDpr, 0, 0, fxDpr, 0, 0);
      }
    };

    const collectPageLedges = () => {
      const hostRect = host.getBoundingClientRect();
      const nodes = host.querySelectorAll(LEDGE_SELECTOR);
      const specs: SnowLedgeSpec[] = [];

      for (let i = 0; i < nodes.length; i += 1) {
        if (specs.length >= MAX_ACTIVE_LEDGES) break;
        const el = nodes[i] as HTMLElement;
        if (el.closest('header, footer, [role="dialog"], .maple-no-snow')) continue;

        const isButton = el.tagName === 'BUTTON' || el.tagName === 'A';
        if (isButton) {
          if (el.closest('nav')) continue;
          if (
            el.hasAttribute('data-download-btn') ||
            el.getAttribute('aria-controls') === 'hero-download-menu' ||
            (el.tagName === 'A' && (el.getAttribute('href') || '').toLowerCase().includes('download'))
          ) {
            continue;
          }
        }

        const rect = el.getBoundingClientRect();
        if (rect.width < 72 || rect.height < 28) continue;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          continue;
        }

        const maxDepth = isButton ? 9.5 : 13.5;
        const inset = Math.min(18, Math.max(12, Math.round(rect.width * 0.03)));

        specs.push({
          id: getElementId(el),
          x: rect.left - hostRect.left,
          y: rect.top - hostRect.top,
          width: rect.width,
          maxDepth,
          insetLeft: inset,
          insetRight: inset,
          initialDusting: isButton ? 4.4 : 5.8,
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
      pressed: false,
    };
    const wakePointer = {x: -1000, y: -1000, inside: false};
    let lastPointerX = -1000;
    let lastPointerY = -1000;
    let lastPointerMs = 0;

    let snowPressActive = false;
    let snowPressStartClientX = 0;
    let snowPressStartClientY = 0;
    let snowDragEngaged = false;
    let suppressNextClickUntil = 0;

    const endSnowPress = () => {
      if (snowDragEngaged) {
        suppressNextClickUntil = performance.now() + 220;
      }
      snowPressActive = false;
      snowDragEngaged = false;
      pointer.pressed = false;
      document.body.classList.remove('maple-rolling-snow');
    };

    const buildFlakes = () => {
      const count = isSubtle
        ? Math.max(28, Math.min(54, Math.round((vpWidth * vpHeight) / 26000)))
        : Math.max(58, Math.min(112, Math.round((vpWidth * vpHeight) / 13800)));
      const opacityScale = isSubtle ? 0.72 : 0.92;
      const next: Flake[] = [];
      for (let i = 0; i < count; i += 1) {
        const roll = Math.random();
        const layer: 0 | 1 | 2 | 3 =
          roll < 0.44 ? 0 : roll < 0.74 ? 1 : roll < 0.94 ? 2 : 3;
        const crystalVariant = (Math.floor(Math.random() * 3) % 3) as 0 | 1 | 2;
        const radius =
          layer === 0
            ? 1.6 + Math.random() * 1.4
            : layer === 1
              ? 2.8 + Math.random() * 2.1
              : layer === 2
                ? 6 + Math.random() * 4.5
                : 12 + Math.random() * 9;
        const baseOpacity =
          layer === 0
            ? 0.36 + Math.random() * 0.28
            : layer === 1
              ? 0.54 + Math.random() * 0.3
              : layer === 2
                ? 0.68 + Math.random() * 0.26
                : 0.26 + Math.random() * 0.18;
        next.push({
          x: Math.random() * vpWidth,
          y: Math.random() * vpHeight,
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
      vpWidth = Math.max(320, Math.round(window.innerWidth || 1440));
      vpHeight = Math.max(360, Math.round(window.innerHeight || 900));
      const bgDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

      bgCanvas.width = Math.round(vpWidth * bgDpr);
      bgCanvas.height = Math.round(vpHeight * bgDpr);
      bgCtx.setTransform(bgDpr, 0, 0, bgDpr, 0, 0);

      if (flakes.length === 0) {
        buildFlakes();
      } else {
        for (const f of flakes) {
          if (f.x > vpWidth + 32) f.x = Math.random() * vpWidth;
          if (f.y > vpHeight + 32) f.y = Math.random() * vpHeight;
        }
      }

      configureFxCanvas(true);
      collectPageLedges();
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (!interactiveSnowballs || e.button !== 0) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('header, footer, [role="dialog"], .maple-no-snow')) return;

      const hostRect = getHostOffset();
      const px = e.clientX - hostRect.left;
      const py = e.clientY - hostRect.top;
      const hit = hitTestSnowInteraction(physics, px, py, physicsConfig);
      if (!hit) return;

      snowPressActive = true;
      snowDragEngaged = false;
      snowPressStartClientX = e.clientX;
      snowPressStartClientY = e.clientY;

      pointer.x = px;
      pointer.y = py;
      pointer.vx = 0;
      pointer.vy = 0;
      pointer.inside = true;
      pointer.active = true;
      pointer.pressed = true;
      lastPointerX = px;
      lastPointerY = py;
      lastPointerMs = performance.now();
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      wakePointer.x = e.clientX;
      wakePointer.y = e.clientY;
      wakePointer.inside = true;

      const hostRect = getHostOffset();
      const px = e.clientX - hostRect.left;
      const py = e.clientY - hostRect.top;

      if (snowPressActive && !snowDragEngaged) {
        if (Math.hypot(e.clientX - snowPressStartClientX, e.clientY - snowPressStartClientY) >= 5) {
          snowDragEngaged = true;
          document.body.classList.add('maple-rolling-snow');
          window.getSelection?.()?.removeAllRanges();
        }
      }

      if (pointer.inside && lastPointerMs > 0) {
        const dtSec = Math.max(0.008, Math.min(0.12, (now - lastPointerMs) / 1000));
        const clampedVx = Math.max(-1800, Math.min(1800, (px - lastPointerX) / dtSec));
        const clampedVy = Math.max(-1800, Math.min(1800, (py - lastPointerY) / dtSec));
        pointer.vx = pointer.vx * 0.42 + clampedVx * 0.58;
        pointer.vy = pointer.vy * 0.42 + clampedVy * 0.58;
      } else {
        pointer.vx = 0;
        pointer.vy = 0;
      }
      pointer.x = px;
      pointer.y = py;
      pointer.inside = true;
      pointer.active = true;
      pointer.pressed = snowPressActive;
      lastPointerX = px;
      lastPointerY = py;
      lastPointerMs = now;
    };

    const handlePointerUp = () => {
      if (snowPressActive) {
        endSnowPress();
      }
    };

    const handlePointerLeave = () => {
      pointer.inside = false;
      wakePointer.inside = false;
      pointer.vx = 0;
      pointer.vy = 0;
      if (snowPressActive) {
        endSnowPress();
      }
    };

    const handleClickCapture = (e: MouseEvent) => {
      if (suppressNextClickUntil > 0 && performance.now() <= suppressNextClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        suppressNextClickUntil = 0;
      }
    };

    const handleSelectStart = (e: Event) => {
      if (snowDragEngaged) {
        e.preventDefault();
      }
    };

    let layoutSyncPending = false;
    const scheduleLayoutSync = () => {
      if (layoutSyncPending) return;
      layoutSyncPending = true;
      window.requestAnimationFrame(() => {
        layoutSyncPending = false;
        configureFxCanvas(false);
        collectPageLedges();
      });
    };

    const handleScroll = () => {
      if (hostHeight > MAX_FULL_CANVAS_HEIGHT) {
        scheduleLayoutSync();
      }
    };

    resize();
    window.addEventListener('resize', resize, {passive: true});
    window.addEventListener('scroll', handleScroll, {passive: true});
    window.addEventListener('pointermove', handlePointerMove, {passive: true});
    if (interactiveSnowballs) {
      window.addEventListener('pointerdown', handlePointerDown, {capture: true, passive: true});
      window.addEventListener('pointerup', handlePointerUp, {capture: true, passive: true});
      window.addEventListener('pointercancel', handlePointerUp, {capture: true, passive: true});
      window.addEventListener('click', handleClickCapture, {capture: true});
      document.addEventListener('selectstart', handleSelectStart);
    }
    document.addEventListener('pointerleave', handlePointerLeave, {passive: true});
    window.addEventListener('blur', handlePointerLeave, {passive: true});

    const hostResizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleLayoutSync) : null;
    hostResizeObserver?.observe(host);

    const domObserver = new MutationObserver(scheduleLayoutSync);
    domObserver.observe(host, {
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

      if (nowMs - lastLedgePollMs > 700) {
        lastLedgePollMs = nowMs;
        configureFxCanvas(false);
        collectPageLedges();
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

      bgCtx.clearRect(0, 0, vpWidth, vpHeight);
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

        if (wakePointer.inside && f.layer !== 3 && pointerSpeed > 30) {
          const dx = f.x - wakePointer.x;
          const dy = f.y - wakePointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist < wakeRadius && dist > 1) {
            const falloff = 1 - dist / wakeRadius;
            f.x += (pointer.vx * 0.08 + (dx / dist) * 28) * falloff * dt;
            f.y += (pointer.vy * 0.05 + (dy / dist) * 14) * falloff * dt;
          }
        }

        const pad = f.radius * 2.2 + 16;
        if (f.y > vpHeight + pad) {
          f.y = -pad;
          f.x = Math.random() * vpWidth;
        }
        if (f.x > vpWidth + pad) f.x = -pad;
        if (f.x < -pad) f.x = vpWidth + pad;
      }

      const hostRect = host.getBoundingClientRect();
      const hostFlakes = flakes.map((f) => ({
        x: f.x - hostRect.left,
        y: f.y - hostRect.top,
        radius: f.radius,
        layer: f.layer,
      }));

      const stepRes = stepSnowPhysics(
        physics,
        pointer,
        hostWidth,
        hostHeight,
        dt,
        hostFlakes,
        physicsConfig,
        Math.random,
        {interactiveSnowballs},
      );
      if (stepRes.absorbedFlakeIndices.length > 0) {
        for (let k = 0; k < stepRes.absorbedFlakeIndices.length; k += 1) {
          const f = flakes[stepRes.absorbedFlakeIndices[k]];
          if (f) {
            f.y = -(f.radius * 2.2 + 16 + Math.random() * 40);
            f.x = Math.random() * vpWidth;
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

      renderSnowballOverlay(
        fxCtx,
        physics,
        sprites,
        isDark,
        elapsed,
        hostWidth,
        bandHeight,
        true,
        bandTop,
      );
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      endSnowPress();
      releaseCapsClass();
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pointermove', handlePointerMove);
      if (interactiveSnowballs) {
        window.removeEventListener('pointerdown', handlePointerDown, {capture: true});
        window.removeEventListener('pointerup', handlePointerUp, {capture: true});
        window.removeEventListener('pointercancel', handlePointerUp, {capture: true});
        window.removeEventListener('click', handleClickCapture, {capture: true});
        document.removeEventListener('selectstart', handleSelectStart);
      }
      document.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
      hostResizeObserver?.disconnect();
      domObserver.disconnect();
      themeObserver.disconnect();
    };
  }, [intensity, interactiveSnowballs]);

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
        className="maple-snowball-layer pointer-events-none absolute top-0 left-0 z-[15] block w-full overflow-hidden"
      />
    </>
  );
}
