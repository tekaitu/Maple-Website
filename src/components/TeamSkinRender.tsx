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

import {
  advanceTeamPoseState,
  computeTeamPoseTargets,
  createInitialTeamPoseState,
  TEAM_AMBIENT_STAGGER_MS,
  TEAM_BASE_HEAD_YAW,
  TEAM_CALM_AMBIENT_CANDIDATES,
  TEAM_CAMERA_POS,
  TEAM_CAMERA_TARGET,
  TEAM_EMOTE_DURATION_SEC,
  TEAM_HOVER_GREETING_CANDIDATES,
  TEAM_SKIN_PIXEL_SCALE,
  type TeamEmoteKind,
  type TeamPoseState,
} from '../lib/teamSkinAnimation';

const HEAD_CACHE = new Map<string, string>();
const SKIN_DATA_CACHE = new Map<string, MinecraftSkinData>();

const SNAPSHOT_WIDTH = 280;
const SNAPSHOT_HEIGHT = 350;
const LOW_RES_WIDTH = 208;
const LOW_RES_HEIGHT = 260;
const IDLE_FRAME_INTERVAL_NORMAL_MS = 33;
const IDLE_FRAME_INTERVAL_LOW_POWER_MS = 46;
const IDLE_FRAME_INTERVAL_REDUCED_MS = 68;
const SLOW_EMA_THRESHOLD_MS = 24;
const FAST_EMA_THRESHOLD_MS = 11;
const PLINTH_TOP_Y = 0.22;
const POINTER_FRESH_WINDOW_MS = 1400;

interface SharedRenderContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  contactShadow: THREE.Mesh;
  contactShadowMat: THREE.MeshBasicMaterial;
  isSoftwareGl: boolean;
  isLowPower: boolean;
  renderWidth: number;
  renderHeight: number;
  usingLowRes: boolean;
}

interface MoneyEyesRigController {
  group: THREE.Group;
  leftEye: THREE.Group;
  rightEye: THREE.Group;
}

interface AnimatedSkinEntry {
  id: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  rig: MinecraftCharacterRig;
  moneyEyes: MoneyEyesRigController;
  visible: boolean;
  hovered: boolean;
  idleOnly: boolean;
  cameraZoom: number;
  phaseOffset: number;
  assignedEmote: TeamEmotePreference;
  emote: TeamEmoteKind;
  lastEmote: TeamEmoteKind;
  emoteElapsed: number;
  emoteDuration: number;
  emoteCycleIndex: number;
  nextAmbientEmoteAt: number;
  neighborLookDir: number;
  neighborRoleIndex: number;
  pose: TeamPoseState;
  needsStaticDraw: boolean;
  lastStepMs: number;
  rectLeft: number;
  rectTop: number;
  rectWidth: number;
  rectHeight: number;
}

interface SharedMoneyEyes3DAssets {
  bezelGeo: THREE.ExtrudeGeometry;
  dollarGeo: THREE.BufferGeometry;
  bezelMat: THREE.MeshStandardMaterial;
  dollarMat: THREE.MeshStandardMaterial;
}

let sharedCtx: SharedRenderContext | null | undefined = undefined;
let nextEntryId = 1;
const entries = new Set<AnimatedSkinEntry>();
const reusableActiveEmotes = new Set<TeamEmoteKey>();
let loopActive = false;
let loopFrameId = 0;
let loopUsingTimeout = false;
let lastAmbientEmoteStartedAtMs = 0;
let lastNeighborScanMs = 0;
let rectsDirty = true;
let listenersBound = false;
let moodListening = false;
let activeGlobalMood: TeamReactionMood | null = null;
let sharedMoneyEyes3D: SharedMoneyEyes3DAssets | null = null;
let emaFrameCostMs = 6;
let fastFrameStreak = 0;
let reducedMotionMedia: MediaQueryList | null = null;
let reducedMotionCached = false;

interface MoodParticleSprites {
  dollarGreen: HTMLCanvasElement;
  dollarGold: HTMLCanvasElement;
  sparkBlurple: HTMLCanvasElement;
  sparkAmber: HTMLCanvasElement;
}
let cachedParticleSprites: MoodParticleSprites | null = null;

const SKIN_PIXEL_SCALE = TEAM_SKIN_PIXEL_SCALE;

const pointerState = {
  x: 0,
  y: 0,
  active: false,
  lastMoveMs: 0,
};

function syncReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  if (!reducedMotionMedia) {
    reducedMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionCached = reducedMotionMedia.matches;
    if (typeof reducedMotionMedia.addEventListener === 'function') {
      reducedMotionMedia.addEventListener('change', (ev) => {
        reducedMotionCached = ev.matches;
      });
    }
  }
}

function detectLowPowerDevice(isSoftwareGl: boolean): boolean {
  if (isSoftwareGl) return true;
  if (typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency || 8;
  const nav = navigator as {
    deviceMemory?: number;
    connection?: {saveData?: boolean};
  };
  const memory = nav.deviceMemory ?? 8;
  const saveData = nav.connection?.saveData === true;
  return saveData || cores <= 4 || memory <= 4;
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

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.2)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function getSharedRenderContext(): SharedRenderContext | null {
  if (sharedCtx !== undefined) return sharedCtx;
  try {
    syncReducedMotion();
    const isSoftwareGl = detectSoftwareGl();
    const isLowPower = detectLowPowerDevice(isSoftwareGl);
    const startLowRes = isLowPower;
    const renderWidth = startLowRes ? LOW_RES_WIDTH : SNAPSHOT_WIDTH;
    const renderHeight = startLowRes ? LOW_RES_HEIGHT : SNAPSHOT_HEIGHT;

    const canvas = document.createElement('canvas');
    canvas.width = renderWidth;
    canvas.height = renderHeight;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isSoftwareGl && !isLowPower,
      alpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    });
    renderer.setSize(renderWidth, renderHeight, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xfff7f0, 0x3a3a48, 1.58);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.48);
    keyLight.position.set(2.4, 3.8, 4.4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffcfb3, 0.62);
    rimLight.position.set(-3.0, 2.2, -2.5);
    scene.add(rimLight);

    // Subtle soft radial contact shadow anchored at floor level so feet feel grounded.
    const contactShadowGeo = new THREE.CircleGeometry(0.68, 24);
    contactShadowGeo.rotateX(-Math.PI / 2);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.position.set(0, PLINTH_TOP_Y + 0.001, 0);
    contactShadow.scale.set(1.05, 1, 0.76);
    scene.add(contactShadow);

    // Balanced 3/4 portrait camera with comfortable headroom for waves/hops
    const camera = new THREE.PerspectiveCamera(29, SNAPSHOT_WIDTH / SNAPSHOT_HEIGHT, 0.1, 20);
    camera.position.set(TEAM_CAMERA_POS.x, TEAM_CAMERA_POS.y, TEAM_CAMERA_POS.z);
    camera.lookAt(TEAM_CAMERA_TARGET.x, TEAM_CAMERA_TARGET.y, TEAM_CAMERA_TARGET.z);

    sharedCtx = {
      renderer,
      scene,
      camera,
      contactShadow,
      contactShadowMat,
      isSoftwareGl,
      isLowPower,
      renderWidth,
      renderHeight,
      usingLowRes: startLowRes,
    };
    return sharedCtx;
  } catch {
    sharedCtx = null;
    return null;
  }
}

function setSharedRenderResolution(shared: SharedRenderContext, lowRes: boolean) {
  if (shared.usingLowRes === lowRes) return;
  const w = lowRes ? LOW_RES_WIDTH : SNAPSHOT_WIDTH;
  const h = lowRes ? LOW_RES_HEIGHT : SNAPSHOT_HEIGHT;
  shared.usingLowRes = lowRes;
  shared.renderWidth = w;
  shared.renderHeight = h;
  shared.renderer.setSize(w, h, false);
}

function create3DDollarBufferGeometry(): THREE.BufferGeometry {
  // Crisp 5x7 voxel-style dollar emblem merged into a single low-poly BufferGeometry
  const pattern = [
    '..#..',
    '.####',
    '#.#..',
    '.###.',
    '..#.#',
    '####.',
    '..#..',
  ];
  const cellW = 0.0175;
  const cellH = 0.0165;
  const depth = 0.026;
  const rows = pattern.length;
  const cols = pattern[0].length;
  const offsetX = ((cols - 1) * cellW) / 2;
  const offsetY = ((rows - 1) * cellH) / 2;

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let vertOffset = 0;

  const addBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const faces: Array<{n: [number, number, number]; v: [number, number, number][]}> = [
      // Front (+Z)
      {n: [0, 0, 1], v: [[cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz]]},
      // Back (-Z)
      {n: [0, 0, -1], v: [[cx + hx, cy - hy, cz - hz], [cx - hx, cy - hy, cz - hz], [cx - hx, cy + hy, cz - hz], [cx + hx, cy + hy, cz - hz]]},
      // Right (+X)
      {n: [1, 0, 0], v: [[cx + hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz - hz], [cx + hx, cy + hy, cz - hz], [cx + hx, cy + hy, cz + hz]]},
      // Left (-X)
      {n: [-1, 0, 0], v: [[cx - hx, cy - hy, cz - hz], [cx - hx, cy - hy, cz + hz], [cx - hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz - hz]]},
      // Top (+Y)
      {n: [0, 1, 0], v: [[cx - hx, cy + hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz]]},
      // Bottom (-Y)
      {n: [0, -1, 0], v: [[cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz + hz], [cx - hx, cy - hy, cz + hz]]},
    ];
    for (const face of faces) {
      for (const p of face.v) {
        positions.push(p[0], p[1], p[2]);
        normals.push(face.n[0], face.n[1], face.n[2]);
      }
      indices.push(
        vertOffset,
        vertOffset + 1,
        vertOffset + 2,
        vertOffset,
        vertOffset + 2,
        vertOffset + 3,
      );
      vertOffset += 4;
    }
  };

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (pattern[r][c] !== '#') continue;
      // Merge horizontal runs in each row to cut triangle count significantly
      let runEnd = c;
      while (runEnd + 1 < cols && pattern[r][runEnd + 1] === '#') {
        runEnd += 1;
      }
      const runLen = runEnd - c + 1;
      const midC = (c + runEnd) / 2;
      const cx = midC * cellW - offsetX;
      const cy = offsetY - r * cellH;
      addBox(cx, cy, depth / 2, runLen * cellW * 1.02, cellH * 1.02, depth);
      c = runEnd;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

function getSharedMoneyEyes3DAssets(): SharedMoneyEyes3DAssets {
  if (sharedMoneyEyes3D) return sharedMoneyEyes3D;

  const w = 0.128;
  const h = 0.132;
  const r = 0.024;
  const hw = w / 2;
  const hh = h / 2;
  const bezelShape = new THREE.Shape();
  bezelShape.moveTo(-hw + r, -hh);
  bezelShape.lineTo(hw - r, -hh);
  bezelShape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  bezelShape.lineTo(hw, hh - r);
  bezelShape.quadraticCurveTo(hw, hh, hw - r, hh);
  bezelShape.lineTo(-hw + r, hh);
  bezelShape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  bezelShape.lineTo(-hw, -hh + r);
  bezelShape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
    depth: 0.011,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 1,
    curveSegments: 2,
  });
  bezelGeo.computeBoundingSphere();

  const dollarGeo = create3DDollarBufferGeometry();
  dollarGeo.computeBoundingSphere();

  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x052e16,
    emissive: 0x064e3b,
    emissiveIntensity: 0.35,
    roughness: 0.3,
    metalness: 0.24,
  });

  const dollarMat = new THREE.MeshStandardMaterial({
    color: 0x4ade80,
    emissive: 0x16a34a,
    emissiveIntensity: 0.55,
    roughness: 0.18,
    metalness: 0.25,
  });

  sharedMoneyEyes3D = {bezelGeo, dollarGeo, bezelMat, dollarMat};
  return sharedMoneyEyes3D;
}

function attachMoneyEyesToRig(rig: MinecraftCharacterRig): MoneyEyesRigController {
  const {bezelGeo, dollarGeo, bezelMat, dollarMat} = getSharedMoneyEyes3DAssets();
  const group = new THREE.Group();
  group.position.set(0, 3.35 * SKIN_PIXEL_SCALE, 4.38 * SKIN_PIXEL_SCALE);
  group.visible = false;

  const makeEye = (xOffset: number) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(xOffset, 0, 0);

    const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
    eyeGroup.add(bezelMesh);

    const dollarMesh = new THREE.Mesh(dollarGeo, dollarMat);
    dollarMesh.scale.setScalar(0.84);
    dollarMesh.position.set(0, 0, 0.012);
    eyeGroup.add(dollarMesh);

    return eyeGroup;
  };

  const leftEye = makeEye(-2.0 * SKIN_PIXEL_SCALE);
  const rightEye = makeEye(2.0 * SKIN_PIXEL_SCALE);
  group.add(leftEye, rightEye);
  rig.headPivot.add(group);
  return {group, leftEye, rightEye};
}

function refreshCachedRects(force = false) {
  if (!force && !rectsDirty) return;
  rectsDirty = false;
  for (const entry of entries) {
    if (!entry.visible) continue;
    const rect = entry.canvas.getBoundingClientRect();
    entry.rectLeft = rect.left;
    entry.rectTop = rect.top;
    entry.rectWidth = rect.width;
    entry.rectHeight = rect.height;
  }
}

function refreshNeighborLayout(nowMs: number, force = false) {
  if (!force && nowMs - lastNeighborScanMs < 220) return;
  lastNeighborScanMs = nowMs;
  refreshCachedRects(force);

  const visibleEntries: Array<{entry: AnimatedSkinEntry; cx: number; cy: number}> = [];
  for (const entry of entries) {
    if (!entry.visible || entry.rectWidth <= 0 || entry.rectHeight <= 0) continue;
    visibleEntries.push({
      entry,
      cx: entry.rectLeft + entry.rectWidth * 0.5,
      cy: entry.rectTop + entry.rectHeight * 0.5,
    });
  }

  // Group into horizontal rows so neighbors on the same row pair up and face each other
  const rows: Array<Array<{entry: AnimatedSkinEntry; cx: number; cy: number}>> = [];
  for (const item of visibleEntries) {
    const matchedRow = rows.find((row) => Math.abs(row[0].cy - item.cy) < 90);
    if (matchedRow) {
      matchedRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  for (const row of rows) {
    row.sort((a, b) => a.cx - b.cx);
    const n = row.length;
    if (n === 1) {
      row[0].entry.neighborLookDir = 0;
      row[0].entry.neighborRoleIndex = 0;
      continue;
    }
    for (let i = 0; i < n; i += 1) {
      const target = row[i].entry;
      target.neighborRoleIndex = i % 2;
      if (i % 2 === 0) {
        // Left member of a pair looks right toward their partner (or left if odd last member)
        target.neighborLookDir = i + 1 < n ? 1 : -1;
      } else {
        // Right member of a pair looks left toward their partner
        target.neighborLookDir = -1;
      }
    }
  }
}

function ensureMoodSubscription() {
  if (moodListening || typeof window === 'undefined') return;
  moodListening = true;
  activeGlobalMood = getActiveTeamReactionMood();
  subscribeTeamReactionMood((mood) => {
    activeGlobalMood = mood;
    rectsDirty = true;
    if (mood === 'excited') {
      refreshNeighborLayout(performance.now(), true);
    }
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
  ensureAnimationLoop();
}

function onGlobalPointerLeave() {
  pointerState.active = false;
}

function onLayoutInvalidated() {
  rectsDirty = true;
}

function onVisibilityChange() {
  if (typeof document === 'undefined') return;
  if (document.hidden) {
    pauseAnimationLoop();
  } else if (entries.size > 0) {
    rectsDirty = true;
    const nowMs = performance.now();
    for (const entry of entries) {
      entry.lastStepMs = nowMs;
      if (entry.visible) entry.needsStaticDraw = true;
    }
    ensureAnimationLoop();
  }
}

function ensureGlobalListeners() {
  if (listenersBound || typeof window === 'undefined') return;
  listenersBound = true;
  window.addEventListener('pointermove', onGlobalPointerMove, {passive: true});
  document.addEventListener('pointerleave', onGlobalPointerLeave, {passive: true});
  window.addEventListener('scroll', onLayoutInvalidated, {passive: true, capture: true});
  window.addEventListener('resize', onLayoutInvalidated, {passive: true});
  document.addEventListener('visibilitychange', onVisibilityChange);
}

function removeGlobalListenersIfIdle() {
  if (!listenersBound || entries.size > 0 || typeof window === 'undefined') return;
  listenersBound = false;
  window.removeEventListener('pointermove', onGlobalPointerMove);
  document.removeEventListener('pointerleave', onGlobalPointerLeave);
  window.removeEventListener('scroll', onLayoutInvalidated, {capture: true});
  window.removeEventListener('resize', onLayoutInvalidated);
  document.removeEventListener('visibilitychange', onVisibilityChange);
}

function collectActiveEmotes(excludeId: number): Set<TeamEmoteKey> {
  reusableActiveEmotes.clear();
  for (const other of entries) {
    if (other.id !== excludeId && other.emote !== 'none') {
      reusableActiveEmotes.add(other.emote);
    }
  }
  return reusableActiveEmotes;
}

function pickUniqueEmote(
  entry: AnimatedSkinEntry,
  preferredCandidates?: readonly TeamEmoteKey[],
  pool: readonly TeamEmoteKey[] = TEAM_EMOTE_KEYS,
): TeamEmoteKey | null {
  const active = collectActiveEmotes(entry.id);

  if (preferredCandidates && preferredCandidates.length > 0) {
    for (const candidate of preferredCandidates) {
      if (!active.has(candidate)) {
        return candidate;
      }
    }
  }

  let freshCount = 0;
  let pickedFresh: TeamEmoteKey | null = null;
  let availCount = 0;
  let pickedAvail: TeamEmoteKey | null = null;
  for (let i = 0; i < pool.length; i += 1) {
    const key = pool[i];
    if (active.has(key)) continue;
    availCount += 1;
    if (Math.random() < 1 / availCount) {
      pickedAvail = key;
    }
    if (key !== entry.lastEmote) {
      freshCount += 1;
      if (Math.random() < 1 / freshCount) {
        pickedFresh = key;
      }
    }
  }

  return pickedFresh ?? pickedAvail;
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
  entry.emoteDuration = TEAM_EMOTE_DURATION_SEC[kind];
  entry.nextAmbientEmoteAt = nowSec + 11.0 + Math.random() * 9.0;
  if (options?.ambient) {
    lastAmbientEmoteStartedAtMs = options.nowMs ?? nowSec * 1000;
  }
}

const MONEY_PARTICLE_SPECS = [
  {bx: 58, by: 96, speed: 1.15, drift: 8, size: 22, phase: 0.0},
  {bx: 224, by: 108, speed: 0.95, drift: -10, size: 20, phase: 1.4},
  {bx: 74, by: 162, speed: 1.3, drift: 6, size: 16, phase: 2.3},
  {bx: 212, by: 158, speed: 1.05, drift: -7, size: 18, phase: 3.1},
] as const;

function renderGlyphSprite(glyph: string, fill: string, shadow?: string): HTMLCanvasElement {
  const size = 40;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 28px "Inter", system-ui, sans-serif';
    if (shadow) {
      g.fillStyle = shadow;
      g.fillText(glyph, size * 0.5 + 1.8, size * 0.5 + 1.8);
    }
    g.fillStyle = fill;
    g.fillText(glyph, size * 0.5, size * 0.5);
  }
  return c;
}

function getMoodParticleSprites(): MoodParticleSprites {
  if (cachedParticleSprites) return cachedParticleSprites;
  cachedParticleSprites = {
    dollarGreen: renderGlyphSprite('$', '#22C55E', '#064E3B'),
    dollarGold: renderGlyphSprite('$', '#FACC15', '#064E3B'),
    sparkBlurple: renderGlyphSprite('✦', '#5865F2'),
    sparkAmber: renderGlyphSprite('✦', '#F59E0B'),
  };
  return cachedParticleSprites;
}

function drawMoodParticles(
  ctx: CanvasRenderingContext2D,
  entry: AnimatedSkinEntry,
  nowSec: number,
) {
  if (entry.idleOnly || !activeGlobalMood) return;
  const sprites = getMoodParticleSprites();
  const t = nowSec + entry.phaseOffset * 0.7;

  if (activeGlobalMood === 'money') {
    for (let i = 0; i < MONEY_PARTICLE_SPECS.length; i += 1) {
      const s = MONEY_PARTICLE_SPECS[i];
      const cycle = ((t * s.speed + s.phase) % 1.4) / 1.4;
      const alpha = Math.sin(cycle * Math.PI);
      if (alpha <= 0.05) continue;
      const y = s.by - cycle * 56;
      const x = s.bx + Math.sin(t * 3.5 + s.phase) * s.drift;
      const sprite = cycle > 0.5 ? sprites.dollarGreen : sprites.dollarGold;
      const drawSize = s.size * 1.35;
      ctx.globalAlpha = Math.min(1, alpha * 0.95);
      ctx.drawImage(sprite, x - drawSize * 0.5, y - drawSize * 0.5, drawSize, drawSize);
    }
    ctx.globalAlpha = 1;
    return;
  }

  if (activeGlobalMood === 'excited') {
    const side = entry.neighborLookDir === -1 ? 48 : entry.neighborLookDir === 1 ? 232 : 226;
    const p0 = 0.45 + 0.55 * Math.sin(t * 5.4);
    if (p0 >= 0.22) {
      const d0 = 16 * (0.95 + p0 * 0.45);
      ctx.globalAlpha = p0 * 0.88;
      ctx.drawImage(sprites.sparkBlurple, side - d0 * 0.5, 82 - p0 * 10 - d0 * 0.5, d0, d0);
    }
    const p1 = 0.45 + 0.55 * Math.sin(t * 5.4 + 2.2);
    if (p1 >= 0.22) {
      const d1 = 13 * (0.95 + p1 * 0.45);
      const sx1 = side === 48 ? 72 : 206;
      ctx.globalAlpha = p1 * 0.88;
      ctx.drawImage(sprites.sparkAmber, sx1 - d1 * 0.5, 54 - p1 * 10 - d1 * 0.5, d1, d1);
    }
    ctx.globalAlpha = 1;
  }
}

function renderEntryFrame(
  shared: SharedRenderContext,
  entry: AnimatedSkinEntry,
  nowSec = performance.now() / 1000,
) {
  const {rig, pose} = entry;
  rig.root.rotation.y = pose.spinYaw;
  rig.bodyPivot.position.y = pose.bodyY;
  rig.upperBodyPivot.rotation.x = pose.waistPitchX;
  rig.upperBodyPivot.rotation.y = pose.waistYaw;
  rig.upperBodyPivot.rotation.z = pose.waistTiltZ;
  rig.headPivot.rotation.x = pose.headPitch;
  rig.headPivot.rotation.y = pose.headYaw;
  rig.headPivot.rotation.z = pose.headRoll;
  rig.rightArmPivot.rotation.x = pose.rArmX;
  rig.rightArmPivot.rotation.y = pose.rArmY;
  rig.rightArmPivot.rotation.z = pose.rArmZ;
  rig.leftArmPivot.rotation.x = pose.lArmX;
  rig.leftArmPivot.rotation.y = pose.lArmY;
  rig.leftArmPivot.rotation.z = pose.lArmZ;
  rig.rightLegPivot.rotation.x = pose.rLegX;
  rig.rightLegPivot.rotation.z = pose.rLegZ;
  rig.leftLegPivot.rotation.x = pose.lLegX;
  rig.leftLegPivot.rotation.z = pose.lLegZ;
  rig.capePivot.rotation.x = pose.capeAngleX;
  rig.capePivot.rotation.z = pose.capeAngleZ;

  // Contact shadow shrinks and softens slightly as character hops upward
  const liftFactor = Math.max(0.55, 1 - pose.bodyY * 1.35);
  shared.contactShadow.scale.set(1.05 * liftFactor, 1, 0.76 * liftFactor);
  shared.contactShadowMat.opacity = 0.72 * liftFactor;

  const eyesVisible = pose.moneyEyesScale > 0.04;
  entry.moneyEyes.group.visible = eyesVisible;
  if (eyesVisible) {
    const pop = Math.min(1.08, pose.moneyEyesScale);
    const shimmer = Math.sin(nowSec * 5.2 + entry.phaseOffset) * 0.08;
    const zPop = Math.max(0, pop - 0.2) * 0.016;
    entry.moneyEyes.leftEye.scale.setScalar(pop);
    entry.moneyEyes.rightEye.scale.setScalar(pop);
    entry.moneyEyes.leftEye.position.z = zPop;
    entry.moneyEyes.rightEye.position.z = zPop;
    entry.moneyEyes.leftEye.rotation.y = 0.06 + shimmer;
    entry.moneyEyes.rightEye.rotation.y = -0.06 - shimmer;
    entry.moneyEyes.leftEye.rotation.z = shimmer * 0.3;
    entry.moneyEyes.rightEye.rotation.z = -shimmer * 0.3;
  }

  // Apply per-entry camera zoom around TEAM_CAMERA_TARGET (default 1 keeps Team page unchanged)
  const zoom = Math.max(0.75, Math.min(1.6, entry.cameraZoom || 1));
  const targetY = zoom > 1.01 ? 1.11 : TEAM_CAMERA_TARGET.y;
  const dx = TEAM_CAMERA_POS.x - TEAM_CAMERA_TARGET.x;
  const dy = TEAM_CAMERA_POS.y - targetY;
  const dz = TEAM_CAMERA_POS.z - TEAM_CAMERA_TARGET.z;
  shared.camera.position.set(
    TEAM_CAMERA_TARGET.x + dx / zoom,
    targetY + dy / zoom,
    TEAM_CAMERA_TARGET.z + dz / zoom,
  );
  shared.camera.lookAt(TEAM_CAMERA_TARGET.x, targetY, TEAM_CAMERA_TARGET.z);

  shared.scene.add(rig.root);
  shared.renderer.render(shared.scene, shared.camera);
  shared.scene.remove(rig.root);

  entry.ctx.clearRect(0, 0, SNAPSHOT_WIDTH, SNAPSHOT_HEIGHT);
  entry.ctx.drawImage(
    shared.renderer.domElement,
    0,
    0,
    shared.renderWidth,
    shared.renderHeight,
    0,
    0,
    SNAPSHOT_WIDTH,
    SNAPSHOT_HEIGHT,
  );
  drawMoodParticles(entry.ctx, entry, nowSec);
}

function stepEntryPose(
  entry: AnimatedSkinEntry,
  dt: number,
  nowSec: number,
  nowMs: number,
  motionScale: number,
) {
  if (entry.idleOnly) {
    entry.emote = 'none';
    entry.emoteElapsed = 0;
    const targets = computeTeamPoseTargets({
      id: entry.id,
      phaseOffset: entry.phaseOffset,
      assignedEmote: 'none',
      emote: 'none',
      emoteElapsed: 0,
      emoteDuration: 0,
      hovered: false,
      neighborLookDir: 0,
      neighborRoleIndex: 0,
      globalMood: null,
      nowSec,
      dt,
      motionScale,
      pointerNormX: 0,
      pointerNormY: 0,
      pointerTracking: false,
    });
    advanceTeamPoseState(entry.pose, targets, dt, {
      interactive: false,
      moodActive: false,
      emoteActive: false,
    });
    return;
  }

  if (activeGlobalMood === 'excited') {
    refreshNeighborLayout(nowMs);
  } else if (
    !activeGlobalMood &&
    entry.emote === 'none' &&
    entry.assignedEmote !== 'none' &&
    nowSec >= entry.nextAmbientEmoteAt &&
    nowMs - lastAmbientEmoteStartedAtMs >= TEAM_AMBIENT_STAGGER_MS
  ) {
    if (entry.assignedEmote === 'auto') {
      // Favor calm, poised lobby emotes in auto-idle mode (all 15 play on click/assign)
      const picked = pickUniqueEmote(entry, undefined, TEAM_CALM_AMBIENT_CANDIDATES);
      if (picked) {
        triggerEmote(entry, picked, nowSec, {ambient: true, nowMs});
      } else {
        entry.nextAmbientEmoteAt = nowSec + 2.2 + Math.random() * 1.6;
      }
    } else {
      const active = collectActiveEmotes(entry.id);
      if (!active.has(entry.assignedEmote)) {
        triggerEmote(entry, entry.assignedEmote, nowSec, {ambient: true, nowMs});
      } else {
        entry.nextAmbientEmoteAt = nowSec + 1.8 + Math.random() * 1.4;
      }
    }
  }

  if (!activeGlobalMood && entry.emote !== 'none') {
    entry.emoteElapsed += dt;
    if (entry.emoteElapsed >= entry.emoteDuration) {
      entry.emote = 'none';
      entry.emoteElapsed = 0;
    }
  }

  let pointerTracking = false;
  let pointerNormX = 0;
  let pointerNormY = 0;
  const pointerFresh =
    pointerState.active && (entry.hovered || nowMs - pointerState.lastMoveMs < POINTER_FRESH_WINDOW_MS);
  if (pointerFresh && entry.rectWidth > 0 && entry.rectHeight > 0) {
    const cx = entry.rectLeft + entry.rectWidth * 0.5;
    const cy = entry.rectTop + entry.rectHeight * 0.34;
    const dx = pointerState.x - cx;
    const dy = pointerState.y - cy;
    const distSq = dx * dx + dy * dy;
    if (entry.hovered || distSq < 520 * 520) {
      pointerTracking = true;
      pointerNormX = THREE.MathUtils.clamp(dx / 360, -1, 1);
      pointerNormY = THREE.MathUtils.clamp(dy / 320, -1, 1);
    }
  }

  const targets = computeTeamPoseTargets({
    id: entry.id,
    phaseOffset: entry.phaseOffset,
    assignedEmote: entry.assignedEmote,
    emote: entry.emote,
    emoteElapsed: entry.emoteElapsed,
    emoteDuration: entry.emoteDuration,
    hovered: entry.hovered,
    neighborLookDir: entry.neighborLookDir,
    neighborRoleIndex: entry.neighborRoleIndex,
    globalMood: activeGlobalMood,
    nowSec,
    dt,
    motionScale,
    pointerNormX,
    pointerNormY,
    pointerTracking,
  });

  advanceTeamPoseState(entry.pose, targets, dt, {
    interactive: entry.hovered || pointerTracking,
    moodActive: activeGlobalMood !== null,
    emoteActive: !activeGlobalMood && entry.emote !== 'none',
  });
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

function pauseAnimationLoop() {
  if (!loopActive) return;
  loopActive = false;
  if (loopUsingTimeout) {
    window.clearTimeout(loopFrameId);
  } else {
    window.cancelAnimationFrame(loopFrameId);
  }
  loopUsingTimeout = false;
}

function runLoopTick() {
  if (!loopActive) return;
  if (typeof document !== 'undefined' && document.hidden) {
    pauseAnimationLoop();
    return;
  }
  const shared = getSharedRenderContext();
  if (!shared || entries.size === 0) {
    pauseAnimationLoop();
    return;
  }

  const nowMs = performance.now();
  const nowSec = nowMs / 1000;
  const pointerTracking = pointerState.active && nowMs - pointerState.lastMoveMs < POINTER_FRESH_WINDOW_MS;

  // Refresh cached DOM bounds only when scrolled, resized, mounted, or mood changed
  if (rectsDirty && (pointerTracking || activeGlobalMood === 'excited')) {
    refreshCachedRects(false);
  }

  const motionScale = reducedMotionCached ? 0.55 : 1;
  const idleIntervalMs = reducedMotionCached
    ? IDLE_FRAME_INTERVAL_REDUCED_MS
    : shared.usingLowRes || shared.isLowPower
      ? IDLE_FRAME_INTERVAL_LOW_POWER_MS
      : IDLE_FRAME_INTERVAL_NORMAL_MS;

  const passStartMs = performance.now();
  let renderedAny = false;
  let hasActiveEntry = false;

  for (const entry of entries) {
    if (!entry.visible && !entry.needsStaticDraw) continue;
    hasActiveEntry = true;

    const isInteractive =
      entry.needsStaticDraw ||
      entry.hovered ||
      entry.emote !== 'none' ||
      activeGlobalMood !== null ||
      entry.pose.moneyEyesScale > 0.04;

    const elapsedMs = nowMs - entry.lastStepMs;
    if (!isInteractive && !shared.isSoftwareGl && elapsedMs < idleIntervalMs) {
      continue;
    }

    const dt = Math.min(0.08, Math.max(0.001, elapsedMs / 1000));
    entry.lastStepMs = nowMs;
    stepEntryPose(entry, dt, nowSec, nowMs, motionScale);
    entry.needsStaticDraw = false;
    renderEntryFrame(shared, entry, nowSec);
    renderedAny = true;
  }

  // Stop spinning rAF completely when all skin cards are scrolled out of view
  if (!hasActiveEntry) {
    pauseAnimationLoop();
    return;
  }

  // Adaptive resolution feedback loop for sustained slow rendering on lower-end GPUs
  if (!shared.isSoftwareGl && renderedAny) {
    const passDurationMs = performance.now() - passStartMs;
    emaFrameCostMs = emaFrameCostMs * 0.88 + passDurationMs * 0.12;
    if (!shared.usingLowRes && emaFrameCostMs > SLOW_EMA_THRESHOLD_MS) {
      setSharedRenderResolution(shared, true);
      fastFrameStreak = 0;
    } else if (shared.usingLowRes && !shared.isLowPower && emaFrameCostMs < FAST_EMA_THRESHOLD_MS) {
      fastFrameStreak += 1;
      if (fastFrameStreak > 120) {
        setSharedRenderResolution(shared, false);
        fastFrameStreak = 0;
      }
    } else {
      fastFrameStreak = 0;
    }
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
  if (typeof document !== 'undefined' && document.hidden) return;
  loopActive = true;
  loopUsingTimeout = false;
  loopFrameId = window.requestAnimationFrame(runLoopTick);
}

function stopAnimationLoopIfIdle() {
  if (entries.size > 0) return;
  pauseAnimationLoop();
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
  idleOnly = false,
  cameraZoom = 1,
}: {
  minecraftUsername: string;
  minecraftUuid?: string | null;
  displayName: string;
  emoteKey?: TeamEmotePreference;
  idleOnly?: boolean;
  cameraZoom?: number;
}) {
  const normalizedEmoteKey = idleOnly ? 'none' : normalizeTeamEmotePreference(emoteKey);
  const cacheKey = buildCacheKey(minecraftUuid, minecraftUsername);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const entryRef = useRef<AnimatedSkinEntry | null>(null);
  const emoteKeyRef = useRef<TeamEmotePreference>(normalizedEmoteKey);
  emoteKeyRef.current = normalizedEmoteKey;
  const idleOnlyRef = useRef<boolean>(idleOnly);
  idleOnlyRef.current = idleOnly;
  const cameraZoomRef = useRef<number>(cameraZoom);
  cameraZoomRef.current = cameraZoom;
  const [skinData, setSkinData] = useState<MinecraftSkinData | null>(
    () => SKIN_DATA_CACHE.get(cacheKey) ?? null,
  );
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean>(false);

  // Sync emote preference and camera zoom changes live without tearing down the character rig
  useEffect(() => {
    const entry = entryRef.current;
    if (!entry) return;
    entry.idleOnly = idleOnly;
    entry.cameraZoom = cameraZoom;
    entry.assignedEmote = normalizedEmoteKey;
    entry.needsStaticDraw = true;
    if (idleOnly || normalizedEmoteKey === 'none') {
      entry.emote = 'none';
      entry.emoteElapsed = 0;
      entry.pose.spinYaw = 0;
      entry.pose.moneyEyesScale = 0;
    } else if (normalizedEmoteKey !== 'auto') {
      const nowSec = performance.now() / 1000;
      const active = collectActiveEmotes(entry.id);
      if (!active.has(normalizedEmoteKey)) {
        triggerEmote(entry, normalizedEmoteKey, nowSec);
      } else {
        entry.nextAmbientEmoteAt = nowSec + 0.8;
      }
    }
  }, [cameraZoom, idleOnly, normalizedEmoteKey]);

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
      rig = createMinecraftCharacterRig(skinData, {
        castShadow: false,
        receiveShadow: false,
      });
    } catch {
      const url = render2DFallbackBody(skinData);
      if (url) {
        setFallbackUrl(url);
        setReady(true);
      }
      return;
    }

    // Explicit Euler orders eliminate twisted shoulder arcs and unintended head roll
    rig.bodyPivot.rotation.order = 'YXZ';
    rig.upperBodyPivot.rotation.order = 'YXZ';
    rig.headPivot.rotation.order = 'YXZ';
    rig.rightArmPivot.rotation.order = 'ZYX';
    rig.leftArmPivot.rotation.order = 'ZYX';
    rig.rightLegPivot.rotation.order = 'YXZ';
    rig.leftLegPivot.rotation.order = 'YXZ';

    const moneyEyes = attachMoneyEyesToRig(rig);

    const nowMs = performance.now();
    const nowSec = nowMs / 1000;
    const id = nextEntryId++;
    const initialPose = createInitialTeamPoseState();
    initialPose.headYaw = TEAM_BASE_HEAD_YAW;
    const entry: AnimatedSkinEntry = {
      id,
      canvas,
      ctx,
      rig,
      moneyEyes,
      visible: true,
      hovered: false,
      idleOnly: idleOnlyRef.current,
      cameraZoom: cameraZoomRef.current,
      phaseOffset: id * 1.37,
      assignedEmote: emoteKeyRef.current,
      emote: 'none',
      lastEmote: 'none',
      emoteElapsed: 0,
      emoteDuration: 0,
      emoteCycleIndex: id % TEAM_EMOTE_KEYS.length,
      nextAmbientEmoteAt: nowSec + 2.8 + (id % 6) * 2.2 + Math.random() * 2.0,
      neighborLookDir: 0,
      neighborRoleIndex: id % 2,
      pose: initialPose,
      needsStaticDraw: true,
      lastStepMs: nowMs,
      rectLeft: 0,
      rectTop: 0,
      rectWidth: 0,
      rectHeight: 0,
    };

    entryRef.current = entry;
    entries.add(entry);
    rectsDirty = true;
    ensureGlobalListeners();
    ensureMoodSubscription();
    refreshNeighborLayout(nowMs, true);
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
            rectsDirty = true;
            entry.lastStepMs = performance.now();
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
      rectsDirty = true;
      if (entryRef.current === entry) {
        entryRef.current = null;
      }
      entry.rig.headPivot.remove(entry.moneyEyes.group);
      entry.rig.dispose();
      stopAnimationLoopIfIdle();
      removeGlobalListenersIfIdle();
    };
  }, [skinData]);

  const handlePointerEnter = () => {
    const entry = entryRef.current;
    if (!entry || entry.idleOnly) return;
    entry.hovered = true;
    rectsDirty = true;
    if (entry.emote === 'none' && entry.assignedEmote !== 'none') {
      const preferred =
        entry.assignedEmote !== 'auto'
          ? [entry.assignedEmote, ...TEAM_HOVER_GREETING_CANDIDATES]
          : TEAM_HOVER_GREETING_CANDIDATES;
      const picked = pickUniqueEmote(entry, preferred);
      if (picked) {
        triggerEmote(entry, picked, performance.now() / 1000);
      }
    }
    ensureAnimationLoop();
  };

  const handlePointerLeave = () => {
    const entry = entryRef.current;
    if (!entry) return;
    entry.hovered = false;
  };

  const handleClick = () => {
    const entry = entryRef.current;
    if (!entry || entry.idleOnly) return;
    const active = collectActiveEmotes(entry.id);
    for (let step = 0; step < TEAM_EMOTE_KEYS.length; step += 1) {
      const candidate = TEAM_EMOTE_KEYS[(entry.emoteCycleIndex + step) % TEAM_EMOTE_KEYS.length];
      if (!active.has(candidate) && candidate !== entry.emote) {
        entry.emoteCycleIndex = (entry.emoteCycleIndex + step + 1) % TEAM_EMOTE_KEYS.length;
        triggerEmote(entry, candidate, performance.now() / 1000);
        ensureAnimationLoop();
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
        className={`h-full w-full object-contain px-2 pt-3 pb-1 select-none ${
          idleOnly ? '' : 'transition-transform duration-300 group-hover:scale-[1.04]'
        }`}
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
      className={`h-full w-full object-contain select-none ${
        cameraZoom > 1.01 ? 'p-0' : 'px-2 pt-2 pb-1'
      } ${
        idleOnly ? 'cursor-default' : 'cursor-pointer transition-transform duration-300 group-hover:scale-[1.03]'
      } ${ready ? 'opacity-100' : 'opacity-0'}`}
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
