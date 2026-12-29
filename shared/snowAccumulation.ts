export interface SnowDriftState {
  /** Accumulated snow height (px) sampled evenly across the surface width. */
  heights: Float32Array;
  /** Maximum allowed pile depth (px) in the middle of the surface. */
  maxDepth: number;
  /** Horizontal pixel span per bin. */
  binWidth: number;
  /** Number of bins along each rounded corner where snow tapers smoothly to zero. */
  cornerTaperBins: number;
}

/**
 * Computes a smooth 0..1 envelope across the surface width so accumulated snow
 * piles naturally across the flat top edge and tapers cleanly to zero at rounded corners.
 */
export function getCornerEnvelope(index: number, length: number, taperBins: number): number {
  if (length <= 1 || taperBins <= 0) return 1;
  const distFromEdge = Math.min(index, length - 1 - index);
  if (distFromEdge >= taperBins) return 1;
  const t = Math.max(0, Math.min(1, distFromEdge / taperBins));
  // Smoothstep for soft organic taper without sharp kinks
  return t * t * (3 - 2 * t);
}

/**
 * Creates a fresh snow drift heightmap spanning `widthPx` CSS pixels.
 * Optionally seeds a delicate initial dusting so the surface reads as wintery on first paint.
 */
export function createSnowDriftState(
  widthPx: number,
  options: {
    binWidth?: number;
    maxDepth?: number;
    cornerInsetPx?: number;
    initialDusting?: number;
  } = {},
): SnowDriftState {
  const binWidth = Math.max(2, options.binWidth ?? 4);
  const maxDepth = Math.max(2, options.maxDepth ?? 8.5);
  const cornerInsetPx = Math.max(0, options.cornerInsetPx ?? 10);
  const count = Math.max(12, Math.round(Math.max(48, widthPx) / binWidth));
  const cornerTaperBins = Math.max(2, Math.round(cornerInsetPx / binWidth));
  const heights = new Float32Array(count);

  const dust = Math.max(0, options.initialDusting ?? 0);
  if (dust > 0) {
    for (let i = 0; i < count; i += 1) {
      const env = getCornerEnvelope(i, count, cornerTaperBins);
      // Gentle deterministic organic variation so the initial whisper never looks flat.
      const wave =
        0.55 +
        0.28 * Math.sin(i * 0.29 + 0.7) +
        0.17 * Math.cos(i * 0.61 + 1.9);
      heights[i] = Math.min(maxDepth * env, dust * wave * env);
    }
  }

  return {heights, maxDepth, binWidth, cornerTaperBins};
}

/**
 * Deposits a soft Gaussian mound of snow when a snowflake lands at local X (`0..widthPx`).
 * Returns the clamped bin height after deposition so callers can animate settling cleanly.
 */
export function depositSnowAt(
  state: SnowDriftState,
  localX: number,
  amount: number,
  spreadPx = 11,
): number {
  const {heights, maxDepth, binWidth, cornerTaperBins} = state;
  const len = heights.length;
  if (len === 0 || amount <= 0) return 0;

  const centerBin = localX / binWidth;
  const sigmaBins = Math.max(0.9, spreadPx / binWidth);
  const radiusBins = Math.ceil(sigmaBins * 2.4);
  const start = Math.max(0, Math.floor(centerBin - radiusBins));
  const end = Math.min(len - 1, Math.ceil(centerBin + radiusBins));

  for (let i = start; i <= end; i += 1) {
    const d = (i - centerBin) / sigmaBins;
    const weight = Math.exp(-0.5 * d * d);
    const cap = maxDepth * getCornerEnvelope(i, len, cornerTaperBins);
    const next = heights[i] + amount * weight;
    heights[i] = next > cap ? cap : next;
  }

  const clampedIdx = Math.max(0, Math.min(len - 1, Math.round(centerBin)));
  return heights[clampedIdx];
}

/**
 * Gently smooths sharp spikes between neighboring bins (angle-of-repose settling)
 * and optionally compacts/melts a tiny fraction per second so accumulation stays natural.
 */
export function relaxSnowDrift(
  state: SnowDriftState,
  dtSec: number,
  options: {diffuseRate?: number; compactRate?: number} = {},
): void {
  const {heights, maxDepth, cornerTaperBins} = state;
  const len = heights.length;
  if (len < 3 || dtSec <= 0) return;

  const diffuse = Math.min(0.28, (options.diffuseRate ?? 2.2) * dtSec);
  const compact = Math.max(0, options.compactRate ?? 0.012);
  const decay = Math.max(0.85, 1 - compact * dtSec);

  // Relax from both directions softly without allocating per frame.
  let prev = heights[0];
  for (let i = 1; i < len - 1; i += 1) {
    const curr = heights[i];
    const next = heights[i + 1];
    const avg = (prev + next) * 0.5;
    let updated = curr + (avg - curr) * diffuse;
    updated *= decay;
    const cap = maxDepth * getCornerEnvelope(i, len, cornerTaperBins);
    heights[i] = updated > cap ? cap : updated < 0 ? 0 : updated;
    prev = curr;
  }

  heights[0] = Math.min(heights[0] * decay, maxDepth * getCornerEnvelope(0, len, cornerTaperBins));
  heights[len - 1] = Math.min(
    heights[len - 1] * decay,
    maxDepth * getCornerEnvelope(len - 1, len, cornerTaperBins),
  );
}

/**
 * Removes a portion of gathered snow when the button is clicked/tapped,
 * returning the approximate amount of snow shaken loose for micro-puff particles.
 */
export function shakeSnowLoose(state: SnowDriftState, fraction = 0.52): number {
  const {heights} = state;
  const keep = Math.max(0, Math.min(1, 1 - fraction));
  let totalRemoved = 0;
  for (let i = 0; i < heights.length; i += 1) {
    const removed = heights[i] * (1 - keep);
    heights[i] -= removed;
    totalRemoved += removed;
  }
  return totalRemoved;
}

/** Samples the interpolated snow height (px) at any local horizontal pixel position. */
export function sampleSnowHeight(state: SnowDriftState, localX: number): number {
  const {heights, binWidth} = state;
  const len = heights.length;
  if (len === 0) return 0;
  const f = Math.max(0, Math.min(len - 1, localX / binWidth));
  const i0 = Math.floor(f);
  const i1 = Math.min(len - 1, i0 + 1);
  const t = f - i0;
  return heights[i0] * (1 - t) + heights[i1] * t;
}

/**
 * Returns normalized snow load metrics (0..1+) so callers can animate subtle strain/cracks
 * before an overloaded snow bank breaks loose.
 */
export function getSnowLoadMetrics(state: SnowDriftState): {
  avgRatio: number;
  peakRatio: number;
  peakBin: number;
  totalVolume: number;
} {
  const {heights, maxDepth} = state;
  const len = heights.length;
  if (len === 0 || maxDepth <= 0) {
    return {avgRatio: 0, peakRatio: 0, peakBin: 0, totalVolume: 0};
  }
  let sum = 0;
  let peak = 0;
  let peakBin = 0;
  for (let i = 0; i < len; i += 1) {
    const h = heights[i];
    sum += h;
    if (h > peak) {
      peak = h;
      peakBin = i;
    }
  }
  return {
    avgRatio: sum / (len * maxDepth),
    peakRatio: peak / maxDepth,
    peakBin,
    totalVolume: sum * state.binWidth,
  };
}

/**
 * Sweeps horizontally across the drift from `fromLocalX` to `toLocalX` (in CSS px),
 * physically scooping snow out of the heightmap so the remaining trough is visible.
 * Returns the exact volume of snow scooped (px²) to grow a rolled snowball proportionally.
 */
export function scoopSnowAt(
  state: SnowDriftState,
  fromLocalX: number,
  toLocalX: number,
  surfaceWidthPx: number,
  options: {leaveFraction?: number; scoopHalfWidthPx?: number} = {},
): number {
  const {heights, binWidth} = state;
  const len = heights.length;
  if (len === 0 || surfaceWidthPx <= 0) return 0;

  const leave = Math.max(0, Math.min(0.6, options.leaveFraction ?? 0.14));
  const halfWidthPx = Math.max(binWidth, options.scoopHalfWidthPx ?? 8);
  const loX = Math.min(fromLocalX, toLocalX) - halfWidthPx;
  const hiX = Math.max(fromLocalX, toLocalX) + halfWidthPx;
  const scale = len / surfaceWidthPx;
  const start = Math.max(0, Math.floor(loX * scale));
  const end = Math.min(len - 1, Math.ceil(hiX * scale));

  let scoopedArea = 0;
  for (let i = start; i <= end; i += 1) {
    const h = heights[i];
    if (h <= 0.15) continue;
    const binX = ((i + 0.5) / len) * surfaceWidthPx;
    const insideSpan = binX >= Math.min(fromLocalX, toLocalX) && binX <= Math.max(fromLocalX, toLocalX);
    let removeFrac = 1 - leave;
    if (!insideSpan) {
      const dist = Math.min(Math.abs(binX - fromLocalX), Math.abs(binX - toLocalX));
      if (dist >= halfWidthPx) continue;
      removeFrac *= Math.cos((dist / halfWidthPx) * (Math.PI / 2));
    }
    const targetH = h * (1 - removeFrac);
    const removed = h - targetH;
    if (removed > 0) {
      heights[i] = targetH < 0.08 ? 0 : targetH;
      scoopedArea += removed * binWidth;
    }
  }
  return scoopedArea;
}

export interface SnowBreakEvent {
  /** Local X center (0..surfaceWidthPx) of the chunk that snapped off. */
  localX: number;
  /** Approximate local span width (px) that collapsed. */
  widthPx: number;
  /** Volume of snow (px²) released into falling chunks & powder puffs. */
  volume: number;
  /** Outward slide direction (-1 left, +1 right). */
  dir: -1 | 1;
}

/**
 * Checks whether too much snow has gathered on the ledge. When overloaded (average load
 * or peak overhang crosses critical thresholds), fractures and sheds a chunk of snow
 * from the heaviest section so it breaks naturally under gravity.
 */
export function checkAndBreakOverload(
  state: SnowDriftState,
  surfaceWidthPx: number,
  options: {
    avgBreakRatio?: number;
    peakBreakRatio?: number;
    shedFraction?: number;
    chunkWidthRatio?: number;
  } = {},
): SnowBreakEvent | null {
  const {heights, binWidth} = state;
  const len = heights.length;
  if (len < 6 || surfaceWidthPx <= 0) return null;

  const avgBreak = options.avgBreakRatio ?? 0.66;
  const peakBreak = options.peakBreakRatio ?? 0.94;
  const shedFraction = options.shedFraction ?? 0.62;
  const chunkWidthRatio = options.chunkWidthRatio ?? 0.34;

  const metrics = getSnowLoadMetrics(state);
  if (metrics.avgRatio < avgBreak && metrics.peakRatio < peakBreak) {
    return null;
  }

  const winBins = Math.max(4, Math.min(len - 2, Math.round(len * chunkWidthRatio)));
  let bestStart = 0;
  let bestSum = -1;
  let running = 0;
  for (let i = 0; i < len; i += 1) {
    running += heights[i];
    if (i >= winBins) running -= heights[i - winBins];
    if (i >= winBins - 1 && running > bestSum) {
      bestSum = running;
      bestStart = i - winBins + 1;
    }
  }

  const endBin = Math.min(len - 1, bestStart + winBins - 1);
  let volume = 0;
  for (let i = bestStart; i <= endBin; i += 1) {
    const t = (i - bestStart) / Math.max(1, endBin - bestStart);
    const arch = 0.55 + 0.45 * Math.sin(t * Math.PI);
    const removed = heights[i] * shedFraction * arch;
    heights[i] = Math.max(0, heights[i] - removed);
    volume += removed * binWidth;
  }

  const centerBin = (bestStart + endBin) * 0.5;
  const localX = ((centerBin + 0.5) / len) * surfaceWidthPx;
  const dir: -1 | 1 = centerBin < len * 0.5 ? -1 : 1;

  return {
    localX,
    widthPx: ((endBin - bestStart + 1) / len) * surfaceWidthPx,
    volume,
    dir,
  };
}
