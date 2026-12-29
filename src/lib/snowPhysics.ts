/**
 * Pure, decoupled physics engine for Maple's physical ledge-accumulated snow:
 * - Snow falls and gathers on real widget/card top edges (`SnowLedge`).
 * - When too much snow gathers on a ledge, it visibly cracks and breaks off into tumbling chunks.
 * - Snowballs ONLY form when the user presses down (`pointer.pressed === true`) directly on top
 *   of a snow drift and drags across it — casual hovering never forms a snowball or kicks one.
 * - Rolling scoops snow from the drift heightmap into a rotating snowball whose size is
 *   proportional to the snow gathered.
 * - Dragging past either edge, flicking upward, or releasing with momentum throws the snowball
 *   with gravity, spin, squash-and-stretch, bouncing on lower ledges/floor, snowball-to-snowball
 *   collisions, and shattering into chunks & powder on hard impact.
 */

import {
  checkAndBreakOverload,
  createSnowDriftState,
  depositSnowAt,
  getSnowLoadMetrics,
  relaxSnowDrift,
  sampleSnowHeight,
  scoopSnowAt,
  type SnowBreakEvent,
  type SnowDriftState,
} from '../../shared/snowAccumulation.ts';

export interface PointerSample {
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
  inside: boolean;
  /** True only while the primary mouse button or touch contact is held down on snow. */
  pressed?: boolean;
}

export type SnowballMode = 'rolling' | 'airborne' | 'resting';

export interface Snowball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  targetRadius: number;
  packedArea: number;
  mode: SnowballMode;
  ledgeId: string | null;
  angle: number;
  angularVelocity: number;
  squashX: number;
  squashY: number;
  squashAngle: number;
  age: number;
  idleTime: number;
  opacity: number;
  edgeHoverStrength: number;
  edgeHoverAngle: number;
  throwGraceSec: number;
}

export interface SnowChunk {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  spin: number;
  life: number;
  maxLife: number;
  opacity: number;
  seed: number;
}

export interface SnowPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  alpha: number;
  sparkle: boolean;
}

export interface SnowLedgeSpec {
  id: string;
  x: number;
  y: number;
  width: number;
  maxDepth: number;
  insetLeft: number;
  insetRight: number;
  initialDusting?: number;
}

export interface SnowLedge {
  id: string;
  x: number;
  y: number;
  width: number;
  maxDepth: number;
  insetLeft: number;
  insetRight: number;
  drift: SnowDriftState;
  strain: number;
  crackFlash: number;
  overloadCooldownSec: number;
  rollingBallId: number | null;
  lastRollX: number | null;
  passiveAccumRate: number;
}

export interface SnowPhysicsConfig {
  maxSnowballs: number;
  maxChunks: number;
  maxPuffs: number;
  minBallRadius: number;
  maxBallRadius: number;
  rollBandAbovePx: number;
  rollBandBelowPx: number;
  minRollDistanceToSpawn: number;
  snowAreaPackScale: number;
  edgeLaunchMarginPx: number;
  gravity: number;
  airDragPerSec: number;
  floorFrictionPerSec: number;
  restitutionWall: number;
  restitutionFloor: number;
  restitutionBall: number;
  breakImpactSpeed: number;
  overloadAvgRatio: number;
  overloadPeakRatio: number;
  edgePushMargin: number;
  idleMeltDelaySec: number;
  idleMeltDurationSec: number;
}

export const DEFAULT_SNOW_PHYSICS_CONFIG: SnowPhysicsConfig = {
  maxSnowballs: 14,
  maxChunks: 90,
  maxPuffs: 180,
  minBallRadius: 5,
  maxBallRadius: 30,
  rollBandAbovePx: 18,
  rollBandBelowPx: 12,
  minRollDistanceToSpawn: 4,
  snowAreaPackScale: 1.55,
  edgeLaunchMarginPx: 10,
  gravity: 920,
  airDragPerSec: 0.72,
  floorFrictionPerSec: 0.16,
  restitutionWall: 0.48,
  restitutionFloor: 0.34,
  restitutionBall: 0.68,
  breakImpactSpeed: 540,
  overloadAvgRatio: 0.74,
  overloadPeakRatio: 0.96,
  edgePushMargin: 10,
  idleMeltDelaySec: 18,
  idleMeltDurationSec: 5,
};

export interface SnowPhysicsState {
  nextId: number;
  ledges: Map<string, SnowLedge>;
  balls: Snowball[];
  chunks: SnowChunk[];
  puffs: SnowPuff[];
  activeRollLedgeId: string | null;
  grabbedBallId: number | null;
  pendingRollAccumPx: number;
  pendingRollStartX: number;
  wasPressed: boolean;
  prevPointerX: number | null;
  prevPointerY: number | null;
}

export function createSnowPhysicsState(): SnowPhysicsState {
  return {
    nextId: 1,
    ledges: new Map(),
    balls: [],
    chunks: [],
    puffs: [],
    activeRollLedgeId: null,
    grabbedBallId: null,
    pendingRollAccumPx: 0,
    pendingRollStartX: 0,
    wasPressed: false,
    prevPointerX: null,
    prevPointerY: null,
  };
}

export type SnowHitTarget =
  | {kind: 'ball'; ballId: number; ledgeId: string | null}
  | {kind: 'drift'; ledgeId: string; snowHeight: number};

/**
 * Checks whether a pointer coordinate (in the same coordinate space as `state.ledges`)
 * lands directly on top of a resting snowball or a widget's top snow drift.
 * Lower widget bodies and empty air always return `null`.
 */
export function hitTestSnowInteraction(
  state: SnowPhysicsState,
  x: number,
  y: number,
  config: SnowPhysicsConfig = DEFAULT_SNOW_PHYSICS_CONFIG,
): SnowHitTarget | null {
  for (let i = state.balls.length - 1; i >= 0; i -= 1) {
    const b = state.balls[i];
    if (b.throwGraceSec > 0) continue;
    if (Math.hypot(x - b.x, y - b.y) <= b.radius + config.edgePushMargin) {
      return {kind: 'ball', ballId: b.id, ledgeId: b.ledgeId};
    }
  }

  for (const ledge of state.ledges.values()) {
    const span = getUsableSpan(ledge);
    if (x < span.start + 2 || x > span.end - 2) continue;
    if (y >= ledge.y - ledge.maxDepth - config.rollBandAbovePx && y <= ledge.y + config.rollBandBelowPx) {
      const localX = Math.max(0, Math.min(span.width, x - span.start));
      const h = sampleSnowHeight(ledge.drift, localX);
      if (h > 0.55) {
        return {kind: 'drift', ledgeId: ledge.id, snowHeight: h};
      }
    }
  }

  return null;
}

export function packedAreaToRadius(
  packedArea: number,
  config: SnowPhysicsConfig = DEFAULT_SNOW_PHYSICS_CONFIG,
): number {
  if (packedArea <= 0) return config.minBallRadius;
  const r = Math.sqrt((packedArea * config.snowAreaPackScale) / Math.PI);
  return Math.max(config.minBallRadius, Math.min(config.maxBallRadius, r));
}

export function spawnPuffBurst(
  state: SnowPhysicsState,
  x: number,
  y: number,
  dirX: number,
  dirY: number,
  count: number,
  speedScale = 1,
  rng: () => number = Math.random,
  maxPuffs = DEFAULT_SNOW_PHYSICS_CONFIG.maxPuffs,
): void {
  if (state.puffs.length >= maxPuffs) {
    state.puffs.splice(0, Math.min(count, state.puffs.length - maxPuffs + count));
  }
  const baseAngle = Math.atan2(dirY, dirX);
  for (let i = 0; i < count; i += 1) {
    const spread = (rng() - 0.5) * 2.0;
    const angle = baseAngle + spread;
    const speed = (28 + rng() * 105) * speedScale;
    const maxLife = 0.28 + rng() * 0.44;
    state.puffs.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - rng() * 24,
      radius: 1.4 + rng() * 3.1,
      life: 0,
      maxLife,
      alpha: 0.58 + rng() * 0.38,
      sparkle: rng() < 0.26,
    });
  }
}

export function spawnSnowChunks(
  state: SnowPhysicsState,
  x: number,
  y: number,
  baseVx: number,
  baseVy: number,
  count: number,
  sizeMin: number,
  sizeMax: number,
  rng: () => number = Math.random,
  maxChunks = DEFAULT_SNOW_PHYSICS_CONFIG.maxChunks,
): void {
  if (state.chunks.length >= maxChunks) {
    state.chunks.splice(0, Math.min(count, state.chunks.length - maxChunks + count));
  }
  for (let i = 0; i < count; i += 1) {
    const radius = sizeMin + rng() * (sizeMax - sizeMin);
    state.chunks.push({
      x: x + (rng() - 0.5) * 18,
      y: y + (rng() - 0.5) * 6,
      vx: baseVx + (rng() - 0.5) * 150,
      vy: baseVy - rng() * 90,
      radius,
      angle: rng() * Math.PI * 2,
      spin: (rng() - 0.5) * 12,
      life: 0,
      maxLife: 1.15 + rng() * 0.85,
      opacity: 0.96,
      seed: rng(),
    });
  }
}

export function shatterSnowball(
  state: SnowPhysicsState,
  ball: Snowball,
  impactDirX: number,
  impactDirY: number,
  config: SnowPhysicsConfig = DEFAULT_SNOW_PHYSICS_CONFIG,
  rng: () => number = Math.random,
): void {
  const chunkCount = Math.max(4, Math.min(12, Math.round(ball.radius * 0.42)));
  spawnSnowChunks(
    state,
    ball.x,
    ball.y,
    ball.vx * 0.32 + impactDirX * 85,
    ball.vy * 0.2 + impactDirY * 95 - 70,
    chunkCount,
    Math.max(2.6, ball.radius * 0.16),
    Math.max(5.2, ball.radius * 0.34),
    rng,
    config.maxChunks,
  );
  spawnPuffBurst(
    state,
    ball.x,
    ball.y,
    impactDirX,
    impactDirY,
    Math.max(8, Math.round(ball.radius * 0.65)),
    1.15,
    rng,
    config.maxPuffs,
  );
}

export function syncSnowLedges(
  state: SnowPhysicsState,
  specs: SnowLedgeSpec[],
): void {
  const seen = new Set<string>();
  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    seen.add(spec.id);
    const existing = state.ledges.get(spec.id);
    if (existing) {
      const widthChanged = Math.abs(existing.width - spec.width) > 12;
      existing.x = spec.x;
      existing.y = spec.y;
      existing.insetLeft = spec.insetLeft;
      existing.insetRight = spec.insetRight;
      existing.maxDepth = spec.maxDepth;
      if (widthChanged) {
        const oldMetrics = getSnowLoadMetrics(existing.drift);
        const avgDepth = oldMetrics.avgRatio * existing.drift.maxDepth;
        existing.width = spec.width;
        existing.drift = createSnowDriftState(
          Math.max(48, spec.width - spec.insetLeft - spec.insetRight),
          {
            binWidth: 4,
            maxDepth: spec.maxDepth,
            cornerInsetPx: 14,
            initialDusting: Math.min(spec.maxDepth * 0.6, avgDepth),
          },
        );
      } else {
        existing.width = spec.width;
        existing.drift.maxDepth = spec.maxDepth;
      }
    } else {
      const usableWidth = Math.max(48, spec.width - spec.insetLeft - spec.insetRight);
      const drift = createSnowDriftState(usableWidth, {
        binWidth: 4,
        maxDepth: spec.maxDepth,
        cornerInsetPx: 14,
        initialDusting: spec.initialDusting ?? Math.min(spec.maxDepth * 0.42, 4.6),
      });
      state.ledges.set(spec.id, {
        id: spec.id,
        x: spec.x,
        y: spec.y,
        width: spec.width,
        maxDepth: spec.maxDepth,
        insetLeft: spec.insetLeft,
        insetRight: spec.insetRight,
        drift,
        strain: 0,
        crackFlash: 0,
        overloadCooldownSec: 1.5,
        rollingBallId: null,
        lastRollX: null,
        passiveAccumRate: 0.12,
      });
    }
  }

  for (const [id] of state.ledges.entries()) {
    if (!seen.has(id)) {
      for (let i = 0; i < state.balls.length; i += 1) {
        const b = state.balls[i];
        if (b.ledgeId === id) {
          b.ledgeId = null;
          if (b.mode === 'rolling' || b.mode === 'resting') {
            b.mode = 'airborne';
          }
        }
      }
      if (state.activeRollLedgeId === id) {
        state.activeRollLedgeId = null;
        state.pendingRollAccumPx = 0;
      }
      state.ledges.delete(id);
    }
  }
}

export function findSnowballById(state: SnowPhysicsState, id: number | null): Snowball | null {
  if (id === null) return null;
  for (let i = 0; i < state.balls.length; i += 1) {
    if (state.balls[i].id === id) return state.balls[i];
  }
  return null;
}

function getUsableSpan(ledge: SnowLedge): {start: number; end: number; width: number} {
  const start = ledge.x + ledge.insetLeft;
  const end = ledge.x + ledge.width - ledge.insetRight;
  return {start, end, width: Math.max(24, end - start)};
}

function spawnLedgeBall(
  state: SnowPhysicsState,
  ledge: SnowLedge,
  x: number,
  initialPackedArea: number,
  config: SnowPhysicsConfig,
): Snowball {
  if (state.balls.length >= config.maxSnowballs) {
    let evictIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < state.balls.length; i += 1) {
      const b = state.balls[i];
      if (b.mode === 'rolling') continue;
      const score = b.idleTime * 2 - Math.hypot(b.vx, b.vy) * 0.05;
      if (score > bestScore) {
        bestScore = score;
        evictIdx = i;
      }
    }
    state.balls.splice(evictIdx, 1);
  }
  const radius = packedAreaToRadius(initialPackedArea, config);
  const ball: Snowball = {
    id: state.nextId,
    x,
    y: ledge.y - radius * 0.68,
    vx: 0,
    vy: 0,
    radius,
    targetRadius: radius,
    packedArea: initialPackedArea,
    mode: 'rolling',
    ledgeId: ledge.id,
    angle: 0,
    angularVelocity: 0,
    squashX: 1,
    squashY: 1,
    squashAngle: 0,
    age: 0,
    idleTime: 0,
    opacity: 0.94,
    edgeHoverStrength: 0,
    edgeHoverAngle: 0,
    throwGraceSec: 0,
  };
  state.nextId += 1;
  state.balls.push(ball);
  return ball;
}

function releaseBallFromLedge(
  ledge: SnowLedge | null,
  ball: Snowball,
  vx: number,
  vy: number,
  isThrow: boolean,
): void {
  ball.mode = 'airborne';
  ball.ledgeId = null;
  ball.throwGraceSec = isThrow ? 0.35 : 0.12;
  ball.vx = Math.max(-960, Math.min(960, vx));
  ball.vy = Math.max(-680, Math.min(520, vy));
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > 80) {
    ball.squashX = Math.min(1.22, 1 + speed / 2400);
    ball.squashY = Math.max(0.82, 1 - speed / 2800);
    ball.squashAngle = Math.atan2(ball.vy, ball.vx);
  }
  if (ledge && ledge.rollingBallId === ball.id) {
    ledge.rollingBallId = null;
    ledge.lastRollX = null;
  }
}

export interface FlakeLike {
  x: number;
  y: number;
  radius: number;
  layer: number;
}

export interface StepResult {
  absorbedFlakeIndices: number[];
  formedNewBall: boolean;
  thrownBallIds: number[];
  brokenLedgeEvents: Array<{ledgeId: string; event: SnowBreakEvent}>;
  shatteredBallCount: number;
}

export function stepSnowPhysics(
  state: SnowPhysicsState,
  pointer: PointerSample,
  width: number,
  height: number,
  dtRaw: number,
  flakes: FlakeLike[],
  config: SnowPhysicsConfig = DEFAULT_SNOW_PHYSICS_CONFIG,
  rng: () => number = Math.random,
  options: {interactiveSnowballs?: boolean} = {},
): StepResult {
  const interactive = options.interactiveSnowballs !== false;
  const dt = Math.min(0.05, Math.max(0.001, dtRaw));
  const absorbedFlakeIndices: number[] = [];
  const thrownBallIds: number[] = [];
  const brokenLedgeEvents: Array<{ledgeId: string; event: SnowBreakEvent}> = [];
  let formedNewBall = false;
  let shatteredBallCount = 0;

  for (const ledge of state.ledges.values()) {
    const span = getUsableSpan(ledge);
    relaxSnowDrift(ledge.drift, dt, {diffuseRate: 1.9, compactRate: 0.004});
    ledge.overloadCooldownSec = Math.max(0, ledge.overloadCooldownSec - dt);
    ledge.crackFlash = Math.max(0, ledge.crackFlash - dt * 2.8);

    if (ledge.passiveAccumRate > 0) {
      const dropX = rng() * span.width;
      if (rng() < Math.min(0.95, ledge.passiveAccumRate * dt * 8)) {
        depositSnowAt(ledge.drift, dropX, 0.3 + rng() * 0.34, 12);
      }
    }

    const metrics = getSnowLoadMetrics(ledge.drift);
    ledge.strain = Math.max(
      0,
      Math.min(
        1.15,
        Math.max(
          metrics.avgRatio / Math.max(0.1, config.overloadAvgRatio),
          metrics.peakRatio / Math.max(0.1, config.overloadPeakRatio),
        ),
      ),
    );

    if (ledge.overloadCooldownSec <= 0) {
      const breakEvt = checkAndBreakOverload(ledge.drift, span.width, {
        avgBreakRatio: config.overloadAvgRatio,
        peakBreakRatio: config.overloadPeakRatio,
        shedFraction: 0.62,
        chunkWidthRatio: 0.34,
      });
      if (breakEvt) {
        ledge.overloadCooldownSec = 3.2 + rng() * 2.4;
        ledge.crackFlash = 1;
        brokenLedgeEvents.push({ledgeId: ledge.id, event: breakEvt});

        const worldX = span.start + breakEvt.localX;
        const worldY = ledge.y;
        const chunkCount = Math.max(5, Math.min(11, Math.round(breakEvt.volume / 58)));
        spawnSnowChunks(
          state,
          worldX,
          worldY,
          breakEvt.dir * (38 + rng() * 48),
          -20 + rng() * 25,
          chunkCount,
          2.8,
          6.0,
          rng,
          config.maxChunks,
        );
        spawnPuffBurst(
          state,
          worldX,
          worldY,
          breakEvt.dir,
          0.35,
          Math.max(8, Math.min(14, Math.round(breakEvt.volume / 45))),
          0.9,
          rng,
          config.maxPuffs,
        );
      }
    }
  }

  if (flakes.length > 0 && state.ledges.size > 0) {
    for (let fIdx = 0; fIdx < flakes.length; fIdx += 1) {
      const f = flakes[fIdx];
      if (f.layer === 3) continue;
      for (const ledge of state.ledges.values()) {
        const span = getUsableSpan(ledge);
        if (f.x < span.start || f.x > span.end) continue;
        const localX = f.x - span.start;
        const surfaceY = ledge.y - sampleSnowHeight(ledge.drift, localX);
        if (f.y + f.radius * 0.45 >= surfaceY && f.y - f.radius <= ledge.y + 8) {
          const amount = f.layer === 2 ? 0.9 : 0.42 + f.radius * 0.14;
          depositSnowAt(ledge.drift, localX, amount, f.layer === 2 ? 14 : 10);
          if (state.puffs.length < config.maxPuffs && rng() < 0.3) {
            spawnPuffBurst(state, f.x, surfaceY, 0, -1, 1, 0.25, rng, config.maxPuffs);
          }
          absorbedFlakeIndices.push(fIdx);
          break;
        }
      }
    }
  }

  const isPressed = interactive && pointer.pressed === true && pointer.inside;
  const justReleased = state.wasPressed && !isPressed;
  const prevX = state.prevPointerX ?? pointer.x;
  const prevY = state.prevPointerY ?? pointer.y;
  const moveDx = pointer.x - prevX;
  const moveDy = pointer.y - prevY;

  const activeLedge =
    state.activeRollLedgeId !== null ? state.ledges.get(state.activeRollLedgeId) ?? null : null;

  if (state.grabbedBallId !== null) {
    const grabbed = findSnowballById(state, state.grabbedBallId);
    if (!grabbed || !interactive) {
      state.grabbedBallId = null;
    } else if (!isPressed) {
      const speed = Math.hypot(pointer.vx, pointer.vy);
      const ledge = grabbed.ledgeId !== null ? state.ledges.get(grabbed.ledgeId) ?? null : null;
      if (speed > 130) {
        releaseBallFromLedge(
          ledge,
          grabbed,
          pointer.vx * 0.72,
          Math.min(-95, pointer.vy * 0.52 - 70),
          true,
        );
        thrownBallIds.push(grabbed.id);
      } else if (ledge) {
        grabbed.mode = 'resting';
        grabbed.vx = pointer.vx * 0.2;
      } else {
        grabbed.mode = 'airborne';
      }
      state.grabbedBallId = null;
    } else {
      grabbed.mode = 'rolling';
      grabbed.idleTime = 0;
      grabbed.x = Math.max(grabbed.radius + 3, Math.min(width - grabbed.radius - 3, pointer.x));
      const ledge = grabbed.ledgeId !== null ? state.ledges.get(grabbed.ledgeId) ?? null : null;
      if (ledge) {
        const span = getUsableSpan(ledge);
        grabbed.y = ledge.y - grabbed.radius * 0.68;
        grabbed.angle += moveDx / Math.max(5, grabbed.radius);
        grabbed.vx = pointer.vx * 0.4;
        if (pointer.x <= span.start + config.edgeLaunchMarginPx || pointer.x >= span.end - config.edgeLaunchMarginPx || (pointer.vy < -230 && moveDy < -6)) {
          const exitDir = pointer.x <= span.start + config.edgeLaunchMarginPx ? -1 : pointer.x >= span.end - config.edgeLaunchMarginPx ? 1 : moveDx >= 0 ? 1 : -1;
          const horiz = Math.abs(pointer.vx) > 90 ? pointer.vx * 0.76 : exitDir * 195;
          releaseBallFromLedge(ledge, grabbed, horiz, Math.min(-110, pointer.vy * 0.52 - 80), true);
          thrownBallIds.push(grabbed.id);
          spawnPuffBurst(state, grabbed.x, ledge.y - 2, exitDir, -0.45, 6, 0.8, rng, config.maxPuffs);
          state.grabbedBallId = null;
        }
      } else {
        grabbed.y = Math.max(grabbed.radius + 3, Math.min(height - grabbed.radius - 3, pointer.y));
        grabbed.angle += moveDx / Math.max(5, grabbed.radius);
        grabbed.vx = pointer.vx * 0.55;
        grabbed.vy = pointer.vy * 0.55;
      }
    }
  } else if (activeLedge && activeLedge.rollingBallId !== null) {
    const ball = findSnowballById(state, activeLedge.rollingBallId);
    const span = getUsableSpan(activeLedge);
    const inVertBand =
      pointer.inside &&
      pointer.y >= activeLedge.y - Math.max(activeLedge.maxDepth + config.rollBandAbovePx + 14, ball ? ball.radius * 2 + 18 : 36) &&
      pointer.y <= activeLedge.y + config.rollBandBelowPx + 20;
    const pastLeftEdge = pointer.x <= span.start + config.edgeLaunchMarginPx;
    const pastRightEdge = pointer.x >= span.end - config.edgeLaunchMarginPx;
    const flickedUp = pointer.vy < -230 && moveDy < -7;

    if (!ball) {
      activeLedge.rollingBallId = null;
      state.activeRollLedgeId = null;
    } else if (!isPressed || (!inVertBand && !pastLeftEdge && !pastRightEdge)) {
      const speed = Math.hypot(pointer.vx, pointer.vy);
      if (speed > 140) {
        releaseBallFromLedge(
          activeLedge,
          ball,
          pointer.vx * 0.68,
          Math.min(-105, pointer.vy * 0.48 - 85),
          true,
        );
        thrownBallIds.push(ball.id);
        spawnPuffBurst(state, ball.x, activeLedge.y - 2, Math.sign(pointer.vx || 1), -0.45, 5, 0.72, rng, config.maxPuffs);
      } else {
        ball.mode = 'resting';
        ball.vx = pointer.vx * 0.15;
        activeLedge.rollingBallId = null;
        activeLedge.lastRollX = null;
      }
      state.activeRollLedgeId = null;
    } else if (pastLeftEdge || pastRightEdge || flickedUp) {
      const exitDir = pastLeftEdge ? -1 : pastRightEdge ? 1 : moveDx >= 0 ? 1 : -1;
      const horizBase =
        Math.abs(pointer.vx) > 90
          ? pointer.vx * 0.74
          : exitDir * (155 + Math.min(200, Math.abs(moveDx) * 14));
      const launchVy = flickedUp
        ? Math.max(-520, pointer.vy * 0.65 - 120)
        : Math.abs(horizBase) > 220
          ? -140 - Math.min(180, Math.abs(horizBase) * 0.25)
          : -72;
      releaseBallFromLedge(activeLedge, ball, horizBase, launchVy, true);
      thrownBallIds.push(ball.id);
      spawnPuffBurst(state, ball.x, activeLedge.y - 2, exitDir, -0.45, 7, 0.85, rng, config.maxPuffs);
      state.activeRollLedgeId = null;
    } else {
      const prevLocalX = Math.max(
        0,
        Math.min(span.width, (activeLedge.lastRollX ?? prevX) - span.start),
      );
      const currLocalX = Math.max(0, Math.min(span.width, pointer.x - span.start));
      const deltaX = currLocalX - prevLocalX;

      if (Math.abs(deltaX) > 0.35) {
        const scooped = scoopSnowAt(activeLedge.drift, prevLocalX, currLocalX, span.width, {
          leaveFraction: 0.12,
          scoopHalfWidthPx: Math.max(7, ball.radius * 0.62),
        });
        if (scooped > 0) {
          ball.packedArea += scooped;
          ball.targetRadius = packedAreaToRadius(ball.packedArea, config);
          if (rng() < 0.52) {
            spawnPuffBurst(
              state,
              ball.x - Math.sign(deltaX) * ball.radius * 0.5,
              activeLedge.y - 1,
              -Math.sign(deltaX),
              -0.55,
              2,
              0.42,
              rng,
              config.maxPuffs,
            );
          }
        }
        ball.angle += deltaX / Math.max(5, ball.radius);
        ball.vx = pointer.vx * 0.35;
        ball.vy = 0;
        ball.idleTime = 0;
        ball.x = span.start + currLocalX;
        ball.radius += (ball.targetRadius - ball.radius) * Math.min(1, dt * 16);
        ball.y = activeLedge.y - ball.radius * 0.68;
        activeLedge.lastRollX = pointer.x;

        if (ball.packedArea > (Math.PI * config.maxBallRadius * config.maxBallRadius) / config.snowAreaPackScale * 1.45) {
          shatterSnowball(state, ball, Math.sign(deltaX), -0.5, config, rng);
          shatteredBallCount += 1;
          activeLedge.rollingBallId = null;
          activeLedge.lastRollX = null;
          state.activeRollLedgeId = null;
          const idx = state.balls.indexOf(ball);
          if (idx >= 0) state.balls.splice(idx, 1);
        }
      }
    }
  } else {
    state.activeRollLedgeId = null;
    if (isPressed && pointer.active) {
      const hit = hitTestSnowInteraction(state, pointer.x, pointer.y, config);
      if (hit && hit.kind === 'ball') {
        if (!state.wasPressed) {
          state.grabbedBallId = hit.ballId;
        }
      } else if (hit && hit.kind === 'drift') {
        const hitLedge = state.ledges.get(hit.ledgeId);
        if (hitLedge) {
          const span = getUsableSpan(hitLedge);
          const localX = Math.max(0, Math.min(span.width, pointer.x - span.start));
          if (Math.abs(moveDx) > 0.4) {
            if (state.pendingRollAccumPx === 0) {
              state.pendingRollStartX = prevX;
            }
            state.pendingRollAccumPx += Math.abs(moveDx);

            if (state.pendingRollAccumPx >= config.minRollDistanceToSpawn) {
              const fromLocal = Math.max(0, Math.min(span.width, state.pendingRollStartX - span.start));
              const scooped = scoopSnowAt(hitLedge.drift, fromLocal, localX, span.width, {
                leaveFraction: 0.14,
                scoopHalfWidthPx: 9,
              });
              if (scooped > 10) {
                const spawned = spawnLedgeBall(
                  state,
                  hitLedge,
                  pointer.x,
                  Math.max(52, scooped),
                  config,
                );
                hitLedge.rollingBallId = spawned.id;
                hitLedge.lastRollX = pointer.x;
                state.activeRollLedgeId = hitLedge.id;
                formedNewBall = true;
                spawnPuffBurst(state, pointer.x, hitLedge.y - 2, -Math.sign(moveDx), -0.6, 5, 0.55, rng, config.maxPuffs);
              }
              state.pendingRollAccumPx = 0;
            }
          }
        }
      } else {
        state.pendingRollAccumPx = 0;
      }
    } else {
      state.pendingRollAccumPx = 0;
    }
  }

  for (let i = 0; i < state.balls.length; i += 1) {
    const b = state.balls[i];
    if (!interactive || b.mode === 'rolling' || b.throwGraceSec > 0 || !pointer.inside) {
      b.edgeHoverStrength = Math.max(0, b.edgeHoverStrength - dt * 6);
      continue;
    }
    const dx = b.x - pointer.x;
    const dy = b.y - pointer.y;
    const dist = Math.hypot(dx, dy);
    const hoverOuter = b.radius + config.edgePushMargin + 8;
    if (dist < hoverOuter && dist > 0.001) {
      b.edgeHoverAngle = Math.atan2(-dy / dist, -dx / dist);
      b.edgeHoverStrength = Math.min(1, 1 - Math.max(0, dist - b.radius) / (config.edgePushMargin + 8));
    } else {
      b.edgeHoverStrength = Math.max(0, b.edgeHoverStrength - dt * 5);
    }
  }

  state.wasPressed = isPressed;
  if (justReleased) {
    state.pendingRollAccumPx = 0;
  }
  state.prevPointerX = pointer.inside ? pointer.x : null;
  state.prevPointerY = pointer.inside ? pointer.y : null;

  const airDrag = Math.pow(config.airDragPerSec, dt);
  const floorFriction = Math.pow(config.floorFrictionPerSec, dt);

  for (let i = state.balls.length - 1; i >= 0; i -= 1) {
    const b = state.balls[i];
    b.age += dt;
    b.throwGraceSec = Math.max(0, b.throwGraceSec - dt);
    b.radius += (b.targetRadius - b.radius) * Math.min(1, dt * 12);
    b.opacity = Math.min(1, b.opacity + dt * 5);
    b.squashX += (1 - b.squashX) * Math.min(1, dt * 12);
    b.squashY += (1 - b.squashY) * Math.min(1, dt * 12);

    if (b.mode === 'rolling') {
      continue;
    }

    const prevBottom = b.y + b.radius * 0.78;
    if (b.mode === 'airborne') {
      b.vy += config.gravity * dt;
      b.vx *= airDrag;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.angularVelocity * dt + (b.vx * dt) / Math.max(8, b.radius) * 0.55;
      b.angularVelocity *= Math.pow(0.4, dt);

      if (Math.hypot(b.vx, b.vy) > 120 && rng() < 0.4) {
        spawnPuffBurst(state, b.x, b.y, -b.vx, -b.vy, 1, 0.25, rng, config.maxPuffs);
      }

      if (b.vy > 0 && b.throwGraceSec <= 0) {
        for (const ledge of state.ledges.values()) {
          const span = getUsableSpan(ledge);
          if (b.x < span.start || b.x > span.end) continue;
          const nextBottom = b.y + b.radius * 0.78;
          if (prevBottom <= ledge.y + 6 && nextBottom >= ledge.y) {
            const impactSpeed = Math.abs(b.vy);
            if (impactSpeed >= config.breakImpactSpeed) {
              depositSnowAt(ledge.drift, b.x - span.start, Math.min(4.2, b.radius * 0.22), Math.max(12, b.radius * 1.1));
              shatterSnowball(state, b, 0, -1, config, rng);
              shatteredBallCount += 1;
              state.balls.splice(i, 1);
              break;
            }
            b.y = ledge.y - b.radius * 0.68;
            if (impactSpeed > 130) {
              b.vy = -impactSpeed * config.restitutionFloor;
              b.vx *= 0.72;
              b.squashX = 1.2;
              b.squashY = 0.8;
              b.squashAngle = 0;
              spawnPuffBurst(state, b.x, ledge.y, 0, -1, 5, 0.6, rng, config.maxPuffs);
            } else {
              b.vy = 0;
              b.mode = 'resting';
              b.ledgeId = ledge.id;
            }
            break;
          }
        }
        if (!state.balls[i] || state.balls[i].id !== b.id) continue;
      }
    } else if (b.mode === 'resting') {
      if (b.ledgeId !== null) {
        const ledge = state.ledges.get(b.ledgeId);
        if (!ledge) {
          b.ledgeId = null;
          b.mode = 'airborne';
        } else {
          const span = getUsableSpan(ledge);
          b.y = ledge.y - b.radius * 0.68;
          b.vx *= floorFriction;
          b.x += b.vx * dt;
          if (Math.abs(b.vx) > 6) {
            b.angle += (b.vx * dt) / Math.max(5, b.radius);
          } else {
            b.vx = 0;
            b.idleTime += dt;
          }
          if (b.x < span.start || b.x > span.end) {
            releaseBallFromLedge(ledge, b, b.vx, 20, false);
          }
        }
      } else {
        b.y = height - b.radius - 3;
        b.vx *= floorFriction;
        b.x += b.vx * dt;
        if (Math.abs(b.vx) > 6) {
          b.angle += (b.vx * dt) / Math.max(5, b.radius);
        } else {
          b.vx = 0;
          b.idleTime += dt;
        }
      }
    }

    const pad = b.radius + 3;
    let shattered = false;

    if (b.x < pad) {
      b.x = pad;
      const impact = Math.abs(b.vx);
      if (impact >= config.breakImpactSpeed) {
        shatterSnowball(state, b, 1, 0, config, rng);
        shattered = true;
      } else {
        if (impact > 45) spawnPuffBurst(state, 2, b.y, 1, 0, 4, 0.6, rng, config.maxPuffs);
        b.vx = impact * config.restitutionWall;
        b.squashX = 0.82;
        b.squashY = 1.18;
        b.squashAngle = 0;
      }
    } else if (b.x > width - pad) {
      b.x = width - pad;
      const impact = Math.abs(b.vx);
      if (impact >= config.breakImpactSpeed) {
        shatterSnowball(state, b, -1, 0, config, rng);
        shattered = true;
      } else {
        if (impact > 45) spawnPuffBurst(state, width - 2, b.y, -1, 0, 4, 0.6, rng, config.maxPuffs);
        b.vx = -impact * config.restitutionWall;
        b.squashX = 0.82;
        b.squashY = 1.18;
        b.squashAngle = 0;
      }
    }

    if (!shattered && b.y < pad) {
      b.y = pad;
      const impact = Math.abs(b.vy);
      if (impact > 60) spawnPuffBurst(state, b.x, 2, 0, 1, 4, 0.55, rng, config.maxPuffs);
      b.vy = impact * config.restitutionWall;
    } else if (!shattered && b.y > height - pad) {
      b.y = height - pad;
      const impact = Math.abs(b.vy);
      if (impact >= config.breakImpactSpeed) {
        shatterSnowball(state, b, 0, -1, config, rng);
        shattered = true;
      } else if (impact > 110) {
        b.vy = -impact * config.restitutionFloor;
        b.vx *= 0.8;
        b.squashX = 1.22;
        b.squashY = 0.78;
        b.squashAngle = 0;
        spawnPuffBurst(state, b.x, height - 2, 0, -1, 5, 0.65, rng, config.maxPuffs);
      } else {
        b.vy = 0;
        b.mode = 'resting';
        b.ledgeId = null;
      }
    }

    if (shattered) {
      shatteredBallCount += 1;
      state.balls.splice(i, 1);
      continue;
    }

    if (b.idleTime > config.idleMeltDelaySec) {
      const melt = (b.idleTime - config.idleMeltDelaySec) / config.idleMeltDurationSec;
      if (melt >= 1) {
        spawnPuffBurst(state, b.x, b.y, 0, -1, 5, 0.35, rng, config.maxPuffs);
        state.balls.splice(i, 1);
      } else {
        b.opacity = Math.min(b.opacity, 1 - melt);
        b.targetRadius = Math.max(4, b.targetRadius - dt * 1.2);
      }
    }
  }

  for (let i = state.balls.length - 1; i >= 0; i -= 1) {
    for (let j = i - 1; j >= 0; j -= 1) {
      const a = state.balls[i];
      const b = state.balls[j];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius;
      if (dist > 0.001 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        const ma = Math.max(1, a.radius * a.radius);
        const mb = Math.max(1, b.radius * b.radius);
        const total = ma + mb;

        if (a.mode !== 'rolling') {
          a.x -= nx * overlap * (mb / total);
          a.y -= ny * overlap * (mb / total);
        }
        if (b.mode !== 'rolling') {
          b.x += nx * overlap * (ma / total);
          b.y += ny * overlap * (ma / total);
        }

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVel = rvx * nx + rvy * ny;
        if (relVel < 0) {
          const jImp = (-(1 + config.restitutionBall) * relVel) / (1 / ma + 1 / mb);
          if (a.mode !== 'rolling') {
            a.vx -= (jImp * nx) / ma;
            a.vy -= (jImp * ny) / ma;
            a.idleTime = 0;
          }
          if (b.mode !== 'rolling') {
            b.vx += (jImp * nx) / mb;
            b.vy += (jImp * ny) / mb;
            b.idleTime = 0;
          }
          if (Math.abs(relVel) > 65) {
            spawnPuffBurst(state, a.x + nx * a.radius, a.y + ny * a.radius, -ny, nx, 5, 0.7, rng, config.maxPuffs);
          }
        }
      }
    }
  }

  for (let i = state.chunks.length - 1; i >= 0; i -= 1) {
    const c = state.chunks[i];
    c.life += dt;
    if (c.life >= c.maxLife) {
      state.chunks.splice(i, 1);
      continue;
    }
    const prevY = c.y;
    c.vy += config.gravity * 0.92 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.angle += c.spin * dt;
    c.opacity = Math.max(0, 1 - Math.pow(c.life / c.maxLife, 2.2));

    if (c.vy > 60) {
      for (const ledge of state.ledges.values()) {
        const span = getUsableSpan(ledge);
        if (c.x < span.start || c.x > span.end) continue;
        if (prevY < ledge.y - 2 && c.y >= ledge.y) {
          depositSnowAt(ledge.drift, c.x - span.start, Math.min(1.8, c.radius * 0.25), 9);
          spawnPuffBurst(state, c.x, ledge.y, 0, -1, 2, 0.35, rng, config.maxPuffs);
          state.chunks.splice(i, 1);
          break;
        }
      }
      if (!state.chunks[i] || state.chunks[i] !== c) continue;
    }

    if (c.y >= height - c.radius) {
      spawnPuffBurst(state, c.x, height - 2, 0, -1, 3, 0.42, rng, config.maxPuffs);
      state.chunks.splice(i, 1);
    }
  }

  for (let i = state.puffs.length - 1; i >= 0; i -= 1) {
    const p = state.puffs[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      state.puffs.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.pow(0.12, dt);
    p.vy = p.vy * Math.pow(0.18, dt) + 38 * dt;
  }

  return {
    absorbedFlakeIndices,
    formedNewBall,
    thrownBallIds,
    brokenLedgeEvents,
    shatteredBallCount,
  };
}
