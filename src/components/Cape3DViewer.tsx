import {Loader2, Pause, Play, RefreshCw, RotateCcw, ZoomIn, ZoomOut} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import type {CosmeticAnimationMetadataDto} from '../../shared/bbmodel';
import {resolveCapeUvLayout} from '../../shared/cape';
import {
  buildCapeCandidateUrls,
  buildStableAnimationKey,
  computeCapeFrameAtTime,
  loadCapeTextureImage,
  resolveCapeFrameConfig,
  type ResolvedCapeFrameConfig,
} from '../lib/capeLoader';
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
  fallbackSrcs?: Array<string | null | undefined>;
  title: string;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  linkedMinecraft?: LinkedMinecraftPreviewProfile | null;
  skinUsername?: string | null;
  initialAngle?: CapeViewAngle;
  autoPlay?: boolean;
  compact?: boolean;
  className?: string;
  /** Enables Staff-only texture sheet switcher (keep false in customer-facing Store). */
  showFlatSheetToggle?: boolean;
  /** Enables Staff-only technical diagnostics such as frame counters and error details. */
  showDiagnostics?: boolean;
  onFrameChange?: (frameIndex: number, frameCount: number) => void;
  onLoadInfo?: (info: {naturalWidth: number; naturalHeight: number}) => void;
  onError?: () => void;
}

const VIEW_TARGET = new THREE.Vector3(0, 0.98, -0.04);

const CAMERA_PRESETS: Record<CapeViewAngle, {pos: [number, number, number]; label: string}> = {
  back: {pos: [0, 1.32, -4.35], label: 'Back'},
  'three-quarter': {pos: [-2.25, 1.4, -3.68], label: '3/4'},
  left: {pos: [4.32, 1.28, -0.04], label: 'Left'},
  right: {pos: [-4.32, 1.28, -0.04], label: 'Right'},
  front: {pos: [0, 1.32, 4.35], label: 'Front'},
};

const ANGLE_ORDER: CapeViewAngle[] = ['back', 'three-quarter', 'left', 'right', 'front'];
const MIN_ZOOM_DISTANCE = 2.05;
const MAX_ZOOM_DISTANCE = 7.0;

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
  fallbackSrcs,
  title,
  animationMetadata = null,
  linkedMinecraft = null,
  skinUsername = null,
  initialAngle = 'back',
  autoPlay = true,
  compact = false,
  className = '',
  showFlatSheetToggle = false,
  showDiagnostics = false,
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
  const requestRenderRef = useRef<() => void>(() => {});
  const startLoopRef = useRef<() => void>(() => {});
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
  const [retryCount, setRetryCount] = useState(0);
  const [webglFailed, setWebglFailed] = useState(false);
  const [frameInfo, setFrameInfo] = useState<{index: number; count: number}>({index: 0, count: 1});
  const [skinMode, setSkinMode] = useState<CapeSkinPreset>(() =>
    hasLinkedProfile ? 'linked' : 'steve',
  );
  const [skinNote, setSkinNote] = useState<string | null>(null);
  const userPickedSkinRef = useRef(false);

  // Never keep sheet view mounted if the flat toggle isn't enabled.
  const effectiveViewMode = showFlatSheetToggle ? viewMode : '3d';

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

  const animMetaRef = useRef(animationMetadata);
  animMetaRef.current = animationMetadata;
  const animationKey = buildStableAnimationKey(animationMetadata);

  const candidateUrlsKey = useMemo(
    () => buildCapeCandidateUrls([src, ...(fallbackSrcs ?? [])]).join('\n'),
    [src, fallbackSrcs],
  );

  // Loaded HTMLImageElement + animation slicing metadata stored in refs so 3D loop stays detached from React renders.
  const capeImageRef = useRef<HTMLImageElement | null>(null);
  const animStateRef = useRef<{
    frameCanvas: HTMLCanvasElement;
    config: ResolvedCapeFrameConfig;
    layout: {texW: number; texH: number};
    elapsedMs: number;
    currentIdx: number;
    ended: boolean;
  } | null>(null);

  const drawCapeFrame = useCallback((frameIdx: number) => {
    const img = capeImageRef.current;
    const anim = animStateRef.current;
    const rig = rigRef.current;
    if (!img || !anim || !rig) return false;

    const clamped = Math.max(0, Math.min(anim.config.frameCount - 1, frameIdx));
    const ctx = anim.frameCanvas.getContext('2d');
    if (!ctx) return false;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, anim.config.frameWidth, anim.config.frameHeight);
    ctx.drawImage(
      img,
      0,
      clamped * anim.config.frameHeight,
      anim.config.frameWidth,
      anim.config.frameHeight,
      0,
      0,
      anim.config.frameWidth,
      anim.config.frameHeight,
    );
    rig.setCapeTexture(anim.frameCanvas, anim.layout);
    requestRenderRef.current();
    return true;
  }, []);

  const syncAnglePreset = useCallback((angle: CapeViewAngle, instant = false) => {
    setActiveAngle(angle);
    const target = CAMERA_PRESETS[angle].pos;
    if ((instant || isSoftwareGlRef.current) && cameraRef.current && controlsRef.current) {
      desiredCamPosRef.current = null;
      cameraRef.current.position.set(target[0], target[1], target[2]);
      controlsRef.current.target.copy(VIEW_TARGET);
      controlsRef.current.update();
      requestRenderRef.current();
      return;
    }
    desiredCamPosRef.current = new THREE.Vector3(target[0], target[1], target[2]);
    startLoopRef.current();
  }, []);

  const handleZoomStep = useCallback((direction: 'in' | 'out') => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    desiredCamPosRef.current = null;
    const offset = camera.position.clone().sub(controls.target);
    const scale = direction === 'in' ? 0.8 : 1.24;
    const nextLength = Math.max(MIN_ZOOM_DISTANCE, Math.min(MAX_ZOOM_DISTANCE, offset.length() * scale));
    offset.setLength(nextLength);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    requestRenderRef.current();
  }, []);

  const handleTogglePlay = useCallback(() => {
    const anim = animStateRef.current;
    if (anim && anim.ended && !playingRef.current) {
      anim.elapsedMs = 0;
      anim.ended = false;
      anim.currentIdx = 0;
      drawCapeFrame(0);
      setFrameInfo({index: 0, count: anim.config.frameCount});
      onFrameChangeRef.current?.(0, anim.config.frameCount);
    }
    setPlaying((prev) => {
      const next = !prev;
      if (next) startLoopRef.current();
      return next;
    });
  }, [drawCapeFrame]);

  const handleRetry = useCallback(() => {
    setRetryCount((n) => n + 1);
  }, []);

  // 1. Mount isolated Three.js stage with Minecraft player rig + pedestal
  useEffect(() => {
    if (effectiveViewMode !== '3d' || webglFailed) return;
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
    renderer.toneMappingExposure = 1.04;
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

    // Studio 3-point + hemisphere lighting tuned so dark, vibrant, and animated capes all pop clearly
    const hemiLight = new THREE.HemisphereLight(0xfaf8ff, 0x2a2320, 0.94);
    scene.add(hemiLight);

    const backKeyLight = new THREE.DirectionalLight(0xfff4e8, 1.48);
    backKeyLight.position.set(-1.85, 2.9, -3.2);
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

    const frontFillLight = new THREE.DirectionalLight(0xeef3ff, 1.06);
    frontFillLight.position.set(2.1, 2.4, 3.2);
    scene.add(frontFillLight);

    const rimLight = new THREE.DirectionalLight(0xffcfb0, 0.62);
    rimLight.position.set(2.75, 1.8, -1.8);
    scene.add(rimLight);

    const initialSkinPayload =
      lastAppliedSkinRef.current ?? {
        canvas: createSteveFallbackSkinCanvas(),
        variant: 'classic' as const,
        source: 'fallback' as const,
      };
    const rig = createMinecraftCharacterRig({
      canvas: initialSkinPayload.canvas,
      capeCanvas: null,
      variant: initialSkinPayload.variant,
      source: initialSkinPayload.source,
    });
    // Slight natural hang angle so the cape drapes smoothly off the shoulders
    rig.capePivot.rotation.x = 0.14;

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const stage = createPedestalStageGroup(maxAnisotropy, envTexture);
    scene.add(stage.group);
    scene.add(rig.root);
    rigRef.current = rig;

    // Immediately apply already-loaded cape texture if mounted after texture load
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
    controls.minDistance = MIN_ZOOM_DISTANCE;
    controls.maxDistance = MAX_ZOOM_DISTANCE;
    controls.minPolarAngle = Math.PI * 0.16;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.update();
    controlsRef.current = controls;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    let loopRunning = false;
    let contextLost = false;
    let lastTs = performance.now();
    let swayPhase = 0;

    const shouldKeepAnimating = () => {
      if (disposed || contextLost) return false;
      if (desiredCamPosRef.current) return true;
      const anim = animStateRef.current;
      if (anim && anim.config.frameCount >= 2 && playingRef.current && !anim.ended) return true;
      if (!prefersReducedMotion && !isSoftwareGl && playingRef.current && capeImageRef.current) {
        return true;
      }
      return false;
    };

    const renderFrame = () => {
      if (disposed || contextLost) return;
      renderer.render(scene, camera);
    };

    const scheduleSoftwareFrame = (cb: () => void) => {
      const gl = renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          if (!sync) {
            timerId = window.setTimeout(cb, 80);
            return;
          }
          const status = gl.clientWaitSync(sync, 0, 0);
          if (status === gl.TIMEOUT_EXPIRED) {
            timerId = window.setTimeout(poll, 16);
          } else {
            gl.deleteSync(sync);
            timerId = window.setTimeout(cb, 80);
          }
        };
        timerId = window.setTimeout(poll, 16);
      } else {
        timerId = window.setTimeout(cb, 80);
      }
    };

    const tick = (now: number) => {
      rafId = 0;
      if (disposed || contextLost) {
        loopRunning = false;
        return;
      }

      const dt = Math.min(120, Math.max(0, now - lastTs));
      lastTs = now;

      let dirty = false;

      // Smoothly transition toward clicked angle preset (cancelled immediately on drag)
      const desired = desiredCamPosRef.current;
      if (desired) {
        camera.position.lerp(desired, Math.min(1, dt * 0.012));
        dirty = true;
        if (camera.position.distanceTo(desired) < 0.02) {
          camera.position.copy(desired);
          desiredCamPosRef.current = null;
        }
      }

      // Subtle living cape sway on hardware GPUs when playing
      if (!prefersReducedMotion && !isSoftwareGl && playingRef.current && capeImageRef.current) {
        swayPhase += dt * 0.0017;
        rig.capePivot.rotation.x = 0.14 + Math.sin(swayPhase) * 0.04;
        dirty = true;
      } else {
        rig.capePivot.rotation.x = 0.14;
      }

      // Advance animated cape frames respecting exact per-frame timing
      const anim = animStateRef.current;
      if (anim && anim.config.frameCount >= 2 && playingRef.current && !anim.ended) {
        anim.elapsedMs += dt;
        const {idx, ended} = computeCapeFrameAtTime(anim.config, anim.elapsedMs);
        if (idx !== anim.currentIdx) {
          anim.currentIdx = idx;
          drawCapeFrame(idx);
          dirty = true;
          setFrameInfo({index: idx, count: anim.config.frameCount});
          onFrameChangeRef.current?.(idx, anim.config.frameCount);
        }
        if (ended) {
          anim.ended = true;
          setPlaying(false);
        }
      }

      const controlsChanged = controls.update();
      if (dirty || controlsChanged) {
        renderFrame();
      }

      if (shouldKeepAnimating() || (controls.enableDamping && controlsChanged)) {
        if (isSoftwareGl) {
          scheduleSoftwareFrame(() => {
            if (!disposed) rafId = requestAnimationFrame(tick);
          });
        } else {
          rafId = requestAnimationFrame(tick);
        }
      } else {
        loopRunning = false;
      }
    };

    const startLoop = () => {
      if (disposed || contextLost || loopRunning) return;
      loopRunning = true;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const requestRender = () => {
      if (disposed || contextLost) return;
      renderFrame();
      if (shouldKeepAnimating()) {
        startLoop();
      }
    };

    requestRenderRef.current = requestRender;
    startLoopRef.current = startLoop;

    const handleControlStart = () => {
      desiredCamPosRef.current = null;
    };
    const handleControlChange = () => {
      if (!loopRunning) {
        renderFrame();
        if (controls.enableDamping) startLoop();
      }
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', handleControlChange);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      loopRunning = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
    };
    const handleContextRestored = () => {
      contextLost = false;
      rig.refreshCapeTexture();
      if (capeImageRef.current && animStateRef.current) {
        drawCapeFrame(animStateRef.current.currentIdx);
      }
      requestRender();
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
      renderFrame();
    });
    resizeObserver.observe(container);

    renderFrame();
    if (shouldKeepAnimating()) startLoop();

    return () => {
      disposed = true;
      loopRunning = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', handleControlChange);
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
      requestRenderRef.current = () => {};
      startLoopRef.current = () => {};
    };
  }, [effectiveViewMode, webglFailed, initialAngle, drawCapeFrame]);

  // 2. Apply selected Minecraft skin — NEVER disposes or blanks the attached cape!
  useEffect(() => {
    const applyBodySkin = (payload: {
      canvas: HTMLCanvasElement;
      variant: SkinVariant;
      source: 'mojang' | 'fallback';
    }) => {
      lastAppliedSkinRef.current = payload;
      const rig = rigRef.current;
      if (!rig) return;
      rig.setSkin(
        {
          canvas: payload.canvas,
          capeCanvas: null,
          variant: payload.variant,
          source: payload.source,
        },
        {preserveCape: true},
      );
      if (capeImageRef.current && animStateRef.current) {
        drawCapeFrame(animStateRef.current.currentIdx);
      } else {
        requestRenderRef.current();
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
          setSkinNote(showDiagnostics ? 'Skin unavailable; showing Steve.' : 'Using Steve skin.');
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
        setSkinNote(showDiagnostics ? 'Skin unavailable; showing Steve.' : 'Using Steve skin.');
        applyBodySkin({
          canvas: createSteveFallbackSkinCanvas(),
          variant: 'classic',
          source: 'fallback',
        });
      });

    return () => ac.abort();
  }, [
    skinMode,
    linkedMinecraft?.uuid,
    linkedMinecraft?.username,
    skinUsername,
    effectiveViewMode,
    showDiagnostics,
    drawCapeFrame,
  ]);

  // 3. Load and slice cape texture reliably with abort, retry, CORS-safe blob fetch, and stable metadata key
  useEffect(() => {
    const urls = candidateUrlsKey ? candidateUrlsKey.split('\n') : [];
    const ac = new AbortController();
    let disposeImage: (() => void) | null = null;

    setTextureStatus('loading');
    capeImageRef.current = null;
    animStateRef.current = null;
    rigRef.current?.setCapeTexture(null);
    requestRenderRef.current();

    if (urls.length === 0) {
      setTextureStatus('error');
      onErrorRef.current?.();
      return () => ac.abort();
    }

    void loadCapeTextureImage(urls, {
      signal: ac.signal,
      retries: 2,
      retryDelayMs: 350,
    })
      .then((result) => {
        if (ac.signal.aborted) {
          result.dispose();
          return;
        }
        disposeImage = result.dispose;

        const config = resolveCapeFrameConfig(
          result.naturalWidth,
          result.naturalHeight,
          animMetaRef.current,
        );
        const frameCanvas = document.createElement('canvas');
        frameCanvas.width = config.frameWidth;
        frameCanvas.height = config.frameHeight;

        capeImageRef.current = result.image;
        animStateRef.current = {
          frameCanvas,
          config,
          layout: resolveCapeUvLayout(config.frameWidth, config.frameHeight),
          elapsedMs: 0,
          currentIdx: 0,
          ended: false,
        };

        // Ensure cape texture is actually painted onto the rig before declaring ready.
        if (rigRef.current) {
          drawCapeFrame(0);
        }

        setFrameInfo({index: 0, count: config.frameCount});
        setPlaying(autoPlay);
        setTextureStatus('ready');
        onLoadInfoRef.current?.({
          naturalWidth: result.naturalWidth,
          naturalHeight: result.naturalHeight,
        });
        onFrameChangeRef.current?.(0, config.frameCount);
        startLoopRef.current();
      })
      .catch((err) => {
        if (ac.signal.aborted || (err as Error)?.name === 'AbortError') return;
        capeImageRef.current = null;
        animStateRef.current = null;
        rigRef.current?.setCapeTexture(null);
        setTextureStatus('error');
        onErrorRef.current?.();
      });

    return () => {
      ac.abort();
      capeImageRef.current = null;
      animStateRef.current = null;
      disposeImage?.();
    };
  }, [candidateUrlsKey, animationKey, autoPlay, retryCount, drawCapeFrame]);

  // Re-kick animation loop when play state flips to true
  useEffect(() => {
    if (playing && textureStatus === 'ready') {
      startLoopRef.current();
    }
  }, [playing, textureStatus]);

  const stageHeightClass = useMemo(
    () => (compact ? 'h-[300px] sm:h-[340px]' : 'h-[360px] sm:h-[470px]'),
    [compact],
  );

  const showAnimControls = frameInfo.count >= 2 && textureStatus === 'ready';

  return (
    <div
      data-cape-status={textureStatus}
      data-cape-frames={frameInfo.count}
      data-skin-mode={skinMode}
      className={`flex flex-col overflow-hidden rounded-xl border border-black/10 bg-[#131217] text-[#F5F3F1] dark:border-white/10 ${className}`}
    >
      {/* Quiet top bar: skin selector + Staff-only texture sheet switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#101014] px-3 py-2">
        <div
          role="group"
          aria-label="Character model"
          className="flex min-w-0 items-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.03] p-0.5"
        >
          {hasLinkedProfile && (
            <button
              type="button"
              onClick={() => handleSelectSkinMode('linked')}
              className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                skinMode === 'linked'
                  ? 'bg-[#E25303] text-white'
                  : 'text-[#B5AFA9] hover:text-white'
              }`}
              title={
                linkedMinecraft?.username
                  ? `Preview with ${linkedMinecraft.username}'s skin`
                  : 'Preview with your Minecraft skin'
              }
            >
              My Skin
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSelectSkinMode('steve')}
            className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              skinMode === 'steve'
                ? 'bg-[#E25303] text-white'
                : 'text-[#B5AFA9] hover:text-white'
            }`}
          >
            Steve
          </button>
          <button
            type="button"
            onClick={() => handleSelectSkinMode('alex')}
            className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              skinMode === 'alex'
                ? 'bg-[#E25303] text-white'
                : 'text-[#B5AFA9] hover:text-white'
            }`}
          >
            Alex
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {skinNote && (
            <span className="hidden text-[11px] text-[#C9AE9A] sm:inline">{skinNote}</span>
          )}
          {showFlatSheetToggle && (
            <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`min-h-[30px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === '3d'
                    ? 'bg-[#E25303] text-white'
                    : 'text-[#B5AFA9] hover:text-white'
                }`}
              >
                3D Model
              </button>
              <button
                type="button"
                onClick={() => setViewMode('sheet')}
                className={`min-h-[30px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === 'sheet'
                    ? 'bg-[#E25303] text-white'
                    : 'text-[#B5AFA9] hover:text-white'
                }`}
              >
                Texture Sheet
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Viewport */}
      {effectiveViewMode === 'sheet' || webglFailed ? (
        <div
          className={`relative flex w-full flex-col items-center justify-center p-4 ${stageHeightClass}`}
        >
          <CapePreview
            src={src}
            fallbackSrcs={fallbackSrcs}
            alt={`${title} cape preview`}
            animationMetadata={animationMetadata}
            face={effectiveViewMode === 'sheet' ? 'sheet' : 'back'}
            playing={playing}
            showDiagnostics={showDiagnostics}
            showTransparencyGrid={showDiagnostics}
            className="h-full w-full rounded-lg border border-white/10"
          />
          {webglFailed && effectiveViewMode === '3d' && (
            <p className="mt-2 text-center text-[11px] text-[#A8A4A0]">
              {showDiagnostics
                ? 'Interactive 3D view is unavailable on this browser; showing flat cape texture.'
                : 'Showing a flat preview on this device.'}
            </p>
          )}
        </div>
      ) : (
        <div
          className={`relative w-full select-none bg-[radial-gradient(ellipse_at_50%_42%,#34261f_0%,#1a171c_54%,#0e0e12_100%)] ${stageHeightClass}`}
          aria-label={`Interactive 3D preview for ${title}`}
        >
          {/* Isolated WebGL mount div — hidden until the cape texture is genuinely attached */}
          <div
            ref={mountRef}
            className={`h-full w-full cursor-grab transition-opacity duration-200 active:cursor-grabbing ${
              textureStatus === 'ready' ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          />

          {textureStatus === 'loading' && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#121116]/90 px-4 text-center"
            >
              <Loader2 className="h-6 w-6 animate-spin text-[#E25303]" aria-hidden="true" />
              <span className="text-xs font-medium text-[#D8D3CE]">
                {showDiagnostics ? 'Loading cape texture…' : 'Loading preview…'}
              </span>
            </div>
          )}

          {textureStatus === 'error' && (
            <div
              role="alert"
              className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#121116]/95 px-6 text-center"
            >
              <p className="text-sm font-semibold text-white">
                {showDiagnostics
                  ? 'Could not load this cape texture.'
                  : "We couldn't load this cape preview."}
              </p>
              <p className="max-w-xs text-xs text-[#A8A29C]">
                {showDiagnostics
                  ? 'The file may be missing, blocked by CORS, or invalid.'
                  : 'Please check your connection and try again.'}
              </p>
              <button
                type="button"
                onClick={handleRetry}
                className="mt-1 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Single-row bottom control dock */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#101014] px-3 py-2">
        {effectiveViewMode === '3d' && !webglFailed ? (
          <div className="flex items-center gap-0.5 overflow-x-auto">
            {ANGLE_ORDER.map((angle) => {
              const active = activeAngle === angle;
              return (
                <button
                  key={angle}
                  type="button"
                  onClick={() => syncAnglePreset(angle)}
                  className={`min-h-[32px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#E25303] text-white'
                      : 'text-[#B5AFA9] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {CAMERA_PRESETS[angle].label}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="text-[11px] text-[#9A948E]">
            {showDiagnostics
              ? effectiveViewMode === 'sheet'
                ? 'UV sprite sheet'
                : 'Static fallback'
              : 'Preview'}
          </span>
        )}

        <div className="flex shrink-0 items-center gap-1">
          {showAnimControls && (
            <>
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-[#F5F3F1] transition-colors hover:bg-white/15"
                title={playing ? 'Pause animation' : 'Play animation'}
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{playing ? 'Pause' : 'Play'}</span>
              </button>
              {showDiagnostics && (
                <span className="shrink-0 whitespace-nowrap px-1.5 font-mono text-[10px] tabular-nums text-[#A8A4A0]">
                  {frameInfo.index + 1}/{frameInfo.count}
                </span>
              )}
            </>
          )}

          {effectiveViewMode === '3d' && !webglFailed && (
            <>
              <button
                type="button"
                onClick={() => handleZoomStep('in')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-[#C5C2BE] transition-colors hover:bg-white/15 hover:text-white"
                aria-label="Zoom in"
                title="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoomStep('out')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-[#C5C2BE] transition-colors hover:bg-white/15 hover:text-white"
                aria-label="Zoom out"
                title="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => syncAnglePreset(initialAngle)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-[#C5C2BE] transition-colors hover:bg-white/15 hover:text-white"
                aria-label="Reset view"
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
