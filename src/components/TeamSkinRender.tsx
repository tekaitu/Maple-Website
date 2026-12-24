import {useEffect, useState} from 'react';
import * as THREE from 'three';
import {
  createMinecraftCharacterRig,
  fetchMinecraftSkinByProfile,
  renderSkinHeadThumbnailDataUrl,
  type MinecraftSkinData,
} from '../lib/minecraftSkin';

const FULL_RENDER_CACHE = new Map<string, string>();
const HEAD_CACHE = new Map<string, string>();

const SNAPSHOT_WIDTH = 280;
const SNAPSHOT_HEIGHT = 350;

let sharedRenderer: THREE.WebGLRenderer | null | undefined = undefined;
let renderQueue: Promise<void> = Promise.resolve();

function getSharedSnapshotRenderer(): THREE.WebGLRenderer | null {
  if (sharedRenderer !== undefined) return sharedRenderer;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SNAPSHOT_WIDTH;
    canvas.height = SNAPSHOT_HEIGHT;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
    renderer.setSize(SNAPSHOT_WIDTH, SNAPSHOT_HEIGHT, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    sharedRenderer = renderer;
    return renderer;
  } catch {
    sharedRenderer = null;
    return null;
  }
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

    // Base body parts (front face)
    blit(8, 8, 8, 8, armW, 0); // head
    blit(20, 20, 8, 12, armW, 8); // torso
    blit(44, 20, armW, 12, 0, 8); // right arm
    blit(36, 52, armW, 12, armW + 8, 8); // left arm (64x64)
    blit(4, 20, 4, 12, armW, 20); // right leg
    blit(20, 52, 4, 12, armW + 4, 20); // left leg (64x64)

    // Outer overlay layers when present (64x64 modern skins)
    if (src.height >= 64) {
      blit(40, 8, 8, 8, armW, 0); // hat
      blit(20, 36, 8, 12, armW, 8); // jacket
      blit(44, 36, armW, 12, 0, 8); // right sleeve
      blit(52, 52, armW, 12, armW + 8, 8); // left sleeve
      blit(4, 36, 4, 12, armW, 20); // right pants
      blit(4, 52, 4, 12, armW + 4, 20); // left pants
    }

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function render3DFullBodySnapshot(skin: MinecraftSkinData): string | null {
  const renderer = getSharedSnapshotRenderer();
  if (!renderer) {
    return render2DFallbackBody(skin);
  }

  let rig: ReturnType<typeof createMinecraftCharacterRig> | null = null;
  try {
    const scene = new THREE.Scene();

    const hemi = new THREE.HemisphereLight(0xfff7f0, 0x26262e, 1.55);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
    keyLight.position.set(2.8, 3.8, 4.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffcfb3, 0.55);
    rimLight.position.set(-3.2, 2.2, -2.6);
    scene.add(rimLight);

    rig = createMinecraftCharacterRig({
      ...skin,
      capeCanvas: null, // clean portrait matching reference staff tiles
    });
    // Classic 3/4 portrait pose matching the reference team directory
    rig.root.rotation.y = 0.0;
    rig.headPivot.rotation.y = -0.08;
    rig.rightArmPivot.rotation.x = 0.07;
    rig.leftArmPivot.rotation.x = -0.07;
    rig.rightLegPivot.rotation.x = -0.03;
    rig.leftLegPivot.rotation.x = 0.03;
    scene.add(rig.root);

    const camera = new THREE.PerspectiveCamera(29, SNAPSHOT_WIDTH / SNAPSHOT_HEIGHT, 0.1, 20);
    camera.position.set(-1.35, 1.48, 3.85);
    camera.lookAt(0, 1.09, 0);

    renderer.clear();
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  } catch {
    return render2DFallbackBody(skin);
  } finally {
    if (rig) {
      rig.dispose();
    }
  }
}

function enqueueSnapshot(skin: MinecraftSkinData): Promise<string | null> {
  return new Promise((resolve) => {
    renderQueue = renderQueue
      .then(() => {
        resolve(render3DFullBodySnapshot(skin));
      })
      .catch(() => resolve(null));
  });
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
  const [src, setSrc] = useState<string | null>(() => FULL_RENDER_CACHE.get(cacheKey) ?? null);

  useEffect(() => {
    const cached = FULL_RENDER_CACHE.get(cacheKey);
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
      .then(async (skinData) => {
        if (cancelled) return;
        const dataUrl = await enqueueSnapshot(skinData);
        if (cancelled || !dataUrl) return;
        // Cache authoritative Mojang skins permanently in session; keep fallback transient so retries can resolve
        if (skinData.source !== 'fallback') {
          FULL_RENDER_CACHE.set(cacheKey, dataUrl);
        }
        setSrc(dataUrl);
      })
      .catch(() => {
        // Leave clean card background when unavailable
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, minecraftUuid, minecraftUsername]);

  if (!src) {
    return <div role="img" aria-label={`${displayName} Minecraft character`} className="h-full w-full" />;
  }

  return (
    <img
      src={src}
      alt={`${displayName} Minecraft character`}
      loading="eager"
      decoding="async"
      draggable={false}
      className="h-full w-full object-contain px-2 pt-3 pb-1 transition-transform duration-300 select-none group-hover:scale-[1.04]"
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
