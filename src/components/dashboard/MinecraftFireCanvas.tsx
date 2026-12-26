import {useEffect, useRef} from 'react';

const FIRE_W = 96;
const FIRE_H = 52;
const FRAME_INTERVAL_MS = 52; // ~19 fps — smooth, alive, still authentically blocky

// High-craft 20-step incandescent Minecraft flame ramp:
// transparent -> dark coal/cherry -> crimson -> vivid ember orange -> gold -> radiant white-yellow core
const PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [54, 8, 2, 40],
  [84, 14, 4, 96],
  [114, 20, 4, 142],
  [144, 28, 6, 178],
  [172, 38, 6, 206],
  [196, 52, 6, 224],
  [216, 68, 4, 236],
  [230, 86, 4, 242],
  [240, 106, 8, 246],
  [247, 128, 12, 249],
  [251, 152, 20, 251],
  [253, 176, 32, 253],
  [254, 198, 52, 254],
  [255, 218, 82, 255],
  [255, 232, 118, 255],
  [255, 242, 158, 255],
  [255, 249, 196, 255],
  [255, 253, 224, 255],
  [255, 255, 244, 255],
];

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  phase: number;
  bright: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * High-quality pixelated Minecraft campfire flame renderer.
 * Uses a 96x52 cellular propagation buffer with sculpted flame tongues, an incandescent
 * hearth bed, twinkling rising ember sparks, and a warm dynamic light bloom halo.
 */
export function MinecraftFireCanvas({className = ''}: {className?: string}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const heat = new Float32Array(FIRE_W * FIRE_H);
    const maxIdx = PALETTE.length - 1;
    const sparks: Spark[] = [];

    const spawnSpark = (startRandomY = false) => {
      const biasRight = 0.24 + Math.pow(Math.random(), 0.7) * 0.74;
      sparks.push({
        x: Math.floor(FIRE_W * biasRight),
        y: startRandomY ? Math.random() * (FIRE_H * 0.75) : FIRE_H - 4 - Math.random() * 10,
        vx: (Math.random() - 0.5) * 0.45,
        vy: -(0.35 + Math.random() * 0.55),
        life: 0,
        maxLife: 24 + Math.random() * 32,
        phase: Math.random() * Math.PI * 2,
        bright: Math.random() > 0.35,
      });
    };

    for (let i = 0; i < 16; i += 1) {
      spawnSpark(true);
    }

    const seedBaseRow = (tick: number) => {
      const base = (FIRE_H - 1) * FIRE_W;
      const subBase = (FIRE_H - 2) * FIRE_W;
      const t = tick * 0.14;
      for (let x = 0; x < FIRE_W; x += 1) {
        const u = x / (FIRE_W - 1);
        // Sculpted hearth silhouette: calm low coals behind the left streak number, tall roaring tongues on right
        const leftWall = Math.min(1, u * 5.2);
        const rightWall = Math.min(1, (1 - u) * 7.5);
        const envelope = leftWall * rightWall;
        const slope = 0.46 + 0.58 * Math.pow(u, 0.78);
        const tongueA = 0.5 + 0.5 * Math.sin(u * 13.5 - t * 1.4);
        const tongueB = 0.5 + 0.5 * Math.sin(u * 23.0 + t * 2.1 + 1.3);
        const ridge = 0.72 + 0.22 * tongueA + 0.14 * tongueB;

        const target = maxIdx * envelope * slope * ridge * (0.94 + Math.random() * 0.14);
        const clamped = Math.max(0, Math.min(maxIdx, target));
        heat[base + x] = clamped;
        heat[subBase + x] = Math.max(0, clamped - Math.random() * 1.1);
      }
    };

    const stepSimulation = (tick: number) => {
      seedBaseRow(tick);
      const t = tick * 0.11;

      for (let y = 0; y < FIRE_H - 2; y += 1) {
        const heightNorm = 1 - y / FIRE_H; // 0 bottom, 1 top
        for (let x = 0; x < FIRE_W; x += 1) {
          const u = x / (FIRE_W - 1);
          const below = heat[(y + 1) * FIRE_W + x];
          const below2 = y + 2 < FIRE_H ? heat[(y + 2) * FIRE_W + x] : below;
          const belowL = heat[(y + 1) * FIRE_W + Math.max(0, x - 1)];
          const belowR = heat[(y + 1) * FIRE_W + Math.min(FIRE_W - 1, x + 1)];

          const avg = below * 0.54 + below2 * 0.18 + belowL * 0.14 + belowR * 0.14;
          if (avg < 0.2) {
            heat[y * FIRE_W + x] = 0;
            continue;
          }

          // Gentle organic swirl drift so flame tips curl naturally like Minecraft fire tongues
          const swirl = Math.sin(y * 0.24 - t * 2.2 + x * 0.18) * 0.65;
          const jitter = Math.random() < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : 0;
          const srcShift = Math.round(swirl * 0.4) + jitter;
          const dstX = Math.max(0, Math.min(FIRE_W - 1, x + srcShift));

          // Taller burning peaks on the right half, quieter embers behind the streak digit on the left
          const coolBias = 0.22 + (1 - u) * 0.26 + heightNorm * 0.18;
          const cooling = coolBias + Math.random() * 0.68;
          heat[y * FIRE_W + dstX] = Math.max(0, avg - cooling);
        }
      }

      // Advance rising twinkling ember sparks
      for (let i = sparks.length - 1; i >= 0; i -= 1) {
        const s = sparks[i];
        s.life += 1;
        s.x += s.vx + Math.sin(tick * 0.18 + s.phase) * 0.22;
        s.y += s.vy;
        if (s.life >= s.maxLife || s.y < 1 || s.x < 1 || s.x >= FIRE_W - 1) {
          sparks.splice(i, 1);
          spawnSpark(false);
        }
      }
    };

    const imageData = ctx.createImageData(FIRE_W, FIRE_H);
    const pixels = imageData.data;

    const draw = (tick: number) => {
      for (let i = 0; i < FIRE_W * FIRE_H; i += 1) {
        const idx = Math.max(0, Math.min(maxIdx, Math.round(heat[i])));
        const c = PALETTE[idx];
        const o = i * 4;
        pixels[o] = c[0];
        pixels[o + 1] = c[1];
        pixels[o + 2] = c[2];
        pixels[o + 3] = c[3];
      }

      // Overlay crisp single-pixel drifting ember sparks with twinkle alpha
      for (const s of sparks) {
        const sx = Math.round(s.x);
        const sy = Math.round(s.y);
        if (sx < 0 || sx >= FIRE_W || sy < 0 || sy >= FIRE_H) continue;
        const progress = s.life / s.maxLife;
        const fade = Math.sin(progress * Math.PI);
        const twinkle = 0.65 + 0.35 * Math.sin(tick * 0.45 + s.phase);
        const alpha = Math.round(255 * Math.min(1, fade * twinkle));
        if (alpha < 25) continue;
        const o = (sy * FIRE_W + sx) * 4;
        if (pixels[o + 3] > alpha) continue;
        pixels[o] = s.bright ? 255 : 249;
        pixels[o + 1] = s.bright ? 228 : 148;
        pixels[o + 2] = s.bright ? 120 : 34;
        pixels[o + 3] = alpha;
      }

      ctx.putImageData(imageData, 0, 0);
    };

    // Pre-warm simulation so the hearth roars immediately on frame 1
    let tick = 0;
    for (let i = 0; i < 64; i += 1) {
      stepSimulation(tick++);
    }
    draw(tick);

    if (prefersReducedMotion()) return;

    let rafId = 0;
    let lastMs = performance.now();
    let active = true;

    const loop = (nowMs: number) => {
      if (!active) return;
      if (nowMs - lastMs >= FRAME_INTERVAL_MS && !document.hidden) {
        lastMs = nowMs;
        stepSimulation(tick++);
        draw(tick);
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
    <div aria-hidden="true" className={`pointer-events-none overflow-hidden ${className}`}>
      {/* Dynamic Minecraft hearth bloom glow radiating from the flame core */}
      <div
        className="maple-glow-breathe absolute right-[4%] bottom-[-18%] h-[78%] w-[78%] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,146,24,0.48)_0%,rgba(226,83,3,0.24)_45%,transparent_75%)] blur-xl"
      />
      <div
        className="absolute inset-x-0 bottom-[-6%] h-[36%] bg-[radial-gradient(ellipse_at_68%_100%,rgba(255,214,72,0.34)_0%,rgba(226,83,3,0.18)_52%,transparent_80%)]"
      />
      {/* Crisp stepped voxel flame grid */}
      <canvas
        ref={canvasRef}
        width={FIRE_W}
        height={FIRE_H}
        className="relative h-full w-full [image-rendering:pixelated]"
      />
    </div>
  );
}
