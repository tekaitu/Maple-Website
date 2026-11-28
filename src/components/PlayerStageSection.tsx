import {FormEvent, useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {
  createMinecraftCharacterRig,
  createMinecraftNametagSprite,
  createOvilyFallbackSkinCanvas,
  createPedestalStageGroup,
  fetchMinecraftSkin,
  type MinecraftCharacterRig,
  type NametagController,
} from '../lib/minecraftSkin';
import {Reveal} from './Reveal';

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

export function PlayerStageSection() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const [activeUsername, setActiveUsername] = useState('ovily');
  const [inputUsername, setInputUsername] = useState('ovily');
  const [isLoadingSkin, setIsLoadingSkin] = useState(false);

  const rigRef = useRef<MinecraftCharacterRig | null>(null);
  const nametagRef = useRef<NametagController | null>(null);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 45);
    camera.position.set(1.08, 1.36, 3.85);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Balanced studio lighting keeping skin pigments natural and vivid without washout
    const hemiLight = new THREE.HemisphereLight(0xf3f7ff, 0x222630, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff8f0, 1.35);
    keyLight.position.set(2.0, 2.75, 3.2);
    keyLight.target.position.set(0, 1.05, 0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    const d = 1.45;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0001;
    keyLight.shadow.normalBias = 0.0014;
    keyLight.shadow.radius = 1.1;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const fillLight = new THREE.DirectionalLight(0xdce8ff, 0.58);
    fillLight.position.set(-2.5, 1.7, 2.4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x9ec5ff, 0.76);
    rimLight.position.set(-1.1, 2.7, -3.0);
    scene.add(rimLight);

    const characterRig = createMinecraftCharacterRig({
      canvas: createOvilyFallbackSkinCanvas(),
      capeCanvas: null,
      variant: 'slim',
      source: 'fallback',
    });
    characterRig.bodyPivot.rotation.y = -0.3;

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const stage = createPedestalStageGroup(maxAnisotropy, envTexture);
    scene.add(stage.group);
    scene.add(characterRig.root);
    rigRef.current = characterRig;

    const nametag = createMinecraftNametagSprite(activeUsername, maxAnisotropy);
    scene.add(nametag.sprite);
    nametagRef.current = nametag;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.04, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.2;
    controls.maxDistance = 6.0;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.update();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycast click/tap-to-jump state (distinguishes quick click/tap from OrbitControls drag)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let pointerDownActive = false;
    let jumpStartElapsed = -10;
    const JUMP_DURATION = 0.52;
    const SETTLE_DURATION = 0.18;

    const updatePointerNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      return true;
    };

    const isHittingCharacter = (clientX: number, clientY: number): boolean => {
      if (!updatePointerNdc(clientX, clientY)) return false;
      raycaster.setFromCamera(pointerNdc, camera);
      return raycaster.intersectObject(characterRig.root, true).length > 0;
    };

    const clock = new THREE.Clock();

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      pointerDownActive = true;
    };

    const onCanvasPointerMove = (e: PointerEvent) => {
      if (isSoftwareGl) return;
      const hoveringChar = isHittingCharacter(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hoveringChar ? 'pointer' : '';
    };

    const onPointerCancel = () => {
      pointerDownActive = false;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDownActive) return;
      pointerDownActive = false;
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist <= 10 && isHittingCharacter(e.clientX, e.clientY)) {
        jumpStartElapsed = clock.getElapsedTime();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onCanvasPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextW = Math.max(entry.contentRect.width, 280);
      const nextH = Math.max(entry.contentRect.height, 280);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const rootEl = document.documentElement;
      const isMotionReduced =
        rootEl.getAttribute('data-a11y-reduced-motion') === 'true' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const elapsed = clock.getElapsedTime();
      const breath = isMotionReduced ? 0 : Math.sin(elapsed * 1.8);
      const sway = isMotionReduced ? 0 : Math.cos(elapsed * 1.05);

      const sinceJump = elapsed - jumpStartElapsed;
      let jumpY = 0;
      let jumpArc = 0;
      let squashY = 1;
      let squashXZ = 1;

      if (!isMotionReduced) {
        if (sinceJump >= 0 && sinceJump < JUMP_DURATION) {
          const t = sinceJump / JUMP_DURATION;
          jumpArc = 4 * t * (1 - t);
          jumpY = jumpArc * 0.42;
          if (t < 0.16) {
            const stretch = Math.sin((t / 0.16) * Math.PI);
            squashY = 1 + 0.05 * stretch;
            squashXZ = 1 - 0.025 * stretch;
          }
        } else if (sinceJump >= JUMP_DURATION && sinceJump < JUMP_DURATION + SETTLE_DURATION) {
          const st = (sinceJump - JUMP_DURATION) / SETTLE_DURATION;
          const dip = Math.sin(st * Math.PI);
          squashY = 1 - 0.065 * dip;
          squashXZ = 1 + 0.032 * dip;
        }
      }

      characterRig.bodyPivot.position.y = jumpY;
      characterRig.bodyPivot.scale.set(squashXZ, squashY, squashXZ);

      characterRig.headPivot.rotation.y = 0.16 + sway * 0.03;
      characterRig.headPivot.rotation.x = 0.02 + breath * 0.016 - jumpArc * 0.08;
      characterRig.rightArmPivot.rotation.x = 0.05 + breath * 0.024 - jumpArc * 0.34;
      characterRig.rightArmPivot.rotation.z = -0.045 - breath * 0.012 - jumpArc * 0.16;
      characterRig.leftArmPivot.rotation.x = -0.08 + breath * 0.024 + jumpArc * 0.3;
      characterRig.leftArmPivot.rotation.z = 0.05 + breath * 0.012 + jumpArc * 0.16;
      characterRig.rightLegPivot.rotation.x = -0.035 + jumpArc * 0.24;
      characterRig.leftLegPivot.rotation.x = 0.035 - jumpArc * 0.22;
      characterRig.capePivot.rotation.x =
        0.22 + (isMotionReduced ? 0 : Math.sin(elapsed * 2.1) * 0.03) + jumpArc * 0.46;
      characterRig.capePivot.rotation.z = 0;

      nametag.sprite.position.y = 2.23 + breath * 0.012 + jumpY;

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onCanvasPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      resizeObserver.disconnect();
      controls.dispose();

      rigRef.current = null;
      nametagRef.current = null;
      characterRig.dispose();
      nametag.dispose();
      stage.dispose();
      envTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingSkin(true);
    nametagRef.current?.setName(activeUsername);

    fetchMinecraftSkin(activeUsername, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        rigRef.current?.setSkin(result);
        setIsLoadingSkin(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setIsLoadingSkin(false);
      });

    return () => controller.abort();
  }, [activeUsername]);

  useEffect(() => {
    const trimmed = inputUsername.trim();
    if (!trimmed || trimmed === activeUsername) return;
    if (!/^[a-zA-Z0-9_]{2,16}$/.test(trimmed)) return;

    const timer = window.setTimeout(() => {
      setActiveUsername(trimmed);
    }, 550);

    return () => window.clearTimeout(timer);
  }, [inputUsername, activeUsername]);

  const handleInputChange = (value: string) => {
    setInputUsername(value);
    nametagRef.current?.setName(value.trim() || 'ovily');
  };

  const handleUsernameSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = inputUsername.trim();
    if (!trimmed) {
      setInputUsername('ovily');
      setActiveUsername('ovily');
      nametagRef.current?.setName('ovily');
      return;
    }
    setActiveUsername(trimmed);
  };

  return (
    <section id="stage" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="mx-auto max-w-xl text-center">
            <p className="text-sm font-semibold text-[#E25303] dark:text-[#FFB58A]">
              In-Game Nametag Preview
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Preview your skin &amp; Maple icon.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-[#F4D9CA]">
              Enter a Minecraft username below — drag to orbit or click your character to jump.
            </p>
          </div>
        </Reveal>

        <div className="mx-auto mt-8 max-w-3xl overflow-hidden rounded-2xl border border-[#E25303]/18 bg-[#11131B] p-4 shadow-[0_24px_64px_rgba(15,23,42,0.16)] sm:p-6 dark:border-white/[0.14] dark:bg-[#1E0A02] dark:shadow-[0_24px_64px_rgba(0,0,0,0.55)]">
          <div
            ref={canvasMountRef}
            aria-label={`Interactive 3D Minecraft character stage for ${activeUsername}`}
            className="h-[460px] w-full cursor-grab active:cursor-grabbing sm:h-[520px]"
          />

          <form
            onSubmit={handleUsernameSubmit}
            className="mx-auto mt-3 flex max-w-xs items-center gap-2 rounded-lg border border-white/[0.12] bg-[#191C26] p-1.5"
          >
            <input
              type="text"
              value={inputUsername}
              onChange={(e) => handleInputChange(e.target.value)}
              maxLength={16}
              aria-label="Minecraft username"
              placeholder="Username (e.g. ovily)"
              className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 font-mono text-xs text-white placeholder-[#A0A5B0]/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isLoadingSkin}
              className="shrink-0 rounded-md bg-[#E25303] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
            >
              {isLoadingSkin ? 'Loading...' : 'Preview'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
