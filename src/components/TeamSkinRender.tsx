import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {
  createMinecraftCharacterRig,
  fetchMinecraftSkinByProfile,
  renderSkinHeadThumbnailDataUrl,
  type MinecraftCharacterRig,
  type MinecraftSkinData,
} from '../lib/minecraftSkin';

const HEAD_CACHE = new Map<string, string>();
const SKIN_DATA_CACHE = new Map<string, MinecraftSkinData>();

const SNAPSHOT_WIDTH = 280;
const SNAPSHOT_HEIGHT = 350;

type TeamEmoteKind = 'none' | 'wave' | 'cheer' | 'salute' | 'nod' | 'tilt' | 'shrug';

const EMOTE_CYCLE: readonly Exclude<TeamEmoteKind, 'none'>[] = [
  'wave',
  'cheer',
  'salute',
  'tilt',
  'shrug',
  'nod',
];

const EMOTE_DURATION_SEC: Record<Exclude<TeamEmoteKind, 'none'>, number> = {
  wave: 1.9,
  cheer: 1.75,
  salute: 1.7,
  nod: 1.25,
  tilt: 2.0,
  shrug: 1.5,
};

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
  visible: boolean;
  hovered: boolean;
  phaseOffset: number;
  emote: TeamEmoteKind;
  emoteElapsed: number;
  emoteDuration: number;
  emoteCycleIndex: number;
  nextAmbientEmoteAt: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  bodyYaw: number;
  bodyY: number;
  bodyTiltZ: number;
  rArmX: number;
  rArmZ: number;
  lArmX: number;
  lArmZ: number;
  rLegX: number;
  lLegX: number;
  needsStaticDraw: boolean;
}

let sharedCtx: SharedRenderContext | null | undefined = undefined;
let nextEntryId = 1;
const entries = new Set<AnimatedSkinEntry>();
let loopActive = false;
let loopFrameId = 0;
let lastLoopTimeMs = 0;
let pointerListening = false;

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

    // Extra vertical headroom so waving and cheering hands stay cleanly inside the card
    const camera = new THREE.PerspectiveCamera(30, SNAPSHOT_WIDTH / SNAPSHOT_HEIGHT, 0.1, 20);
    camera.position.set(-1.18, 1.52, 4.42);
    camera.lookAt(0, 1.18, 0);

    sharedCtx = {renderer, scene, camera, isSoftwareGl};
    return sharedCtx;
  } catch {
    sharedCtx = null;
    return null;
  }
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

function triggerEmote(entry: AnimatedSkinEntry, kind: Exclude<TeamEmoteKind, 'none'>, nowSec: number) {
  entry.emote = kind;
  entry.emoteElapsed = 0;
  entry.emoteDuration = EMOTE_DURATION_SEC[kind];
  entry.nextAmbientEmoteAt = nowSec + 5.5 + Math.random() * 6.5;
}

function renderEntryFrame(shared: SharedRenderContext, entry: AnimatedSkinEntry) {
  const {rig} = entry;
  rig.root.rotation.y = 0;
  rig.bodyPivot.position.y = entry.bodyY;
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

  shared.scene.add(rig.root);
  shared.renderer.clear();
  shared.renderer.render(shared.scene, shared.camera);
  shared.scene.remove(rig.root);

  entry.ctx.clearRect(0, 0, SNAPSHOT_WIDTH, SNAPSHOT_HEIGHT);
  entry.ctx.drawImage(shared.renderer.domElement, 0, 0, SNAPSHOT_WIDTH, SNAPSHOT_HEIGHT);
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
) {
  const tIdle = nowSec + entry.phaseOffset;
  const personality = entry.id % 4;

  // Distinct rhythmic breathing, weight shift, and limb motion per card
  const breath = Math.sin(tIdle * (personality === 2 ? 2.55 : personality === 1 ? 2.15 : 1.75));
  const breathHarmonic = Math.sin(tIdle * 0.95 + entry.phaseOffset * 0.6);
  const weightShift = Math.sin(tIdle * (personality === 0 ? 0.72 : personality === 3 ? 0.64 : 0.88));
  const glanceWave = Math.sin(tIdle * 0.58 + entry.phaseOffset * 1.9);
  const glanceHold = Math.sign(glanceWave) * Math.pow(Math.abs(glanceWave), 0.75);

  // Base alive idle pose facing the viewer
  let targetHeadYaw = -0.2 + glanceHold * (personality === 1 ? 0.2 : 0.12);
  let targetHeadPitch = -0.02 + breath * 0.032 + Math.sin(tIdle * 0.43 + entry.phaseOffset) * 0.035;
  let targetHeadRoll = weightShift * 0.055 + breathHarmonic * 0.03;
  let targetBodyYaw = weightShift * 0.085;
  let targetBodyY = breath * 0.022 + (personality === 2 ? Math.abs(Math.sin(tIdle * 2.55)) * 0.026 : 0);
  let targetBodyTiltZ = -weightShift * 0.028;

  // Relaxed breathing arm float + natural shoulder counter-swing
  const armSway = Math.sin(tIdle * (personality === 2 ? 2.55 : 1.55) + 0.5);
  let targetRArmX =
    (personality === 3 ? -0.1 : 0.07) + armSway * 0.085 + weightShift * 0.05;
  let targetRArmZ = -0.065 - (breath * 0.5 + 0.5) * 0.055;
  let targetLArmX =
    (personality === 3 ? 0.1 : -0.07) - armSway * 0.085 - weightShift * 0.05;
  let targetLArmZ = 0.065 + (breath * 0.5 + 0.5) * 0.055;

  // Subtle alternating foot weight shift / idle bounce
  let targetRLegX = -0.03 + weightShift * 0.065;
  let targetLLegX = 0.03 - weightShift * 0.065;
  if (personality === 2) {
    const bounce = Math.abs(Math.sin(tIdle * 2.55));
    targetRLegX -= bounce * 0.05;
    targetLLegX += bounce * 0.05;
  } else if (personality === 1) {
    targetHeadPitch -= 0.035;
  } else if (personality === 3) {
    targetHeadRoll -= 0.045;
  }

  // Live eye/head tracking toward the cursor while the user watches
  const pointerFresh = pointerState.active && nowMs - pointerState.lastMoveMs < 6000;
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
      targetHeadPitch = THREE.MathUtils.clamp(normY * 0.34 * focusBoost + breath * 0.02, -0.34, 0.4);
      targetBodyYaw = normX * 0.17 * focusBoost + weightShift * 0.03;
      targetHeadRoll = weightShift * 0.035 + normX * -0.05;
    }
  }

  // Periodically play a friendly ambient emote while visible
  if (entry.emote === 'none' && nowSec >= entry.nextAmbientEmoteAt) {
    const nextIdx = Math.floor(Math.random() * EMOTE_CYCLE.length);
    triggerEmote(entry, EMOTE_CYCLE[nextIdx], nowSec);
  }

  if (entry.emote !== 'none') {
    entry.emoteElapsed += dt;
    const t = entry.emoteElapsed;
    const dur = entry.emoteDuration;
    if (t >= dur) {
      entry.emote = 'none';
      entry.emoteElapsed = 0;
    } else {
      const w = smoothEnvelope(t, dur);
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
          const doubleNod = Math.sin(t * 11) * 0.22;
          targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, Math.max(-0.08, doubleNod), w);
          targetBodyY += Math.max(0, doubleNod) * 0.06 * w;
          break;
        }
        case 'tilt': {
          const tiltSide = t < dur * 0.52 ? 0.28 : -0.22;
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, tiltSide, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.14, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.14, w);
          break;
        }
        case 'shrug': {
          const lift = Math.sin(Math.min(1, t / dur) * Math.PI);
          targetRArmX = THREE.MathUtils.lerp(targetRArmX, -0.45, w);
          targetRArmZ = THREE.MathUtils.lerp(targetRArmZ, -0.58 * lift - 0.1, w);
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, -0.45, w);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.58 * lift + 0.1, w);
          targetHeadRoll = THREE.MathUtils.lerp(targetHeadRoll, 0.16, w);
          targetBodyY += lift * 0.03 * w;
          break;
        }
      }
    }
  }

  const headSpeed = entry.hovered ? 12 : 8.5;
  const limbSpeed = entry.emote !== 'none' ? 14 : 7.5;
  entry.headYaw = THREE.MathUtils.damp(entry.headYaw, targetHeadYaw, headSpeed, dt);
  entry.headPitch = THREE.MathUtils.damp(entry.headPitch, targetHeadPitch, headSpeed, dt);
  entry.headRoll = THREE.MathUtils.damp(entry.headRoll, targetHeadRoll, headSpeed, dt);
  entry.bodyYaw = THREE.MathUtils.damp(entry.bodyYaw, targetBodyYaw, 6.5, dt);
  entry.bodyY = THREE.MathUtils.damp(entry.bodyY, targetBodyY, 12, dt);
  entry.bodyTiltZ = THREE.MathUtils.damp(entry.bodyTiltZ, targetBodyTiltZ, 8, dt);
  entry.rArmX = THREE.MathUtils.damp(entry.rArmX, targetRArmX, limbSpeed, dt);
  entry.rArmZ = THREE.MathUtils.damp(entry.rArmZ, targetRArmZ, limbSpeed, dt);
  entry.lArmX = THREE.MathUtils.damp(entry.lArmX, targetLArmX, limbSpeed, dt);
  entry.lArmZ = THREE.MathUtils.damp(entry.lArmZ, targetLArmZ, limbSpeed, dt);
  entry.rLegX = THREE.MathUtils.damp(entry.rLegX, targetRLegX, limbSpeed, dt);
  entry.lLegX = THREE.MathUtils.damp(entry.lLegX, targetLLegX, limbSpeed, dt);
}

function afterSoftwareDraw(shared: SharedRenderContext, cb: () => void) {
  const gl = shared.renderer.getContext() as WebGL2RenderingContext;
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

  const reduced = prefersReducedMotion();
  let renderedAny = false;

  for (const entry of entries) {
    if (!entry.visible && !entry.needsStaticDraw) continue;
    if (reduced && !entry.needsStaticDraw && entry.emote === 'none') continue;
    if (!reduced) {
      stepEntryPose(entry, dt, nowSec, nowMs);
    }
    entry.needsStaticDraw = false;
    renderEntryFrame(shared, entry);
    renderedAny = true;
  }

  if (shared.isSoftwareGl && renderedAny) {
    afterSoftwareDraw(shared, runLoopTick);
  } else {
    loopFrameId = window.requestAnimationFrame(runLoopTick);
  }
}

function ensureAnimationLoop() {
  if (loopActive || entries.size === 0 || typeof window === 'undefined') return;
  loopActive = true;
  lastLoopTimeMs = performance.now();
  loopFrameId = window.requestAnimationFrame(runLoopTick);
}

function stopAnimationLoopIfIdle() {
  if (entries.size > 0) return;
  loopActive = false;
  window.cancelAnimationFrame(loopFrameId);
  window.clearTimeout(loopFrameId);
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
  return cleanUuid ? `uuid:${cleanUuid}` : `user:${cleanName}`;
}

export function TeamSkinRender({
  minecraftUsername,
  minecraftUuid,
  displayName,
}: {
  minecraftUsername: string;
  minecraftUuid?: string | null;
  displayName: string;
}) {
  const cacheKey = buildCacheKey(minecraftUuid, minecraftUsername);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const entryRef = useRef<AnimatedSkinEntry | null>(null);
  const [skinData, setSkinData] = useState<MinecraftSkinData | null>(
    () => SKIN_DATA_CACHE.get(cacheKey) ?? null,
  );
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean>(false);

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
      includeCape: false,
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
      rig = createMinecraftCharacterRig({
        ...skinData,
        capeCanvas: null,
      });
    } catch {
      const url = render2DFallbackBody(skinData);
      if (url) {
        setFallbackUrl(url);
        setReady(true);
      }
      return;
    }

    const nowSec = performance.now() / 1000;
    const id = nextEntryId++;
    const entry: AnimatedSkinEntry = {
      id,
      canvas,
      ctx,
      rig,
      visible: true,
      hovered: false,
      phaseOffset: id * 1.37,
      emote: 'none',
      emoteElapsed: 0,
      emoteDuration: 0,
      emoteCycleIndex: id % EMOTE_CYCLE.length,
      nextAmbientEmoteAt: nowSec + 2.2 + (id % 5) * 1.45 + Math.random() * 2.5,
      headYaw: -0.2,
      headPitch: 0,
      headRoll: 0,
      bodyYaw: 0,
      bodyY: 0,
      bodyTiltZ: 0,
      rArmX: 0.06,
      rArmZ: -0.04,
      lArmX: -0.06,
      lArmZ: 0.04,
      rLegX: -0.025,
      lLegX: 0.025,
      needsStaticDraw: true,
    };

    entryRef.current = entry;
    entries.add(entry);
    ensurePointerListeners();
    renderEntryFrame(shared, entry);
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
      entry.rig.dispose();
      stopAnimationLoopIfIdle();
      removePointerListenersIfIdle();
    };
  }, [skinData]);

  const handlePointerEnter = () => {
    const entry = entryRef.current;
    if (!entry) return;
    entry.hovered = true;
    if (!prefersReducedMotion() && entry.emote === 'none') {
      triggerEmote(entry, 'wave', performance.now() / 1000);
    }
  };

  const handlePointerLeave = () => {
    const entry = entryRef.current;
    if (!entry) return;
    entry.hovered = false;
  };

  const handleClick = () => {
    const entry = entryRef.current;
    if (!entry || prefersReducedMotion()) return;
    const nextKind = EMOTE_CYCLE[entry.emoteCycleIndex % EMOTE_CYCLE.length];
    entry.emoteCycleIndex = (entry.emoteCycleIndex + 1) % EMOTE_CYCLE.length;
    triggerEmote(entry, nextKind, performance.now() / 1000);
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
