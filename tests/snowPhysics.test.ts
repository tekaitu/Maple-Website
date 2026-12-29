import assert from 'node:assert/strict';
import test from 'node:test';
import {depositSnowAt, getSnowLoadMetrics} from '../shared/snowAccumulation.ts';
import {
  createSnowPhysicsState,
  DEFAULT_SNOW_PHYSICS_CONFIG,
  hitTestSnowInteraction,
  stepSnowPhysics,
  syncSnowLedges,
  type FlakeLike,
} from '../src/lib/snowPhysics.ts';

function makeHeroLedgeState(initialDusting = 5) {
  const state = createSnowPhysicsState();
  syncSnowLedges(state, [
    {
      id: 'btn-1',
      x: 400,
      y: 300,
      width: 280,
      maxDepth: 11,
      insetLeft: 10,
      insetRight: 10,
      initialDusting,
    },
  ]);
  return state;
}

test('hovering steadily in empty air never spawns a snowball', () => {
  const state = makeHeroLedgeState(5);
  const flakes: FlakeLike[] = [{x: 205, y: 202, radius: 3, layer: 1}];

  for (let i = 0; i < 25; i += 1) {
    const res = stepSnowPhysics(
      state,
      {x: 200, y: 120, vx: 0, vy: 0, active: true, inside: true, pressed: false},
      1280,
      720,
      0.03,
      flakes,
      DEFAULT_SNOW_PHYSICS_CONFIG,
      () => 0.5,
    );
    assert.equal(res.formedNewBall, false);
  }
  assert.equal(state.balls.length, 0);
});

test('hovering across gathered snow without pressing never forms a snowball or scoops snow', () => {
  const state = makeHeroLedgeState(7);
  const before = getSnowLoadMetrics(state.ledges.get('btn-1')!.drift).totalVolume;

  for (let x = 425; x <= 620; x += 15) {
    const res = stepSnowPhysics(
      state,
      {x, y: 294, vx: 220, vy: 0, active: true, inside: true, pressed: false},
      1280,
      720,
      0.016,
      [],
      DEFAULT_SNOW_PHYSICS_CONFIG,
      () => 0.5,
    );
    assert.equal(res.formedNewBall, false);
  }

  const after = getSnowLoadMetrics(state.ledges.get('btn-1')!.drift).totalVolume;
  assert.equal(state.balls.length, 0);
  assert.ok(after >= before * 0.95);
});

test('hitTestSnowInteraction hits top drift and resting balls, rejects empty air and lower card body', () => {
  const state = makeHeroLedgeState(6);
  const onDrift = hitTestSnowInteraction(state, 520, 294);
  assert.ok(onDrift && onDrift.kind === 'drift' && onDrift.ledgeId === 'btn-1');

  const onLowerBody = hitTestSnowInteraction(state, 520, 360);
  assert.equal(onLowerBody, null);

  const inEmptyAir = hitTestSnowInteraction(state, 100, 100);
  assert.equal(inEmptyAir, null);

  state.balls.push({
    id: 7,
    x: 540,
    y: 286,
    vx: 0,
    vy: 0,
    radius: 16,
    targetRadius: 16,
    packedArea: 520,
    mode: 'resting',
    ledgeId: 'btn-1',
    angle: 0,
    angularVelocity: 0,
    squashX: 1,
    squashY: 1,
    squashAngle: 0,
    age: 1,
    idleTime: 0,
    opacity: 1,
    edgeHoverStrength: 0,
    edgeHoverAngle: 0,
    throwGraceSec: 0,
  });

  const onBall = hitTestSnowInteraction(state, 540, 286);
  assert.ok(onBall && onBall.kind === 'ball' && onBall.ballId === 7);
});

test('pressing and dragging across gathered snow forms a snowball scaled by rolled amount', () => {
  const shortState = makeHeroLedgeState(4);
  const longState = makeHeroLedgeState(8);

  for (let x = 440; x <= 485; x += 15) {
    stepSnowPhysics(
      shortState,
      {x, y: 294, vx: 180, vy: 0, active: true, inside: true, pressed: true},
      1280,
      720,
      0.016,
      [],
      DEFAULT_SNOW_PHYSICS_CONFIG,
      () => 0.5,
    );
  }

  const beforeMetrics = getSnowLoadMetrics(longState.ledges.get('btn-1')!.drift);
  for (let x = 425; x <= 620; x += 15) {
    stepSnowPhysics(
      longState,
      {x, y: 294, vx: 220, vy: 0, active: true, inside: true, pressed: true},
      1280,
      720,
      0.016,
      [],
      DEFAULT_SNOW_PHYSICS_CONFIG,
      () => 0.5,
    );
  }
  const afterMetrics = getSnowLoadMetrics(longState.ledges.get('btn-1')!.drift);

  assert.equal(shortState.balls.length, 1);
  assert.equal(longState.balls.length, 1);
  assert.ok(longState.balls[0].targetRadius > shortState.balls[0].targetRadius + 4);
  assert.ok(afterMetrics.totalVolume < beforeMetrics.totalVolume * 0.55);
  assert.ok(longState.balls[0].angle > 0);
});

test('dragging past the ledge edge throws the snowball with gravity and arc', () => {
  const state = makeHeroLedgeState(7);

  let thrown = false;
  for (let x = 430; x <= 695; x += 22) {
    const res = stepSnowPhysics(
      state,
      {x, y: 294, vx: 420, vy: -10, active: true, inside: true, pressed: true},
      1280,
      720,
      0.016,
      [],
      DEFAULT_SNOW_PHYSICS_CONFIG,
      () => 0.5,
    );
    if (res.thrownBallIds.length > 0) thrown = true;
  }

  assert.equal(thrown, true);
  const ball = state.balls[0];
  assert.ok(ball);
  assert.equal(ball.mode, 'airborne');
  assert.ok(ball.vx > 180);

  const vyBefore = ball.vy;
  stepSnowPhysics(
    state,
    {x: 100, y: 100, vx: 0, vy: 0, active: false, inside: false, pressed: false},
    1280,
    720,
    0.04,
    [],
    DEFAULT_SNOW_PHYSICS_CONFIG,
    () => 0.5,
  );
  assert.ok(ball.vy > vyBefore);
});

test('overloaded ledge fractures and drops physical snow chunks when too much gathers', () => {
  const state = makeHeroLedgeState(2);
  const ledge = state.ledges.get('btn-1')!;
  ledge.overloadCooldownSec = 0;

  for (let i = 0; i < 40; i += 1) {
    depositSnowAt(ledge.drift, 140, 1.5, 28);
  }

  const res = stepSnowPhysics(
    state,
    {x: 100, y: 100, vx: 0, vy: 0, active: false, inside: false, pressed: false},
    1280,
    720,
    0.02,
    [],
    DEFAULT_SNOW_PHYSICS_CONFIG,
    () => 0.5,
  );

  assert.equal(res.brokenLedgeEvents.length, 1);
  assert.ok(state.chunks.length >= 5);
  assert.ok(state.puffs.length >= 5);
});

test('high-speed snowball impact shatters into chunks and powder', () => {
  const state = createSnowPhysicsState();
  state.balls.push({
    id: 99,
    x: 500,
    y: 695,
    vx: 140,
    vy: 680,
    radius: 18,
    targetRadius: 18,
    packedArea: 600,
    mode: 'airborne',
    ledgeId: null,
    angle: 0,
    angularVelocity: 3,
    squashX: 1,
    squashY: 1,
    squashAngle: 0,
    age: 0.5,
    idleTime: 0,
    opacity: 1,
    edgeHoverStrength: 0,
    edgeHoverAngle: 0,
    throwGraceSec: 0,
  });

  const res = stepSnowPhysics(
    state,
    {x: 100, y: 100, vx: 0, vy: 0, active: false, inside: false, pressed: false},
    1280,
    720,
    0.03,
    [],
    DEFAULT_SNOW_PHYSICS_CONFIG,
    () => 0.5,
  );

  assert.equal(res.shatteredBallCount, 1);
  assert.equal(state.balls.length, 0);
  assert.ok(state.chunks.length >= 4);
  assert.ok(state.puffs.length >= 8);
});

test('hovering over a resting snowball never kicks it; pressing and flicking throws it', () => {
  const state = makeHeroLedgeState(5);
  state.balls.push({
    id: 7,
    x: 540,
    y: 286,
    vx: 0,
    vy: 0,
    radius: 16,
    targetRadius: 16,
    packedArea: 520,
    mode: 'resting',
    ledgeId: 'btn-1',
    angle: 0,
    angularVelocity: 0,
    squashX: 1,
    squashY: 1,
    squashAngle: 0,
    age: 1,
    idleTime: 0,
    opacity: 1,
    edgeHoverStrength: 0,
    edgeHoverAngle: 0,
    throwGraceSec: 0,
  });

  stepSnowPhysics(
    state,
    {x: 525, y: 286, vx: 420, vy: -20, active: true, inside: true, pressed: false},
    1280,
    720,
    0.016,
    [],
    DEFAULT_SNOW_PHYSICS_CONFIG,
    () => 0.5,
  );
  assert.equal(state.balls[0].mode, 'resting');

  stepSnowPhysics(
    state,
    {x: 540, y: 286, vx: 0, vy: 0, active: true, inside: true, pressed: true},
    1280,
    720,
    0.016,
    [],
    DEFAULT_SNOW_PHYSICS_CONFIG,
    () => 0.5,
  );
  stepSnowPhysics(
    state,
    {x: 590, y: 278, vx: 460, vy: -90, active: true, inside: true, pressed: false},
    1280,
    720,
    0.016,
    [],
    DEFAULT_SNOW_PHYSICS_CONFIG,
    () => 0.5,
  );

  assert.equal(state.balls[0].mode, 'airborne');
  assert.ok(state.balls[0].vx > 200);
});
