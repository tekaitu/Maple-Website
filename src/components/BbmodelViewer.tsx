import {Box, Pause, Play, RotateCcw, ZoomIn, ZoomOut} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import type {NormalizedBbmodel} from '../../shared/bbmodel';
import {buildBbmodelThreeGroup} from '../lib/bbmodelThree';

export interface BbmodelViewerProps {
  model: NormalizedBbmodel;
  title?: string;
  interactive?: boolean;
  autoRotate?: boolean;
  showControlsHint?: boolean;
  showDockControls?: boolean;
  className?: string;
}

const MIN_DISTANCE = 0.8;
const MAX_DISTANCE = 8.0;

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

export function BbmodelViewer({
  model,
  title = '3D Preview',
  interactive = true,
  autoRotate = false,
  showControlsHint = false,
  showDockControls = false,
  className = 'h-56 w-full',
}: BbmodelViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const autoRotateRef = useRef(autoRotate);
  const [webglError, setWebglError] = useState(false);
  const [textureWarning, setTextureWarning] = useState(false);
  const [rotating, setRotating] = useState(autoRotate);

  autoRotateRef.current = rotating;

  const handleZoom = useCallback((direction: 'in' | 'out') => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const offset = camera.position.clone().sub(controls.target);
    const scale = direction === 'in' ? 0.8 : 1.25;
    const nextLength = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, offset.length() * scale));
    offset.setLength(nextLength);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    requestRenderRef.current?.();
  }, []);

  const handleToggleRotate = useCallback(() => {
    setRotating((prev) => {
      const next = !prev;
      autoRotateRef.current = next;
      if (controlsRef.current) {
        controlsRef.current.autoRotate = next;
      }
      requestRenderRef.current?.();
      return next;
    });
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    setWebglError(false);
    setTextureWarning(false);

    let renderer: THREE.WebGLRenderer;
    try {
      const isSoftwareGl = detectSoftwareGl();
      const width = Math.max(container.clientWidth, 180);
      const height = Math.max(container.clientHeight, 140);

      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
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
      renderer.domElement.setAttribute('aria-label', `${title} 3D model viewport`);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTexture;
      pmremGenerator.dispose();

      // Three-point warm/cool studio rig matching Cape3DViewer
      const hemi = new THREE.HemisphereLight(0xfaf8ff, 0x2a2320, 0.92);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff4e8, 1.42);
      keyLight.position.set(2.4, 3.2, 2.8);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.width = 512;
      keyLight.shadow.mapSize.height = 512;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xeef3ff, 0.78);
      fillLight.position.set(-2.4, 1.6, 2.0);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xffcfb0, 0.68);
      rimLight.position.set(-1.2, 2.5, -2.8);
      scene.add(rimLight);

      const groundGeo = new THREE.CircleGeometry(1.15, 32);
      const groundMat = new THREE.MeshStandardMaterial({
        color: 0x1b1c22,
        roughness: 0.92,
        metalness: 0.05,
        transparent: true,
        opacity: 0.34,
      });
      const groundDisc = new THREE.Mesh(groundGeo, groundMat);
      groundDisc.rotation.x = -Math.PI / 2;
      groundDisc.position.y = -0.015;
      groundDisc.receiveShadow = !isSoftwareGl;
      scene.add(groundDisc);

      const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 40);
      cameraRef.current = camera;

      let frameId = 0;
      let disposed = false;
      let renderBusy = false;
      let renderDirty = false;

      const afterDraw = (cb: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      };

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enabled = interactive;
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.enablePan = false;
      controls.minDistance = MIN_DISTANCE;
      controls.maxDistance = MAX_DISTANCE;
      controlsRef.current = controls;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const allowAutoRotate = !isSoftwareGl && !prefersReducedMotion;
      controls.autoRotate = allowAutoRotate && autoRotateRef.current;
      controls.autoRotateSpeed = 1.6;

      const requestRender = () => {
        if (disposed) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          if (disposed) return;
          renderDirty = false;
          controls.autoRotate = allowAutoRotate && autoRotateRef.current;
          controls.update();
          renderer.render(scene, camera);
          const done = () => {
            renderBusy = false;
            if (!disposed && (renderDirty || (allowAutoRotate && autoRotateRef.current))) {
              requestRender();
            }
          };
          if (isSoftwareGl) {
            afterDraw(done);
          } else {
            done();
          }
        });
      };
      requestRenderRef.current = requestRender;

      const built = buildBbmodelThreeGroup(
        model,
        renderer.capabilities.getMaxAnisotropy(),
        requestRender,
        () => {
          if (!disposed) setTextureWarning(true);
        },
      );
      scene.add(built.root);

      const dist = Math.max(2.15, built.radius * 2.55);
      const resetCamera = () => {
        controls.target.copy(built.center);
        camera.position.set(
          built.center.x + dist * 0.62,
          built.center.y + dist * 0.34,
          built.center.z + dist * 0.78,
        );
        controls.update();
        requestRender();
      };
      resetViewRef.current = resetCamera;
      resetCamera();

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      controls.addEventListener('change', requestRender);

      const handleContextLost = (event: Event) => {
        event.preventDefault();
        setWebglError(true);
      };
      const handleContextRestored = () => {
        setWebglError(false);
        requestRender();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

      const resizeObserver = new ResizeObserver((entries) => {
        if (disposed || entries.length === 0) return;
        const rect = entries[0].contentRect;
        const w = Math.max(Math.round(rect.width), 120);
        const h = Math.max(Math.round(rect.height), 120);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      });
      resizeObserver.observe(container);

      requestRender();

      return () => {
        disposed = true;
        resetViewRef.current = null;
        cameraRef.current = null;
        controlsRef.current = null;
        requestRenderRef.current = null;
        cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        resizeObserver.disconnect();
        controls.removeEventListener('change', requestRender);
        controls.dispose();
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        built.dispose();
        groundGeo.dispose();
        groundMat.dispose();
        envTexture.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    } catch {
      setWebglError(true);
      return undefined;
    }
  }, [model, title, interactive]);

  return (
    <div className={`flex flex-col overflow-hidden ${className}`}>
      <div className="relative flex-1 min-h-0 select-none">
        <div
          ref={mountRef}
          data-testid="bbmodel-canvas-mount"
          className="h-full w-full cursor-grab active:cursor-grabbing"
        />

        {webglError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#141418] p-4 text-center text-xs text-[#A5A09B]">
            <Box className="mb-2 h-6 w-6 text-[#E25303]" aria-hidden="true" />
            <p className="font-semibold text-white">{title}</p>
            <p className="mt-1 max-w-xs text-[11px]">
              Interactive 3D preview is unavailable on this device.
            </p>
          </div>
        )}

        {textureWarning && !webglError && (
          <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-amber-500/30 bg-[#1B1612] px-2.5 py-1 text-[11px] font-medium text-amber-200">
            Some model textures could not load.
          </div>
        )}

        {!showDockControls && interactive && !webglError && (
          <button
            type="button"
            onClick={() => resetViewRef.current?.()}
            aria-label={`Reset camera for ${title}`}
            title="Reset camera view"
            className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#19191D] px-2 py-1 text-[10px] font-semibold text-[#D2CCC6] transition-colors hover:border-[#F09A5A]/50 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}

        {!showDockControls && showControlsHint && !webglError && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-md border border-white/12 bg-[#19191D] px-2.5 py-1 text-[10px] font-medium text-[#A5A09B]">
            Drag to rotate · Scroll to zoom
          </div>
        )}
      </div>

      {showDockControls && interactive && !webglError && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#101014] px-3 py-2">
          <span className="text-[11px] text-[#9A948E]">Drag to rotate · Scroll to zoom</span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleToggleRotate}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-white/12 bg-[#19181E] px-2.5 py-1 text-[11px] font-medium text-[#F5F3F1] transition-colors hover:bg-[#23222A]"
              title={rotating ? 'Pause rotation' : 'Auto rotate'}
            >
              {rotating ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{rotating ? 'Pause' : 'Spin'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleZoom('in')}
              aria-label="Zoom in"
              title="Zoom in"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/12 bg-[#19181E] text-[#D2CCC6] transition-colors hover:bg-[#23222A] hover:text-white"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleZoom('out')}
              aria-label="Zoom out"
              title="Zoom out"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/12 bg-[#19181E] text-[#D2CCC6] transition-colors hover:bg-[#23222A] hover:text-white"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => resetViewRef.current?.()}
              aria-label={`Reset camera for ${title}`}
              title="Reset view"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/12 bg-[#19181E] text-[#D2CCC6] transition-colors hover:bg-[#23222A] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
