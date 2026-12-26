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
  layer: 0 | 1 | 2; // 0 = far mist, 1 = mid crisp, 2 = foreground bokeh/crystal
  isCrystal: boolean;
  angle: number;
  spin: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function createCrystalSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const arm = mid * 0.78;
  g.translate(mid, mid);
  g.strokeStyle = darkMode ? 'rgba(232, 242, 255, 0.92)' : 'rgba(255, 255, 255, 0.95)';
  g.lineWidth = Math.max(1.2, size * 0.065);
  g.lineCap = 'round';
  g.shadowColor = darkMode ? 'rgba(186, 220, 255, 0.45)' : 'rgba(148, 163, 184, 0.25)';
  g.shadowBlur = size * 0.14;

  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -arm);
    g.stroke();

    // Crisp side barbs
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

/**
 * High-quality multi-layer parallax snowfall canvas placed strictly behind z-10 opaque widgets.
 * Renders soft radial bokeh flakes, crisp mid-field snow, and gently spinning crystalline snowflakes
 * with natural wind drift. Pauses/hides automatically under reduced-motion or high-contrast mode.
 */
export function DashboardSnowLayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (prefersReducedMotion()) return;
    if (document.documentElement.getAttribute('data-a11y-high-contrast') === 'true') return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 1440;
    let height = 900;
    let dpr = 1;
    let flakes: Flake[] = [];
    let isDark = document.documentElement.classList.contains('dark');
    let crystalSprite = createCrystalSprite(28, isDark);

    const buildFlakes = () => {
      const count = Math.max(48, Math.min(96, Math.round((width * height) / 17000)));
      const next: Flake[] = [];
      for (let i = 0; i < count; i += 1) {
        const roll = Math.random();
        const layer: 0 | 1 | 2 = roll < 0.5 ? 0 : roll < 0.86 ? 1 : 2;
        const isCrystal = layer === 2 && Math.random() < 0.42;
        const radius =
          layer === 0
            ? 1.1 + Math.random() * 1.1
            : layer === 1
              ? 1.9 + Math.random() * 1.6
              : isCrystal
                ? 5.5 + Math.random() * 3.5
                : 3.4 + Math.random() * 2.4;
        next.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          vy: layer === 0 ? 14 + Math.random() * 12 : layer === 1 ? 26 + Math.random() * 18 : 40 + Math.random() * 22,
          swayAmp: layer === 0 ? 8 + Math.random() * 8 : layer === 1 ? 14 + Math.random() * 14 : 22 + Math.random() * 18,
          swayFreq: 0.35 + Math.random() * 0.55,
          phase: Math.random() * Math.PI * 2,
          opacity:
            layer === 0
              ? 0.25 + Math.random() * 0.28
              : layer === 1
                ? 0.48 + Math.random() * 0.34
                : 0.62 + Math.random() * 0.3,
          layer,
          isCrystal,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 0.7,
        });
      }
      flakes = next;
    };

    const resize = () => {
      const parent = canvas.parentElement;
      const rect = parent?.getBoundingClientRect();
      width = Math.max(320, Math.round(rect?.width || window.innerWidth));
      height = Math.max(480, Math.round(rect?.height || window.innerHeight));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (flakes.length === 0) buildFlakes();
    };

    resize();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && canvas.parentElement
        ? new ResizeObserver(resize)
        : null;
    if (resizeObserver && canvas.parentElement) {
      resizeObserver.observe(canvas.parentElement);
    }

    const themeObserver = new MutationObserver(() => {
      const nextDark = document.documentElement.classList.contains('dark');
      if (nextDark !== isDark) {
        isDark = nextDark;
        crystalSprite = createCrystalSprite(28, isDark);
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    let rafId = 0;
    let lastMs = performance.now();
    let elapsed = 0;
    let disposed = false;

    const tick = (nowMs: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      if (!document.hidden) {
        elapsed += dt;
        const globalWind = Math.sin(elapsed * 0.22) * 14 + Math.sin(elapsed * 0.09) * 6;
        ctx.clearRect(0, 0, width, height);

        for (const f of flakes) {
          f.y += f.vy * dt;
          f.x += (globalWind * (0.4 + f.layer * 0.35) + Math.sin(elapsed * f.swayFreq + f.phase) * f.swayAmp * 0.4) * dt;
          f.angle += f.spin * dt;

          if (f.y > height + 16) {
            f.y = -16;
            f.x = Math.random() * width;
          }
          if (f.x > width + 20) f.x = -20;
          if (f.x < -20) f.x = width + 20;

          ctx.globalAlpha = f.opacity;
          if (f.isCrystal) {
            const drawSize = f.radius * 2.2;
            ctx.save();
            ctx.translate(f.x, f.y);
            ctx.rotate(f.angle);
            ctx.drawImage(crystalSprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
            ctx.restore();
          } else {
            const grad = ctx.createRadialGradient(
              f.x - f.radius * 0.22,
              f.y - f.radius * 0.22,
              f.radius * 0.1,
              f.x,
              f.y,
              f.radius,
            );
            if (isDark) {
              grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
              grad.addColorStop(0.55, 'rgba(220, 236, 255, 0.65)');
              grad.addColorStop(1, 'rgba(200, 224, 255, 0)');
            } else {
              grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
              grad.addColorStop(0.6, 'rgba(230, 240, 252, 0.72)');
              grad.addColorStop(1, 'rgba(200, 218, 240, 0)');
            }
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      themeObserver.disconnect();
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="maple-snow-layer pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
