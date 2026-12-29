import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSnowDriftState,
  depositSnowAt,
  getCornerEnvelope,
  relaxSnowDrift,
  sampleSnowHeight,
  shakeSnowLoose,
} from './snowAccumulation';

test('getCornerEnvelope tapers smoothly to zero at rounded edges and stays 1 in center', () => {
  assert.equal(getCornerEnvelope(0, 72, 4), 0);
  assert.equal(getCornerEnvelope(71, 72, 4), 0);
  assert.equal(getCornerEnvelope(36, 72, 4), 1);
  assert.ok(getCornerEnvelope(2, 72, 4) > 0 && getCornerEnvelope(2, 72, 4) < 1);
});

test('depositSnowAt accumulates softly in center and clamps to maxDepth', () => {
  const state = createSnowDriftState(288, {binWidth: 4, maxDepth: 8, cornerInsetPx: 12});
  const before = sampleSnowHeight(state, 144);
  assert.equal(before, 0);

  depositSnowAt(state, 144, 1.5, 10);
  const afterFirst = sampleSnowHeight(state, 144);
  assert.ok(afterFirst > 1.2 && afterFirst <= 1.6);

  // Pile repeatedly and verify maxDepth cap holds strictly.
  for (let i = 0; i < 40; i += 1) {
    depositSnowAt(state, 144, 1.2, 12);
  }
  const capped = sampleSnowHeight(state, 144);
  assert.ok(capped <= 8.0001);
  assert.equal(state.heights[0], 0);
  assert.equal(state.heights[state.heights.length - 1], 0);
});

test('relaxSnowDrift smooths sharp spikes into organic mounds without NaN', () => {
  const state = createSnowDriftState(200, {binWidth: 4, maxDepth: 8, cornerInsetPx: 8});
  state.heights[25] = 7.5;
  relaxSnowDrift(state, 0.25, {diffuseRate: 2.5, compactRate: 0});
  assert.ok(state.heights[25] < 7.5);
  assert.ok(state.heights[24] > 0);
  assert.ok(state.heights[26] > 0);
  assert.ok(Number.isFinite(sampleSnowHeight(state, 100)));
});

test('shakeSnowLoose reduces drift depth proportionally and returns released volume', () => {
  const state = createSnowDriftState(240, {
    binWidth: 4,
    maxDepth: 8,
    cornerInsetPx: 8,
    initialDusting: 4,
  });
  const beforePeak = sampleSnowHeight(state, 120);
  const released = shakeSnowLoose(state, 0.5);
  const afterPeak = sampleSnowHeight(state, 120);
  assert.ok(released > 0);
  assert.ok(Math.abs(afterPeak - beforePeak * 0.5) < 0.05);
});
