import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {
  normalizeTeamEmotePreference,
  TEAM_EMOTE_KEYS,
  type TeamEmoteKey,
  type TeamEmotePreference,
} from '../../shared/teamRoster';
import {
  createMinecraftCharacterRig,
  fetchMinecraftSkinByProfile,
  renderSkinHeadThumbnailDataUrl,
  type MinecraftCharacterRig,
  type MinecraftSkinData,
} from '../lib/minecraftSkin';
import {
  getActiveTeamReactionMood,
  subscribeTeamReactionMood,
  type TeamReactionMood,
} from '../lib/teamMoodBus';

const HEAD_CACHE = new Map<string, string>();
const SKIN_DATA_CACHE = new Map<string, MinecraftSkinData>();

const SNAPSHOT_WIDTH = 280;
const SNAPSHOT_HEIGHT = 350;

type TeamEmoteKind = 'none' | TeamEmoteKey;

const EMOTE_DURATION_SEC: Record<TeamEmoteKey, number> = {
  wave: 1.9,
  cheer: 1.75,
  salute: 1.7,
  nod: 1.35,
  tilt: 2.0,
  shrug: 1.55,
  dance: 2.4,
  dab: 1.7,
  jump: 1.35,
  bow: 1.9,
  spin: 1.5,
  clap: 1.95,
  flex: 1.85,
  peace: 1.75,
  think: 2.15,
};

const HOVER_GREETING_CANDIDATES: readonly TeamEmoteKey[] = [
  'wave',
  'salute',
  'peace',
  'cheer',
  'nod',
  'bow',
];

const AMBIENT_STAGGER_MS = 1400;

interface SharedRenderContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  isSoftwareGl: boolean;
}

interface AnimatedSkinEntry {
  id: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  rig: MinecraftCharacterRig;
  moneyEyesMesh: THREE.Mesh;
  moneyEyesMat: THREE.MeshBasicMaterial;
  visible: boolean;
  hovered: boolean;
  phaseOffset: number;
  assignedEmote: TeamEmotePreference;
  emote: TeamEmoteKind;
  lastEmote: TeamEmoteKind;
  emoteElapsed: number;
  emoteDuration: number;
  emoteCycleIndex: number;
  nextAmbientEmoteAt: number;
  spinYaw: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  bodyYaw: number;
  bodyPitchX: number;
  bodyY: number;
  bodyTiltZ: number;
  rArmX: number;
  rArmZ: number;
  lArmX: number;
  lArmZ: number;
  rLegX: number;
  lLegX: number;
  capeAngleX: number;
  moneyEyesScale: number;
  needsStaticDraw: boolean;
}

let sharedCtx: SharedRenderContext | null | undefined = undefined;
let nextEntryId = 1;
const entries = new Set<AnimatedSkinEntry>();
let loopActive = false;
let loopFrameId = 0;
let loopUsingTimeout = false;
let lastLoopTimeMs = 0;
let lastAmbientEmoteStartedAtMs = 0;
let pointerListening = false;
let moodListening = false;
let activeGlobalMood: TeamReactionMood | null = null;
let sharedMoneyEyesTexture: THREE.CanvasTexture | null = null;
let sharedMoneyEyesGeo: THREE.PlaneGeometry | null = null;

const SKIN_PIXEL_SCALE = 0.0555;

const pointerState = {
  x: 0,
  y: 0,
  active: false,
  lastMoveMs: 0,
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function getSharedRenderContext(): SharedRenderContext | null {
  if (sharedCtx !== undefined) return sharedCtx;
  try {
    const isSoftwareGl = detectSoftwareGl();
    const canvas = document.createElement('canvas');
    canvas.width = SNAPSHOT_WIDTH;
    canvas.height = SNAPSHOT_HEIGHT;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isSoftwareGl,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
    renderer.setSize(SNAPSHOT_WIDTH, SNAPSHOT_HEIGHT, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xfff7f0, 0x26262e, 1.55);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
    keyLight.position.set(2.8, 3.8, 4.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffcfb3, 0.58);
    rimLight.position.set(-3.2, 2.2, -2.6);
    scene.add(rimLight);

    // Extra vertical headroom so waving and cheering hands stay cleanly inside the card,
    // and slightly wider 3/4 angle so Mojang capes peek cleanly behind the torso.
    const camera = new THREE.PerspectiveCamera(30, SNAPSHOT_WIDTH / SNAPSHOT_HEIGHT, 0.1, 20);
    camera.position.set(-1.3, 1.54, 4.46);
    camera.lookAt(0, 1.18, 0);

    sharedCtx = {renderer, scene, camera, isSoftwareGl};
    return sharedCtx;
  } catch {
    sharedCtx = null;
    return null;
  }
}

function getSharedMoneyEyesAssets(): {
  texture: THREE.CanvasTexture;
  geometry: THREE.PlaneGeometry;
} {
  if (!sharedMoneyEyesTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const drawDollarEye = (cx: number, cy: number) => {
      // Soft dark-emerald pill backing so $$ pops unmistakably on every skin color
      ctx.save();
      ctx.fillStyle = 'rgba(6, 36, 18, 0.9)';
      ctx.strokeStyle = '#4ADE80';
      ctx.lineWidth = 6;
      const bw = 96;
      const bh = 96;
      const rx = cx - bw / 2;
      const ry = cy - bh / 2;
      const radius = 20;
      ctx.beginPath();
      ctx.moveTo(rx + radius, ry);
      ctx.lineTo(rx + bw - radius, ry);
      ctx.quadraticCurveTo(rx + bw, ry, rx + bw, ry + radius);
      ctx.lineTo(rx + bw, ry + bh - radius);
      ctx.quadraticCurveTo(rx + bw, ry + bh, rx + bw - radius, ry + bh);
      ctx.lineTo(rx + radius, ry + bh);
      ctx.quadraticCurveTo(rx, ry + bh, rx, ry + bh - radius);
      ctx.lineTo(rx, ry + radius);
      ctx.quadraticCurveTo(rx, ry, rx + radius, ry);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Bright glowing dollar sign glyph
      ctx.font = '900 76px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#052E16';
      ctx.fillText('$', cx + 2, cy + 7);
      ctx.fillStyle = '#4ADE80';
      ctx.fillText('$', cx, cy + 4);
      ctx.restore();
    };

    drawDollarEye(62, 64);
    drawDollarEye(194, 64);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    sharedMoneyEyesTexture = texture;
  }

  if (!sharedMoneyEyesGeo) {
    sharedMoneyEyesGeo = new THREE.PlaneGeometry(7.2 * SKIN_PIXEL_SCALE, 3.6 * SKIN_PIXEL_SCALE);
  }

  return {texture: sharedMoneyEyesTexture, geometry: sharedMoneyEyesGeo};
}

function attachMoneyEyesToRig(rig: MinecraftCharacterRig): {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
} {
  const {texture, geometry} = getSharedMoneyEyesAssets();
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, 3.55 * SKIN_PIXEL_SCALE, 4.68 * SKIN_PIXEL_SCALE);
  mesh.visible = false;
  mesh.renderOrder = 20;
  rig.headPivot.add(mesh);
  return {mesh, material};
}

function ensureMoodSubscription() {
  if (moodListening || typeof window === 'undefined') return;
  moodListening = true;
  activeGlobalMood = getActiveTeamReactionMood();
  subscribeTeamReactionMood((mood) => {
    activeGlobalMood = mood;
    for (const entry of entries) {
      entry.needsStaticDraw = true;
    }
    ensureAnimationLoop();
  });
}

function onGlobalPointerMove(event: PointerEvent) {
  pointerState.x = event.clientX;
  pointerState.y = event.clientY;
  pointerState.active = true;
  pointerState.lastMoveMs = performance.now();
}

function onGlobalPointerLeave() {
  pointerState.active = false;
}

function ensurePointerListeners() {
  if (pointerListening || typeof window === 'undefined') return;
  pointerListening = true;
  window.addEventListener('pointermove', onGlobalPointerMove, {passive: true});
  document.addEventListener('pointerleave', onGlobalPointerLeave, {passive: true});
}

function removePointerListenersIfIdle() {
  if (!pointerListening || entries.size > 0 || typeof window === 'undefined') return;
  pointerListening = false;
  window.removeEventListener('pointermove', onGlobalPointerMove);
  document.removeEventListener('pointerleave', onGlobalPointerLeave);
}

function collectActiveEmotes(excludeId: number): Set<TeamEmoteKey> {
  const active = new Set<TeamEmoteKey>();
  for (const other of entries) {
    if (other.id !== excludeId && other.emote !== 'none') {
      active.add(other.emote);
    }
  }
  return active;
}

function pickUniqueEmote(
  entry: AnimatedSkinEntry,
  preferredCandidates?: readonly TeamEmoteKey[],
): TeamEmoteKey | null {
  const active = collectActiveEmotes(entry.id);

  if (preferredCandidates && preferredCandidates.length > 0) {
    for (const candidate of preferredCandidates) {
      if (!active.has(candidate)) {
        return candidate;
      }
    }
  }

  const freshPool = TEAM_EMOTE_KEYS.filter(
    (key) => !active.has(key) && key !== entry.lastEmote,
  );
  if (freshPool.length > 0) {
    return freshPool[Math.floor(Math.random() * freshPool.length)];
  }

  const availablePool = TEAM_EMOTE_KEYS.filter((key) => !active.has(key));
  if (availablePool.length > 0) {
    return availablePool[Math.floor(Math.random() * availablePool.length)];
  }

  return null;
}

function triggerEmote(
  entry: AnimatedSkinEntry,
  kind: TeamEmoteKey,
  nowSec: number,
  options?: {ambient?: boolean; nowMs?: number},
) {
  entry.emote = kind;
  entry.lastEmote = kind;
  entry.emoteElapsed = 0;
  entry.emoteDuration = EMOTE_DURATION_SEC[kind];
  entry.nextAmbientEmoteAt = nowSec + 3.6 + Math.random() * 4.2;
  if (options?.ambient) {
    lastAmbientEmoteStartedAtMs = options.nowMs ?? nowSec * 1000;
  }
}

function drawMoodParticles(
  ctx: CanvasRenderingContext2D,
  entry: AnimatedSkinEntry,
  nowSec: number,
) {
  if (!activeGlobalMood) return;
  const t = nowSec + entry.phaseOffset * 0.7;

  if (activeGlobalMood === 'money') {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const specs = [
      {bx: 58, by: 96, speed: 1.15, drift: 8, size: 22, phase: 0.0},
      {bx: 224, by: 108, speed: 0.95, drift: -10, size: 20, phase: 1.4},
      {bx: 74, by: 162, speed: 1.3, drift: 6, size: 16, phase: 2.3},
      {bx: 212, by: 158, speed: 1.05, drift: -7, size: 18, phase: 3.1},
    ];
    for (const s of specs) {
      const cycle = ((t * s.speed + s.phase) % 1.4) / 1.4;
      const y = s.by - cycle * 56;
      const x = s.bx + Math.sin(t * 3.5 + s.phase) * s.drift;
      const alpha = Math.sin(cycle * Math.PI);
      if (alpha <= 0.05) continue;
      ctx.globalAlpha = Math.min(1, alpha * 0.95);
      ctx.font = `900 ${s.size}px "Inter", system-ui, sans-serif`;
      ctx.fillStyle = '#064E3B';
      ctx.fillText('$', x + 1.5, y + 1.5);
      ctx.fillStyle = cycle > 0.5 ? '#22C55E' : '#FACC15';
      ctx.fillText('$', x, y);
    }
    ctx.restore();
    return;
  }

  if (activeGlobalMood === 'excited') {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sparks = [
      {bx: 52, by: 94, color: '#5865F2', size: 18, phase: 0.0},
      {bx: 228, by: 90, color: '#F59E0B', size: 17, phase: 0.9},
      {bx: 70, by: 54, color: '#F472B6', size: 14, phase: 1.7},
      {bx: 214, by: 56, color: '#5865F2', size: 15, phase: 2.5},
    ];
    for (const s of sparks) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 7.2 + s.phase * 2.1);
      if (pulse < 0.2) continue;
      const y = s.by - pulse * 14;
      ctx.globalAlpha = pulse * 0.95;
      ctx.font = `800 ${Math.round(s.size * (0.7 + pulse * 0.45))}px "Inter", system-ui, sans-serif`;
      ctx.fillStyle = s.color;
      ctx.fillText('✦', s.bx, y);
    }
    ctx.restore();
  }
}

function renderEntryFrame(
  shared: SharedRenderContext,
  entry: AnimatedSkinEntry,
  nowSec = performance.now() / 1000,
) {
  const {rig} = entry;
  rig.root.rotation.y = entry.spinYaw;
  rig.bodyPivot.position.y = entry.bodyY;
  rig.bodyPivot.rotation.x = entry.bodyPitchX;
  rig.bodyPivot.rotation.y = entry.bodyYaw;
  rig.bodyPivot.rotation.z = entry.bodyTiltZ;
  rig.headPivot.rotation.x = entry.headPitch;
  rig.headPivot.rotation.y = entry.headYaw;
  rig.headPivot.rotation.z = entry.headRoll;
  rig.rightArmPivot.rotation.x = entry.rArmX;
  rig.rightArmPivot.rotation.z = entry.rArmZ;
  rig.leftArmPivot.rotation.x = entry.lArmX;
  rig.leftArmPivot.rotation.z = entry.lArmZ;
  rig.rightLegPivot.rotation.x = entry.rLegX;
  rig.leftLegPivot.rotation.x = entry.lLegX;
  rig.capePivot.rotation.x = entry.capeAngleX;

  const eyesVisible = entry.moneyEyesScale > 0.03;
  entry.moneyEyesMesh.visible = eyesVisible;
  if (eyesVisible) {
    entry.moneyEyesMat.opacity = Math.min(1, entry.moneyEyesScale);
    const pop = 0.72 + Math.min(1.16, entry.moneyEyesScale) * 0.28;
    entry.moneyEyesMesh.scale.set(pop, pop, 1);
  }

  shared.scene.add(rig.root);
  shared.renderer.clear();
  shared.renderer.render(shared.scene, shared.camera);
  shared.scene.remove(rig.root);

  entry.ctx.clearRect(0, 0, SNAPSHOT_WIDTH, SNAPSHOT_HEIGHT);
  entry.ctx.drawImage(shared.renderer.domElement, 0, 0, SNAPSHOT_WIDTH, SNAPSHOT_HEIGHT);
  drawMoodParticles(entry.ctx, entry, nowSec);
}

function smoothEnvelope(t: number, duration: number): number {
  const fadeIn = Math.min(1, t / 0.22);
  const fadeOut = Math.min(1, (duration - t) / 0.28);
  return Math.max(0, Math.min(fadeIn, fadeOut));
}

function stepEntryPose(
  entry: AnimatedSkinEntry,
  dt: number,
  nowSec: number,
  nowMs: number,
  motionScale: number,
) {
  const tIdle = nowSec + entry.phaseOffset;
  const personality = entry.id % 4;

  // Distinct rhythmic breathing, weight shift, and expressive limb motion per card
  const breathRate = personality === 2 ? 3.1 : personality === 1 ? 2.4 : personality === 3 ? 1.9 : 2.15;
  const breath = Math.sin(tIdle * breathRate);
  const weightShift = Math.sin(tIdle * (personality === 0 ? 1.05 : personality === 3 ? 0.92 : 1.25));
  const glanceWave = Math.sin(tIdle * 0.85 + entry.phaseOffset * 1.9);
  const glanceHold = Math.sign(glanceWave) * Math.pow(Math.abs(glanceWave), 0.65);

  // Expressive idle pose facing the viewer (clearly visible even at card thumbnail size)
  let targetHeadYaw = -0.2 + glanceHold * (personality === 1 ? 0.34 : 0.24) * motionScale;
  let targetHeadPitch =
    (-0.02 + breath * 0.055 + Math.sin(tIdle * 0.65 + entry.phaseOffset) * 0.065) * motionScale;
  let targetHeadRoll = (weightShift * 0.1 + breath * 0.035) * motionScale;
  let targetBodyYaw = weightShift * 0.14 * motionScale;
  let targetBodyPitchX = 0;
  let targetSpinYaw = 0;
  let targetBodyY =
    (breath * 0.036 + (personality === 2 ? Math.abs(Math.sin(tIdle * 3.1)) * 0.05 : 0)) * motionScale;
  let targetBodyTiltZ = -weightShift * 0.052 * motionScale;

  // Noticeable relaxed breathing arm float + natural counter-swing
  const armSway = Math.sin(tIdle * (personality === 2 ? 3.1 : 1.85) + 0.5);
  const breatheOpen = (breath * 0.5 + 0.5) * 0.095;
  let targetRArmX = ((personality === 3 ? -0.18 : 0.08) + armSway * 0.18 + weightShift * 0.09) * motionScale;
  let targetRArmZ = (-0.11 - breatheOpen - (personality === 0 ? 0.04 : 0)) * motionScale;
  let targetLArmX = ((personality === 3 ? 0.16 : -0.08) - armSway * 0.18 - weightShift * 0.09) * motionScale;
  let targetLArmZ = (0.11 + breatheOpen + (personality === 0 ? 0.04 : 0)) * motionScale;

  // Alternating foot weight shift / knees-bounce feel
  let targetRLegX = (-0.03 + weightShift * 0.12) * motionScale;
  let targetLLegX = (0.03 - weightShift * 0.12) * motionScale;
  if (personality === 2) {
    const bounce = Math.abs(Math.sin(tIdle * 3.1));
    targetRLegX -= bounce * 0.1 * motionScale;
    targetLLegX += bounce * 0.1 * motionScale;
  } else if (personality === 1) {
    targetHeadPitch -= 0.05 * motionScale;
  } else if (personality === 3) {
    targetHeadRoll -= 0.07 * motionScale;
  }

  // Live eye/head tracking toward the cursor while actively watching
  const pointerFresh = pointerState.active && (entry.hovered || nowMs - pointerState.lastMoveMs < 2200);
  if (pointerFresh) {
    const rect = entry.canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.34;
      const dx = pointerState.x - cx;
      const dy = pointerState.y - cy;
      const normX = THREE.MathUtils.clamp(dx / 340, -1, 1);
      const normY = THREE.MathUtils.clamp(dy / 300, -1, 1);
      const focusBoost = entry.hovered ? 1.15 : 1;
      targetHeadYaw = THREE.MathUtils.clamp(-0.2 + normX * 0.62 * focusBoost, -0.78, 0.68);
      targetHeadPitch = THREE.MathUtils.clamp(normY * 0.34 * focusBoost + breath * 0.035, -0.34, 0.4);
      targetBodyYaw = normX * 0.18 * focusBoost + weightShift * 0.05;
      targetHeadRoll = weightShift * 0.05 + normX * -0.06;
    }
  }

  let targetCapeAngleX = (0.14 + Math.sin(tIdle * 2.1) * 0.045 + Math.abs(weightShift) * 0.05) * motionScale;
  let targetMoneyEyes = 0;

  if (activeGlobalMood === 'money') {
    // Store hover: money emote with eager hand-rubbing, cha-ching bounce, and glowing $$ eyes
    const rub = Math.sin(tIdle * 13.5);
    const bounce = Math.abs(Math.sin(tIdle * 6.8));
    targetMoneyEyes = 1 + Math.max(0, Math.sin(tIdle * 8.5)) * 0.12;
    targetHeadYaw = -0.14 + Math.sin(tIdle * 3.8) * 0.09;
    targetHeadPitch = -0.06 + Math.sin(tIdle * 6.8) * 0.08;
    targetHeadRoll = Math.sin(tIdle * 4.2) * 0.12;
    targetBodyYaw = Math.sin(tIdle * 3.2) * 0.12;
    targetBodyPitchX = 0.05;
    targetBodyY = 0.03 + bounce * 0.075;
    targetBodyTiltZ = Math.sin(tIdle * 4.2) * 0.055;
    targetRArmX = -1.32 + rub * 0.24;
    targetLArmX = -1.32 - rub * 0.24;
    targetRArmZ = 0.42 + rub * 0.08;
    targetLArmZ = -0.42 + rub * 0.08;
    targetRLegX = -bounce * 0.1;
    targetLLegX = bounce * 0.1;
    targetCapeAngleX = 0.24 + bounce * 0.22;
  } else if (activeGlobalMood === 'excited') {
    // Join Discord hover: super excited hops, arms thrown overhead pumping, cape flaring
    const hop = Math.abs(Math.sin(tIdle * 10.2));
    const pump = Math.sin(tIdle * 11.4);
    targetHeadYaw = -0.16 + Math.sin(tIdle * 5.2) * 0.18;
    targetHeadPitch = -0.16 + hop * 0.09;
    targetHeadRoll = pump * 0.16;
    targetBodyYaw = Math.sin(tIdle * 4.8) * 0.22;
    targetBodyY = 0.04 + hop * 0.22;
    targetBodyTiltZ = -pump * 0.085;
    targetRArmX = -2.65 + pump * 0.28;
    targetLArmX = -2.65 - pump * 0.28;
    targetRArmZ = -0.34 - Math.abs(pump) * 0.2;
    targetLArmZ = 0.34 + Math.abs(pump) * 0.2;
    targetRLegX = -hop * 0.32;
    targetLLegX = hop * 0.28;
    targetCapeAngleX = 0.32 + hop * 0.34;
  } else {
    // Periodically play a staggered, collision-free ambient emote while visible
    if (
      entry.emote === 'none' &&
      entry.assignedEmote !== 'none' &&
      nowSec >= entry.nextAmbientEmoteAt &&
      nowMs - lastAmbientEmoteStartedAtMs >= AMBIENT_STAGGER_MS
    ) {
      if (entry.assignedEmote === 'auto') {
        const picked = pickUniqueEmote(entry);
        if (picked) {
          triggerEmote(entry, picked, nowSec, {ambient: true, nowMs});
        } else {
          entry.nextAmbientEmoteAt = nowSec + 1.0 + Math.random() * 0.8;
        }
      } else {
        const active = collectActiveEmotes(entry.id);
        if (!active.has(entry.assignedEmote)) {
          triggerEmote(entry, entry.assignedEmote, nowSec, {ambient: true, nowMs});
        } else {
          // Wait briefly so two cards never perform the exact same emote at the same time
          entry.nextAmbientEmoteAt = nowSec + 0.9 + Math.random() * 0.7;
        }
      }
    }
  }

  if (!activeGlobalMood && entry.emote !== 'none') {
    entry.emoteElapsed += dt;
    const t = entry.emoteElapsed;
    const dur = entry.emoteDuration;
    if (t >= dur) {
      entry.emote = 'none';
      entry.emoteElapsed = 0;
      entry.spinYaw = 0;
    } else {
      const w = smoothEnvelope(t, dur);
      const p = THREE.MathUtils.clamp(t / dur, 0, 1);
      switch (entry.emote) {
        case 'wave': {
          const waveOsc = Math.sin(t * 11.5);
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -2.5, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.34 + waveOsc * 0.34, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.12, w);
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, -0.14 + waveOsc * 0.04, w);
          targetBodyTiltZ = THREE.MathUtils.lerp(targetBodyTiltZ, -0.035, w);
          targetBodyY += Math.abs(Math.sin(t * 5.75)) * 0.025 * w;
          break;
        }
        case 'cheer': {
          const hop = Math.abs(Math.sin(t * 8.2));
          const cheerShake = Math.sin(t * 10.5) * 0.16;
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -2.75, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.26 - cheerShake, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -2.75, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.26 + cheerShake, w);
          targetBodyY += hop * 0.13 * w;
          targetRLegX = THREE.MathUtils.lerp(targetRLegX, -hop * 0.22, w);
          targetLLegX = THREE.MathUtils.lerp(targetLLegX, hop * 0.16, w);
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, -0.12, w);
          break;
        }
        case 'salute': {
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -1.95, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, 0.28, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, 0.08, w);
          targetBodyYaw = THREE.MathUtils.lerp(targetBodyYaw, 0.08, w);
          const nodDip = Math.sin(Math.min(1, t / 0.7) * Math.PI) * 0.1;
          targetHeadPitch += nodDip * w;
          break;
        }
        case 'nod': {
          const doubleNod = Math.sin(t * 11) * 0.24;
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, Math.max(-0.08, doubleNod), w);
          targetBodyY += Math.max(0, doubleNod) * 0.06 * w;
          break;
        }
        case 'tilt': {
          const tiltSide = t < dur * 0.52 ? 0.3 : -0.24;
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, tiltSide, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.14, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.14, w);
          break;
        }
        case 'shrug': {
          const lift = Math.sin(p * Math.PI);
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -0.45, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.58 * lift - 0.1, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -0.45, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.58 * lift + 0.1, w);
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, 0.16, w);
          targetBodyY += lift * 0.03 * w;
          break;
        }
        case 'dance': {
          const beat = Math.sin(t * 7.8);
          const doubleBeat = Math.abs(Math.sin(t * 7.8));
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -1.6 + beat * 1.0, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -1.6 - beat * 1.0, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.28 - doubleBeat * 0.18, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.28 + doubleBeat * 0.18, w);
          targetRLegX = THREE.MathUtils.lerp(targetRLegX, beat * 0.34, w);
          targetLLegX = THREE.MathUtils.lerp(targetLLegX, -beat * 0.34, w);
          targetBodyYaw = THREE.MathUtils.lerp(targetBodyYaw, beat * 0.32, w);
          targetBodyTiltZ = THREE.MathUtils.lerp(targetBodyTiltZ, -beat * 0.09, w);
          targetBodyY += doubleBeat * 0.08 * w;
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, beat * 0.16, w);
          break;
        }
        case 'dab': {
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -1.7, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, 0.92, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -1.85, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 1.15, w);
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, 0.32, w);
          targetHeadYaw = THREE.MathUtils.lerp(targetHeadYaw, -0.45, w);
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, -0.22, w);
          targetBodyTiltZ = THREE.MathUtils.lerp(targetBodyTiltZ, -0.1, w);
          targetBodyYaw = THREE.MathUtils.lerp(targetBodyYaw, -0.18, w);
          break;
        }
        case 'jump': {
          const arc = Math.sin(p * Math.PI);
          const airborne = Math.pow(arc, 0.85);
          targetBodyY += airborne * 0.28 * w;
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -1.9 * airborne, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -1.9 * airborne, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.52 * airborne, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.52 * airborne, w);
          targetRLegX = THREE.MathUtils.lerp(targetRLegX, -0.32 * airborne, w);
          targetLLegX = THREE.MathUtils.lerp(targetLLegX, 0.28 * airborne, w);
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, -0.14 * airborne, w);
          break;
        }
        case 'bow': {
          const dip = Math.sin(p * Math.PI);
          targetBodyPitchX = THREE.MathUtils.lerp(targetBodyPitchX, 0.38 * dip, w);
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, 0.28 * dip, w);
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -0.95 * dip, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, 0.55 * dip, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, 0.25 * dip, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.2 * dip, w);
          targetBodyY -= dip * 0.04 * w;
          break;
        }
        case 'spin': {
          const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          targetSpinYaw = eased * Math.PI * 2;
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.55, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.55, w);
          targetBodyY += Math.sin(p * Math.PI) * 0.07 * w;
          break;
        }
        case 'clap': {
          const clapOsc = Math.abs(Math.sin(t * 12));
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -1.45, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -1.45, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, 0.34 - clapOsc * 0.22, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, -0.34 + clapOsc * 0.22, w);
          targetBodyY += (1 - clapOsc) * 0.03 * w;
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, 0.04 + (1 - clapOsc) * 0.06, w);
          break;
        }
        case 'flex': {
          const pulse = Math.sin(t * 7) * 0.08;
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -1.55, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -1.55, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.92 - pulse, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.92 + pulse, w);
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, -0.1, w);
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, -0.1, w);
          targetBodyY += 0.03 * w;
          break;
        }
        case 'peace': {
          const sway = Math.sin(t * 4.8) * 0.06;
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -2.25, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.42 + sway, w);
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, 0.14, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.26, w);
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, 0.22, w);
          targetBodyTiltZ = THREE.MathUtils.lerp(targetBodyTiltZ, 0.08, w);
          targetRLegX = THREE.MathUtils.lerp(targetRLegX, -0.14, w);
          break;
        }
        case 'think': {
          const subtle = Math.sin(t * 3.6) * 0.05;
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -1.55, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, 0.42, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -0.45, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.32, w);
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, -0.12 + subtle, w);
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, 0.16, w);
          targetHeadYaw = THREE.MathUtils.lerp(targetHeadYaw, -0.34, w);
          break;
        }
      }
    }
  }

  if (!activeGlobalMood && entry.emote === 'jump') {
    targetCapeAngleX = 0.42;
  } else if (!activeGlobalMood && entry.emote === 'spin') {
    targetCapeAngleX = 0.56;
  } else if (!activeGlobalMood && entry.emote === 'dance') {
    targetCapeAngleX = 0.28 + Math.abs(Math.sin(tIdle * 7.8)) * 0.14;
  }

  const moodActive = activeGlobalMood !== null;
  const headSpeed = entry.hovered || moodActive ? 13 : 8.5;
  const limbSpeed = entry.emote !== 'none' || moodActive ? 15 : 7.5;
  entry.spinYaw =
    !moodActive && entry.emote === 'spin'
      ? targetSpinYaw
      : THREE.MathUtils.damp(entry.spinYaw, 0, 12, dt);
  entry.headYaw = THREE.MathUtils.damp(entry.headYaw, targetHeadYaw, headSpeed, dt);
  entry.headPitch = THREE.MathUtils.damp(entry.headPitch, targetHeadPitch, headSpeed, dt);
  entry.headRoll = THREE.MathUtils.damp(entry.headRoll, targetHeadRoll, headSpeed, dt);
  entry.bodyYaw = THREE.MathUtils.damp(entry.bodyYaw, targetBodyYaw, 7.5, dt);
  entry.bodyPitchX = THREE.MathUtils.damp(entry.bodyPitchX, targetBodyPitchX, 9, dt);
  entry.bodyY = THREE.MathUtils.damp(entry.bodyY, targetBodyY, 13, dt);
  entry.bodyTiltZ = THREE.MathUtils.damp(entry.bodyTiltZ, targetBodyTiltZ, 8.5, dt);
  entry.rArmX = THREE.MathUtils.damp(entry.rArmX, targetRArmX, limbSpeed, dt);
  entry.rArmZ = THREE.MathUtils.damp(entry.rArmZ, targetRArmZ, limbSpeed, dt);
  entry.lArmX = THREE.MathUtils.damp(entry.lArmX, targetLArmX, limbSpeed, dt);
  entry.lArmZ = THREE.MathUtils.damp(entry.lArmZ, targetLArmZ, limbSpeed, dt);
  entry.rLegX = THREE.MathUtils.damp(entry.rLegX, targetRLegX, limbSpeed, dt);
  entry.lLegX = THREE.MathUtils.damp(entry.lLegX, targetLLegX, limbSpeed, dt);
  entry.capeAngleX = THREE.MathUtils.damp(entry.capeAngleX, targetCapeAngleX, 9, dt);
  entry.moneyEyesScale = THREE.MathUtils.damp(
    entry.moneyEyesScale,
    targetMoneyEyes,
    activeGlobalMood === 'money' ? 18 : 14,
    dt,
  );
}

function afterSoftwareDraw(shared: SharedRenderContext, cb: () => void) {
  const gl = shared.renderer.getContext() as WebGL2RenderingContext;
  loopUsingTimeout = true;
  if (typeof gl.fenceSync !== 'function') {
    loopFrameId = window.setTimeout(cb, 80);
    return;
  }
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  const poll = () => {
    if (!loopActive) {
      if (sync) gl.deleteSync(sync);
      return;
    }
    const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
    if (state === gl.UNSIGNALED) {
      loopFrameId = window.setTimeout(poll, 5);
    } else {
      if (sync) gl.deleteSync(sync);
      loopFrameId = window.setTimeout(cb, 80);
    }
  };
  loopFrameId = window.setTimeout(poll, 5);
}

function runLoopTick() {
  if (!loopActive) return;
  const shared = getSharedRenderContext();
  if (!shared || entries.size === 0) {
    loopActive = false;
    return;
  }

  const nowMs = performance.now();
  const nowSec = nowMs / 1000;
  const dt = Math.min(0.08, Math.max(0.001, (nowMs - lastLoopTimeMs) / 1000));
  lastLoopTimeMs = nowMs;

  const motionScale = prefersReducedMotion() ? 0.55 : 1;
  let renderedAny = false;

  for (const entry of entries) {
    if (!entry.visible && !entry.needsStaticDraw) continue;
    stepEntryPose(entry, dt, nowSec, nowMs, motionScale);
    entry.needsStaticDraw = false;
    renderEntryFrame(shared, entry, nowSec);
    renderedAny = true;
  }

  if (shared.isSoftwareGl && renderedAny) {
    afterSoftwareDraw(shared, runLoopTick);
  } else {
    loopUsingTimeout = false;
    loopFrameId = window.requestAnimationFrame(runLoopTick);
  }
}

function ensureAnimationLoop() {
  if (loopActive || entries.size === 0 || typeof window === 'undefined') return;
  loopActive = true;
  loopUsingTimeout = false;
  lastLoopTimeMs = performance.now();
  loopFrameId = window.requestAnimationFrame(runLoopTick);
}

function stopAnimationLoopIfIdle() {
  if (entries.size > 0) return;
  loopActive = false;
  if (loopUsingTimeout) {
    window.clearTimeout(loopFrameId);
  } else {
    window.cancelAnimationFrame(loopFrameId);
  }
  loopUsingTimeout = false;
}

function render2DFallbackBody(skin: MinecraftSkinData): string | null {
  try {
    const src = skin.canvas;
    const isSlim = skin.variant === 'slim';
    const armW = isSlim ? 3 : 4;
    const totalW = 8 + armW * 2;
    const totalH = 32;
    const scale = 8;

    const canvas = document.createElement('canvas');
    canvas.width = totalW * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;

    const blit = (
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx: number,
      dy: number,
    ) => {
      ctx.drawImage(src, sx, sy, sw, sh, dx * scale, dy * scale, sw * scale, sh * scale);
    };

    blit(8, 8, 8, 8, armW, 0);
    blit(20, 20, 8, 12, armW, 8);
    blit(44, 20, armW, 12, 0, 8);
    blit(36, 52, armW, 12, armW + 8, 8);
    blit(4, 20, 4, 12, armW, 20);
    blit(20, 52, 4, 12, armW + 4, 20);

    if (src.height >= 64) {
      blit(40, 8, 8, 8, armW, 0);
      blit(20, 36, 8, 12, armW, 8);
      blit(44, 36, armW, 12, 0, 8);
      blit(52, 52, armW, 12, armW + 8, 8);
      blit(4, 36, 4, 12, armW, 20);
      blit(4, 52, 4, 12, armW + 4, 20);
    }

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function buildCacheKey(uuid?: string | null, username?: string | null): string {
  const cleanUuid = (uuid ?? '').trim().toLowerCase().replace(/-/g, '');
  const cleanName = (username ?? '').trim().toLowerCase();
  return cleanUuid ? `uuid:${cleanUuid}:cape=1` : `user:${cleanName}:cape=1`;
}

export function TeamSkinRender({
  minecraftUsername,
  minecraftUuid,
  displayName,
  emoteKey = 'auto',
}: {
  minecraftUsername: string;
  minecraftUuid?: string | null;
  displayName: string;
  emoteKey?: TeamEmotePreference;
}) {
  const normalizedEmoteKey = normalizeTeamEmotePreference(emoteKey);
  const cacheKey = buildCacheKey(minecraftUuid, minecraftUsername);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const entryRef = useRef<AnimatedSkinEntry | null>(null);
  const emoteKeyRef = useRef<TeamEmotePreference>(normalizedEmoteKey);
  emoteKeyRef.current = normalizedEmoteKey;
  const [skinData, setSkinData] = useState<MinecraftSkinData | null>(
    () => SKIN_DATA_CACHE.get(cacheKey) ?? null,
  );
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean>(false);

  // Sync emote preference changes live without tearing down the character rig
  useEffect(() => {
    const entry = entryRef.current;
    if (!entry) return;
    entry.assignedEmote = normalizedEmoteKey;
    if (normalizedEmoteKey === 'none') {
      entry.emote = 'none';
      entry.emoteElapsed = 0;
      entry.spinYaw = 0;
    } else if (normalizedEmoteKey !== 'auto') {
      const nowSec = performance.now() / 1000;
      const active = collectActiveEmotes(entry.id);
      if (!active.has(normalizedEmoteKey)) {
        triggerEmote(entry, normalizedEmoteKey, nowSec);
      } else {
        entry.nextAmbientEmoteAt = nowSec + 0.8;
      }
    }
  }, [normalizedEmoteKey]);

  useEffect(() => {
    const cached = SKIN_DATA_CACHE.get(cacheKey);
    if (cached) {
      setSkinData(cached);
      return;
    }

    let cancelled = false;
    setSkinData(null);
    setFallbackUrl(null);
    setReady(false);

    fetchMinecraftSkinByProfile({
      uuid: minecraftUuid,
      username: minecraftUsername,
      includeCape: true,
    })
      .then((resolved) => {
        if (cancelled) return;
        if (resolved.source !== 'fallback') {
          SKIN_DATA_CACHE.set(cacheKey, resolved);
        }
        setSkinData(resolved);
      })
      .catch(() => {
        // Leave clean card background when unavailable
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, minecraftUuid, minecraftUsername]);

  useEffect(() => {
    if (!skinData) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const shared = getSharedRenderContext();
    const ctx = canvas.getContext('2d');
    if (!shared || !ctx) {
      const url = render2DFallbackBody(skinData);
      if (url) {
        setFallbackUrl(url);
        setReady(true);
      }
      return;
    }

    let rig: MinecraftCharacterRig | null = null;
    try {
      rig = createMinecraftCharacterRig(skinData);
    } catch {
      const url = render2DFallbackBody(skinData);
      if (url) {
        setFallbackUrl(url);
        setReady(true);
      }
      return;
    }

    const {mesh: moneyEyesMesh, material: moneyEyesMat} = attachMoneyEyesToRig(rig);

    const nowSec = performance.now() / 1000;
    const id = nextEntryId++;
    const entry: AnimatedSkinEntry = {
      id,
      canvas,
      ctx,
      rig,
      moneyEyesMesh,
      moneyEyesMat,
      visible: true,
      hovered: false,
      phaseOffset: id * 1.37,
      assignedEmote: emoteKeyRef.current,
      emote: 'none',
      lastEmote: 'none',
      emoteElapsed: 0,
      emoteDuration: 0,
      emoteCycleIndex: id % TEAM_EMOTE_KEYS.length,
      nextAmbientEmoteAt: nowSec + 1.2 + (id % 6) * 1.15 + Math.random() * 1.0,
      spinYaw: 0,
      headYaw: -0.2,
      headPitch: 0,
      headRoll: 0,
      bodyYaw: 0,
      bodyPitchX: 0,
      bodyY: 0,
      bodyTiltZ: 0,
      rArmX: 0.06,
      rArmZ: -0.04,
      lArmX: -0.06,
      lArmZ: 0.04,
      rLegX: -0.025,
      lLegX: 0.025,
      capeAngleX: 0.14,
      moneyEyesScale: 0,
      needsStaticDraw: true,
    };

    entryRef.current = entry;
    entries.add(entry);
    ensurePointerListeners();
    ensureMoodSubscription();
    renderEntryFrame(shared, entry, nowSec);
    setReady(true);
    ensureAnimationLoop();

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (items) => {
          const item = items[0];
          if (!item) return;
          entry.visible = item.isIntersecting;
          if (entry.visible) {
            entry.needsStaticDraw = true;
            ensureAnimationLoop();
          }
        },
        {threshold: 0.05},
      );
      observer.observe(canvas);
    }

    return () => {
      observer?.disconnect();
      entries.delete(entry);
      if (entryRef.current === entry) {
        entryRef.current = null;
      }
      entry.rig.headPivot.remove(entry.moneyEyesMesh);
      entry.moneyEyesMat.dispose();
      entry.rig.dispose();
      stopAnimationLoopIfIdle();
      removePointerListenersIfIdle();
    };
  }, [skinData]);

  const handlePointerEnter = () => {
    const entry = entryRef.current;
    if (!entry) return;
    entry.hovered = true;
    if (entry.emote === 'none' && entry.assignedEmote !== 'none') {
      const preferred =
        entry.assignedEmote !== 'auto'
          ? [entry.assignedEmote, ...HOVER_GREETING_CANDIDATES]
          : HOVER_GREETING_CANDIDATES;
      const picked = pickUniqueEmote(entry, preferred);
      if (picked) {
        triggerEmote(entry, picked, performance.now() / 1000);
      }
    }
  };

  const handlePointerLeave = () => {
    const entry = entryRef.current;
    if (!entry) return;
    entry.hovered = false;
  };

  const handleClick = () => {
    const entry = entryRef.current;
    if (!entry) return;
    const active = collectActiveEmotes(entry.id);
    for (let step = 0; step < TEAM_EMOTE_KEYS.length; step += 1) {
      const candidate = TEAM_EMOTE_KEYS[(entry.emoteCycleIndex + step) % TEAM_EMOTE_KEYS.length];
      if (!active.has(candidate) && candidate !== entry.emote) {
        entry.emoteCycleIndex = (entry.emoteCycleIndex + step + 1) % TEAM_EMOTE_KEYS.length;
        triggerEmote(entry, candidate, performance.now() / 1000);
        return;
      }
    }
  };

  if (fallbackUrl) {
    return (
      <img
        src={fallbackUrl}
        alt={`${displayName} Minecraft character`}
        loading="eager"
        decoding="async"
        draggable={false}
        className="h-full w-full object-contain px-2 pt-3 pb-1 transition-transform duration-300 select-none group-hover:scale-[1.04]"
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={SNAPSHOT_WIDTH}
      height={SNAPSHOT_HEIGHT}
      role="img"
      aria-label={`${displayName} Minecraft character`}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      className={`h-full w-full cursor-pointer object-contain px-2 pt-2 pb-1 transition-transform duration-300 select-none group-hover:scale-[1.03] ${
        ready ? 'opacity-100' : 'opacity-0'
      }`}
    />
  );
}

export function TeamSkinHeadAvatar({
  minecraftUsername,
  minecraftUuid,
  displayName,
  sizeClassName = 'h-10 w-10',
}: {
  minecraftUsername: string;
  minecraftUuid?: string | null;
  displayName: string;
  sizeClassName?: string;
}) {
  const cacheKey = buildCacheKey(minecraftUuid, minecraftUsername);
  const [src, setSrc] = useState<string | null>(() => HEAD_CACHE.get(cacheKey) ?? null);

  useEffect(() => {
    if (!minecraftUsername.trim() && !minecraftUuid?.trim()) {
      setSrc(null);
      return;
    }
    const cached = HEAD_CACHE.get(cacheKey);
    if (cached) {
      setSrc(cached);
      return;
    }
    let cancelled = false;
    fetchMinecraftSkinByProfile({
      uuid: minecraftUuid,
      username: minecraftUsername,
      includeCape: false,
    })
      .then((skin) => {
        if (cancelled) return;
        const headUrl = renderSkinHeadThumbnailDataUrl(skin.canvas, 64);
        if (headUrl) {
          if (skin.source !== 'fallback') {
            HEAD_CACHE.set(cacheKey, headUrl);
          }
          setSrc(headUrl);
        }
      })
      .catch(() => {
        // Keep clean initial container
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, minecraftUuid, minecraftUsername]);

  return (
    <div
      className={`${sizeClassName} shrink-0 overflow-hidden rounded-lg border border-slate-900/10 bg-[#19191D] dark:border-white/12`}
    >
      {src ? (
        <img
          src={src}
          alt={displayName}
          className="h-full w-full object-cover [image-rendering:pixelated]"
          draggable={false}
        />
      ) : null}
    </div>
  );
}
