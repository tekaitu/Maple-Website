import type {TeamEmoteKey, TeamEmotePreference} from '../../shared/teamRoster';
import type {TeamReactionMood} from './teamMoodBus';

/**
 * Pure kinematic animation engine for 3D Minecraft character rigs on the Team page.
 *
 * Joint coordinate & Euler order conventions (matches Three.js right-handed space,
 * character facing +Z, up +Y, character's right = -X, character's left = +X):
 * - bodyPivot (`'YXZ'`): origin at ground between feet (y = 0). Handles root spin and vertical hop lift (>= 0).
 * - upperBodyPivot (`'YXZ'`): origin at waist/hips (y = 12 * px). Bends, leans, and twists torso/head/arms/cape
 *   while keeping both legs firmly planted on the floor.
 * - headPivot (`'YXZ'`): yaw first, then pitch, then roll (no unintended banking when looking sideways).
 * - rightArmPivot / leftArmPivot (`'ZYX'`): pitch forward/back (X) first, then yaw across torso (Y), then
 *   lateral swing in torso plane (Z). This keeps overhead waves, claps, salutes, dabs, and flexes anatomically
 *   clean without twisting or clipping through the torso or skull.
 * - rightLegPivot / leftLegPivot (`'YXZ'`): anchored at hips (y = 12 * px), planted near neutral during idle.
 */

export const TEAM_SKIN_PIXEL_SCALE = 0.0555;

export const TEAM_CAMERA_POS = {x: -0.92, y: 1.38, z: 4.6} as const;
export const TEAM_CAMERA_TARGET = {x: 0, y: 1.15, z: 0} as const;
export const TEAM_BASE_HEAD_YAW = Math.atan2(TEAM_CAMERA_POS.x, TEAM_CAMERA_POS.z);

export const TEAM_EMOTE_DURATION_SEC: Record<TeamEmoteKey, number> = {
  wave: 2.05,
  cheer: 1.85,
  salute: 1.75,
  nod: 1.45,
  tilt: 2.1,
  shrug: 1.65,
  dance: 2.55,
  dab: 1.75,
  jump: 1.35,
  bow: 2.0,
  spin: 1.45,
  clap: 1.95,
  flex: 1.9,
  peace: 1.85,
  think: 2.25,
};

export const TEAM_HOVER_GREETING_CANDIDATES: readonly TeamEmoteKey[] = [
  'wave',
  'salute',
  'peace',
  'nod',
  'bow',
  'cheer',
];

/**
 * Natural lobby emotes favored for subtle autonomous idling.
 * Energetic emotes (dance, dab, spin, jump, flex, cheer) still play on click,
 * hover (cheer), or explicit staff assignment, and appear rarely in idle auto mode.
 */
export const TEAM_CALM_AMBIENT_CANDIDATES: readonly TeamEmoteKey[] = [
  'wave',
  'nod',
  'tilt',
  'salute',
  'peace',
  'shrug',
  'think',
  'clap',
  'bow',
  'wave',
  'nod',
  'tilt',
];

export const TEAM_AMBIENT_STAGGER_MS = 3800;

export type TeamEmoteKind = 'none' | TeamEmoteKey;

export interface TeamPoseState {
  spinYaw: number;
  bodyY: number;
  waistYaw: number;
  waistPitchX: number;
  waistTiltZ: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  rArmX: number;
  rArmY: number;
  rArmZ: number;
  lArmX: number;
  lArmY: number;
  lArmZ: number;
  rLegX: number;
  rLegZ: number;
  lLegX: number;
  lLegZ: number;
  capeAngleX: number;
  capeAngleZ: number;
  capeVelX: number;
  capeVelZ: number;
  prevBodyY: number;
  prevTotalYaw: number;
  moneyEyesScale: number;
}

export interface TeamPoseStepInput {
  id: number;
  phaseOffset: number;
  assignedEmote: TeamEmotePreference;
  emote: TeamEmoteKind;
  emoteElapsed: number;
  emoteDuration: number;
  hovered: boolean;
  neighborLookDir: number;
  neighborRoleIndex: number;
  globalMood: TeamReactionMood | null;
  nowSec: number;
  dt: number;
  motionScale: number;
  pointerNormX?: number;
  pointerNormY?: number;
  pointerTracking: boolean;
}

export interface TeamPoseTargets {
  spinYaw: number;
  bodyY: number;
  waistYaw: number;
  waistPitchX: number;
  waistTiltZ: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  rArmX: number;
  rArmY: number;
  rArmZ: number;
  lArmX: number;
  lArmY: number;
  lArmZ: number;
  rLegX: number;
  rLegZ: number;
  lLegX: number;
  lLegZ: number;
  capeRestX: number;
  capeRestZ: number;
  moneyEyesScale: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export function smootherstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Velocity-continuous blend envelope for emotes (zero linear start/stop kinks).
 */
export function emoteBlendEnvelope(t: number, duration: number): number {
  if (duration <= 0 || t <= 0 || t >= duration) return 0;
  const fadeInSec = Math.min(0.28, duration * 0.24);
  const fadeOutSec = Math.min(0.36, duration * 0.28);
  const wIn = smoothstep01(t / fadeInSec);
  const wOut = smoothstep01((duration - t) / fadeOutSec);
  return Math.min(wIn, wOut);
}

export function createInitialTeamPoseState(): TeamPoseState {
  return {
    spinYaw: 0,
    bodyY: 0,
    waistYaw: 0,
    waistPitchX: 0,
    waistTiltZ: 0,
    headYaw: TEAM_BASE_HEAD_YAW,
    headPitch: 0,
    headRoll: 0,
    rArmX: 0.02,
    rArmY: 0,
    rArmZ: -0.045,
    lArmX: -0.02,
    lArmY: 0,
    lArmZ: 0.045,
    rLegX: -0.015,
    rLegZ: -0.015,
    lLegX: 0.015,
    lLegZ: 0.015,
    capeAngleX: 0.08,
    capeAngleZ: 0,
    capeVelX: 0,
    capeVelZ: 0,
    prevBodyY: 0,
    prevTotalYaw: 0,
    moneyEyesScale: 0,
  };
}

/**
 * Computes calm, grounded, natural animation target angles for a single frame.
 */
export function computeTeamPoseTargets(input: TeamPoseStepInput): TeamPoseTargets {
  const {
    id,
    phaseOffset,
    emote,
    emoteElapsed,
    emoteDuration,
    hovered,
    neighborLookDir,
    neighborRoleIndex,
    globalMood,
    nowSec,
    motionScale,
    pointerNormX = 0,
    pointerNormY = 0,
    pointerTracking,
  } = input;

  const tIdle = nowSec + phaseOffset;
  const personality = ((id % 4) + 4) % 4;

  // Calm, natural breathing rates (~13-17 breaths/min instead of rapid panting)
  const breathRate =
    personality === 2 ? 1.72 : personality === 1 ? 1.48 : personality === 3 ? 1.32 : 1.56;
  const breath = Math.sin(tIdle * breathRate);
  const breath01 = breath * 0.5 + 0.5;
  const swaySlow = Math.sin(tIdle * (personality === 3 ? 0.62 : 0.78));
  const glance =
    Math.sin(tIdle * 0.52 + phaseOffset * 1.4) * 0.65 +
    Math.sin(tIdle * 0.27 + phaseOffset * 0.7) * 0.35;

  // Calm, dignified idle anchored firmly on the ground (bodyY = 0, legs stay planted)
  let headYaw = TEAM_BASE_HEAD_YAW + glance * (personality === 1 ? 0.14 : 0.1) * motionScale;
  let headPitch = (breath * 0.018 + Math.sin(tIdle * 0.44 + phaseOffset) * 0.024) * motionScale;
  let headRoll = (swaySlow * 0.032 + breath * 0.008) * motionScale;

  let waistYaw = swaySlow * 0.048 * motionScale;
  let waistPitchX = (-breath * 0.018 + 0.012) * motionScale;
  let waistTiltZ = -swaySlow * 0.022 * motionScale;
  let spinYaw = 0;
  let bodyY = 0;

  // Relaxed hanging arms with subtle chest-breath clearance (never flapping)
  const armBreathX = Math.sin(tIdle * breathRate - 0.55) * 0.028;
  let rArmX = (0.02 + armBreathX + swaySlow * 0.018) * motionScale;
  let rArmY = 0;
  let rArmZ = (-0.048 - breath01 * 0.024) * motionScale;
  let lArmX = (-0.015 - armBreathX * 0.85 - swaySlow * 0.018) * motionScale;
  let lArmY = 0;
  let lArmZ = (0.048 + breath01 * 0.024) * motionScale;

  // Subtle grounded stance asymmetry (no marching/bouncing in place)
  let rLegX = -0.018 * motionScale;
  let rLegZ = -0.018 * motionScale;
  let lLegX = 0.018 * motionScale;
  let lLegZ = 0.018 * motionScale;

  if (personality === 1) {
    headPitch -= 0.028 * motionScale;
    waistPitchX -= 0.014 * motionScale;
  } else if (personality === 2) {
    // Slightly more buoyant upper-body energy, still strictly grounded
    waistPitchX += Math.sin(tIdle * breathRate * 2) * 0.01 * motionScale;
    rArmZ -= 0.012 * motionScale;
    lArmZ += 0.012 * motionScale;
  } else if (personality === 3) {
    // Cool, poised resting tilt
    headRoll -= 0.036 * motionScale;
    waistYaw += 0.055 * motionScale;
    rLegZ = -0.03 * motionScale;
    lLegZ = 0.03 * motionScale;
  }

  let capeRestX = (0.075 + breath01 * 0.022 + Math.sin(tIdle * 1.15) * 0.016) * motionScale;
  let capeRestZ = swaySlow * 0.018 * motionScale;
  let moneyEyesScale = 0;

  // Gentle cursor tracking from upper body & head (legs remain planted!)
  if (pointerTracking && globalMood === null) {
    const nx = clamp(pointerNormX, -1, 1);
    const ny = clamp(pointerNormY, -1, 1);
    const focus = hovered ? 1.0 : 0.62;
    headYaw = clamp(TEAM_BASE_HEAD_YAW + nx * 0.5 * focus, -0.78, 0.56);
    headPitch = clamp(ny * 0.28 * focus + breath * 0.014, -0.32, 0.34);
    headRoll = swaySlow * 0.02 - nx * 0.045 * focus;
    waistYaw = nx * 0.14 * focus + swaySlow * 0.025;
  }

  if (globalMood === 'money') {
    // Smooth, confident store-hover energy with clean front-of-chest hand rub
    const rub = Math.sin(tIdle * 8.2);
    const groove = Math.sin(tIdle * 4.1) * 0.5 + 0.5;
    moneyEyesScale = 1 + Math.max(0, Math.sin(tIdle * 5.2)) * 0.07;
    headYaw = TEAM_BASE_HEAD_YAW + Math.sin(tIdle * 2.6) * 0.07;
    headPitch = -0.03 + groove * 0.06;
    headRoll = Math.sin(tIdle * 2.8) * 0.06;
    waistYaw = Math.sin(tIdle * 2.2) * 0.08;
    waistPitchX = 0.04 + groove * 0.025;
    waistTiltZ = Math.sin(tIdle * 2.8) * 0.03;
    bodyY = groove * 0.035;
    // Palms held cleanly in front of lower chest rubbing smoothly without overlapping into a single bar
    rArmX = -1.08 + rub * 0.14;
    lArmX = -1.08 - rub * 0.14;
    rArmY = 0.38;
    lArmY = -0.38;
    rArmZ = -0.02;
    lArmZ = 0.02;
    rLegX = -groove * 0.03;
    lLegX = groove * 0.03;
    capeRestX = 0.14 + groove * 0.08;
  } else if (globalMood === 'excited') {
    // Join Discord hover: warm, coordinated neighbor turn & friendly greeting/applause
    const dir = neighborLookDir;
    const beat = Math.sin(nowSec * 4.6 + neighborRoleIndex * 1.1);
    const lift = Math.max(0, beat);

    waistYaw = dir * 0.34;
    waistPitchX = 0.02 + lift * 0.035;
    waistTiltZ = -dir * 0.042;
    headYaw = dir * 0.46 + Math.sin(nowSec * 1.9 + phaseOffset) * 0.045;
    headPitch = lift * 0.14 - 0.03;
    headRoll = -dir * 0.06 + beat * 0.025;
    bodyY = lift * 0.032;
    rLegX = -lift * 0.03;
    lLegX = lift * 0.03;
    capeRestX = 0.12 + lift * 0.06;

    if (neighborRoleIndex === 0) {
      // Friendly raised wave toward neighbor (with proper Z sign for UP arm)
      const wOsc = Math.sin(nowSec * 6.8 + phaseOffset) * 0.16;
      if (dir >= 0) {
        lArmX = -2.42;
        lArmY = -0.1;
        lArmZ = -0.28 - wOsc;
        rArmX = -0.06;
        rArmZ = -0.08;
      } else {
        rArmX = -2.42;
        rArmY = 0.1;
        rArmZ = 0.28 + wOsc;
        lArmX = -0.06;
        lArmZ = 0.08;
      }
    } else {
      // Clean warm front-of-chest clapping (palms kiss at midline without overlapping)
      const clapOpen = Math.sin(nowSec * 6.8 + phaseOffset) * 0.5 + 0.5;
      rArmX = -1.06;
      lArmX = -1.06;
      rArmY = lerp(0.39, 0.16, clapOpen);
      lArmY = lerp(-0.39, -0.16, clapOpen);
      rArmZ = -0.02;
      lArmZ = 0.02;
    }
  } else if (emote !== 'none' && emoteElapsed < emoteDuration) {
    const t = Math.max(0, emoteElapsed);
    const dur = emoteDuration;
    const p = clamp(t / dur, 0, 1);
    const w = emoteBlendEnvelope(t, dur);

    switch (emote) {
      case 'wave': {
        // Right arm lifted clearly above/beside head, waving side-to-side cleanly
        const osc = Math.sin(t * 9.2);
        rArmX = lerp(rArmX, -2.56, w);
        rArmY = lerp(rArmY, -0.08, w);
        rArmZ = lerp(rArmZ, 0.36 + osc * 0.22, w);
        lArmX = lerp(lArmX, -0.02, w);
        lArmY = lerp(lArmY, 0, w);
        lArmZ = lerp(lArmZ, 0.08, w);
        headRoll = lerp(headRoll, 0.09 + osc * 0.025, w);
        headYaw = lerp(headYaw, TEAM_BASE_HEAD_YAW + 0.04, w);
        waistTiltZ = lerp(waistTiltZ, 0.045, w);
        waistYaw = lerp(waistYaw, -0.06, w);
        waistPitchX = lerp(waistPitchX, -0.02, w);
        break;
      }
      case 'cheer': {
        // Joyful anticipation -> crisp V-arm raise + two smooth hops + clean settle
        const hopPhase = Math.sin(p * Math.PI * 2);
        const hop = Math.max(0, Math.abs(hopPhase) * smoothstep01(p / 0.14) * smoothstep01((1 - p) / 0.16));
        const sway = Math.sin(t * 9.5) * 0.09;
        rArmX = lerp(rArmX, -2.68, w);
        rArmY = lerp(rArmY, -0.06, w);
        rArmZ = lerp(rArmZ, 0.36 + sway, w);
        lArmX = lerp(lArmX, -2.68, w);
        lArmY = lerp(lArmY, 0.06, w);
        lArmZ = lerp(lArmZ, -0.36 - sway, w);
        bodyY = Math.max(0, hop * 0.11);
        waistPitchX = lerp(waistPitchX, -0.05, w);
        headPitch = lerp(headPitch, -0.1, w);
        rLegX = lerp(rLegX, -hop * 0.12, w);
        lLegX = lerp(lLegX, hop * 0.1, w);
        capeRestX = lerp(capeRestX, 0.18 + hop * 0.14, w);
        break;
      }
      case 'salute': {
        // Crisp right-hand salute right outside right temple/brow (zero face clipping)
        const dip = Math.sin(clamp(t / 0.85, 0, 1) * Math.PI) * 0.075;
        rArmX = lerp(rArmX, -2.14, w);
        rArmY = lerp(rArmY, 0.24, w);
        rArmZ = lerp(rArmZ, 0.08, w);
        lArmX = lerp(lArmX, 0.02, w);
        lArmY = lerp(lArmY, 0, w);
        lArmZ = lerp(lArmZ, 0.06, w);
        waistPitchX = lerp(waistPitchX, -0.045, w);
        waistYaw = lerp(waistYaw, 0.05, w);
        headPitch = lerp(headPitch, -0.02 + dip, w);
        headYaw = lerp(headYaw, TEAM_BASE_HEAD_YAW, w);
        break;
      }
      case 'nod': {
        // Warm, believable double nod
        const nodWave = Math.sin(p * Math.PI * 3.5);
        const pitch = Math.max(-0.04, nodWave * 0.22);
        headPitch = lerp(headPitch, pitch, w);
        waistPitchX = lerp(waistPitchX, Math.max(0, pitch * 0.2), w);
        headYaw = lerp(headYaw, TEAM_BASE_HEAD_YAW, w);
        break;
      }
      case 'tilt': {
        // Charming smooth inquisitive tilt with gentle settle
        const sideWave = p < 0.54 ? smoothstep01(p / 0.24) : -smoothstep01((p - 0.54) / 0.22) * 0.72;
        headRoll = lerp(headRoll, sideWave * 0.24, w);
        headPitch = lerp(headPitch, -0.04 * Math.abs(sideWave), w);
        waistTiltZ = lerp(waistTiltZ, sideWave * 0.035, w);
        rArmZ = lerp(rArmZ, -0.09, w);
        lArmZ = lerp(lArmZ, 0.09, w);
        break;
      }
      case 'shrug': {
        // Classic palms-out shoulder shrug (arms mostly down, negative R/positive L move outward)
        const lift = Math.sin(p * Math.PI);
        rArmX = lerp(rArmX, -0.46, w);
        rArmY = lerp(rArmY, -0.18, w);
        rArmZ = lerp(rArmZ, -0.48 * lift - 0.06, w);
        lArmX = lerp(lArmX, -0.46, w);
        lArmY = lerp(lArmY, 0.18, w);
        lArmZ = lerp(lArmZ, 0.48 * lift + 0.06, w);
        waistPitchX = lerp(waistPitchX, -0.06 * lift, w);
        headRoll = lerp(headRoll, -0.13 * lift, w);
        headPitch = lerp(headPitch, -0.04 * lift, w);
        break;
      }
      case 'dance': {
        // Smooth modern 112 BPM two-step groove (rhythmic & confident, not flailing)
        const beat = Math.sin(t * 5.85);
        const bounce = Math.abs(Math.sin(t * 5.85));
        rArmX = lerp(rArmX, -0.92 + beat * 0.44, w);
        lArmX = lerp(lArmX, -0.92 - beat * 0.44, w);
        rArmY = lerp(rArmY, 0.14 - beat * 0.12, w);
        lArmY = lerp(lArmY, -0.14 - beat * 0.12, w);
        rArmZ = lerp(rArmZ, -0.22 - bounce * 0.12, w);
        lArmZ = lerp(lArmZ, 0.22 + bounce * 0.12, w);
        waistYaw = lerp(waistYaw, beat * 0.24, w);
        waistTiltZ = lerp(waistTiltZ, -beat * 0.065, w);
        waistPitchX = lerp(waistPitchX, 0.03 + bounce * 0.04, w);
        headRoll = lerp(headRoll, beat * 0.09, w);
        headYaw = lerp(headYaw, TEAM_BASE_HEAD_YAW - beat * 0.1, w);
        bodyY = bounce * 0.052 * w;
        rLegX = lerp(rLegX, beat * 0.08, w);
        lLegX = lerp(lLegX, -beat * 0.08, w);
        rLegZ = lerp(rLegZ, -0.04, w);
        lLegZ = lerp(lLegZ, 0.04, w);
        capeRestX = lerp(capeRestX, 0.18 + bounce * 0.09, w);
        break;
      }
      case 'dab': {
        // Clean angled dab: right arm sweeps forward across face, left arm shoots diagonally up-outward,
        // head tucks neatly toward the bent right elbow (-X).
        rArmX = lerp(rArmX, -1.72, w);
        rArmY = lerp(rArmY, 0.68, w);
        rArmZ = lerp(rArmZ, 0.06, w);
        lArmX = lerp(lArmX, -2.35, w);
        lArmY = lerp(lArmY, 0, w);
        lArmZ = lerp(lArmZ, -0.82, w);
        headYaw = lerp(headYaw, -0.58, w);
        headPitch = lerp(headPitch, 0.36, w);
        headRoll = lerp(headRoll, 0.18, w);
        waistYaw = lerp(waistYaw, -0.18, w);
        waistPitchX = lerp(waistPitchX, 0.12, w);
        waistTiltZ = lerp(waistTiltZ, 0.075, w);
        rLegZ = lerp(rLegZ, -0.04, w);
        lLegZ = lerp(lLegZ, 0.04, w);
        break;
      }
      case 'jump': {
        // Anticipation crouch -> smooth parabolic air arc -> cushioned landing absorb
        let lift = 0;
        let armPitch = 0;
        let armOut = 0;
        let waistLean = 0;
        let legSplit = 0;
        if (p < 0.18) {
          const cp = smoothstep01(p / 0.18);
          waistLean = 0.16 * cp;
          armPitch = 0.24 * cp;
          armOut = 0.06 * cp;
        } else if (p < 0.78) {
          const ap = (p - 0.18) / 0.6;
          const arc = Math.sin(ap * Math.PI);
          lift = arc * 0.26;
          armPitch = -2.05 * arc;
          armOut = 0.32 * arc;
          waistLean = -0.08 * arc;
          legSplit = 0.22 * arc;
        } else {
          const lp = smoothstep01((p - 0.78) / 0.22);
          const settle = Math.sin(lp * Math.PI);
          waistLean = 0.11 * settle;
          armPitch = 0.1 * settle;
        }
        bodyY = lift;
        waistPitchX = lerp(waistPitchX, waistLean, Math.max(w, lift > 0 ? 1 : 0));
        rArmX = lerp(rArmX, armPitch, w);
        lArmX = lerp(lArmX, armPitch, w);
        if (lift > 0.02) {
          // Upward airborne arms flare outward with positive R / negative L
          rArmZ = lerp(rArmZ, armOut, w);
          lArmZ = lerp(lArmZ, -armOut, w);
        }
        rLegX = lerp(rLegX, -legSplit, w);
        lLegX = lerp(lLegX, legSplit * 0.82, w);
        headPitch = lerp(headPitch, -lift * 0.36 + waistLean * 0.25, w);
        capeRestX = lerp(capeRestX, 0.16 + lift * 1.1, w);
        break;
      }
      case 'bow': {
        // Gentleman's waist-hinged bow: legs stay planted vertically, ZERO sinking or tipping
        const dip = Math.sin(p * Math.PI);
        waistPitchX = lerp(waistPitchX, 0.46 * dip, w);
        headPitch = lerp(headPitch, 0.22 * dip, w);
        headYaw = lerp(headYaw, TEAM_BASE_HEAD_YAW, w);
        rArmX = lerp(rArmX, -0.82 * dip, w);
        rArmY = lerp(rArmY, 0.56 * dip, w);
        rArmZ = lerp(rArmZ, -0.04, w);
        lArmX = lerp(lArmX, 0.3 * dip, w);
        lArmY = lerp(lArmY, 0, w);
        lArmZ = lerp(lArmZ, 0.18 * dip, w);
        rLegX = lerp(rLegX, 0, w);
        lLegX = lerp(lLegX, 0, w);
        break;
      }
      case 'spin': {
        // Silky quintic 360° pirouette with slight lift & flared arms
        const eased = smootherstep01(p);
        spinYaw = eased * Math.PI * 2;
        const arc = Math.sin(p * Math.PI);
        bodyY = arc * 0.075;
        rArmX = lerp(rArmX, -0.18, w);
        lArmX = lerp(lArmX, -0.18, w);
        rArmZ = lerp(rArmZ, -0.44 * arc - 0.06, w);
        lArmZ = lerp(lArmZ, 0.44 * arc + 0.06, w);
        waistPitchX = lerp(waistPitchX, -0.04 * arc, w);
        capeRestX = lerp(capeRestX, 0.2 + arc * 0.28, w);
        break;
      }
      case 'clap': {
        // Crisp natural applause in front of lower chest (palms touch cleanly at midline)
        const osc = Math.sin(t * 10.5) * 0.5 + 0.5;
        rArmX = lerp(rArmX, -1.06, w);
        lArmX = lerp(lArmX, -1.06, w);
        rArmY = lerp(rArmY, lerp(0.39, 0.16, osc), w);
        lArmY = lerp(lArmY, lerp(-0.39, -0.16, osc), w);
        rArmZ = lerp(rArmZ, -0.02, w);
        lArmZ = lerp(lArmZ, 0.02, w);
        headPitch = lerp(headPitch, 0.04 + (1 - osc) * 0.045, w);
        waistPitchX = lerp(waistPitchX, 0.03, w);
        break;
      }
      case 'flex': {
        // Heroic chest-out power stance (wide forward-outward raise, planted wide legs)
        const pulse = Math.sin(t * 5.2) * 0.045;
        rArmX = lerp(rArmX, -1.48, w);
        lArmX = lerp(lArmX, -1.48, w);
        rArmY = lerp(rArmY, -0.62 - pulse, w);
        lArmY = lerp(lArmY, 0.62 + pulse, w);
        rArmZ = lerp(rArmZ, 0.14, w);
        lArmZ = lerp(lArmZ, -0.14, w);
        waistPitchX = lerp(waistPitchX, -0.085, w);
        headPitch = lerp(headPitch, -0.08, w);
        headRoll = lerp(headRoll, 0.06, w);
        rLegZ = lerp(rLegZ, -0.055, w);
        lLegZ = lerp(lLegZ, 0.055, w);
        break;
      }
      case 'peace': {
        // Cool, grounded casual peace pose (both feet stay firmly on the ground)
        const sway = Math.sin(t * 3.8) * 0.045;
        lArmX = lerp(lArmX, -2.26, w);
        lArmY = lerp(lArmY, -0.08, w);
        lArmZ = lerp(lArmZ, -0.34 - sway, w);
        rArmX = lerp(rArmX, 0.08, w);
        rArmY = lerp(rArmY, 0, w);
        rArmZ = lerp(rArmZ, -0.16, w);
        headRoll = lerp(headRoll, -0.14, w);
        headYaw = lerp(headYaw, TEAM_BASE_HEAD_YAW + 0.08, w);
        waistTiltZ = lerp(waistTiltZ, -0.055, w);
        waistYaw = lerp(waistYaw, 0.09, w);
        rLegZ = lerp(rLegZ, -0.035, w);
        lLegZ = lerp(lLegZ, 0.035, w);
        break;
      }
      case 'think': {
        // Classic pensive chin-touch pose (zero head/torso piercing)
        const breathNod = Math.sin(t * 2.8) * 0.03;
        rArmX = lerp(rArmX, -1.78, w);
        rArmY = lerp(rArmY, 0.42, w);
        rArmZ = lerp(rArmZ, 0.04, w);
        lArmX = lerp(lArmX, -0.58, w);
        lArmY = lerp(lArmY, -0.32, w);
        lArmZ = lerp(lArmZ, 0.02, w);
        headPitch = lerp(headPitch, -0.08 + breathNod, w);
        headRoll = lerp(headRoll, 0.14, w);
        headYaw = lerp(headYaw, TEAM_BASE_HEAD_YAW - 0.12, w);
        waistYaw = lerp(waistYaw, -0.06, w);
        break;
      }
    }
  }

  return {
    spinYaw,
    bodyY: Math.max(0, bodyY),
    waistYaw,
    waistPitchX,
    waistTiltZ,
    headYaw,
    headPitch,
    headRoll,
    rArmX,
    rArmY,
    rArmZ,
    lArmX,
    lArmY,
    lArmZ,
    rLegX,
    rLegZ,
    lLegX,
    lLegZ,
    capeRestX,
    capeRestZ,
    moneyEyesScale,
  };
}

/**
 * Advances the damped pose state + velocity-reactive cloth cape spring in place.
 */
export function advanceTeamPoseState(
  state: TeamPoseState,
  targets: TeamPoseTargets,
  dtRaw: number,
  options: {interactive: boolean; moodActive: boolean; emoteActive: boolean},
): void {
  const dt = clamp(dtRaw, 0.001, 0.08);
  const headSpeed = options.interactive || options.moodActive ? 11.5 : 6.2;
  const waistSpeed = options.emoteActive || options.moodActive ? 9.5 : 5.5;
  const limbSpeed = options.emoteActive || options.moodActive ? 13.5 : 6.5;

  state.spinYaw =
    !options.moodActive && options.emoteActive && Math.abs(targets.spinYaw) > 0.0001
      ? targets.spinYaw
      : damp(state.spinYaw, targets.spinYaw, 10, dt);
  state.bodyY = Math.max(0, damp(state.bodyY, targets.bodyY, 14, dt));
  state.waistYaw = damp(state.waistYaw, targets.waistYaw, waistSpeed, dt);
  state.waistPitchX = damp(state.waistPitchX, targets.waistPitchX, waistSpeed, dt);
  state.waistTiltZ = damp(state.waistTiltZ, targets.waistTiltZ, waistSpeed, dt);
  state.headYaw = damp(state.headYaw, targets.headYaw, headSpeed, dt);
  state.headPitch = damp(state.headPitch, targets.headPitch, headSpeed, dt);
  state.headRoll = damp(state.headRoll, targets.headRoll, headSpeed, dt);
  state.rArmX = damp(state.rArmX, targets.rArmX, limbSpeed, dt);
  state.rArmY = damp(state.rArmY, targets.rArmY, limbSpeed, dt);
  state.rArmZ = damp(state.rArmZ, targets.rArmZ, limbSpeed, dt);
  state.lArmX = damp(state.lArmX, targets.lArmX, limbSpeed, dt);
  state.lArmY = damp(state.lArmY, targets.lArmY, limbSpeed, dt);
  state.lArmZ = damp(state.lArmZ, targets.lArmZ, limbSpeed, dt);
  state.rLegX = damp(state.rLegX, targets.rLegX, limbSpeed, dt);
  state.rLegZ = damp(state.rLegZ, targets.rLegZ, limbSpeed, dt);
  state.lLegX = damp(state.lLegX, targets.lLegX, limbSpeed, dt);
  state.lLegZ = damp(state.lLegZ, targets.lLegZ, limbSpeed, dt);
  state.moneyEyesScale = damp(
    state.moneyEyesScale,
    targets.moneyEyesScale,
    options.moodActive ? 15 : 12,
    dt,
  );

  // Second-order spring cape with vertical-velocity lift & turn-velocity sway
  const velY = (state.bodyY - state.prevBodyY) / dt;
  const totalYaw = state.spinYaw + state.waistYaw;
  let dYaw = totalYaw - state.prevTotalYaw;
  if (dYaw > Math.PI) dYaw -= Math.PI * 2;
  if (dYaw < -Math.PI) dYaw += Math.PI * 2;
  const velYaw = clamp(dYaw / dt, -14, 14);
  state.prevBodyY = state.bodyY;
  state.prevTotalYaw = totalYaw;

  const capeTargetX = clamp(
    targets.capeRestX + Math.max(-0.08, velY * 0.24) + Math.abs(velYaw) * 0.045,
    0.04,
    0.92,
  );
  const capeTargetZ = clamp(targets.capeRestZ - velYaw * 0.032, -0.34, 0.34);

  const stiffness = 36;
  const damping = 8.2;
  const accX = stiffness * (capeTargetX - state.capeAngleX) - damping * state.capeVelX;
  const accZ = stiffness * (capeTargetZ - state.capeAngleZ) - damping * state.capeVelZ;
  state.capeVelX += accX * dt;
  state.capeVelZ += accZ * dt;
  state.capeAngleX = clamp(state.capeAngleX + state.capeVelX * dt, 0.03, 1.0);
  state.capeAngleZ = clamp(state.capeAngleZ + state.capeVelZ * dt, -0.4, 0.4);
}

/**
 * Forward-kinematic helper for computing the exact hand tip position (in rig pixel units,
 * relative to waist-neutral torso space) for an arm using `'ZYX'` Euler order.
 * Useful for mathematical verification in unit tests.
 */
export function computeArmHandTipInBodyPx(
  side: 'right' | 'left',
  ax: number,
  ay: number,
  az: number,
  armWidthPx = 4,
): Vec3 {
  const shoulderX = side === 'right' ? -(4 + armWidthPx / 2) : 4 + armWidthPx / 2;
  const shoulderY = 22;
  const L = 10; // Shoulder pivot to fingertip distance along -Y

  // Step 1: Rx(ax) on (0, -L, 0)
  const x1 = 0;
  const y1 = -L * Math.cos(ax);
  const z1 = -L * Math.sin(ax);

  // Step 2: Ry(ay) on (x1, y1, z1)
  const x2 = x1 * Math.cos(ay) + z1 * Math.sin(ay);
  const y2 = y1;
  const z2 = -x1 * Math.sin(ay) + z1 * Math.cos(ay);

  // Step 3: Rz(az) on (x2, y2, z2)
  const x3 = x2 * Math.cos(az) - y2 * Math.sin(az);
  const y3 = x2 * Math.sin(az) + y2 * Math.cos(az);
  const z3 = z2;

  return {x: shoulderX + x3, y: shoulderY + y3, z: z3};
}
