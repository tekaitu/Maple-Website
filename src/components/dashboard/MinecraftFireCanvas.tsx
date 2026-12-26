import {useEffect, useRef} from 'react';

const FIRE_W = 48;
const FIRE_H = 26;
const FRAME_INTERVAL_MS = 78; // ~12.8 fps for crisp Minecraft flipbook feel

// Authentic Minecraft fire color ramp: transparent -> deep crimson ember -> fiery orange -> gold -> bright yellow-white core
const PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [92, 18, 6, 95],
  [128, 28, 6, 145],
  [168, 42, 8, 190],
  [204, 62, 10, 215],
  [226, 83, 3, 232],
  [242, 114, 14, 240],
  [249, 148, 24, 245],
  [252, 182, 42, 248],
  [254, 214, 78, 250],
  [255, 238, 134, 252],
  [255, 250, 200, 255],
];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Crisp pixelated Minecraft-style animated fire canvas background for the Login Streak card.
 * Throttled to a flipbook cadence (~13 fps) so it feels authentically blocky and uses minimal CPU.
 */
export function MinecraftFireCanvas({className = ''}: {className?: string}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const heat = new Uint8Array(FIRE_W * FIRE_H);
    const maxIdx = PALETTE.length - 1;

    // Seed bottom ember row with warm Minecraft flame peaks (stronger on right/bottom like a hearth)
    const seedBaseRow = (tick: number) => {
      const base = (FIRE_H - 1) * FIRE_W;
      for (let x = 0; x < FIRE_W; x += 1) {
        const edgeFade = Math.sin(((x + 0.5) / FIRE_W) * Math.PI);
        const rightBias = 0.55 + (x / FIRE_W) * 0.55;
        const wave = 0.8 + 0.2 * Math.sin(x * 0.55 + tick * 0.37);
        const chance = edgeFade * rightBias * wave;
        if (Math.random() < Math.min(0.95, chance * 0.92)) {
          heat[base + x] = maxIdx - Math.floor(Math.random() * 2);
        } else {
          heat[base + x] = Math.max(0, maxIdx - 4 - Math.floor(Math.random() * 4));
        }
      }
    };

    const stepSimulation = (tick: number) => {
      seedBaseRow(tick);
      for (let y = 0; y < FIRE_H - 1; y += 1) {
        for (let x = 0; x < FIRE_W; x += 1) {
          const below = heat[(y + 1) * FIRE_W + x];
          if (below === 0) {
            heat[y * FIRE_W + x] = 0;
            continue;
          }
          // Slightly steeper decay on left side so streak number stays super readable
          const rightBoost = x > FIRE_W * 0.45 ? 0 : 1;
          const decay = (Math.random() < 0.56 ? 1 : Math.random() < 0.72 ? 2 : 0) + (Math.random() < 0.25 ? rightBoost : 0);
          const windShift = Math.floor(Math.random() * 3) - 1;
          const dstX = Math.max(0, Math.min(FIRE_W - 1, x + windShift));
          heat[y * FIRE_W + dstX] = Math.max(0, below - decay);
        }
      }

      // Occasional crisp floating ember pixels drifting upward
      const emberCount = 2;
      for (let i = 0; i < emberCount; i += 1) {
        if (Math.random() < 0.42) {
          const ex = Math.floor(FIRE_W * 0.35 + Math.random() * FIRE_W * 0.62);
          const ey = Math.floor(2 + Math.random() * (FIRE_H * 0.55));
          if (heat[ey * FIRE_W + ex] < 5) {
            heat[ey * FIRE_W + ex] = 7 + Math.floor(Math.random() * 3);
          }
        }
      }
    };

    const imageData = ctx.createImageData(FIRE_W, FIRE_H);
    const pixels = imageData.data;

    const draw = () => {
      for (let i = 0; i < FIRE_W * FIRE_H; i += 1) {
        const lvl = heat[i];
        const color = PALETTE[lvl] ?? PALETTE[0];
        const o = i * 4;
        pixels[o] = color[0];
        pixels[o + 1] = color[1];
        pixels[o + 2] = color[2];
        pixels[o + 3] = color[3];
      }
      ctx.putImageData(imageData, 0, 0);
    };

    // Pre-warm the simulation so flames are already alive on frame 1
    let tick = 0;
    for (let i = 0; i < 36; i += 1) {
      stepSimulation(tick++);
    }
    draw();

    if (prefersReducedMotion()) return;

    let rafId = 0;
    let lastMs = performance.now();
    let active = true;

    const loop = (nowMs: number) => {
      if (!active) return;
      if (nowMs - lastMs >= FRAME_INTERVAL_MS && !document.hidden) {
        lastMs = nowMs;
        stepSimulation(tick++);
        draw();
      }
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={FIRE_W}
      height={FIRE_H}
      aria-hidden="true"
      className={`pointer-events-none [image-rendering:pixelated] ${className}`}
    />
  );
}
