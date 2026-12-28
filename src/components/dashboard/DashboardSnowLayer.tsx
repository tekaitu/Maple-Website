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
  layer: 0 | 1 | 2 | 3; // 0 = far powder, 1 = mid soft flake, 2 = near detailed crystal, 3 = foreground bokeh orb
  crystalVariant: 0 | 1 | 2;
  angle: number;
  spin: number;
  tumblePhase: number;
  tumbleSpeed: number;
  glintPhase: number;
  glintSpeed: number;
  hasGlint: boolean;
}

const FRAME_INTERVAL_MS = 16; // Smooth ~60fps cap
const MAX_DPR = 2;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function createBokehSprite(size: number, darkMode: boolean, softness: 'powder' | 'mid' | 'orb'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;

  if (softness === 'orb') {
    // Out-of-focus cinematic camera lens bokeh snow orb
    const grad = g.createRadialGradient(mid, mid, size * 0.06, mid, mid, mid);
    if (darkMode) {
      grad.addColorStop(0, 'rgba(240, 248, 255, 0.28)');
      grad.addColorStop(0.55, 'rgba(210, 232, 255, 0.16)');
      grad.addColorStop(0.84, 'rgba(232, 244, 255, 0.22)');
      grad.addColorStop(1, 'rgba(186, 220, 255, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      grad.addColorStop(0.55, 'rgba(232, 242, 255, 0.22)');
      grad.addColorStop(0.82, 'rgba(255, 255, 255, 0.3)');
      grad.addColorStop(1, 'rgba(204, 222, 244, 0)');
    }
    g.fillStyle = grad;
    g.beginPath();
    g.arc(mid, mid, mid, 0, Math.PI * 2);
    g.fill();
    return c;
  }

  const isPowder = softness === 'powder';
  const grad = g.createRadialGradient(
    mid - size * 0.06,
    mid - size * 0.06,
    size * 0.02,
    mid,
    mid,
    mid,
  );
  if (darkMode) {
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(isPowder ? 0.38 : 0.42, isPowder ? 'rgba(226, 241, 255, 0.72)' : 'rgba(220, 237, 255, 0.78)');
    grad.addColorStop(0.74, isPowder ? 'rgba(192, 220, 255, 0.2)' : 'rgba(190, 218, 255, 0.24)');
    grad.addColorStop(1, 'rgba(180, 212, 255, 0)');
  } else {
    // Crisp pure-white core with cool icy rim so flakes read unmistakably on light winter sky
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(isPowder ? 0.48 : 0.52, isPowder ? 'rgba(244, 249, 255, 0.92)' : 'rgba(236, 245, 255, 0.9)');
    grad.addColorStop(0.78, 'rgba(130, 160, 200, 0.34)');
    grad.addColorStop(1, 'rgba(120, 150, 192, 0)');
  }
  g.fillStyle = grad;
  g.beginPath();
  g.arc(mid, mid, mid, 0, Math.PI * 2);
  g.fill();
  return c;
}

function drawArmLine(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, width: number) {
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

/**
 * Variant 0: Fernlike stellar dendrite with tapered primary arms, two pairs of angled side
 * branches, and a crisp hexagonal core.
 */
function createDendriteSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const arm = mid * 0.8;

  g.translate(mid, mid);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = darkMode ? 'rgba(242, 249, 255, 0.96)' : 'rgba(255, 255, 255, 0.98)';
  g.shadowColor = darkMode ? 'rgba(175, 218, 255, 0.65)' : 'rgba(84, 118, 162, 0.62)';
  g.shadowBlur = size * 0.09;

  // Inner hexagon ring
  g.lineWidth = size * 0.022;
  g.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    const r = arm * 0.24;
    if (i === 0) g.moveTo(Math.sin(a) * r, -Math.cos(a) * r);
    else g.lineTo(Math.sin(a) * r, -Math.cos(a) * r);
  }
  g.closePath();
  g.stroke();

  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    drawArmLine(g, 0, -arm * 0.14, 0, -arm, size * 0.028);

    // Lower primary branch pair
    const b1 = arm * 0.44;
    const l1 = arm * 0.3;
    drawArmLine(g, 0, -b1, -l1 * 0.84, -b1 - l1 * 0.56, size * 0.022);
    drawArmLine(g, 0, -b1, l1 * 0.84, -b1 - l1 * 0.56, size * 0.022);

    // Tiny tertiary spurs on lower branch
    const s1 = l1 * 0.45;
    drawArmLine(g, -l1 * 0.42, -b1 - l1 * 0.28, -l1 * 0.42 - s1 * 0.32, -b1 - l1 * 0.28 - s1 * 0.72, size * 0.015);
    drawArmLine(g, l1 * 0.42, -b1 - l1 * 0.28, l1 * 0.42 + s1 * 0.32, -b1 - l1 * 0.28 - s1 * 0.72, size * 0.015);

    // Upper branch pair
    const b2 = arm * 0.7;
    const l2 = arm * 0.2;
    drawArmLine(g, 0, -b2, -l2 * 0.82, -b2 - l2 * 0.62, size * 0.019);
    drawArmLine(g, 0, -b2, l2 * 0.82, -b2 - l2 * 0.62, size * 0.019);

    g.restore();
  }

  // Luminous core dot
  g.shadowBlur = 0;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(0, 0, size * 0.036, 0, Math.PI * 2);
  g.fill();
  return c;
}

/**
 * Variant 1: Geometric hexagonal ice plate with translucent faceted center and crisp ridges.
 */
function createPlateCrystalSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const rOuter = mid * 0.66;
  const rInner = mid * 0.36;

  g.translate(mid, mid);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.shadowColor = darkMode ? 'rgba(182, 224, 255, 0.58)' : 'rgba(84, 118, 162, 0.58)';
  g.shadowBlur = size * 0.09;

  // Soft translucent hexagonal ice plate
  g.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    if (i === 0) g.moveTo(Math.sin(a) * rOuter, -Math.cos(a) * rOuter);
    else g.lineTo(Math.sin(a) * rOuter, -Math.cos(a) * rOuter);
  }
  g.closePath();
  g.fillStyle = darkMode ? 'rgba(220, 240, 255, 0.24)' : 'rgba(255, 255, 255, 0.46)';
  g.fill();
  g.strokeStyle = darkMode ? 'rgba(244, 250, 255, 0.92)' : 'rgba(255, 255, 255, 0.98)';
  g.lineWidth = size * 0.024;
  g.stroke();

  // Inner faceted hexagon
  g.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    if (i === 0) g.moveTo(Math.sin(a) * rInner, -Math.cos(a) * rInner);
    else g.lineTo(Math.sin(a) * rInner, -Math.cos(a) * rInner);
  }
  g.closePath();
  g.strokeStyle = darkMode ? 'rgba(216, 238, 255, 0.72)' : 'rgba(226, 238, 252, 0.88)';
  g.lineWidth = size * 0.018;
  g.stroke();

  // Corner ridges extending beyond hex
  g.strokeStyle = darkMode ? 'rgba(248, 252, 255, 0.95)' : 'rgba(255, 255, 255, 0.98)';
  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    drawArmLine(g, 0, 0, 0, -mid * 0.82, size * 0.022);
    g.restore();
  }
  return c;
}

/**
 * Variant 2: Delicate forked ice starburst with crisp diamond tips.
 */
function createStarburstSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const arm = mid * 0.8;

  g.translate(mid, mid);
  g.lineCap = 'round';
  g.strokeStyle = darkMode ? 'rgba(245, 250, 255, 0.94)' : 'rgba(255, 255, 255, 0.98)';
  g.fillStyle = '#ffffff';
  g.shadowColor = darkMode ? 'rgba(182, 224, 255, 0.6)' : 'rgba(84, 118, 162, 0.6)';
  g.shadowBlur = size * 0.09;

  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    drawArmLine(g, 0, 0, 0, -arm * 0.92, size * 0.024);

    // Forked chevron near tip
    drawArmLine(g, 0, -arm * 0.62, -arm * 0.22, -arm * 0.82, size * 0.018);
    drawArmLine(g, 0, -arm * 0.62, arm * 0.22, -arm * 0.82, size * 0.018);

    // Crisp diamond tip
    const tipY = -arm * 0.92;
    const d = size * 0.032;
    g.beginPath();
    g.moveTo(0, tipY - d);
    g.lineTo(d * 0.65, tipY);
    g.lineTo(0, tipY + d);
    g.lineTo(-d * 0.65, tipY);
    g.closePath();
    g.fill();
    g.restore();
  }

  // Secondary short needle rays between primary arms
  g.strokeStyle = darkMode ? 'rgba(220, 240, 255, 0.72)' : 'rgba(240, 247, 255, 0.88)';
  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3 + Math.PI / 6);
    drawArmLine(g, 0, 0, 0, -arm * 0.36, size * 0.016);
    g.restore();
  }
  return c;
}

function createGlintSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const ray = mid * 0.9;

  const halo = g.createRadialGradient(mid, mid, 0, mid, mid, mid * 0.6);
  halo.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  halo.addColorStop(0.35, darkMode ? 'rgba(214, 238, 255, 0.45)' : 'rgba(255, 255, 255, 0.45)');
  halo.addColorStop(1, 'rgba(214, 238, 255, 0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(mid, mid, mid * 0.6, 0, Math.PI * 2);
  g.fill();

  g.translate(mid, mid);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 2; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 2);
    g.beginPath();
    g.moveTo(0, -ray);
    g.quadraticCurveTo(size * 0.04, 0, 0, ray);
    g.quadraticCurveTo(-size * 0.04, 0, 0, -ray);
    g.fill();
    g.restore();
  }
  return c;
}

interface SpriteBank {
  powder: HTMLCanvasElement;
  mid: HTMLCanvasElement;
  orb: HTMLCanvasElement;
  crystals: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  glint: HTMLCanvasElement;
}

function createSpriteBank(darkMode: boolean): SpriteBank {
  return {
    powder: createBokehSprite(48, darkMode, 'powder'),
    mid: createBokehSprite(64, darkMode, 'mid'),
    orb: createBokehSprite(96, darkMode, 'orb'),
    crystals: [
      createDendriteSprite(96, darkMode),
      createPlateCrystalSprite(96, darkMode),
      createStarburstSprite(96, darkMode),
    ],
    glint: createGlintSprite(48, darkMode),
  };
}

/**
 * High-resolution, cached-sprite parallax snowfall canvas anchored strictly behind z-10
 * dashboard widgets. Pre-renders 3 distinct 6-pointed ice crystal geometries, soft depth-of-field
 * bokeh orbs, powder mist, and subtle star glints once per theme change for crisp Retina visuals
 * and smooth ~60fps delta-driven animation using fast drawImage blits.
 */
export interface DashboardSnowLayerProps {
  intensity?: 'light' | 'subtle';
}

export function DashboardSnowLayer({intensity = 'light'}: DashboardSnowLayerProps = {}) {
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
      // Calm, airy winter snowfall that stays unobtrusive behind page content
      const isSubtle = intensity === 'subtle';
      const count = isSubtle
        ? Math.max(14, Math.min(26, Math.round((width * height) / 52000)))
        : Math.max(22, Math.min(44, Math.round((width * height) / 32000)));
      const opacityScale = isSubtle ? 0.62 : 0.78;
      const next: Flake[] = [];
      for (let i = 0; i < count; i += 1) {
        const roll = Math.random();
        const layer: 0 | 1 | 2 | 3 =
          roll < 0.52 ? 0 : roll < 0.8 ? 1 : roll < 0.96 ? 2 : 3;
        const crystalVariant = (Math.floor(Math.random() * 3) % 3) as 0 | 1 | 2;
        const radius =
          layer === 0
            ? 1.4 + Math.random() * 1.2
            : layer === 1
              ? 2.5 + Math.random() * 1.9
              : layer === 2
                ? 5.6 + Math.random() * 4.2
                : 11 + Math.random() * 8;
        const baseOpacity =
          layer === 0
            ? 0.28 + Math.random() * 0.24
            : layer === 1
              ? 0.42 + Math.random() * 0.28
              : layer === 2
                ? 0.58 + Math.random() * 0.24
                : 0.24 + Math.random() * 0.18;
        next.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          vy:
            layer === 0
              ? 12 + Math.random() * 9
              : layer === 1
                ? 21 + Math.random() * 14
                : layer === 2
                  ? 30 + Math.random() * 18
                  : 40 + Math.random() * 20,
          swayAmp:
            layer === 0
              ? 6 + Math.random() * 8
              : layer === 1
                ? 12 + Math.random() * 12
                : layer === 2
                  ? 18 + Math.random() * 14
                  : 22 + Math.random() * 16,
          swayFreq: 0.26 + Math.random() * 0.5,
          phase: Math.random() * Math.PI * 2,
          opacity: baseOpacity * opacityScale,
          layer,
          crystalVariant,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * (layer === 2 ? 0.48 : 0.2),
          tumblePhase: Math.random() * Math.PI * 2,
          tumbleSpeed: 0.4 + Math.random() * 0.65,
          glintPhase: Math.random() * Math.PI * 2,
          glintSpeed: 1.2 + Math.random() * 1.5,
          hasGlint: layer === 2 && Math.random() < 0.28,
        });
      }
      // Draw far layers first for clean depth sorting
      next.sort((a, b) => a.layer - b.layer);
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
          if (f.x > width + 32) f.x = Math.random() * width;
          if (f.y > height + 32) f.y = Math.random() * height;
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

      const dt = Math.min(0.05, Math.max(0.001, deltaMs / 1000));
      lastDrawMs = nowMs;
      elapsed += dt;

      // Multi-harmonic gentle winter breeze with slow gusts
      const globalWind =
        Math.sin(elapsed * 0.19) * 14 +
        Math.sin(elapsed * 0.075 + 1.1) * 9 +
        Math.sin(elapsed * 0.43) * 4;

      ctx.clearRect(0, 0, width, height);

      const {powder, mid, orb, crystals, glint} = sprites;
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        const depthFactor = 0.35 + f.layer * 0.32;
        const bob = Math.sin(elapsed * f.swayFreq * 0.7 + f.phase) * 3.5;

        f.y += (f.vy + bob * 0.25) * dt;
        f.x +=
          (globalWind * depthFactor +
            Math.sin(elapsed * f.swayFreq + f.phase) * f.swayAmp * 0.48) *
          dt;

        const pad = f.radius * 2.2 + 16;
        if (f.y > height + pad) {
          f.y = -pad;
          f.x = Math.random() * width;
        }
        if (f.x > width + pad) f.x = -pad;
        if (f.x < -pad) f.x = width + pad;

        if (f.layer === 2) {
          f.angle += f.spin * dt;
          f.tumblePhase += f.tumbleSpeed * dt;
          const flutterScaleX = 0.78 + 0.22 * Math.cos(f.tumblePhase);
          const drawSize = f.radius * 2.35;
          const half = drawSize * 0.5;
          const sprite = crystals[f.crystalVariant];

          ctx.globalAlpha = f.opacity;
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.angle);
          ctx.scale(flutterScaleX, 1);
          ctx.drawImage(sprite, -half, -half, drawSize, drawSize);
          ctx.restore();

          if (f.hasGlint) {
            const twinkle = Math.max(0, Math.sin(elapsed * f.glintSpeed + f.glintPhase));
            const glintAlpha = twinkle * twinkle * twinkle * 0.78 * f.opacity;
            if (glintAlpha > 0.08) {
              const gSize = f.radius * 1.45;
              ctx.globalAlpha = glintAlpha;
              ctx.drawImage(glint, f.x - gSize * 0.5, f.y - gSize * 0.5, gSize, gSize);
            }
          }
        } else if (f.layer === 3) {
          const drawSize = f.radius * 2.4;
          const half = drawSize * 0.5;
          ctx.globalAlpha = f.opacity;
          ctx.drawImage(orb, f.x - half, f.y - half, drawSize, drawSize);
        } else {
          const sprite = f.layer === 0 ? powder : mid;
          const drawSize = f.radius * 2.4;
          const half = drawSize * 0.5;
          ctx.globalAlpha = f.opacity;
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
  }, [intensity]);

  return (
    <div
      aria-hidden="true"
      className="maple-snow-layer pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Subtle winter atmospheric frost haze behind falling snow */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.42),transparent_58%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(148,197,255,0.12),transparent_60%)]" />
      <canvas ref={canvasRef} className="relative block h-full w-full" />
    </div>
  );
}
