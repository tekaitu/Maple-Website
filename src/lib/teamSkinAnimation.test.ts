import assert from 'node:assert/strict';
import test from 'node:test';
import {TEAM_EMOTE_KEYS} from '../../shared/teamRoster.ts';
import {
  advanceTeamPoseState,
  computeArmHandTipInBodyPx,
  computeTeamPoseTargets,
  createInitialTeamPoseState,
  emoteBlendEnvelope,
  TEAM_BASE_HEAD_YAW,
  TEAM_CALM_AMBIENT_CANDIDATES,
  TEAM_EMOTE_DURATION_SEC,
} from './teamSkinAnimation.ts';

function assertFiniteTargets(t: ReturnType<typeof computeTeamPoseTargets>, label: string) {
  for (const [k, v] of Object.entries(t)) {
    assert.ok(Number.isFinite(v), `${label}.${k} must be finite, got ${v}`);
  }
}

test('idle animation stays calm, grounded, and finite across all 4 personalities', () => {
  for (let id = 0; id < 4; id += 1) {
    let minY = Infinity;
    let maxY = -Infinity;
    let maxLegX = 0;
    let maxHeadYawDelta = 0;
    for (let s = 0; s < 120; s += 1) {
      const t = computeTeamPoseTargets({
        id,
        phaseOffset: id * 1.37,
        assignedEmote: 'auto',
        emote: 'none',
        emoteElapsed: 0,
        emoteDuration: 0,
        hovered: false,
        neighborLookDir: 0,
        neighborRoleIndex: 0,
        globalMood: null,
        nowSec: s * 0.15,
        dt: 1 / 60,
        motionScale: 1,
        pointerTracking: false,
      });
      assertFiniteTargets(t, `idle-${id}-${s}`);
      minY = Math.min(minY, t.bodyY);
      maxY = Math.max(maxY, t.bodyY);
      maxLegX = Math.max(maxLegX, Math.abs(t.rLegX), Math.abs(t.lLegX));
      maxHeadYawDelta = Math.max(maxHeadYawDelta, Math.abs(t.headYaw - TEAM_BASE_HEAD_YAW));
    }
    assert.equal(minY, 0, `idle personality ${id} must stay strictly grounded`);
    assert.equal(maxY, 0, `idle personality ${id} must never bounce continuously`);
    assert.ok(maxLegX <= 0.05, `idle personality ${id} legs must stay planted, got ${maxLegX}`);
    assert.ok(
      maxHeadYawDelta <= 0.2,
      `idle personality ${id} head glance must remain calm, got ${maxHeadYawDelta}`,
    );
  }
});

test('all 15 emotes have smooth zero-pop boundaries, finite values, and grounded non-airborne feet', () => {
  const airborneEmotes = new Set(['cheer', 'dance', 'jump', 'spin']);

  for (const emote of TEAM_EMOTE_KEYS) {
    const dur = TEAM_EMOTE_DURATION_SEC[emote];
    assert.ok(dur > 1.0 && dur < 3.5, `${emote} duration out of sane range: ${dur}`);
    assert.equal(emoteBlendEnvelope(0, dur), 0, `${emote} envelope must start at 0`);
    assert.equal(emoteBlendEnvelope(dur, dur), 0, `${emote} envelope must end at 0`);
    assert.ok(emoteBlendEnvelope(dur * 0.5, dur) > 0.99, `${emote} envelope must peak at 1`);

    const idleBase = computeTeamPoseTargets({
      id: 1,
      phaseOffset: 0.5,
      assignedEmote: 'auto',
      emote: 'none',
      emoteElapsed: 0,
      emoteDuration: 0,
      hovered: false,
      neighborLookDir: 0,
      neighborRoleIndex: 0,
      globalMood: null,
      nowSec: 10,
      dt: 1 / 60,
      motionScale: 1,
      pointerTracking: false,
    });

    const atStart = computeTeamPoseTargets({
      id: 1,
      phaseOffset: 0.5,
      assignedEmote: 'auto',
      emote,
      emoteElapsed: 0,
      emoteDuration: dur,
      hovered: false,
      neighborLookDir: 0,
      neighborRoleIndex: 0,
      globalMood: null,
      nowSec: 10,
      dt: 1 / 60,
      motionScale: 1,
      pointerTracking: false,
    });

    assert.equal(atStart.rArmX, idleBase.rArmX, `${emote} must start seamlessly from idle rArmX`);
    assert.equal(atStart.bodyY, idleBase.bodyY, `${emote} must start seamlessly from idle bodyY`);
    assert.equal(atStart.waistPitchX, idleBase.waistPitchX, `${emote} must start from idle waist`);

    for (let i = 0; i <= 40; i += 1) {
      const p = i / 40;
      const t = computeTeamPoseTargets({
        id: 1,
        phaseOffset: 0.5,
        assignedEmote: 'auto',
        emote,
        emoteElapsed: p * dur * 0.999,
        emoteDuration: dur,
        hovered: false,
        neighborLookDir: 0,
        neighborRoleIndex: 0,
        globalMood: null,
        nowSec: 10,
        dt: 1 / 60,
        motionScale: 1,
        pointerTracking: false,
      });
      assertFiniteTargets(t, `${emote}@${p.toFixed(2)}`);
      assert.ok(t.bodyY >= 0, `${emote} must never sink below ground (got ${t.bodyY})`);
      if (!airborneEmotes.has(emote)) {
        assert.equal(t.bodyY, 0, `${emote} must stay grounded on the floor`);
      }
    }
  }
});

test('ZYX shoulder kinematics keep hands anatomically clear and accurately staged', () => {
  const sampleAtMid = (emote: (typeof TEAM_EMOTE_KEYS)[number], frac = 0.5) => {
    const dur = TEAM_EMOTE_DURATION_SEC[emote];
    return computeTeamPoseTargets({
      id: 0,
      phaseOffset: 0,
      assignedEmote: 'auto',
      emote,
      emoteElapsed: dur * frac,
      emoteDuration: dur,
      hovered: false,
      neighborLookDir: 0,
      neighborRoleIndex: 0,
      globalMood: null,
      nowSec: 5,
      dt: 1 / 60,
      motionScale: 1,
      pointerTracking: false,
    });
  };

  // Wave: right hand clearly raised above head height and outside right face (-X < -6px)
  const wave = sampleAtMid('wave', 0.4);
  const waveHand = computeArmHandTipInBodyPx('right', wave.rArmX, wave.rArmY, wave.rArmZ);
  assert.ok(waveHand.y > 27, `wave hand should be high above shoulder, got y=${waveHand.y}`);
  assert.ok(waveHand.x < -6, `wave hand should stay outside right side of head, got x=${waveHand.x}`);

  // Cheer: both hands raised high & flared outward in a clean V-shape
  const cheer = sampleAtMid('cheer', 0.5);
  const cheerR = computeArmHandTipInBodyPx('right', cheer.rArmX, cheer.rArmY, cheer.rArmZ);
  const cheerL = computeArmHandTipInBodyPx('left', cheer.lArmX, cheer.lArmY, cheer.lArmZ);
  assert.ok(cheerR.y > 29 && cheerL.y > 29, `cheer hands should reach above head: ${cheerR.y}, ${cheerL.y}`);
  assert.ok(cheerR.x < -7 && cheerL.x > 7, `cheer hands should flare outward in a V: ${cheerR.x}, ${cheerL.x}`);

  // Salute: right hand cleanly in front of forehead/brow, never piercing skull (z > 5px)
  const salute = sampleAtMid('salute', 0.45);
  const saluteHand = computeArmHandTipInBodyPx('right', salute.rArmX, salute.rArmY, salute.rArmZ);
  assert.ok(saluteHand.z > 5.5, `salute hand must clear face front, got z=${saluteHand.z}`);
  assert.ok(saluteHand.y > 24 && saluteHand.y < 30, `salute hand near brow height, got y=${saluteHand.y}`);

  // Clap: hands meet cleanly in front of chest (z > 5px) near midline without crossing deep past each other
  const clap = sampleAtMid('clap', 0.5);
  const clapR = computeArmHandTipInBodyPx('right', clap.rArmX, clap.rArmY, clap.rArmZ);
  const clapL = computeArmHandTipInBodyPx('left', clap.lArmX, clap.lArmY, clap.lArmZ);
  assert.ok(clapR.z > 5.5 && clapL.z > 5.5, `clap hands must be in front of chest: ${clapR.z}, ${clapL.z}`);
  assert.ok(clapR.x <= 0.5 && clapL.x >= -0.5, `clap hands must not pass far through each other: ${clapR.x}, ${clapL.x}`);

  // Dab: right arm sweeps forward across front, left arm shoots high & outward (+X, +Y), head turns toward -X
  const dab = sampleAtMid('dab', 0.5);
  const dabR = computeArmHandTipInBodyPx('right', dab.rArmX, dab.rArmY, dab.rArmZ);
  const dabL = computeArmHandTipInBodyPx('left', dab.lArmX, dab.lArmY, dab.lArmZ);
  assert.ok(dabR.z > 5.0, `dab right hand must clear face/torso front, got z=${dabR.z}`);
  assert.ok(dabL.x > 8 && dabL.y > 25, `dab left arm must point up & outward: (${dabL.x}, ${dabL.y})`);
  assert.ok(dab.headYaw < -0.45, `dab head should tuck toward right elbow (-X), got ${dab.headYaw}`);

  // Bow: bends cleanly from waist pivot while legs stay straight and planted
  const bow = sampleAtMid('bow', 0.5);
  assert.ok(bow.waistPitchX > 0.4, `bow should bend torso forward from waist, got ${bow.waistPitchX}`);
  assert.equal(bow.bodyY, 0, 'bow must keep feet planted at y=0');
  assert.ok(Math.abs(bow.rLegX) < 0.02 && Math.abs(bow.lLegX) < 0.02, 'bow must keep legs vertical');

  // Peace: both feet stay solidly grounded (no floating leg)
  const peace = sampleAtMid('peace', 0.5);
  assert.equal(peace.bodyY, 0);
  assert.ok(Math.abs(peace.rLegX) < 0.03 && Math.abs(peace.lLegX) < 0.03, 'peace keeps both legs planted');
});

test('moods and velocity-driven spring cape remain stable without NaN or overshoot explosions', () => {
  const state = createInitialTeamPoseState();
  for (let i = 0; i < 240; i += 1) {
    const mood = i < 80 ? 'money' : i < 160 ? 'excited' : null;
    const targets = computeTeamPoseTargets({
      id: 0,
      phaseOffset: 0.2,
      assignedEmote: 'auto',
      emote: i >= 160 ? 'spin' : 'none',
      emoteElapsed: i >= 160 ? (i - 160) * 0.016 : 0,
      emoteDuration: TEAM_EMOTE_DURATION_SEC.spin,
      hovered: false,
      neighborLookDir: 1,
      neighborRoleIndex: 1,
      globalMood: mood,
      nowSec: i * 0.016,
      dt: 0.016,
      motionScale: 1,
      pointerTracking: false,
    });
    advanceTeamPoseState(state, targets, 0.016, {
      interactive: false,
      moodActive: mood !== null,
      emoteActive: i >= 160,
    });
    assert.ok(Number.isFinite(state.capeAngleX) && state.capeAngleX >= 0.03 && state.capeAngleX <= 1.0);
    assert.ok(Number.isFinite(state.capeAngleZ) && Math.abs(state.capeAngleZ) <= 0.4);
    assert.ok(Number.isFinite(state.bodyY) && state.bodyY >= 0);
  }

  // Verify calm ambient candidate list contains only valid emote keys
  for (const key of TEAM_CALM_AMBIENT_CANDIDATES) {
    assert.ok(TEAM_EMOTE_KEYS.includes(key), `invalid ambient key: ${key}`);
  }
});
