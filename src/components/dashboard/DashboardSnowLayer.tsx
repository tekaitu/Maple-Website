import {useEffect, useRef} from 'react';

interface Flake {
  x: number;
  y: number;
  radius: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  opacity: number;
  layer: 0 | 1 | 2; // 0 = far mist, 1 = mid bokeh, 2 = foreground crystal/bokeh
  isCrystal: boolean;
  angle: number;
  spin: number;
}

const FRAME_INTERVAL_MS = 33; // ~30 fps cap for low CPU/GPU overhead
const MAX_DPR = 1.5;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function createSoftDotSprite(size: number, darkMode: boolean, sharp: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const grad = g.createRadialGradient(
    mid - size * 0.08,
    mid - size * 0.08,
    size * 0.04,
    mid,
    mid,
    mid,
  );
  if (darkMode) {
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    grad.addColorStop(sharp ? 0.52 : 0.45, sharp ? 'rgba(224, 238, 255, 0.72)' : 'rgba(210, 230, 255, 0.48)');
    grad.addColorStop(1, 'rgba(200, 224, 255, 0)');
  } else {
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    grad.addColorStop(sharp ? 0.58 : 0.48, sharp ? 'rgba(232, 242, 252, 0.76)' : 'rgba(220, 234, 248, 0.52)');
    grad.addColorStop(1, 'rgba(200, 218, 240, 0)');
  }
  g.fillStyle = grad;
  g.beginPath();
  g.arc(mid, mid, mid, 0, Math.PI * 2);
  g.fill();
  return c;
}

function createCrystalSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const arm = mid * 0.76;
  g.translate(mid, mid);
  g.strokeStyle = darkMode ? 'rgba(235, 244, 255, 0.92)' : 'rgba(255, 255, 255, 0.95)';
  g.lineWidth = Math.max(1.2, size * 0.062);
  g.lineCap = 'round';
  g.shadowColor = darkMode ? 'rgba(186, 220, 255, 0.42)' : 'rgba(148, 163, 184, 0.22)';
  g.shadowBlur = size * 0.12;

  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -arm);
    g.stroke();

    const b1 = arm * 0.56;
    const barb = arm * 0.26;
    g.beginPath();
    g.moveTo(0, -b1);
    g.lineTo(-barb, -b1 - barb * 0.85);
    g.moveTo(0, -b1);
    g.lineTo(barb, -b1 - barb * 0.85);
    g.stroke();
    g.restore();
  }
  return c;
}

interface SpriteBank {
  mist: HTMLCanvasElement;
  bokeh: HTMLCanvasElement;
  crystal: HTMLCanvasElement;
}

function createSpriteBank(darkMode: boolean): SpriteBank {
  return {
    mist: createSoftDotSprite(16, darkMode, false),
    bokeh: createSoftDotSprite(24, darkMode, true),
    crystal: createCrystalSprite(32, darkMode),
  };
}

/**
 * Lightweight, cached-sprite parallax snowfall canvas anchored strictly to the viewport
 * behind z-10 opaque widgets. Pre-renders soft mist, bokeh, and 6-pointed crystal sprites
 * once per theme change so animation frames execute only fast drawImage blits (zero
 * per-frame gradient allocations). Capped at 30fps, DPR <= 1.5, and pauses when hidden.
 */
export function DashboardSnowLayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (prefersReducedMotion()) return;
    if (document.documentElement.getAttribute('data-a11y-high-contrast') === 'true') return;

    const ctx = canvas.getContext('2d', {alpha: true});
    if (!ctx) return;

    let width = window.innerWidth || 1440;
    let height = window.innerHeight || 900;
    let flakes: Flake[] = [];
    let isDark = document.documentElement.classList.contains('dark');
    let sprites = createSpriteBank(isDark);

    const buildFlakes = () => {
      const count = Math.max(36, Math.min(64, Math.round((width * height) / 22000)));
      const next: Flake[] = [];
      for (let i = 0; i < count; i += 1) {
        const roll = Math.random();
        const layer: 0 | 1 | 2 = roll < 0.5 ? 0 : roll < 0.85 ? 1 : 2;
        const isCrystal = layer === 2 && Math.random() < 0.44;
        const radius =
          layer === 0
            ? 1.4 + Math.random() * 1.1
            : layer === 1
              ? 2.2 + Math.random() * 1.7
              : isCrystal
                ? 5.6 + Math.random() * 3.2
                : 3.6 + Math.random() * 2.2;
        next.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          vy:
            layer === 0
              ? 15 + Math.random() * 12
              : layer === 1
                ? 27 + Math.random() * 17
                : 40 + Math.random() * 20,
          swayAmp:
            layer === 0
              ? 7 + Math.random() * 8
              : layer === 1
                ? 13 + Math.random() * 12
                : 20 + Math.random() * 16,
          swayFreq: 0.35 + Math.random() * 0.52,
          phase: Math.random() * Math.PI * 2,
          opacity:
            layer === 0
              ? 0.28 + Math.random() * 0.26
              : layer === 1
                ? 0.5 + Math.random() * 0.32
                : 0.64 + Math.random() * 0.28,
          layer,
          isCrystal,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 0.68,
        });
      }
      flakes = next;
    };

    const resize = () => {
      const nextW = Math.max(320, Math.round(window.innerWidth || 1440));
      const nextH = Math.max(360, Math.round(window.innerHeight || 900));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      width = nextW;
      height = nextH;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (flakes.length === 0) {
        buildFlakes();
      } else {
        for (const f of flakes) {
          if (f.x > width + 16) f.x = Math.random() * width;
          if (f.y > height + 16) f.y = Math.random() * height;
        }
      }
    };

    resize();
    window.addEventListener('resize', resize, {passive: true});

    const themeObserver = new MutationObserver(() => {
      const nextDark = document.documentElement.classList.contains('dark');
      if (nextDark !== isDark) {
        isDark = nextDark;
        sprites = createSpriteBank(isDark);
      }
    });
    themeObserver.observe(document.documentElement, {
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
      if (deltaMs < FRAME_INTERVAL_MS) return;

      const dt = Math.min(0.08, Math.max(0.001, deltaMs / 1000));
      lastDrawMs = nowMs;
      elapsed += dt;

      const globalWind = Math.sin(elapsed * 0.22) * 14 + Math.sin(elapsed * 0.09) * 6;
      ctx.clearRect(0, 0, width, height);

      const {mist, bokeh, crystal} = sprites;
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.vy * dt;
        f.x +=
          (globalWind * (0.4 + f.layer * 0.35) +
            Math.sin(elapsed * f.swayFreq + f.phase) * f.swayAmp * 0.4) *
          dt;

        if (f.y > height + 18) {
          f.y = -18;
          f.x = Math.random() * width;
        }
        if (f.x > width + 22) f.x = -22;
        if (f.x < -22) f.x = width + 22;

        ctx.globalAlpha = f.opacity;
        if (f.isCrystal) {
          f.angle += f.spin * dt;
          const drawSize = f.radius * 2.2;
          const half = drawSize * 0.5;
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.angle);
          ctx.drawImage(crystal, -half, -half, drawSize, drawSize);
          ctx.restore();
        } else {
          const sprite = f.layer === 0 ? mist : bokeh;
          const drawSize = f.radius * 2.25;
          const half = drawSize * 0.5;
          ctx.drawImage(sprite, f.x - half, f.y - half, drawSize, drawSize);
        }
      }
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      themeObserver.disconnect();
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="maple-snow-layer pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
