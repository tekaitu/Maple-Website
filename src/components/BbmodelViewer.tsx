import {useEffect, useRef, useState} from 'react';
import {Box, RotateCcw} from 'lucide-react';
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
  className?: string;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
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
  className = 'h-56 w-full',
}: BbmodelViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    setWebglError(false);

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
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.setAttribute('aria-label', `${title} 3D model viewport`);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTexture;
      pmremGenerator.dispose();

      // Three-point warm/cool studio rig matching PlayerStageSection
      const hemi = new THREE.HemisphereLight(0xf3f7ff, 0x262933, 0.85);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff6eb, 1.35);
      keyLight.position.set(2.4, 3.2, 2.8);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.width = 512;
      keyLight.shadow.mapSize.height = 512;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xdce8ff, 0.55);
      fillLight.position.set(-2.4, 1.6, 2.0);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xffcfb3, 0.65);
      rimLight.position.set(-1.2, 2.5, -2.8);
      scene.add(rimLight);

      // Subtle grounded disc directly under model
      const groundGeo = new THREE.CircleGeometry(1.15, 32);
      const groundMat = new THREE.MeshStandardMaterial({
        color: 0x1b1c22,
        roughness: 0.92,
        metalness: 0.05,
        transparent: true,
        opacity: 0.28,
      });
      const groundDisc = new THREE.Mesh(groundGeo, groundMat);
      groundDisc.rotation.x = -Math.PI / 2;
      groundDisc.position.y = -0.015;
      groundDisc.receiveShadow = !isSoftwareGl;
      scene.add(groundDisc);

      const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 40);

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
          if (disposed) return;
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
      controls.minDistance = 0.8;
      controls.maxDistance = 8.0;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const shouldAutoRotate = autoRotate && !isSoftwareGl && !prefersReducedMotion;
      controls.autoRotate = shouldAutoRotate;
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
          controls.update();
          renderer.render(scene, camera);
          const done = () => {
            renderBusy = false;
            if (!disposed && (renderDirty || shouldAutoRotate)) {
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

      const built = buildBbmodelThreeGroup(
        model,
        renderer.capabilities.getMaxAnisotropy(),
        requestRender,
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
  }, [model, title, interactive, autoRotate]);

  return (
    <div className={`relative select-none overflow-hidden ${className}`}>
      <div
        ref={mountRef}
        data-testid="bbmodel-canvas-mount"
        className="h-full w-full"
      />

      {webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-100/95 p-4 text-center text-xs text-slate-600 dark:bg-[#141416]/95 dark:text-[#A5A09B]">
          <Box className="mb-1.5 h-6 w-6 opacity-70" aria-hidden="true" />
          <p className="font-semibold text-slate-800 dark:text-white">{title}</p>
          <p className="mt-0.5 text-[11px]">
            {model.elements.length} element{model.elements.length === 1 ? '' : 's'} ·{' '}
            {model.textures.length} texture{model.textures.length === 1 ? '' : 's'}
          </p>
        </div>
      )}

      {interactive && !webglError && (
        <button
          type="button"
          onClick={() => resetViewRef.current?.()}
          aria-label={`Reset camera for ${title}`}
          title="Reset camera view"
          className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md border border-slate-900/12 bg-white/90 px-2 py-1 text-[10px] font-semibold text-slate-700 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#D2CCC6] dark:hover:border-[#F09A5A]/45 dark:hover:text-[#F09A5A]"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>Reset</span>
        </button>
      )}

      {showControlsHint && !webglError && (
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-md border border-slate-900/10 bg-white/90 px-2.5 py-1 text-[10px] font-medium text-slate-600 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          Drag to orbit · Scroll to zoom
        </div>
      )}
    </div>
  );
}
