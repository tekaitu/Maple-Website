import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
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

const SKIN_DATA_CACHE = new Map<string, MinecraftSkinData>();
const PLINTH_TOP_Y = 0.22;
const HERO_CAMERA_TARGET = {x: 0, y: 1.11, z: 0} as const;
const HERO_CAMERA_ZOOM = 1.16;
const MAX_BACKING_WIDTH = 960;
const MAX_BACKING_HEIGHT = 1150;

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

interface DashboardSkinHeroProps {
  minecraftUsername: string;
  minecraftUuid?: string | null;
  displayName: string;
}

/**
 * Dedicated HiDPI antialiased 3D character renderer for the Dashboard hero card.
 * Unlike the shared low-res Team grid renderer, this renders directly at native DPR
 * (supersampled to >= 2x on standard displays) with MSAA and balanced studio lighting
 * so voxel edges stay razor-sharp while preserving crisp Minecraft skin texels.
 * Strictly idle-only (calm breathing, zero emotes, zero hover/click/pointer reactions).
 */
export function DashboardSkinHero({
  minecraftUsername,
  minecraftUuid,
  displayName,
}: DashboardSkinHeroProps) {
  const cacheKey = buildCacheKey(minecraftUuid, minecraftUsername);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [skinData, setSkinData] = useState<MinecraftSkinData | null>(
    () => SKIN_DATA_CACHE.get(cacheKey) ?? null,
  );
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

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

  useEffect(() => {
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

    // Crisp balanced 3-point studio lighting for depth without washing out pixel detail
    const hemi = new THREE.HemisphereLight(0xfff8f2, 0x34364a, 1.5);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.42);
    keyLight.position.set(2.4, 3.8, 4.6);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcfe2ff, 0.45);
    fillLight.position.set(-3.2, 1.8, 3.4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffd0b0, 0.72);
    rimLight.position.set(-2.6, 2.5, -2.8);
    scene.add(rimLight);

    // High-res soft radial contact shadow grounded beneath feet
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

    // Crisp 3/4 portrait camera zoomed cleanly onto the character
    const camera = new THREE.PerspectiveCamera(29, 340 / 405, 0.1, 20);
    const dx = TEAM_CAMERA_POS.x - HERO_CAMERA_TARGET.x;
    const dy = TEAM_CAMERA_POS.y - HERO_CAMERA_TARGET.y;
    const dz = TEAM_CAMERA_POS.z - HERO_CAMERA_TARGET.z;
    camera.position.set(
      HERO_CAMERA_TARGET.x + dx / HERO_CAMERA_ZOOM,
      HERO_CAMERA_TARGET.y + dy / HERO_CAMERA_ZOOM,
      HERO_CAMERA_TARGET.z + dz / HERO_CAMERA_ZOOM,
    );
    camera.lookAt(HERO_CAMERA_TARGET.x, HERO_CAMERA_TARGET.y, HERO_CAMERA_TARGET.z);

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

    // Supersample at >= 2x (clamped safely) so edges stay razor-sharp on both 1x and Retina displays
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
      applyPose();
      renderer.render(scene, camera);
    };

    syncSize();
    const reduced = prefersReducedMotion();
    const startSec = performance.now() / 1000;

    // Seed initial calm idle pose immediately on frame 1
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
      if (rig) {
        scene.remove(rig.root);
        rig.dispose();
      }
      shadowGeo?.dispose();
      shadowMat?.dispose();
      shadowTex?.dispose();
      renderer?.dispose();
    };
  }, [skinData]);

  return (
    <div ref={containerRef} className="relative flex h-full w-full items-center justify-center">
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
          aria-label={`${displayName} Minecraft character`}
          className={`h-full w-full cursor-default select-none transition-opacity duration-200 ${
            ready ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}
