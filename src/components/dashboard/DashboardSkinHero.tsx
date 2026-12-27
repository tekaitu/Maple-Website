import {RotateCcw, RotateCw} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {resolveCapeUvLayout, type CapeTextureUvLayout} from '../../../shared/cape';
import {
  computeCapeFrameAtTime,
  loadCapeTextureImage,
  resolveCapeFrameConfig,
  resolveStoreCapePreviewSources,
  type ResolvedCapeFrameConfig,
} from '../../lib/capeLoader';
import {
  createMinecraftCharacterRig,
  fetchMinecraftSkinByProfile,
  type MinecraftCharacterRig,
  type MinecraftSkinData,
} from '../../lib/minecraftSkin';
import {
  advanceTeamPoseState,
  computeTeamPoseTargets,
  createInitialTeamPoseState,
  TEAM_BASE_HEAD_YAW,
  TEAM_CAMERA_POS,
} from '../../lib/teamSkinAnimation';

export interface EquippedCapeInfo {
  cosmeticId: string;
  cosmeticName: string;
  textureUrl: string | null;
}

interface DashboardSkinHeroProps {
  minecraftUsername: string;
  minecraftUuid?: string | null;
  displayName: string;
  equippedCape?: EquippedCapeInfo | null;
}

interface AnimatedCapeState {
  image: HTMLImageElement;
  frameCanvas: HTMLCanvasElement;
  frameCtx: CanvasRenderingContext2D | null;
  config: ResolvedCapeFrameConfig;
  layout: CapeTextureUvLayout;
  elapsedMs: number;
  currentIdx: number;
}

const SKIN_DATA_CACHE = new Map<string, MinecraftSkinData>();
const PLINTH_TOP_Y = 0.22;
const HERO_CAMERA_TARGET = {x: 0, y: 1.11, z: 0} as const;
const HERO_CAMERA_ZOOM = 1.16;
const MAX_BACKING_WIDTH = 960;
const MAX_BACKING_HEIGHT = 1150;

const DEFAULT_DX = (TEAM_CAMERA_POS.x - HERO_CAMERA_TARGET.x) / HERO_CAMERA_ZOOM;
const DEFAULT_DY = (TEAM_CAMERA_POS.y - HERO_CAMERA_TARGET.y) / HERO_CAMERA_ZOOM;
const DEFAULT_DZ = (TEAM_CAMERA_POS.z - HERO_CAMERA_TARGET.z) / HERO_CAMERA_ZOOM;
const DEFAULT_DISTANCE = Math.hypot(DEFAULT_DX, DEFAULT_DY, DEFAULT_DZ);
const DEFAULT_YAW = Math.atan2(DEFAULT_DX, DEFAULT_DZ);
const DEFAULT_PITCH = Math.asin(Math.max(-1, Math.min(1, DEFAULT_DY / DEFAULT_DISTANCE)));

const PITCH_MIN = -0.35;
const PITCH_MAX = 0.45;
const YAW_SENSITIVITY = 0.0085;
const PITCH_SENSITIVITY = 0.006;
const ROTATED_THRESHOLD_RAD = 0.12;

function normalizeAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function buildCacheKey(uuid?: string | null, username?: string | null): string {
  const cleanUuid = (uuid ?? '').trim().toLowerCase().replace(/-/g, '');
  const cleanName = (username ?? '').trim().toLowerCase();
  return cleanUuid ? `uuid:${cleanUuid}:cape=1` : `user:${cleanName}:cape=1`;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.18)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function render2DFallbackBody(skin: MinecraftSkinData): string | null {
  try {
    const src = skin.canvas;
    const isSlim = skin.variant === 'slim';
    const armW = isSlim ? 3 : 4;
    const totalW = 8 + armW * 2;
    const totalH = 32;
    const scale = 12;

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

function drawCapeFrameToCanvas(anim: AnimatedCapeState, frameIdx: number): boolean {
  const ctx = anim.frameCtx;
  if (!ctx) return false;
  const clamped = Math.max(0, Math.min(anim.config.frameCount - 1, frameIdx));
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, anim.config.frameWidth, anim.config.frameHeight);
  ctx.drawImage(
    anim.image,
    0,
    clamped * anim.config.frameHeight,
    anim.config.frameWidth,
    anim.config.frameHeight,
    0,
    0,
    anim.config.frameWidth,
    anim.config.frameHeight,
  );
  return true;
}

/**
 * Dedicated HiDPI antialiased 3D character renderer for the Dashboard hero card.
 * Renders the player's currently equipped Maple cape (static or animated spritesheet,
 * falling back cleanly to their Mojang/Minecraft cape) and supports smooth pointer
 * drag-to-orbit around the full 360° character with inertia and double-click/button reset.
 * Body pose remains strictly idle-only (no emotes, waves, or pointer-tracking head turn).
 */
export function DashboardSkinHero({
  minecraftUsername,
  minecraftUuid,
  displayName,
  equippedCape = null,
}: DashboardSkinHeroProps) {
  const cacheKey = buildCacheKey(minecraftUuid, minecraftUsername);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rigRef = useRef<MinecraftCharacterRig | null>(null);
  const skinDataRef = useRef<MinecraftSkinData | null>(null);
  const animCapeRef = useRef<AnimatedCapeState | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);

  const orbitRef = useRef({
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
    velYaw: 0,
    velPitch: 0,
    dragging: false,
    returning: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    lastMoveMs: 0,
  });

  const [skinData, setSkinData] = useState<MinecraftSkinData | null>(
    () => SKIN_DATA_CACHE.get(cacheKey) ?? null,
  );
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isRotated, setIsRotated] = useState(false);

  const capeCandidateKey = useMemo(() => {
    if (!equippedCape?.cosmeticId) return '';
    const resolved = resolveStoreCapePreviewSources({
      id: equippedCape.cosmeticId,
      textureUrl: equippedCape.textureUrl,
      isAnimated: false,
    });
    return [resolved.src, ...resolved.fallbackSrcs].filter(Boolean).join('\n');
  }, [equippedCape?.cosmeticId, equippedCape?.textureUrl]);

  const applyEquippedOrMojangCape = useCallback((rig: MinecraftCharacterRig, skin: MinecraftSkinData | null) => {
    const anim = animCapeRef.current;
    if (anim) {
      drawCapeFrameToCanvas(anim, anim.currentIdx);
      rig.setCapeTexture(anim.frameCanvas, anim.layout);
      return;
    }
    rig.setCapeTexture(skin?.capeCanvas ?? null);
  }, []);

  const syncRotatedState = useCallback(() => {
    const o = orbitRef.current;
    const yawDiff = Math.abs(normalizeAngleDelta(o.yaw - DEFAULT_YAW));
    const pitchDiff = Math.abs(o.pitch - DEFAULT_PITCH);
    const rotated = yawDiff > ROTATED_THRESHOLD_RAD || pitchDiff > ROTATED_THRESHOLD_RAD;
    setIsRotated((prev) => (prev === rotated ? prev : rotated));
  }, []);

  const resetOrbit = useCallback(() => {
    const o = orbitRef.current;
    o.velYaw = 0;
    o.velPitch = 0;
    if (prefersReducedMotion()) {
      o.yaw = DEFAULT_YAW;
      o.pitch = DEFAULT_PITCH;
      o.returning = false;
      setIsRotated(false);
      requestRenderRef.current?.();
    } else {
      o.returning = true;
    }
  }, []);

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
        // Keep empty stage if skin fetch fails
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, minecraftUuid, minecraftUsername]);

  // Load currently equipped Maple cape (static or animated spritesheet) and fall back to Mojang cape
  useEffect(() => {
    if (!capeCandidateKey) {
      animCapeRef.current = null;
      if (rigRef.current) {
        rigRef.current.setCapeTexture(skinDataRef.current?.capeCanvas ?? null);
        requestRenderRef.current?.();
      }
      return;
    }

    const urls = capeCandidateKey.split('\n').filter(Boolean);
    const ac = new AbortController();
    let disposeImage: (() => void) | null = null;

    loadCapeTextureImage(urls, {
      signal: ac.signal,
      retries: 1,
      retryDelayMs: 300,
    })
      .then((result) => {
        if (ac.signal.aborted) {
          result.dispose();
          return;
        }
        disposeImage = result.dispose;

        const config = resolveCapeFrameConfig(result.naturalWidth, result.naturalHeight);
        const frameCanvas = document.createElement('canvas');
        frameCanvas.width = config.frameWidth;
        frameCanvas.height = config.frameHeight;
        const frameCtx = frameCanvas.getContext('2d');
        const nextAnim: AnimatedCapeState = {
          image: result.image,
          frameCanvas,
          frameCtx,
          config,
          layout: resolveCapeUvLayout(config.frameWidth, config.frameHeight),
          elapsedMs: 0,
          currentIdx: 0,
        };
        drawCapeFrameToCanvas(nextAnim, 0);
        animCapeRef.current = nextAnim;

        if (rigRef.current) {
          rigRef.current.setCapeTexture(nextAnim.frameCanvas, nextAnim.layout);
          requestRenderRef.current?.();
        }
      })
      .catch((err) => {
        if (ac.signal.aborted || (err as Error)?.name === 'AbortError') return;
        animCapeRef.current = null;
        if (rigRef.current) {
          rigRef.current.setCapeTexture(skinDataRef.current?.capeCanvas ?? null);
          requestRenderRef.current?.();
        }
      });

    return () => {
      ac.abort();
      disposeImage?.();
    };
  }, [capeCandidateKey]);

  useEffect(() => {
    skinDataRef.current = skinData;
    if (!skinData) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let rig: MinecraftCharacterRig | null = null;
    let shadowGeo: THREE.CircleGeometry | null = null;
    let shadowMat: THREE.MeshBasicMaterial | null = null;
    let shadowTex: THREE.CanvasTexture | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let rafId = 0;
    let disposed = false;

    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.setClearColor(0x000000, 0);
    } catch {
      const url = render2DFallbackBody(skinData);
      if (url) {
        setFallbackUrl(url);
        setReady(true);
      }
      return;
    }

    const scene = new THREE.Scene();

    // Balanced 3-point studio lighting + soft back fill so capes read vividly from behind
    const hemi = new THREE.HemisphereLight(0xfff8f2, 0x34364a, 1.55);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.42);
    keyLight.position.set(2.4, 3.8, 4.6);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcfe2ff, 0.48);
    fillLight.position.set(-3.2, 1.8, 3.4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffdfc4, 0.92);
    rimLight.position.set(-2.2, 2.6, -3.6);
    scene.add(rimLight);

    // Soft radial contact shadow grounded beneath feet
    shadowGeo = new THREE.CircleGeometry(0.68, 48);
    shadowGeo.rotateX(-Math.PI / 2);
    shadowTex = createContactShadowTexture();
    shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.position.set(0, PLINTH_TOP_Y + 0.001, 0);
    contactShadow.scale.set(1.06, 1, 0.76);
    scene.add(contactShadow);

    const camera = new THREE.PerspectiveCamera(29, 340 / 405, 0.1, 20);
    const updateCameraFromOrbit = () => {
      const o = orbitRef.current;
      const cosPitch = Math.cos(o.pitch);
      camera.position.set(
        HERO_CAMERA_TARGET.x + Math.sin(o.yaw) * cosPitch * DEFAULT_DISTANCE,
        HERO_CAMERA_TARGET.y + Math.sin(o.pitch) * DEFAULT_DISTANCE,
        HERO_CAMERA_TARGET.z + Math.cos(o.yaw) * cosPitch * DEFAULT_DISTANCE,
      );
      camera.lookAt(HERO_CAMERA_TARGET.x, HERO_CAMERA_TARGET.y, HERO_CAMERA_TARGET.z);
    };
    updateCameraFromOrbit();

    try {
      rig = createMinecraftCharacterRig(skinData, {
        castShadow: false,
        receiveShadow: false,
      });
    } catch {
      renderer.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      const url = render2DFallbackBody(skinData);
      if (url) {
        setFallbackUrl(url);
        setReady(true);
      }
      return;
    }

    rig.bodyPivot.rotation.order = 'YXZ';
    rig.upperBodyPivot.rotation.order = 'YXZ';
    rig.headPivot.rotation.order = 'YXZ';
    rig.rightArmPivot.rotation.order = 'ZYX';
    rig.leftArmPivot.rotation.order = 'ZYX';
    rig.rightLegPivot.rotation.order = 'YXZ';
    rig.leftLegPivot.rotation.order = 'YXZ';
    scene.add(rig.root);
    rigRef.current = rig;

    // Bind equipped Maple cape if already loaded, otherwise keep player's Mojang cape
    applyEquippedOrMojangCape(rig, skinData);

    const syncSize = () => {
      if (!renderer || disposed) return;
      const rect = container.getBoundingClientRect();
      const cssW = Math.max(160, Math.round(rect.width || 340));
      const cssH = Math.max(200, Math.round(rect.height || 405));
      const dpr = window.devicePixelRatio || 1;
      const targetScale = Math.max(2, Math.min(dpr, 2.5));
      const widthScale = MAX_BACKING_WIDTH / cssW;
      const heightScale = MAX_BACKING_HEIGHT / cssH;
      const effectiveScale = Math.max(1, Math.min(targetScale, widthScale, heightScale));

      renderer.setPixelRatio(effectiveScale);
      renderer.setSize(cssW, cssH, false);
      camera.aspect = cssW / cssH;
      camera.updateProjectionMatrix();
    };

    const pose = createInitialTeamPoseState();
    pose.headYaw = TEAM_BASE_HEAD_YAW;

    const applyPose = () => {
      if (!rig || !shadowMat) return;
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
      const liftFactor = Math.max(0.65, 1 - pose.bodyY * 1.3);
      contactShadow.scale.set(1.06 * liftFactor, 1, 0.76 * liftFactor);
      shadowMat.opacity = 0.74 * liftFactor;
    };

    const renderOnce = () => {
      if (!renderer || disposed) return;
      updateCameraFromOrbit();
      applyPose();
      renderer.render(scene, camera);
    };
    requestRenderRef.current = renderOnce;

    syncSize();
    const reduced = prefersReducedMotion();
    const startSec = performance.now() / 1000;

    const initTargets = computeTeamPoseTargets({
      id: 1,
      phaseOffset: 0.4,
      assignedEmote: 'none',
      emote: 'none',
      emoteElapsed: 0,
      emoteDuration: 0,
      hovered: false,
      neighborLookDir: 0,
      neighborRoleIndex: 0,
      globalMood: null,
      nowSec: startSec,
      dt: 0.016,
      motionScale: reduced ? 0 : 1,
      pointerNormX: 0,
      pointerNormY: 0,
      pointerTracking: false,
    });
    advanceTeamPoseState(pose, initTargets, 0.016, {
      interactive: false,
      moodActive: false,
      emoteActive: false,
    });
    renderOnce();
    setReady(true);

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        syncSize();
        renderOnce();
      });
      resizeObserver.observe(container);
    }

    if (!reduced) {
      let lastMs = performance.now();
      const tick = (nowMs: number) => {
        if (disposed) return;
        const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
        if (!document.hidden) {
          lastMs = nowMs;

          // Smooth orbit inertia & return-to-default easing
          const o = orbitRef.current;
          if (!o.dragging) {
            if (o.returning) {
              const yawDelta = normalizeAngleDelta(DEFAULT_YAW - o.yaw);
              const pitchDelta = DEFAULT_PITCH - o.pitch;
              const ease = 1 - Math.exp(-8.5 * dt);
              o.yaw += yawDelta * ease;
              o.pitch += pitchDelta * ease;
              if (Math.abs(yawDelta) < 0.004 && Math.abs(pitchDelta) < 0.004) {
                o.yaw = DEFAULT_YAW;
                o.pitch = DEFAULT_PITCH;
                o.returning = false;
                syncRotatedState();
              }
            } else if (Math.abs(o.velYaw) > 0.0005 || Math.abs(o.velPitch) > 0.0005) {
              o.yaw += o.velYaw * dt;
              o.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, o.pitch + o.velPitch * dt));
              const damping = Math.pow(0.91, dt * 60);
              o.velYaw *= damping;
              o.velPitch *= damping;
              if (o.pitch === PITCH_MIN || o.pitch === PITCH_MAX) {
                o.velPitch = 0;
              }
              syncRotatedState();
            }
          }

          // Advance animated Maple cape spritesheet frame when applicable
          const anim = animCapeRef.current;
          if (anim && anim.config.isAnimated && rig) {
            anim.elapsedMs += dt * 1000;
            const {idx} = computeCapeFrameAtTime(anim.config, anim.elapsedMs);
            if (idx !== anim.currentIdx) {
              anim.currentIdx = idx;
              if (drawCapeFrameToCanvas(anim, idx)) {
                rig.setCapeTexture(anim.frameCanvas, anim.layout);
              }
            }
          }

          const targets = computeTeamPoseTargets({
            id: 1,
            phaseOffset: 0.4,
            assignedEmote: 'none',
            emote: 'none',
            emoteElapsed: 0,
            emoteDuration: 0,
            hovered: false,
            neighborLookDir: 0,
            neighborRoleIndex: 0,
            globalMood: null,
            nowSec: nowMs / 1000,
            dt,
            motionScale: 1,
            pointerNormX: 0,
            pointerNormY: 0,
            pointerTracking: false,
          });
          advanceTeamPoseState(pose, targets, dt, {
            interactive: false,
            moodActive: false,
            emoteActive: false,
          });
          renderOnce();
        }
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      requestRenderRef.current = null;
      rigRef.current = null;
      if (rig) {
        scene.remove(rig.root);
        rig.dispose();
      }
      shadowGeo?.dispose();
      shadowMat?.dispose();
      shadowTex?.dispose();
      renderer?.dispose();
    };
  }, [skinData, applyEquippedOrMojangCape, syncRotatedState]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const o = orbitRef.current;
    o.dragging = true;
    o.returning = false;
    o.pointerId = event.pointerId;
    o.lastX = event.clientX;
    o.lastY = event.clientY;
    o.lastMoveMs = performance.now();
    o.velYaw = 0;
    o.velPitch = 0;
    setIsDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if synthetic pointer event lacks capture support
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const o = orbitRef.current;
    if (!o.dragging || event.pointerId !== o.pointerId) return;
    const nowMs = performance.now();
    const dx = event.clientX - o.lastX;
    const dy = event.clientY - o.lastY;
    const dt = Math.max(0.008, (nowMs - o.lastMoveMs) / 1000);
    o.lastX = event.clientX;
    o.lastY = event.clientY;
    o.lastMoveMs = nowMs;

    const dYaw = -dx * YAW_SENSITIVITY;
    const dPitch = dy * PITCH_SENSITIVITY;
    o.yaw += dYaw;
    o.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, o.pitch + dPitch));

    const instVelYaw = dYaw / dt;
    const instVelPitch = dPitch / dt;
    o.velYaw = Math.max(-10, Math.min(10, o.velYaw * 0.35 + instVelYaw * 0.65));
    o.velPitch = Math.max(-6, Math.min(6, o.velPitch * 0.35 + instVelPitch * 0.65));

    syncRotatedState();
    if (prefersReducedMotion()) {
      requestRenderRef.current?.();
    }
  };

  const endPointerDrag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const o = orbitRef.current;
    if (!o.dragging || event.pointerId !== o.pointerId) return;
    o.dragging = false;
    o.pointerId = -1;
    setIsDragging(false);
    // Zero inertia if pointer paused briefly before releasing
    if (performance.now() - o.lastMoveMs > 85) {
      o.velYaw = 0;
      o.velPitch = 0;
    }
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors for synthetic events
    }
  };

  return (
    <div
      ref={containerRef}
      className="group/hero relative flex h-full w-full items-center justify-center"
    >
      {fallbackUrl ? (
        <img
          src={fallbackUrl}
          alt={`${displayName} Minecraft character`}
          draggable={false}
          className="h-full w-full object-contain [image-rendering:pixelated] select-none"
        />
      ) : (
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`${displayName} Minecraft character. Drag to rotate. Double-click to reset view.`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endPointerDrag}
          onPointerCancel={endPointerDrag}
          onDoubleClick={resetOrbit}
          className={`h-full w-full touch-pan-y select-none transition-opacity duration-200 ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          } ${ready ? 'opacity-100' : 'opacity-0'}`}
        />
      )}

      {ready && !fallbackUrl && !isDragging && !isRotated && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md border border-slate-900/[0.08] bg-white/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 opacity-0 transition-opacity duration-200 group-hover/hero:opacity-100 dark:border-white/[0.1] dark:bg-[#0F0F14]/85 dark:text-zinc-300"
        >
          <RotateCw className="h-2.5 w-2.5" aria-hidden="true" />
          <span>Drag</span>
        </span>
      )}

      {ready && !fallbackUrl && isRotated && (
        <button
          type="button"
          onClick={resetOrbit}
          aria-label="Reset character view"
          className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md border border-slate-900/[0.1] bg-white/90 px-2 py-1 font-mono text-[10px] font-semibold text-slate-700 shadow-xs transition-colors hover:bg-white dark:border-white/[0.14] dark:bg-[#0F0F14]/90 dark:text-zinc-200 dark:hover:bg-[#1B1B22]"
        >
          <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
          <span>Reset</span>
        </button>
      )}
    </div>
  );
}
