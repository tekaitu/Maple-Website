import {Loader2} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import type {CosmeticAnimationMetadataDto, NormalizedBbmodel} from '../../../shared/bbmodel';
import {resolveCapeUvLayout} from '../../../shared/cape';
import {
  buildBbmodelCharacterAttachment,
  type BbmodelAttachmentCategory,
  type BuiltBbmodelAttachment,
} from '../../lib/bbmodelThree';
import {
  loadCapeTextureImage,
  resolveCapeFrameConfig,
  resolveStoreCapePreviewSources,
} from '../../lib/capeLoader';
import {
  createMinecraftCharacterRig,
  createSteveFallbackSkinCanvas,
  fetchMinecraftSkinByProfile,
  loadOfficialDefaultSkin,
  type MinecraftCharacterRig,
  type MinecraftSkinData,
} from '../../lib/minecraftSkin';
import {fetchPublicStoreCosmeticDetail} from '../../lib/publicStoreCatalog';
import type {StoreCosmeticItem} from '../../types/platform';

interface LinkedMinecraftProfile {
  uuid: string;
  username: string;
}

const HOVER_BBMODEL_CACHE = new Map<string, NormalizedBbmodel | null>();
const HOVER_SKIN_CACHE = new Map<string, MinecraftSkinData>();

function resolveInitialYawForCategory(category: string): number {
  if (category === 'cloaks' || category === 'wings' || category === 'back_items') {
    return Math.PI * 0.88; // Back / three-quarter back view
  }
  return 0.34; // Front three-quarter view for hats, pets, nametags, other
}

function getSkinCacheKey(linked: LinkedMinecraftProfile | null | undefined): string {
  if (linked?.uuid) return `uuid:${linked.uuid.toLowerCase()}`;
  if (linked?.username) return `name:${linked.username.toLowerCase()}`;
  return 'default:steve';
}

function mapCategoryToAttachment(category: string): BbmodelAttachmentCategory {
  switch (category) {
    case 'wings':
    case 'hats':
    case 'back_items':
    case 'nametags':
    case 'pets':
      return category;
    default:
      return 'other';
  }
}

export function CosmeticHoverSkinPreview({
  item,
  linkedMinecraft,
}: {
  item: StoreCosmeticItem;
  linkedMinecraft?: LinkedMinecraftProfile | null;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const isCape = item.category === 'cloaks';
  const skinKey = getSkinCacheKey(linkedMinecraft);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    const ac = new AbortController();
    let rafId: number | null = null;
    let builtAttachment: BuiltBbmodelAttachment | null = null;
    let rig: MinecraftCharacterRig | null = null;
    let renderer: THREE.WebGLRenderer | null = null;
    let capeDispose: (() => void) | null = null;

    setReady(false);
    setFailed(false);

    const width = Math.max(160, Math.round(container.clientWidth || 260));
    const height = Math.max(120, Math.round(container.clientHeight || 195));

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
        preserveDrawingBuffer: false,
      });
    } catch {
      setFailed(true);
      return;
    }

    const activeRenderer = renderer;
    activeRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    activeRenderer.setSize(width, height, false);
    activeRenderer.outputColorSpace = THREE.SRGBColorSpace;
    activeRenderer.domElement.className = 'block h-full w-full';
    container.innerHTML = '';
    container.appendChild(activeRenderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    camera.position.set(0, 1.38, 3.85);
    camera.lookAt(0, 0.96, 0);

    const hemi = new THREE.HemisphereLight(0xfff6ee, 0x2f2b38, 1.45);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(2.8, 4.2, 3.6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xffe1c8, 0.72);
    rimLight.position.set(-2.6, 2.2, -3.2);
    scene.add(rimLight);

    // Subtle ground contact disc
    const discGeo = new THREE.CircleGeometry(0.76, 32);
    const discMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.01;
    scene.add(disc);

    rig = createMinecraftCharacterRig({
      canvas: createSteveFallbackSkinCanvas(),
      capeCanvas: null,
      variant: 'classic',
      source: 'fallback',
    });
    const baseYaw = resolveInitialYawForCategory(item.category);
    rig.root.rotation.y = baseYaw;
    rig.capePivot.rotation.x = 0.15;
    scene.add(rig.root);

    let lastDrawTime = 0;
    const drawOnce = () => {
      if (disposed) return;
      activeRenderer.render(scene, camera);
    };

    const loadSkin = async () => {
      const cached = HOVER_SKIN_CACHE.get(skinKey);
      if (cached) {
        if (!disposed && rig) {
          rig.setSkin(
            {canvas: cached.canvas, capeCanvas: null, variant: cached.variant, source: cached.source},
            {preserveCape: true, preserveCosmetic: true},
          );
          drawOnce();
        }
        return;
      }

      const data = linkedMinecraft?.uuid || linkedMinecraft?.username
        ? await fetchMinecraftSkinByProfile({
            uuid: linkedMinecraft.uuid || null,
            username: linkedMinecraft.username || null,
            signal: ac.signal,
          })
        : await loadOfficialDefaultSkin('steve', {signal: ac.signal});

      if (disposed || ac.signal.aborted || !rig) return;
      HOVER_SKIN_CACHE.set(skinKey, data);
      rig.setSkin(
        {canvas: data.canvas, capeCanvas: null, variant: data.variant, source: data.source},
        {preserveCape: true, preserveCosmetic: true},
      );
      drawOnce();
    };

    const loadCosmetic = async (): Promise<boolean> => {
      if (isCape) {
        const resolved = resolveStoreCapePreviewSources({
          id: item.id,
          slug: item.slug,
          isPublished: true,
          isAnimated: item.isAnimated,
          animationSpriteUrl: item.animationSpriteUrl,
          textureUrl: item.textureUrl,
          thumbnailUrl: item.thumbnailUrl,
          previewImageUrl: item.previewImageUrl,
        });
        const candidates = [resolved.src, ...resolved.fallbackSrcs].filter(Boolean);
        if (candidates.length === 0) return false;
        const loaded = await loadCapeTextureImage(candidates, {
          signal: ac.signal,
          retries: 0,
          timeoutMs: 7000,
        });
        if (disposed || !rig) {
          loaded.dispose();
          return false;
        }
        capeDispose = () => loaded.dispose();
        const frameCfg = resolveCapeFrameConfig(
          loaded.naturalWidth,
          loaded.naturalHeight,
          item.animationMetadata as CosmeticAnimationMetadataDto | null | undefined,
        );
        const layout = resolveCapeUvLayout(frameCfg.frameWidth, frameCfg.frameHeight);
        const frameCanvas = document.createElement('canvas');
        frameCanvas.width = frameCfg.frameWidth;
        frameCanvas.height = frameCfg.frameHeight;
        const fctx = frameCanvas.getContext('2d');
        if (fctx) {
          fctx.imageSmoothingEnabled = false;
          fctx.drawImage(
            loaded.image,
            0,
            0,
            frameCfg.frameWidth,
            frameCfg.frameHeight,
            0,
            0,
            frameCfg.frameWidth,
            frameCfg.frameHeight,
          );
          rig.setCapeTexture(frameCanvas, layout);
        }
        return true;
      }

      // Non-cape bbmodel cosmetic
      let model: NormalizedBbmodel | null = HOVER_BBMODEL_CACHE.has(item.slug)
        ? (HOVER_BBMODEL_CACHE.get(item.slug) ?? null)
        : null;

      if (!HOVER_BBMODEL_CACHE.has(item.slug)) {
        const res = await fetchPublicStoreCosmeticDetail(item.slug, {includeModel: true});
        if (disposed || ac.signal.aborted) return false;
        model = res.ok ? (res.cosmetic.bbmodel ?? null) : null;
        HOVER_BBMODEL_CACHE.set(item.slug, model);
      }

      if (!model || disposed || !rig) return false;
      builtAttachment = buildBbmodelCharacterAttachment(
        model,
        mapCategoryToAttachment(item.category),
        activeRenderer.capabilities.getMaxAnisotropy(),
        () => {
          if (!disposed) drawOnce();
        },
      );
      rig.setAttachedCosmetic(builtAttachment.object, builtAttachment.slot);
      return true;
    };

    const start = async () => {
      const skinTask = loadSkin().catch(() => {});
      let hasCosmetic = false;
      try {
        hasCosmetic = await loadCosmetic();
      } catch {
        hasCosmetic = false;
      }
      await skinTask;
      if (disposed) return;
      if (!hasCosmetic && !isCape) {
        // Still allow viewing the skin gracefully? Keep ready false to fall back cleanly to static product image.
        setFailed(true);
        return;
      }
      drawOnce();
      setReady(true);

      const startedAt = performance.now();
      const tick = (now: number) => {
        if (disposed || !rig) return;
        if (now - lastDrawTime >= 32) {
          lastDrawTime = now;
          const elapsed = (now - startedAt) * 0.001;
          rig.root.rotation.y = baseYaw + Math.sin(elapsed * 1.15) * 0.28;
          rig.capePivot.rotation.x = 0.14 + Math.sin(elapsed * 2.1) * 0.05;
          drawOnce();
        }
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    };

    void start();

    return () => {
      disposed = true;
      ac.abort();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (capeDispose) capeDispose();
      if (builtAttachment) builtAttachment.dispose();
      if (rig) {
        rig.setAttachedCosmetic(null, 'none');
        rig.dispose();
      }
      discGeo.dispose();
      discMat.dispose();
      activeRenderer.dispose();
      activeRenderer.forceContextLoss?.();
      container.innerHTML = '';
    };
  }, [item.id, item.slug, item.category, item.isAnimated, item.animationSpriteUrl, item.textureUrl, item.thumbnailUrl, item.previewImageUrl, item.animationMetadata, skinKey, isCape, linkedMinecraft]);

  if (failed) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center bg-[radial-gradient(ellipse_at_center,#2B211D_0%,#151519_72%,#101014_100%)] transition-opacity duration-200"
      aria-hidden="true"
    >
      <div ref={containerRef} className={`h-full w-full ${ready ? 'opacity-100' : 'opacity-0'}`} />
      {!ready && (
        <Loader2 className="absolute h-5 w-5 animate-spin text-white/65" aria-hidden="true" />
      )}
    </div>
  );
}
