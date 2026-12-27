import {
  AlertTriangle,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Wind,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {type ReactNode, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import type {CosmeticAnimationMetadataDto, NormalizedBbmodel} from '../../shared/bbmodel';
import {resolveCapeUvLayout, resolveViewerCosmeticMode} from '../../shared/cape';
import {
  buildBbmodelCharacterAttachment,
  type BbmodelAttachmentCategory,
  type BuiltBbmodelAttachment,
} from '../lib/bbmodelThree';
import {
  buildCapeCandidateUrls,
  buildStableAnimationKey,
  CapeLoadError,
  computeCapeFrameAtTime,
  formatCapeLoadDiagnostic,
  loadCapeTextureImage,
  resolveCapeFrameConfig,
  type ResolvedCapeFrameConfig,
} from '../lib/capeLoader';
import {
  BUILTIN_PREVIEW_SKINS,
  createMinecraftCharacterRig,
  createPedestalStageGroup,
  createSteveFallbackSkinCanvas,
  fetchMinecraftSkinByProfile,
  loadOfficialDefaultSkin,
  renderSkinHeadThumbnailDataUrl,
  type MinecraftCharacterRig,
  type SkinDataSource,
  type SkinVariant,
} from '../lib/minecraftSkin';
import {CapePreview} from './CapePreview';
import {
  PreviewSkinSelector,
  type PreviewSkinSelection,
} from './store/PreviewSkinSelector';

export type CapeViewAngle = 'back' | 'three-quarter' | 'left' | 'right' | 'front';
export type CapeSkinPreset = 'linked' | 'steve' | 'alex';

export interface LinkedMinecraftPreviewProfile {
  uuid: string;
  username: string;
}

export interface Cape3DViewerProps {
  src?: string;
  fallbackSrcs?: Array<string | null | undefined>;
  /** Optional static fallback thumbnail shown only when WebGL cannot initialize. */
  fallbackPreviewUrl?: string | null;
  title: string;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  /** Optional Blockbench .bbmodel for non-cape cosmetics (wings, hats, back items, nametags, pets, other). */
  bbmodel?: NormalizedBbmodel | null;
  /** Cosmetic category used to select the correct attachment slot on the 3D character. */
  cosmeticCategory?: BbmodelAttachmentCategory;
  /** True while fetching the .bbmodel payload on demand. */
  isLoadingCosmetic?: boolean;
  /** Error message if the .bbmodel payload could not be loaded. */
  cosmeticLoadError?: string | null;
  /** Retry handler for failed .bbmodel payload fetches. */
  onRetryCosmetic?: () => void;
  /** Explicit preview mode; defaults to 'bbmodel' when cosmeticCategory is non-cape. */
  mode?: 'cape' | 'bbmodel';
  /** Optional top-right floating slot inside the 3D stage (e.g., 3D / Image toggle). */
  topRightSlot?: ReactNode;
  linkedMinecraft?: LinkedMinecraftPreviewProfile | null;
  skinUsername?: string | null;
  initialAngle?: CapeViewAngle;
  autoPlay?: boolean;
  compact?: boolean;
  variant?: 'default' | 'showcase';
  className?: string;
  /** Enables Staff-only texture sheet switcher (keep false in customer-facing Store). */
  showFlatSheetToggle?: boolean;
  /** Enables Staff-only technical diagnostics such as frame counters and error details. */
  showDiagnostics?: boolean;
  /** Shows the full skin dropdown & lookup modal (enabled by default in Store). */
  enableSkinSelector?: boolean;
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

const MIN_ZOOM_DISTANCE = 2.05;
const MAX_ZOOM_DISTANCE = 7.0;
const RECENT_SKINS_STORAGE_KEY = 'maple.store.recentPreviewSkins';
const MAX_RECENT_SKINS = 4;

function loadRecentSkinUsernames(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SKINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === 'string' && /^[a-zA-Z0-9_]{2,16}$/.test(v))
      .slice(0, MAX_RECENT_SKINS);
  } catch {
    return [];
  }
}

function saveRecentSkinUsernames(list: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      RECENT_SKINS_STORAGE_KEY,
      JSON.stringify(list.slice(0, MAX_RECENT_SKINS)),
    );
  } catch {
    // ignore storage quota errors
  }
}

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

function MapleStageWatermark() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none"
    >
      <svg
        viewBox="0 0 120 120"
        className="h-[78%] w-[78%] max-h-[430px] max-w-[430px] text-white/[0.045]"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinejoin="round"
      >
        <path d="M60 10L71 34L89 27L82 49L108 56L87 70L93 88L67 83L62 110H58L53 83L27 88L33 70L12 56L38 49L31 27L49 34L60 10Z" />
      </svg>
    </div>
  );
}

export function Cape3DViewer({
  src = '',
  fallbackSrcs,
  fallbackPreviewUrl = null,
  title,
  animationMetadata = null,
  bbmodel = null,
  cosmeticCategory = 'cloaks',
  isLoadingCosmetic = false,
  cosmeticLoadError = null,
  onRetryCosmetic,
  mode,
  topRightSlot,
  linkedMinecraft = null,
  skinUsername = null,
  initialAngle = 'back',
  autoPlay = true,
  compact = false,
  variant = 'default',
  className = '',
  showFlatSheetToggle = false,
  showDiagnostics = false,
  enableSkinSelector = true,
  onFrameChange,
  onLoadInfo,
  onError,
}: Cape3DViewerProps) {
  const effectiveMode: 'cape' | 'bbmodel' = resolveViewerCosmeticMode({
    mode,
    cosmeticCategory,
    hasBbmodel: Boolean(bbmodel),
    src,
  });

  const mountRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<MinecraftCharacterRig | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const desiredCamPosRef = useRef<THREE.Vector3 | null>(null);
  const desiredTargetRef = useRef<THREE.Vector3 | null>(null);
  const isSoftwareGlRef = useRef(false);
  const requestRenderRef = useRef<() => void>(() => {});
  const startLoopRef = useRef<() => void>(() => {});
  const maxAnisotropyRef = useRef(1);
  const initialAngleRef = useRef<CapeViewAngle>(initialAngle);
  initialAngleRef.current = initialAngle;
  const didMountSwitchRef = useRef(false);

  const lastAppliedSkinRef = useRef<{
    canvas: HTMLCanvasElement;
    variant: SkinVariant;
    source: SkinDataSource;
  } | null>(null);

  const hasLinkedProfile = Boolean(linkedMinecraft?.uuid?.trim() || skinUsername?.trim());
  const linkedKey = linkedMinecraft?.uuid?.trim() || skinUsername?.trim() || '';

  const [rigMountVersion, setRigMountVersion] = useState(0);
  const [viewMode, setViewMode] = useState<'3d' | 'sheet'>('3d');
  const [showPlayer, setShowPlayer] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(autoPlay);
  const [swayEnabled, setSwayEnabled] = useState<boolean>(true);
  const [textureStatus, setTextureStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    effectiveMode === 'cape' ? 'loading' : 'idle',
  );
  const [bbmodelStatus, setBbmodelStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    effectiveMode === 'bbmodel' ? 'loading' : 'idle',
  );
  const [retryCount, setRetryCount] = useState(0);
  const [bbmodelRetryCount, setBbmodelRetryCount] = useState(0);
  const [webglFailed, setWebglFailed] = useState(false);
  const [fallbackImgFailed, setFallbackImgFailed] = useState(false);
  const [frameInfo, setFrameInfo] = useState<{index: number; count: number}>({index: 0, count: 1});
  const [capeErrorDiag, setCapeErrorDiag] = useState<string | null>(null);

  const [skinSelection, setSkinSelection] = useState<PreviewSkinSelection>(() =>
    hasLinkedProfile ? {kind: 'linked'} : {kind: 'builtin', id: 'steve'},
  );
  const [activeVariant, setActiveVariant] = useState<SkinVariant>('classic');
  const [activeSkinSource, setActiveSkinSource] = useState<SkinDataSource>('fallback');
  const [activeThumbUrl, setActiveThumbUrl] = useState<string | null>(null);
  const [skinLoading, setSkinLoading] = useState(false);
  const [skinError, setSkinError] = useState<string | null>(null);
  const [recentUsernames, setRecentUsernames] = useState<string[]>(() =>
    loadRecentSkinUsernames(),
  );
  const [thumbnailByUsername, setThumbnailByUsername] = useState<Record<string, string>>({});
  const userPickedSkinRef = useRef(false);

  // Never keep sheet view mounted if the flat toggle isn't enabled or non-cape mode is active.
  const effectiveViewMode = showFlatSheetToggle && effectiveMode === 'cape' ? viewMode : '3d';

  const swayEnabledRef = useRef(swayEnabled);
  swayEnabledRef.current = swayEnabled;

  useEffect(() => {
    setFallbackImgFailed(false);
  }, [fallbackPreviewUrl]);

  useEffect(() => {
    if (!hasLinkedProfile && skinSelection.kind === 'linked') {
      setSkinSelection({kind: 'builtin', id: 'steve'});
      setSkinError(null);
    } else if (
      hasLinkedProfile &&
      !userPickedSkinRef.current &&
      skinSelection.kind === 'builtin' &&
      skinSelection.id === 'steve'
    ) {
      setSkinSelection({kind: 'linked'});
    }
  }, [hasLinkedProfile, linkedKey, skinSelection]);

  const handleSelectSkin = useCallback((next: PreviewSkinSelection) => {
    userPickedSkinRef.current = true;
    setSkinError(null);
    setSkinSelection(next);
  }, []);

  const handleResetDefaultSkin = useCallback(() => {
    userPickedSkinRef.current = false;
    setSkinError(null);
    setSkinSelection(
      hasLinkedProfile ? {kind: 'linked'} : {kind: 'builtin', id: 'steve'},
    );
  }, [hasLinkedProfile]);

  const handleLookupUsername = useCallback((username: string) => {
    userPickedSkinRef.current = true;
    setSkinError(null);
    setSkinSelection({kind: 'username', username});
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
    () => (effectiveMode === 'cape' ? buildCapeCandidateUrls([src, ...(fallbackSrcs ?? [])]).join('\n') : ''),
    [effectiveMode, src, fallbackSrcs],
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

  const activeAttachmentRef = useRef<BuiltBbmodelAttachment | null>(null);

  const drawCapeFrame = useCallback((frameIdx: number, throwOnError = false) => {
    const img = capeImageRef.current;
    const anim = animStateRef.current;
    const rig = rigRef.current;
    if (!img || !anim || !rig) return false;

    const clamped = Math.max(0, Math.min(anim.config.frameCount - 1, frameIdx));
    const ctx = anim.frameCanvas.getContext('2d');
    if (!ctx) {
      const err = new CapeLoadError('texture_creation', 'Could not initialize 2D frame canvas context.');
      if (throwOnError) throw err;
      console.error('[Maple Cape3D]', {stage: err.stage, message: err.message});
      return false;
    }

    try {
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
    } catch (err) {
      const wrapped = new CapeLoadError('texture_creation', 'Failed to draw cape texture frame.', {
        causeMessage: err instanceof Error ? err.message : String(err),
      });
      if (throwOnError) throw wrapped;
      console.error('[Maple Cape3D]', {stage: wrapped.stage, message: wrapped.message, cause: wrapped.causeMessage});
      return false;
    }

    try {
      rig.setCapeTexture(anim.frameCanvas, anim.layout);
    } catch (err) {
      const wrapped = new CapeLoadError('material_assignment', 'Failed to bind cape texture to 3D material.', {
        causeMessage: err instanceof Error ? err.message : String(err),
      });
      if (throwOnError) throw wrapped;
      console.error('[Maple Cape3D]', {stage: wrapped.stage, message: wrapped.message, cause: wrapped.causeMessage});
      return false;
    }

    requestRenderRef.current();
    return true;
  }, []);

  const syncAnglePreset = useCallback((angle: CapeViewAngle, instant = false) => {
    const target = CAMERA_PRESETS[angle].pos;
    if ((instant || isSoftwareGlRef.current) && cameraRef.current && controlsRef.current) {
      desiredCamPosRef.current = null;
      desiredTargetRef.current = null;
      cameraRef.current.position.set(target[0], target[1], target[2]);
      controlsRef.current.target.copy(VIEW_TARGET);
      controlsRef.current.update();
      requestRenderRef.current();
      return;
    }
    desiredCamPosRef.current = new THREE.Vector3(target[0], target[1], target[2]);
    desiredTargetRef.current = VIEW_TARGET.clone();
    startLoopRef.current();
  }, []);

  // Smoothly reposition camera & reset play state when switching between products without tearing down WebGL.
  const productIdentityKey = `${effectiveMode}|${cosmeticCategory}|${title}|${candidateUrlsKey}`;
  useEffect(() => {
    if (!didMountSwitchRef.current) {
      didMountSwitchRef.current = true;
      return;
    }
    setPlaying(autoPlay);
    setFrameInfo({index: 0, count: 1});
    syncAnglePreset(initialAngle);
  }, [productIdentityKey, initialAngle, autoPlay, syncAnglePreset]);

  const handleZoomStep = useCallback((direction: 'in' | 'out') => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    desiredCamPosRef.current = null;
    desiredTargetRef.current = null;
    const offset = camera.position.clone().sub(controls.target);
    const scale = direction === 'in' ? 0.8 : 1.24;
    const nextLength = Math.max(
      MIN_ZOOM_DISTANCE,
      Math.min(MAX_ZOOM_DISTANCE, offset.length() * scale),
    );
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

  const handleToggleSway = useCallback(() => {
    setSwayEnabled((prev) => {
      const next = !prev;
      swayEnabledRef.current = next;
      if (next) startLoopRef.current();
      else {
        if (rigRef.current) rigRef.current.capePivot.rotation.x = 0.14;
        requestRenderRef.current();
      }
      return next;
    });
  }, []);

  const handleRetryCape = useCallback(() => {
    setRetryCount((n) => n + 1);
  }, []);

  const handleRetryModel = useCallback(() => {
    if (onRetryCosmetic && !bbmodel) {
      onRetryCosmetic();
      return;
    }
    setBbmodelRetryCount((n) => n + 1);
  }, [bbmodel, onRetryCosmetic]);

  // 1. Mount isolated Three.js stage with Minecraft player rig + pedestal.
  // Never depends on initialAngle/product props so switching products preserves WebGL & skin state.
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
    const initialPos = CAMERA_PRESETS[initialAngleRef.current].pos;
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

    // Studio 3-point + hemisphere lighting tuned so dark, vibrant, and animated cosmetics all pop clearly
    const hemiLight = new THREE.HemisphereLight(0xfaf8ff, 0x2a2320, 0.96);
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

    const frontFillLight = new THREE.DirectionalLight(0xeef3ff, 1.12);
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
    rig.capePivot.rotation.x = 0.14;

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    maxAnisotropyRef.current = maxAnisotropy;
    const stage = createPedestalStageGroup(maxAnisotropy, envTexture);
    scene.add(stage.group);
    scene.add(rig.root);
    rigRef.current = rig;
    setRigMountVersion((v) => v + 1);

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
      if (desiredCamPosRef.current || desiredTargetRef.current) return true;
      const anim = animStateRef.current;
      if (anim && anim.config.frameCount >= 2 && playingRef.current && !anim.ended) return true;
      if (
        !prefersReducedMotion &&
        !isSoftwareGl &&
        swayEnabledRef.current &&
        capeImageRef.current
      ) {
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

      const desired = desiredCamPosRef.current;
      const desiredTarget = desiredTargetRef.current;
      const alpha = Math.min(1, dt * 0.012);
      if (desired) {
        camera.position.lerp(desired, alpha);
        dirty = true;
        if (camera.position.distanceTo(desired) < 0.02) {
          camera.position.copy(desired);
          desiredCamPosRef.current = null;
        }
      }
      if (desiredTarget) {
        controls.target.lerp(desiredTarget, alpha);
        dirty = true;
        if (controls.target.distanceTo(desiredTarget) < 0.01) {
          controls.target.copy(desiredTarget);
          desiredTargetRef.current = null;
        }
      }

      // Subtle living cape sway on hardware GPUs when enabled
      if (
        !prefersReducedMotion &&
        !isSoftwareGl &&
        swayEnabledRef.current &&
        capeImageRef.current
      ) {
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
      desiredTargetRef.current = null;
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
      if (activeAttachmentRef.current) {
        rig.setAttachedCosmetic(null, 'none');
        activeAttachmentRef.current.dispose();
        activeAttachmentRef.current = null;
      }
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
      desiredTargetRef.current = null;
      requestRenderRef.current = () => {};
      startLoopRef.current = () => {};
    };
  }, [effectiveViewMode, webglFailed, drawCapeFrame]);

  // 2. Apply selected Minecraft skin from authoritative sources — preserves cape & cosmetic attachments!
  useEffect(() => {
    const applyBodySkin = (payload: {
      canvas: HTMLCanvasElement;
      variant: SkinVariant;
      source: SkinDataSource;
    }) => {
      lastAppliedSkinRef.current = payload;
      setActiveVariant(payload.variant);
      setActiveSkinSource(payload.source);
      const thumb = renderSkinHeadThumbnailDataUrl(payload.canvas, 48);
      if (thumb) setActiveThumbUrl(thumb);
      const rig = rigRef.current;
      if (!rig) return thumb;
      rig.setSkin(
        {
          canvas: payload.canvas,
          capeCanvas: null,
          variant: payload.variant,
          source: payload.source,
        },
        {preserveCape: true, preserveCosmetic: true},
      );
      if (capeImageRef.current && animStateRef.current) {
        drawCapeFrame(animStateRef.current.currentIdx);
      } else {
        requestRenderRef.current();
      }
      return thumb;
    };

    const ac = new AbortController();

    if (skinSelection.kind === 'builtin') {
      setSkinLoading(true);
      setSkinError(null);
      const def =
        BUILTIN_PREVIEW_SKINS.find((s) => s.id === skinSelection.id) ??
        BUILTIN_PREVIEW_SKINS[0];
      void loadOfficialDefaultSkin(def.id, {signal: ac.signal}).then((skinData) => {
        if (ac.signal.aborted) return;
        setSkinLoading(false);
        applyBodySkin({
          canvas: skinData.canvas,
          variant: skinData.variant,
          source: skinData.source,
        });
        if (skinData.source === 'fallback') {
          setSkinError(`Could not load official ${def.name} skin asset.`);
        }
      });
      return () => ac.abort();
    }

    const isUsernameLookup = skinSelection.kind === 'username';
    const uuid = isUsernameLookup ? null : linkedMinecraft?.uuid?.trim() || null;
    const username = isUsernameLookup
      ? skinSelection.username.trim()
      : linkedMinecraft?.username?.trim() || skinUsername?.trim() || null;

    if (!uuid && !username) {
      setSkinLoading(false);
      setSkinError(null);
      void loadOfficialDefaultSkin('steve', {signal: ac.signal}).then((skinData) => {
        if (ac.signal.aborted) return;
        applyBodySkin({
          canvas: skinData.canvas,
          variant: 'classic',
          source: skinData.source,
        });
      });
      return () => ac.abort();
    }

    setSkinLoading(true);
    setSkinError(null);

    void fetchMinecraftSkinByProfile({
      uuid,
      username,
      includeCape: false,
      signal: ac.signal,
    })
      .then((skinData) => {
        if (ac.signal.aborted) return;
        setSkinLoading(false);
        if (skinData.source === 'fallback') {
          if (isUsernameLookup) {
            setSkinError(`Could not find a Mojang skin for "${username}".`);
            return;
          }
          setSkinError(showDiagnostics ? 'Skin unavailable; showing Steve.' : 'Using default Steve skin.');
          applyBodySkin({
            canvas: skinData.canvas,
            variant: 'classic',
            source: 'fallback',
          });
          return;
        }
        setSkinError(null);
        const thumb = applyBodySkin({
          canvas: skinData.canvas,
          variant: skinData.variant,
          source: skinData.source,
        });
        if (username && thumb) {
          setThumbnailByUsername((prev) => ({
            ...prev,
            [username.toLowerCase()]: thumb,
          }));
        }
        if (isUsernameLookup && username) {
          setRecentUsernames((prev) => {
            const next = [
              username,
              ...prev.filter((u) => u.toLowerCase() !== username.toLowerCase()),
            ].slice(0, MAX_RECENT_SKINS);
            saveRecentSkinUsernames(next);
            return next;
          });
        }
      })
      .catch((err) => {
        if (ac.signal.aborted) return;
        setSkinLoading(false);
        const msg =
          err instanceof Error && /rate limit/i.test(err.message)
            ? err.message
            : `Could not load skin for "${username}".`;
        if (isUsernameLookup) {
          setSkinError(msg);
          return;
        }
        setSkinError(showDiagnostics ? `${msg} Showing Steve.` : 'Using default Steve skin.');
        void loadOfficialDefaultSkin('steve', {signal: ac.signal}).then((steve) => {
          if (ac.signal.aborted) return;
          applyBodySkin({
            canvas: steve.canvas,
            variant: 'classic',
            source: steve.source,
          });
        });
      });

    return () => ac.abort();
  }, [
    skinSelection,
    linkedMinecraft?.uuid,
    linkedMinecraft?.username,
    skinUsername,
    effectiveViewMode,
    showDiagnostics,
    rigMountVersion,
    drawCapeFrame,
  ]);

  // 3. Load and slice cape texture reliably when in cape mode
  useEffect(() => {
    if (effectiveMode !== 'cape') {
      capeImageRef.current = null;
      animStateRef.current = null;
      rigRef.current?.setCapeTexture(null);
      setTextureStatus('idle');
      requestRenderRef.current();
      return;
    }

    const urls = candidateUrlsKey ? candidateUrlsKey.split('\n') : [];
    const ac = new AbortController();
    let disposeImage: (() => void) | null = null;

    setTextureStatus('loading');
    setCapeErrorDiag(null);
    capeImageRef.current = null;
    animStateRef.current = null;
    rigRef.current?.setCapeTexture(null);
    requestRenderRef.current();

    if (urls.length === 0) {
      const err = new CapeLoadError('url_resolution', 'No full-resolution cape asset URL resolved.');
      console.error('[Maple Cape3D]', {title, stage: err.stage, message: err.message});
      setCapeErrorDiag(formatCapeLoadDiagnostic(err));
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

        if (rigRef.current) {
          drawCapeFrame(0, true);
        }

        setFrameInfo({index: 0, count: config.frameCount});
        setPlaying(autoPlay);
        setCapeErrorDiag(null);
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
        const diag = formatCapeLoadDiagnostic(err);
        if (err instanceof CapeLoadError) {
          console.error('[Maple Cape3D]', {
            title,
            stage: err.stage,
            url: err.url,
            httpStatus: err.httpStatus,
            contentType: err.contentType,
            attempts: err.attempts,
            message: err.message,
            cause: err.causeMessage,
          });
        } else {
          console.error('[Maple Cape3D]', {title, stage: 'unknown', error: diag});
        }
        capeImageRef.current = null;
        animStateRef.current = null;
        rigRef.current?.setCapeTexture(null);
        setCapeErrorDiag(diag);
        setTextureStatus('error');
        onErrorRef.current?.();
      });

    return () => {
      ac.abort();
      capeImageRef.current = null;
      animStateRef.current = null;
      disposeImage?.();
    };
  }, [effectiveMode, candidateUrlsKey, animationKey, autoPlay, retryCount, drawCapeFrame, title]);

  // 4. Attach Blockbench .bbmodel cosmetics directly onto the 3D Minecraft character rig
  useEffect(() => {
    const rig = rigRef.current;

    const cleanupAttachment = () => {
      if (activeAttachmentRef.current) {
        rigRef.current?.setAttachedCosmetic(null, 'none');
        activeAttachmentRef.current.dispose();
        activeAttachmentRef.current = null;
      }
    };

    if (effectiveMode !== 'bbmodel') {
      cleanupAttachment();
      setBbmodelStatus('idle');
      requestRenderRef.current();
      return;
    }

    if (isLoadingCosmetic) {
      cleanupAttachment();
      setBbmodelStatus('loading');
      requestRenderRef.current();
      return;
    }

    if (cosmeticLoadError || !bbmodel) {
      cleanupAttachment();
      setBbmodelStatus('error');
      requestRenderRef.current();
      return;
    }

    if (!rig) return;

    cleanupAttachment();

    if (!Array.isArray(bbmodel.elements) || bbmodel.elements.length === 0) {
      setBbmodelStatus('error');
      onErrorRef.current?.();
      return;
    }

    const expectedTexCount = bbmodel.textures.filter((t) => Boolean(t.source)).length;
    let settledTexCount = 0;
    let failedTexCount = 0;
    let cancelled = false;

    setBbmodelStatus(expectedTexCount > 0 ? 'loading' : 'ready');

    const built = buildBbmodelCharacterAttachment(
      bbmodel,
      cosmeticCategory,
      maxAnisotropyRef.current,
      () => {
        if (cancelled) return;
        settledTexCount += 1;
        requestRenderRef.current();
        if (settledTexCount >= expectedTexCount) {
          setBbmodelStatus(failedTexCount > 0 ? 'error' : 'ready');
        }
      },
      () => {
        if (cancelled) return;
        settledTexCount += 1;
        failedTexCount += 1;
        setBbmodelStatus('error');
        onErrorRef.current?.();
        requestRenderRef.current();
      },
    );

    activeAttachmentRef.current = built;
    rig.setAttachedCosmetic(built.object, built.slot);
    requestRenderRef.current();

    return () => {
      cancelled = true;
      if (activeAttachmentRef.current === built) {
        rigRef.current?.setAttachedCosmetic(null, 'none');
        built.dispose();
        activeAttachmentRef.current = null;
      }
    };
  }, [
    effectiveMode,
    bbmodel,
    cosmeticCategory,
    isLoadingCosmetic,
    cosmeticLoadError,
    rigMountVersion,
    bbmodelRetryCount,
  ]);

  // Re-kick animation loop when play state flips to true
  useEffect(() => {
    if (playing && effectiveMode === 'cape' && textureStatus === 'ready') {
      startLoopRef.current();
    }
  }, [playing, effectiveMode, textureStatus]);

  // Keep player character visibility synced for Cape Only vs On Player preview
  useEffect(() => {
    rigRef.current?.setCharacterVisible(effectiveMode === 'cape' ? showPlayer : true);
    requestRenderRef.current();
  }, [showPlayer, effectiveMode, rigMountVersion]);

  const stageHeightClass = useMemo(() => {
    if (variant === 'showcase') return 'h-[420px] sm:h-[510px] lg:h-[580px]';
    if (compact) return 'h-[310px] sm:h-[360px]';
    return 'h-[380px] sm:h-[480px]';
  }, [compact, variant]);

  const showAnimControls =
    effectiveMode === 'cape' && frameInfo.count >= 2 && textureStatus === 'ready';
  const assetStatus = effectiveMode === 'cape' ? textureStatus : bbmodelStatus;
  const legacySkinMode =
    skinSelection.kind === 'linked'
      ? 'linked'
      : skinSelection.kind === 'builtin'
        ? skinSelection.id
        : 'username';

  return (
    <div
      data-cape-status={effectiveMode === 'cape' ? textureStatus : 'idle'}
      data-cosmetic-status={assetStatus}
      data-preview-mode={effectiveMode}
      data-cape-frames={effectiveMode === 'cape' && textureStatus === 'ready' ? frameInfo.count : 1}
      data-skin-mode={legacySkinMode}
      data-skin-source={activeSkinSource}
      className={`relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#131217] text-[#F5F3F1] ${className}`}
    >
      {/* Viewport */}
      {effectiveViewMode === 'sheet' || webglFailed ? (
        <div
          className={`relative flex w-full flex-col items-center justify-center bg-[radial-gradient(ellipse_at_50%_42%,#2E2019_0%,#17161C_56%,#0E0E12_100%)] p-4 ${stageHeightClass}`}
        >
          {effectiveMode === 'cape' ? (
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
          ) : fallbackPreviewUrl && !fallbackImgFailed ? (
            <img
              src={fallbackPreviewUrl}
              alt={title}
              referrerPolicy="no-referrer"
              onError={() => setFallbackImgFailed(true)}
              className="max-h-72 w-auto rounded-lg object-contain"
            />
          ) : (
            <p className="text-xs text-[#A8A4A0]">Interactive 3D view is unavailable on this browser.</p>
          )}

          {webglFailed && effectiveViewMode === '3d' && (
            <p className="mt-2 text-center text-[11px] text-[#A8A4A0]">
              {showDiagnostics
                ? 'Interactive 3D view is unavailable on this browser; showing flat preview.'
                : 'Showing a static preview on this device.'}
            </p>
          )}

          {/* Keep Staff top-right switcher accessible in Sheet mode */}
          {(showFlatSheetToggle || topRightSlot) && (
            <div className="absolute right-3 top-3 z-20 flex items-center gap-2">
              {topRightSlot}
              {showFlatSheetToggle && effectiveMode === 'cape' && (
                <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-white/12 bg-[#141418] p-0.5 shadow-lg">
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
          )}
        </div>
      ) : (
        <div
          className={`relative w-full select-none bg-[radial-gradient(ellipse_at_50%_42%,#2E2019_0%,#17161C_56%,#0E0E12_100%)] ${stageHeightClass}`}
          aria-label={`Interactive 3D preview for ${title}`}
        >
          <MapleStageWatermark />

          {/* Isolated WebGL mount div — ALWAYS visible so the 3D Minecraft character never disappears */}
          <div
            ref={mountRef}
            className="relative z-10 h-full w-full cursor-grab opacity-100 active:cursor-grabbing"
          />

          {/* Floating top-left Skin Selector */}
          {(effectiveMode !== 'cape' || showPlayer) && (
            <div className="absolute left-3 top-3 z-20 flex flex-col items-start gap-1.5">
              {enableSkinSelector ? (
                <PreviewSkinSelector
                  selection={skinSelection}
                  onSelect={handleSelectSkin}
                  linkedProfile={
                    linkedMinecraft
                      ? {uuid: linkedMinecraft.uuid, username: linkedMinecraft.username}
                      : skinUsername
                        ? {uuid: '', username: skinUsername}
                        : null
                  }
                  activeVariant={activeVariant}
                  activeThumbUrl={activeThumbUrl}
                  loading={skinLoading}
                  error={skinError}
                  onClearError={() => setSkinError(null)}
                  onResetDefault={handleResetDefaultSkin}
                  recentUsernames={recentUsernames}
                  thumbnailByUsername={thumbnailByUsername}
                  onLookupUsername={handleLookupUsername}
                  compact={compact}
                />
              ) : (
                <div
                  role="group"
                  aria-label="Character model"
                  className="flex min-w-0 items-center gap-0.5 rounded-lg border border-white/12 bg-[#141418] p-0.5 shadow-[0_8px_24px_rgba(0,0,0,0.42)]"
                >
                  {hasLinkedProfile && (
                    <button
                      type="button"
                      onClick={() => handleSelectSkin({kind: 'linked'})}
                      className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        skinSelection.kind === 'linked'
                          ? 'bg-[#E25303] text-white'
                          : 'text-[#B5AFA9] hover:text-white'
                      }`}
                    >
                      My Skin
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSelectSkin({kind: 'builtin', id: 'steve'})}
                    className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      skinSelection.kind === 'builtin' && skinSelection.id === 'steve'
                        ? 'bg-[#E25303] text-white'
                        : 'text-[#B5AFA9] hover:text-white'
                    }`}
                  >
                    Steve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectSkin({kind: 'builtin', id: 'alex'})}
                    className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      skinSelection.kind === 'builtin' && skinSelection.id === 'alex'
                        ? 'bg-[#E25303] text-white'
                        : 'text-[#B5AFA9] hover:text-white'
                    }`}
                  >
                    Alex
                  </button>
                </div>
              )}

              {skinError && (
                <div
                  role="status"
                  className="inline-flex max-w-[260px] items-center gap-1.5 rounded-lg border border-amber-400/35 bg-[#1B1712] px-2.5 py-1 text-[11px] font-medium text-amber-200 shadow-lg"
                >
                  <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
                  <span className="truncate">{skinError}</span>
                </div>
              )}
            </div>
          )}

          {/* Floating top-right slot (e.g., PDP 3D/Image toggle or Staff Texture Sheet switcher) */}
          {(topRightSlot || (showFlatSheetToggle && effectiveMode === 'cape')) && (
            <div className="absolute right-3 top-3 z-20 flex items-center gap-2">
              {topRightSlot}
              {showFlatSheetToggle && effectiveMode === 'cape' && (
                <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-white/12 bg-[#141418] p-0.5 shadow-[0_8px_24px_rgba(0,0,0,0.42)]">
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
          )}

          {/* Non-blocking asset loading pill — character stays completely visible & interactive */}
          {assetStatus === 'loading' && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute bottom-16 right-3 z-20 inline-flex items-center gap-2 rounded-lg border border-white/12 bg-[#141418] px-3 py-1.5 text-[11px] font-medium text-[#E4E0DC] shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E25303]" aria-hidden="true" />
              <span>
                {effectiveMode === 'cape'
                  ? showDiagnostics
                    ? 'Loading cape texture…'
                    : 'Loading cape…'
                  : 'Loading 3D cosmetic…'}
              </span>
            </div>
          )}

          {/* Non-blocking inline error banner — never covers or hides the 3D character */}
          {assetStatus === 'error' && (
            <div
              role="alert"
              className="absolute bottom-16 left-3 right-3 z-20 mx-auto flex max-w-md flex-wrap items-center justify-between gap-2.5 rounded-xl border border-rose-400/35 bg-[#1B1416] px-3.5 py-2.5 text-xs text-white shadow-[0_12px_32px_rgba(0,0,0,0.6)] sm:left-auto sm:right-3"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-semibold text-white">
                    {effectiveMode === 'cape'
                      ? showDiagnostics
                        ? 'Could not load this cape texture.'
                        : 'Cape texture failed to load.'
                      : cosmeticLoadError || '3D model could not be loaded.'}
                  </p>
                  {showDiagnostics && (
                    <p className="break-all font-mono text-[10px] text-[#C7B4B6]">
                      {capeErrorDiag ?? 'The asset may be missing, blocked by CORS, or invalid.'}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={effectiveMode === 'cape' ? handleRetryCape : handleRetryModel}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#C74602]"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* Floating bottom-left compact control dock */}
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-end justify-between gap-2">
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-white/12 bg-[#141418] p-1 shadow-[0_10px_28px_rgba(0,0,0,0.52)]">
              <button
                type="button"
                onClick={() => handleZoomStep('in')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#D5D0CA] transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Zoom in"
                title="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleZoomStep('out')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#D5D0CA] transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Zoom out"
                title="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {effectiveMode === 'cape' && (
                <button
                  type="button"
                  onClick={handleToggleSway}
                  aria-pressed={swayEnabled}
                  title={swayEnabled ? 'Disable cape motion' : 'Enable cape motion'}
                  aria-label={swayEnabled ? 'Disable cape motion' : 'Enable cape motion'}
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    swayEnabled
                      ? 'bg-[#E25303]/20 text-[#F09A5A]'
                      : 'text-[#A5A09B] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}

              {showAnimControls && (
                <>
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#222129] px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#2C2B35]"
                    title={playing ? 'Pause animation' : 'Play animation'}
                  >
                    {playing ? (
                      <Pause className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Play className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{playing ? 'Pause' : 'Play'}</span>
                  </button>
                  {showDiagnostics && (
                    <span className="shrink-0 whitespace-nowrap px-1 font-mono text-[10px] tabular-nums text-[#A8A4A0]">
                      {frameInfo.index + 1}/{frameInfo.count}
                    </span>
                  )}
                </>
              )}

              {effectiveMode === 'cape' && (
                <>
                  <span className="mx-0.5 hidden h-4 w-px bg-white/10 sm:inline-block" aria-hidden="true" />
                  <div
                    role="group"
                    aria-label="Cape preview mode"
                    className="flex items-center gap-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setShowPlayer(true)}
                      aria-pressed={showPlayer}
                      className={`min-h-[32px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        showPlayer
                          ? 'bg-[#E25303] text-white'
                          : 'text-[#B5AFA9] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      On Player
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPlayer(false)}
                      aria-pressed={!showPlayer}
                      className={`min-h-[32px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        !showPlayer
                          ? 'bg-[#E25303] text-white'
                          : 'text-[#B5AFA9] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      Cape Only
                    </button>
                  </div>
                </>
              )}

              <span className="mx-0.5 hidden h-4 w-px bg-white/10 sm:inline-block" aria-hidden="true" />

              <button
                type="button"
                onClick={() => syncAnglePreset(initialAngle)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#D5D0CA] transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Reset view"
                title="Reset view"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
