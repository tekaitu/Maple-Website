import {Pause, Play, RotateCcw, ZoomIn, ZoomOut} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import type {CosmeticAnimationMetadataDto} from '../../shared/bbmodel';
import {resolveCapeUvLayout} from '../../shared/cape';
import {
  createAlexFallbackSkinCanvas,
  createMinecraftCharacterRig,
  createPedestalStageGroup,
  createSteveFallbackSkinCanvas,
  fetchMinecraftSkinByProfile,
  type MinecraftCharacterRig,
  type SkinVariant,
} from '../lib/minecraftSkin';
import {CapePreview} from './CapePreview';

export type CapeViewAngle = 'back' | 'three-quarter' | 'left' | 'right' | 'front';
export type CapeSkinPreset = 'linked' | 'steve' | 'alex';

export interface LinkedMinecraftPreviewProfile {
  uuid: string;
  username: string;
}

export interface Cape3DViewerProps {
  src: string;
  title: string;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  linkedMinecraft?: LinkedMinecraftPreviewProfile | null;
  skinUsername?: string | null;
  initialAngle?: CapeViewAngle;
  autoPlay?: boolean;
  compact?: boolean;
  className?: string;
  showFlatSheetToggle?: boolean;
  onFrameChange?: (frameIndex: number, frameCount: number) => void;
  onLoadInfo?: (info: {naturalWidth: number; naturalHeight: number}) => void;
  onError?: () => void;
}

const VIEW_TARGET = new THREE.Vector3(0, 1.06, 0);

const CAMERA_PRESETS: Record<CapeViewAngle, {pos: [number, number, number]; label: string}> = {
  back: {pos: [0, 1.24, -3.15], label: 'Back'},
  'three-quarter': {pos: [-1.75, 1.32, -2.6], label: '3/4'},
  left: {pos: [3.1, 1.22, 0.02], label: 'Left'},
  right: {pos: [-3.1, 1.22, 0.02], label: 'Right'},
  front: {pos: [0, 1.24, 3.15], label: 'Front'},
};

const ANGLE_ORDER: CapeViewAngle[] = ['back', 'three-quarter', 'left', 'right', 'front'];

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function Cape3DViewer({
  src,
  title,
  animationMetadata = null,
  linkedMinecraft = null,
  skinUsername = null,
  initialAngle = 'back',
  autoPlay = true,
  compact = false,
  className = '',
  showFlatSheetToggle = false,
  onFrameChange,
  onLoadInfo,
  onError,
}: Cape3DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<MinecraftCharacterRig | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const desiredCamPosRef = useRef<THREE.Vector3 | null>(null);
  const isSoftwareGlRef = useRef(false);
  const renderNowRef = useRef<() => void>(() => {});
  const lastAppliedSkinRef = useRef<{
    canvas: HTMLCanvasElement;
    variant: SkinVariant;
    source: 'mojang' | 'fallback';
  } | null>(null);

  const hasLinkedProfile = Boolean(linkedMinecraft?.uuid?.trim() || skinUsername?.trim());
  const linkedKey = linkedMinecraft?.uuid?.trim() || skinUsername?.trim() || '';

  const [viewMode, setViewMode] = useState<'3d' | 'sheet'>('3d');
  const [activeAngle, setActiveAngle] = useState<CapeViewAngle>(initialAngle);
  const [playing, setPlaying] = useState<boolean>(autoPlay);
  const [textureStatus, setTextureStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [webglFailed, setWebglFailed] = useState(false);
  const [frameInfo, setFrameInfo] = useState<{index: number; count: number}>({index: 0, count: 1});
  const [skinMode, setSkinMode] = useState<CapeSkinPreset>(() =>
    hasLinkedProfile ? 'linked' : 'steve',
  );
  const [skinNote, setSkinNote] = useState<string | null>(null);
  const userPickedSkinRef = useRef(false);

  useEffect(() => {
    if (!hasLinkedProfile && skinMode === 'linked') {
      setSkinMode('steve');
      setSkinNote(null);
    } else if (hasLinkedProfile && !userPickedSkinRef.current && skinMode === 'steve') {
      setSkinMode('linked');
    }
  }, [hasLinkedProfile, linkedKey, skinMode]);

  const handleSelectSkinMode = useCallback((nextMode: CapeSkinPreset) => {
    userPickedSkinRef.current = true;
    setSkinNote(null);
    setSkinMode(nextMode);
  }, []);

  const playingRef = useRef(playing);
  playingRef.current = playing;

  const onFrameChangeRef = useRef(onFrameChange);
  onFrameChangeRef.current = onFrameChange;
  const onLoadInfoRef = useRef(onLoadInfo);
  onLoadInfoRef.current = onLoadInfo;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const isAnimated = Boolean(
    animationMetadata &&
      animationMetadata.frameCount >= 2 &&
      animationMetadata.frameWidth > 0 &&
      animationMetadata.frameHeight > 0,
  );

  // Loaded HTMLImageElement + animation slicing metadata stored in refs so 3D loop stays detached from React renders
  const capeImageRef = useRef<HTMLImageElement | null>(null);
  const animStateRef = useRef<{
    frameCanvas: HTMLCanvasElement;
    frameW: number;
    frameH: number;
    frameCount: number;
    frameTimeMs: number;
    delays: number[] | null;
    totalCycleMs: number;
    loop: boolean;
    layout: {texW: number; texH: number};
    elapsedMs: number;
    currentIdx: number;
    ended: boolean;
  } | null>(null);

  const drawCapeFrame = useCallback((frameIdx: number) => {
    const img = capeImageRef.current;
    const anim = animStateRef.current;
    const rig = rigRef.current;
    if (!img || !anim || !rig) return;

    const clamped = Math.max(0, Math.min(anim.frameCount - 1, frameIdx));
    const ctx = anim.frameCanvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, anim.frameW, anim.frameH);
    ctx.drawImage(
      img,
      0,
      clamped * anim.frameH,
      anim.frameW,
      anim.frameH,
      0,
      0,
      anim.frameW,
      anim.frameH,
    );
    rig.setCapeTexture(anim.frameCanvas, anim.layout);
    renderNowRef.current();
  }, []);

  const syncAnglePreset = useCallback((angle: CapeViewAngle, instant = false) => {
    setActiveAngle(angle);
    const target = CAMERA_PRESETS[angle].pos;
    if (instant && cameraRef.current && controlsRef.current) {
      desiredCamPosRef.current = null;
      cameraRef.current.position.set(target[0], target[1], target[2]);
      controlsRef.current.target.copy(VIEW_TARGET);
      controlsRef.current.update();
      renderNowRef.current();
      return;
    }
    if (isSoftwareGlRef.current && cameraRef.current && controlsRef.current) {
      desiredCamPosRef.current = null;
      cameraRef.current.position.set(target[0], target[1], target[2]);
      controlsRef.current.target.copy(VIEW_TARGET);
      controlsRef.current.update();
      renderNowRef.current();
      return;
    }
    desiredCamPosRef.current = new THREE.Vector3(target[0], target[1], target[2]);
  }, []);

  const handleZoomStep = useCallback((direction: 'in' | 'out') => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    desiredCamPosRef.current = null;
    const offset = camera.position.clone().sub(controls.target);
    const scale = direction === 'in' ? 0.8 : 1.24;
    const nextLength = Math.max(1.85, Math.min(6.2, offset.length() * scale));
    offset.setLength(nextLength);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    renderNowRef.current();
  }, []);

  const handleTogglePlay = useCallback(() => {
    const anim = animStateRef.current;
    if (anim && anim.ended && !playingRef.current) {
      anim.elapsedMs = 0;
      anim.ended = false;
      anim.currentIdx = 0;
      drawCapeFrame(0);
      setFrameInfo({index: 0, count: anim.frameCount});
      onFrameChangeRef.current?.(0, anim.frameCount);
    }
    setPlaying((prev) => !prev);
  }, [drawCapeFrame]);

  // 1. Mount isolated Three.js stage with Minecraft player rig + pedestal
  useEffect(() => {
    if (viewMode !== '3d' || webglFailed) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    isSoftwareGlRef.current = isSoftwareGl;

    const width = Math.max(container.clientWidth, 260);
    const height = Math.max(container.clientHeight, 260);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    const initialPos = CAMERA_PRESETS[initialAngle].pos;
    camera.position.set(initialPos[0], initialPos[1], initialPos[2]);
    cameraRef.current = camera;

    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Balanced dual-sided studio illumination so BOTH the back cape design and front character read crisply
    const hemiLight = new THREE.HemisphereLight(0xf6f8ff, 0x262933, 0.88);
    scene.add(hemiLight);

    const backKeyLight = new THREE.DirectionalLight(0xfff9f2, 1.32);
    backKeyLight.position.set(-1.9, 2.8, -3.1);
    backKeyLight.target.position.set(0, 1.05, 0);
    backKeyLight.castShadow = !isSoftwareGl;
    backKeyLight.shadow.mapSize.width = 1024;
    backKeyLight.shadow.mapSize.height = 1024;
    backKeyLight.shadow.camera.near = 0.5;
    backKeyLight.shadow.camera.far = 12;
    backKeyLight.shadow.camera.left = -1.5;
    backKeyLight.shadow.camera.right = 1.5;
    backKeyLight.shadow.camera.top = 1.5;
    backKeyLight.shadow.camera.bottom = -1.5;
    backKeyLight.shadow.bias = -0.0001;
    backKeyLight.shadow.normalBias = 0.0014;
    scene.add(backKeyLight);
    scene.add(backKeyLight.target);

    const frontFillLight = new THREE.DirectionalLight(0xf0f5ff, 1.08);
    frontFillLight.position.set(2.1, 2.35, 3.2);
    scene.add(frontFillLight);

    const sideRimLight = new THREE.DirectionalLight(0xd9e6ff, 0.52);
    sideRimLight.position.set(2.8, 1.65, -1.6);
    scene.add(sideRimLight);

    const initialSkinPayload =
      lastAppliedSkinRef.current ?? {
        canvas:
          skinMode === 'alex' ? createAlexFallbackSkinCanvas() : createSteveFallbackSkinCanvas(),
        variant: skinMode === 'alex' ? ('slim' as const) : ('classic' as const),
        source: 'fallback' as const,
      };
    const rig = createMinecraftCharacterRig({
      canvas: initialSkinPayload.canvas,
      capeCanvas: null,
      variant: initialSkinPayload.variant,
      source: initialSkinPayload.source,
    });
    // Slight natural hang angle so the cape drapes smoothly off the shoulders
    rig.capePivot.rotation.x = 0.16;

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const stage = createPedestalStageGroup(maxAnisotropy, envTexture);
    scene.add(stage.group);
    scene.add(rig.root);
    rigRef.current = rig;

    // Immediately apply already-loaded cape texture if present
    if (capeImageRef.current && animStateRef.current) {
      drawCapeFrame(animStateRef.current.currentIdx);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(VIEW_TARGET);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 0.85;
    controls.minDistance = 1.85;
    controls.maxDistance = 6.2;
    controls.minPolarAngle = Math.PI * 0.18;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.update();
    controlsRef.current = controls;

    const handleControlStart = () => {
      desiredCamPosRef.current = null;
    };
    controls.addEventListener('start', handleControlStart);

    const renderNow = () => {
      renderer.render(scene, camera);
    };
    renderNowRef.current = renderNow;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    const handleContextRestored = () => {
      renderNow();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.round(entry.contentRect.width), 200);
      const h = Math.max(Math.round(entry.contentRect.height), 200);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderNow();
    });
    resizeObserver.observe(container);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let swayPhase = 0;

    const afterDraw = () => {
      if (disposed) return;
      if (isSoftwareGl) {
        window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(animate);
        }, 0);
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    const resolveFrameAt = (
      anim: NonNullable<typeof animStateRef.current>,
      elapsedMs: number,
    ): {idx: number; ended: boolean} => {
      if (anim.frameCount <= 1) return {idx: 0, ended: false};
      if (!anim.loop && elapsedMs >= anim.totalCycleMs) {
        return {idx: anim.frameCount - 1, ended: true};
      }
      const pos = anim.loop ? elapsedMs % anim.totalCycleMs : elapsedMs;
      if (!anim.delays) {
        return {idx: Math.min(anim.frameCount - 1, Math.floor(pos / anim.frameTimeMs)), ended: false};
      }
      let acc = 0;
      for (let i = 0; i < anim.delays.length; i += 1) {
        acc += anim.delays[i];
        if (pos < acc) {
          return {idx: i, ended: false};
        }
      }
      return {idx: anim.frameCount - 1, ended: false};
    };

    const animate = (now: number) => {
      if (disposed) return;
      const dt = Math.min(100, Math.max(0, now - lastTs));
      lastTs = now;

      // Smoothly transition toward clicked angle preset (cancelled immediately on user drag)
      const desired = desiredCamPosRef.current;
      if (desired) {
        camera.position.lerp(desired, Math.min(1, dt * 0.011));
        if (camera.position.distanceTo(desired) < 0.025) {
          camera.position.copy(desired);
          desiredCamPosRef.current = null;
        }
      }

      // Subtle living cape sway when playing and reduced-motion is off
      if (!prefersReducedMotion && !isSoftwareGl && playingRef.current) {
        swayPhase += dt * 0.0018;
        rig.capePivot.rotation.x = 0.16 + Math.sin(swayPhase) * 0.045;
      } else {
        rig.capePivot.rotation.x = 0.16;
      }

      // Advance animated cape sprite sheet frame respecting exact per-frame delays
      const anim = animStateRef.current;
      if (anim && anim.frameCount >= 2 && playingRef.current && !anim.ended) {
        anim.elapsedMs += dt;
        const {idx, ended} = resolveFrameAt(anim, anim.elapsedMs);
        if (idx !== anim.currentIdx) {
          anim.currentIdx = idx;
          drawCapeFrame(idx);
          setFrameInfo({index: idx, count: anim.frameCount});
          onFrameChangeRef.current?.(idx, anim.frameCount);
        }
        if (ended) {
          anim.ended = true;
          setPlaying(false);
        }
      }

      controls.update();
      renderer.render(scene, camera);
      afterDraw();
    };

    renderNow();
    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      stage.dispose();
      rig.dispose();
      envTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rigRef.current = null;
      controlsRef.current = null;
      cameraRef.current = null;
      desiredCamPosRef.current = null;
    };
  }, [viewMode, webglFailed, initialAngle, drawCapeFrame]);

  // 2. Apply selected Minecraft skin (verified linked profile, Steve classic, or Alex slim)
  useEffect(() => {
    const applyBodySkin = (payload: {
      canvas: HTMLCanvasElement;
      variant: SkinVariant;
      source: 'mojang' | 'fallback';
    }) => {
      lastAppliedSkinRef.current = payload;
      const rig = rigRef.current;
      if (!rig) return;
      rig.setSkin({
        canvas: payload.canvas,
        capeCanvas: null,
        variant: payload.variant,
        source: payload.source,
      });
      if (capeImageRef.current && animStateRef.current) {
        drawCapeFrame(animStateRef.current.currentIdx);
      } else {
        renderNowRef.current();
      }
    };

    if (skinMode === 'steve') {
      setSkinNote(null);
      applyBodySkin({
        canvas: createSteveFallbackSkinCanvas(),
        variant: 'classic',
        source: 'fallback',
      });
      return;
    }

    if (skinMode === 'alex') {
      setSkinNote(null);
      applyBodySkin({
        canvas: createAlexFallbackSkinCanvas(),
        variant: 'slim',
        source: 'fallback',
      });
      return;
    }

    const uuid = linkedMinecraft?.uuid?.trim() || null;
    const username = linkedMinecraft?.username?.trim() || skinUsername?.trim() || null;
    if (!uuid && !username) {
      setSkinNote(null);
      applyBodySkin({
        canvas: createSteveFallbackSkinCanvas(),
        variant: 'classic',
        source: 'fallback',
      });
      return;
    }

    const ac = new AbortController();
    void fetchMinecraftSkinByProfile({
      uuid,
      username,
      includeCape: false,
      signal: ac.signal,
    })
      .then((skinData) => {
        if (ac.signal.aborted) return;
        if (skinData.source === 'fallback') {
          setSkinNote('Could not load your skin; showing Steve.');
          applyBodySkin({
            canvas: createSteveFallbackSkinCanvas(),
            variant: 'classic',
            source: 'fallback',
          });
          return;
        }
        setSkinNote(null);
        applyBodySkin({
          canvas: skinData.canvas,
          variant: skinData.variant,
          source: skinData.source,
        });
      })
      .catch(() => {
        if (ac.signal.aborted) return;
        setSkinNote('Could not load your skin; showing Steve.');
        applyBodySkin({
          canvas: createSteveFallbackSkinCanvas(),
          variant: 'classic',
          source: 'fallback',
        });
      });

    return () => ac.abort();
  }, [skinMode, linkedMinecraft?.uuid, linkedMinecraft?.username, skinUsername, viewMode, drawCapeFrame]);

  // 3. Load and slice cape PNG / converted GIF sprite sheet texture
  useEffect(() => {
    let cancelled = false;
    setTextureStatus('loading');
    capeImageRef.current = null;
    animStateRef.current = null;

    if (!src) {
      setTextureStatus('error');
      rigRef.current?.setCapeTexture(null);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    img.onload = () => {
      if (cancelled) return;
      const texW = img.naturalWidth;
      const texH = img.naturalHeight;
      if (texW <= 0 || texH <= 0) {
        setTextureStatus('error');
        onErrorRef.current?.();
        return;
      }

      const frameW =
        isAnimated && animationMetadata ? Math.min(animationMetadata.frameWidth, texW) : texW;
      const frameH =
        isAnimated && animationMetadata ? Math.min(animationMetadata.frameHeight, texH) : texH;
      const frameCount =
        isAnimated && animationMetadata
          ? Math.max(1, Math.min(animationMetadata.frameCount, Math.floor(texH / frameH) || 1))
          : 1;
      const frameTimeMs = Math.max(16, animationMetadata?.frameTimeMs ?? 100);
      const loop = animationMetadata?.loop !== false;
      const delays =
        isAnimated &&
        animationMetadata?.frameDelaysMs &&
        animationMetadata.frameDelaysMs.length === frameCount
          ? animationMetadata.frameDelaysMs.map((d) => Math.max(16, d))
          : null;
      const totalCycleMs = delays
        ? delays.reduce((sum, d) => sum + d, 0)
        : frameCount * frameTimeMs;

      const frameCanvas = document.createElement('canvas');
      frameCanvas.width = frameW;
      frameCanvas.height = frameH;

      capeImageRef.current = img;
      animStateRef.current = {
        frameCanvas,
        frameW,
        frameH,
        frameCount,
        frameTimeMs,
        delays,
        totalCycleMs,
        loop,
        layout: resolveCapeUvLayout(frameW, frameH),
        elapsedMs: 0,
        currentIdx: 0,
        ended: false,
      };

      setFrameInfo({index: 0, count: frameCount});
      setTextureStatus('ready');
      setPlaying(autoPlay);
      drawCapeFrame(0);
      onLoadInfoRef.current?.({naturalWidth: texW, naturalHeight: texH});
      onFrameChangeRef.current?.(0, frameCount);
    };

    img.onerror = () => {
      if (cancelled) return;
      capeImageRef.current = null;
      animStateRef.current = null;
      rigRef.current?.setCapeTexture(null);
      setTextureStatus('error');
      onErrorRef.current?.();
    };

    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [src, isAnimated, animationMetadata, autoPlay, drawCapeFrame]);

  const stageHeightClass = useMemo(
    () => (compact ? 'h-[300px] sm:h-[340px]' : 'h-[360px] sm:h-[440px]'),
    [compact],
  );

  const showAnimControls = frameInfo.count >= 2;

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-black/10 bg-[#141418] text-[#F5F3F1] dark:border-white/10 ${className}`}
    >
      {/* Top quiet header strip for skin selector + optional 3D / Texture Sheet toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#101014] px-3 py-2">
        <div className="flex min-w-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
          {hasLinkedProfile && (
            <button
              type="button"
              onClick={() => handleSelectSkinMode('linked')}
              className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                skinMode === 'linked'
                  ? 'bg-[#E25303] text-white'
                  : 'text-[#A8A4A0] hover:text-white'
              }`}
              title={
                linkedMinecraft?.username
                  ? `Preview with ${linkedMinecraft.username}'s skin`
                  : 'Preview with your linked Minecraft skin'
              }
            >
              My Skin
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSelectSkinMode('steve')}
            className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              skinMode === 'steve'
                ? 'bg-[#E25303] text-white'
                : 'text-[#A8A4A0] hover:text-white'
            }`}
          >
            Steve
          </button>
          <button
            type="button"
            onClick={() => handleSelectSkinMode('alex')}
            className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              skinMode === 'alex'
                ? 'bg-[#E25303] text-white'
                : 'text-[#A8A4A0] hover:text-white'
            }`}
          >
            Alex
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {skinNote && (
            <span className="hidden text-[10px] text-[#C5A48E] sm:inline">{skinNote}</span>
          )}
          {showFlatSheetToggle && (
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === '3d'
                    ? 'bg-[#E25303] text-white'
                    : 'text-[#A8A4A0] hover:text-white'
                }`}
              >
                3D Model
              </button>
              <button
                type="button"
                onClick={() => setViewMode('sheet')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === 'sheet'
                    ? 'bg-[#E25303] text-white'
                    : 'text-[#A8A4A0] hover:text-white'
                }`}
              >
                Texture Sheet
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Viewport */}
      {viewMode === 'sheet' || webglFailed ? (
        <div className={`relative flex w-full flex-col items-center justify-center p-4 ${stageHeightClass}`}>
          <CapePreview
            src={src}
            alt={`${title} cape preview`}
            animationMetadata={animationMetadata}
            face={viewMode === 'sheet' ? 'sheet' : 'back'}
            playing={playing}
            className="h-full w-full rounded-lg border border-white/10"
          />
          {webglFailed && viewMode === '3d' && (
            <p className="mt-2 text-center text-[11px] text-[#A8A4A0]">
              Interactive 3D view is unavailable on this browser; showing flat cape texture.
            </p>
          )}
        </div>
      ) : (
        <div
          className={`relative w-full select-none bg-[radial-gradient(ellipse_at_center,#2B2320_0%,#16161B_60%,#0F0F13_100%)] ${stageHeightClass}`}
          aria-label={`Interactive 3D Minecraft cape preview for ${title}`}
        >
          {/* Isolated WebGL mount div — no backdrop-filter overlay on top */}
          <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

          {textureStatus === 'loading' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#121216]/70">
              <span className="text-xs font-medium text-[#C5C2BE]">Loading cape texture…</span>
            </div>
          )}

          {textureStatus === 'error' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#121216]/85 px-4 text-center">
              <p className="text-xs font-medium text-[#F1A38A]">
                Could not load this cape texture.
              </p>
              <p className="mt-1 text-[11px] text-[#9A9691]">
                The file may be missing, blocked, or invalid.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Compact single-row bottom control dock (zero viewport occlusion) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#101014] px-3 py-2">
        {viewMode === '3d' && !webglFailed ? (
          <div className="flex items-center gap-1 overflow-x-auto">
            {ANGLE_ORDER.map((angle) => {
              const active = activeAngle === angle;
              return (
                <button
                  key={angle}
                  type="button"
                  onClick={() => syncAnglePreset(angle)}
                  className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#E25303] text-white'
                      : 'text-[#A8A4A0] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {CAMERA_PRESETS[angle].label}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="text-[11px] text-[#8C8C94]">
            {viewMode === 'sheet' ? 'UV sprite sheet' : 'Static fallback'}
          </span>
        )}

        <div className="flex shrink-0 items-center gap-1">
          {showAnimControls && (
            <>
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-[#F5F3F1] transition-colors hover:bg-white/15"
                title={playing ? 'Pause animation' : 'Resume animation'}
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{playing ? 'Pause' : 'Play'}</span>
              </button>
              <span className="shrink-0 whitespace-nowrap px-1.5 font-mono text-[10px] text-[#A8A4A0]">
                {frameInfo.index + 1}/{frameInfo.count}
              </span>
            </>
          )}

          {viewMode === '3d' && !webglFailed && (
            <>
              <button
                type="button"
                onClick={() => handleZoomStep('in')}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-[#C5C2BE] transition-colors hover:bg-white/15 hover:text-white"
                aria-label="Zoom in"
                title="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoomStep('out')}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-[#C5C2BE] transition-colors hover:bg-white/15 hover:text-white"
                aria-label="Zoom out"
                title="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => syncAnglePreset(initialAngle)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-[#C5C2BE] transition-colors hover:bg-white/15 hover:text-white"
                aria-label="Reset camera"
                title="Reset view"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
