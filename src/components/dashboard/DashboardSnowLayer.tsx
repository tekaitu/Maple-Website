import {useMemo} from 'react';

interface SnowflakeSpec {
  id: number;
  leftPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
  opacity: number;
}

const FLAKE_COUNT = 34;

/**
 * Deterministic lightweight falling snow backdrop placed at z-0 behind dashboard widgets.
 * Because widgets sit at z-10 with solid/opaque surfaces, snow drifts around and behind
 * the widgets and settles on top rims without ever falling inside widget content.
 */
export function DashboardSnowLayer() {
  const flakes = useMemo<SnowflakeSpec[]>(() => {
    const out: SnowflakeSpec[] = [];
    for (let i = 0; i < FLAKE_COUNT; i += 1) {
      // Deterministic pseudo-random distribution (stable across renders, zero Math.random jitter)
      const seedA = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      const seedB = Math.sin(i * 269.5 + 183.3) * 43758.5453;
      const seedC = Math.sin(i * 419.2 + 371.9) * 43758.5453;
      const r1 = seedA - Math.floor(seedA);
      const r2 = seedB - Math.floor(seedB);
      const r3 = seedC - Math.floor(seedC);

      out.push({
        id: i,
        leftPct: Math.round(r1 * 1000) / 10,
        sizePx: Math.round((2 + r2 * 3.2) * 10) / 10,
        durationSec: Math.round((9 + r3 * 10) * 10) / 10,
        delaySec: Math.round((-r2 * 18) * 10) / 10,
        driftPx: Math.round((r1 - 0.5) * 44),
        opacity: Math.round((0.35 + r3 * 0.52) * 100) / 100,
      });
    }
    return out;
  }, []);

  return (
    <div
      aria-hidden="true"
      className="maple-snow-layer pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      {flakes.map((flake) => (
        <span
          key={flake.id}
          className="maple-snowflake"
          style={
            {
              left: `${flake.leftPct}%`,
              width: `${flake.sizePx}px`,
              height: `${flake.sizePx}px`,
              opacity: flake.opacity,
              animationDuration: `${flake.durationSec}s`,
              animationDelay: `${flake.delaySec}s`,
              ['--maple-snow-drift' as string]: `${flake.driftPx}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
