import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {siteConfig} from '../config/site';

export type SkinModelVariant = 'classic' | 'slim';

export interface LoadedSkinResult {
  canvas: HTMLCanvasElement;
  capeCanvas: HTMLCanvasElement | null;
  variant: SkinModelVariant;
  source: 'mojang' | 'fallback';
}

const SKIN_PIXEL_SCALE = 0.0625; // 16px = 1 world unit -> 32px tall player = 2.0 units

/**
 * Sets UV coordinates on a Three.js BoxGeometry to sample a Mojang skin/cape texture net.
 * BoxGeometry face order: 0:+X (char left), 1:-X (char right), 2:+Y (top), 3:-Y (bottom), 4:+Z (front), 5:-Z (back).
 */
function setBoxUVs(
  geometry: THREE.BoxGeometry,
  u: number,
  v: number,
  w: number,
  h: number,
  d: number,
  texW = 64,
  texH = 64,
  swapFrontBack = false,
): void {
  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;
  const indexAttr = geometry.index;
  const visited = new Uint8Array(uvAttr.count);

  const mapFace = (
    faceIndex: number,
    px: number,
    py: number,
    pw: number,
    ph: number,
    flipX = false,
    flipY = false,
  ) => {
    const u0 = px / texW;
    const u1 = (px + pw) / texW;
    const v1 = 1 - py / texH;
    const v0 = 1 - (py + ph) / texH;

    const left = flipX ? u1 : u0;
    const right = flipX ? u0 : u1;
    const top = flipY ? v0 : v1;
    const bottom = flipY ? v1 : v0;

    const group = geometry.groups[faceIndex];
    if (group && indexAttr) {
      const end = group.start + group.count;
      for (let i = group.start; i < end; i++) {
        const vIdx = indexAttr.getX(i);
        if (visited[vIdx]) continue;
        visited[vIdx] = 1;
        const rawU = uvAttr.getX(vIdx);
        const rawV = uvAttr.getY(vIdx);
        uvAttr.setXY(
          vIdx,
          THREE.MathUtils.lerp(left, right, rawU),
          THREE.MathUtils.lerp(bottom, top, rawV),
        );
      }
      return;
    }

    const base = faceIndex * 4;
    uvAttr.setXY(base + 0, left, top);
    uvAttr.setXY(base + 1, right, top);
    uvAttr.setXY(base + 2, left, bottom);
    uvAttr.setXY(base + 3, right, bottom);
  };

  mapFace(0, u + d + w, v + d, d, h); // +X
  mapFace(1, u, v + d, d, h); // -X
  mapFace(2, u + d, v, w, d); // +Y
  mapFace(3, u + d + w, v, w, d, false, true); // -Y

  if (swapFrontBack) {
    mapFace(4, u + d + w + d, v + d, w, h); // +Z (facing torso)
    mapFace(5, u + d, v + d, w, h); // -Z (outward cape art)
  } else {
    mapFace(4, u + d, v + d, w, h); // +Z (front)
    mapFace(5, u + d + w + d, v + d, w, h); // -Z (back)
  }

  uvAttr.needsUpdate = true;
}

/**
 * Adds subtle per-vertex ambient occlusion at character joint seams (top under chin/waist, inner creases)
 * so shadows feel naturally grounded without washing out texture colors.
 */
function applyJointAmbientOcclusion(
  geometry: THREE.BoxGeometry,
  topFactor: number,
  bottomFactor: number,
): void {
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  geometry.computeBoundingBox();
  const minY = geometry.boundingBox?.min.y ?? -0.5;
  const maxY = geometry.boundingBox?.max.y ?? 0.5;
  const spanY = Math.max(maxY - minY, 0.0001);

  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / spanY; // 0 = bottom, 1 = top
    const ao = THREE.MathUtils.lerp(bottomFactor, topFactor, t);
    colors[i * 3 + 0] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function createSkinBoxMesh(
  wPx: number,
  hPx: number,
  dPx: number,
  u: number,
  v: number,
  uvWidthPx: number,
  material: THREE.Material,
  topAO = 1.0,
  bottomAO = 1.0,
): THREE.Mesh {
  const geometry = new THREE.BoxGeometry(
    wPx * SKIN_PIXEL_SCALE,
    hPx * SKIN_PIXEL_SCALE,
    dPx * SKIN_PIXEL_SCALE,
  );
  setBoxUVs(geometry, u, v, uvWidthPx, hPx, dPx, 64, 64, false);
  applyJointAmbientOcclusion(geometry, topAO, bottomAO);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const _voxelColor = new THREE.Color();

/**
 * Builds a true 3D voxel-extruded Geometry from a 64x64 skin's second-layer pixels
 * (hat, jacket, sleeves, pants) with subtle underside vertex crease AO so hair bangs,
 * jacket lapels, and cuffs show crisp physical relief and cast clean shadows.
 */
function buildExtrudedOverlayGeometry(
  skinCanvas: HTMLCanvasElement,
  u: number,
  v: number,
  wPx: number,
  hPx: number,
  dPx: number,
  extrudePx: number,
): THREE.BufferGeometry | null {
  const ctx = skinCanvas.getContext('2d');
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, 64, 64).data;

  const S = SKIN_PIXEL_SCALE;
  const depth = extrudePx * S;
  const boxes: THREE.BufferGeometry[] = [];

  const pushVoxel = (
    vx: number,
    vy: number,
    vz: number,
    sx: number,
    sy: number,
    sz: number,
    r: number,
    g: number,
    b: number,
  ) => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    geo.translate(vx, vy, vz);

    _voxelColor.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // Subtle physical crease shading on downward-facing voxel undersides
      const ny = norm.getY(i);
      const shade = ny < -0.5 ? 0.86 : ny > 0.5 ? 1.03 : 1.0;
      colors[i * 3 + 0] = Math.min(1, _voxelColor.r * shade);
      colors[i * 3 + 1] = Math.min(1, _voxelColor.g * shade);
      colors[i * 3 + 2] = Math.min(1, _voxelColor.b * shade);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    boxes.push(geo);
  };

  const sample = (px: number, py: number): [number, number, number, number] => {
    const idx = (py * 64 + px) * 4;
    return [imgData[idx], imgData[idx + 1], imgData[idx + 2], imgData[idx + 3]];
  };

  const extrudeFace = (
    texX: number,
    texY: number,
    cols: number,
    rows: number,
    face: 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom',
  ) => {
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const [r, g, b, a] = sample(texX + col, texY + row);
        if (a < 128) continue;

        const padLeft = col === 0 ? depth : 0;
        const padRight = col === cols - 1 ? depth : 0;
        const padTop = row === 0 ? depth : 0;
        const padBottom = row === rows - 1 ? depth : 0;

        const spanU = S + padLeft + padRight;
        const spanV = S + padTop + padBottom;
        const offsetU = (padRight - padLeft) * 0.5;
        const offsetV = (padTop - padBottom) * 0.5;

        if (face === 'front') {
          const x = (col - cols / 2 + 0.5) * S + offsetU;
          const y = (rows / 2 - row - 0.5) * S + offsetV;
          const z = (dPx / 2) * S + depth * 0.5;
          pushVoxel(x, y, z, spanU, spanV, depth, r, g, b);
        } else if (face === 'back') {
          const x = (cols / 2 - col - 0.5) * S - offsetU;
          const y = (rows / 2 - row - 0.5) * S + offsetV;
          const z = -(dPx / 2) * S - depth * 0.5;
          pushVoxel(x, y, z, spanU, spanV, depth, r, g, b);
        } else if (face === 'left') {
          const z = (cols / 2 - col - 0.5) * S - offsetU;
          const y = (rows / 2 - row - 0.5) * S + offsetV;
          const x = (wPx / 2) * S + depth * 0.5;
          pushVoxel(x, y, z, depth, spanV, spanU, r, g, b);
        } else if (face === 'right') {
          const z = (col - cols / 2 + 0.5) * S + offsetU;
          const y = (rows / 2 - row - 0.5) * S + offsetV;
          const x = -(wPx / 2) * S - depth * 0.5;
          pushVoxel(x, y, z, depth, spanV, spanU, r, g, b);
        } else if (face === 'top') {
          const x = (col - cols / 2 + 0.5) * S + offsetU;
          const z = (row - rows / 2 + 0.5) * S + offsetV;
          const y = (hPx / 2) * S + depth * 0.5;
          pushVoxel(x, y, z, spanU, depth, spanV, r, g, b);
        } else {
          const x = (col - cols / 2 + 0.5) * S + offsetU;
          const z = (rows / 2 - row - 0.5) * S - offsetV;
          const y = -(hPx / 2) * S - depth * 0.5;
          pushVoxel(x, y, z, spanU, depth, spanV, r, g, b);
        }
      }
    }
  };

  extrudeFace(u + dPx, v + dPx, wPx, hPx, 'front');
  extrudeFace(u + dPx + wPx + dPx, v + dPx, wPx, hPx, 'back');
  extrudeFace(u + dPx + wPx, v + dPx, dPx, hPx, 'left');
  extrudeFace(u, v + dPx, dPx, hPx, 'right');
  extrudeFace(u + dPx, v, wPx, dPx, 'top');
  extrudeFace(u + dPx + wPx, v, wPx, dPx, 'bottom');

  if (boxes.length === 0) return null;
  const merged = mergeGeometries(boxes, false);
  boxes.forEach((b) => b.dispose());
  return merged;
}

/**
 * Creates a subdivided, naturally draped 64x32 Mojang/OptiFine cape mesh so cloth
 * curves gently away from the torso and legs instead of looking like a flat plank.
 */
function createCapeBoxMesh(material: THREE.Material): THREE.Mesh {
  const width = 10 * SKIN_PIXEL_SCALE;
  const height = 16 * SKIN_PIXEL_SCALE;
  const depth = 1 * SKIN_PIXEL_SCALE;
  const geometry = new THREE.BoxGeometry(width, height, depth, 4, 10, 1);
  setBoxUVs(geometry, 0, 0, 10, 16, 1, 64, 32, true);

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Normalized height from top shoulder seam (0) down to bottom hem (1)
    const downT = Math.max(0, Math.min(1, (halfH - y) / height));
    const edgeBillow = Math.cos((x / halfW) * (Math.PI * 0.42)) * 0.018 * downT;
    const drapeCurve = -Math.pow(downT, 1.35) * 0.075 + Math.sin(downT * Math.PI) * 0.014;
    pos.setZ(i, z + drapeCurve - edgeBillow);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createOvilyFallbackSkinCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);

  const px = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  px(0, 0, 32, 16, '#87B5FF');
  px(8, 8, 8, 8, '#FEDBD0');
  px(8, 8, 8, 3, '#72A2FA');
  px(9, 12, 2, 2, '#1A1C22');
  px(13, 12, 1, 1, '#C5556D');
  px(13, 13, 1, 1, '#1A3566');

  px(40, 0, 8, 8, '#95C2FF');
  px(32, 8, 8, 6, '#7EADF9');
  px(48, 8, 8, 6, '#7EADF9');
  px(56, 8, 8, 7, '#6D9DF2');
  px(40, 8, 8, 3, '#8DBDFF');
  px(41, 11, 2, 2, '#7AA9FA');
  px(45, 11, 2, 2, '#8DBDFF');

  px(16, 16, 28, 16, '#14161B');
  px(20, 20, 8, 12, '#F4F6FA');
  px(20, 20, 2, 12, '#14161B');
  px(26, 20, 2, 12, '#14161B');
  px(23, 20, 2, 8, '#4E94E2');
  px(23, 25, 1, 1, '#1D2129');
  px(23, 27, 1, 1, '#1D2129');

  px(40, 16, 16, 16, '#F4F6FA');
  px(32, 48, 16, 16, '#F4F6FA');
  px(0, 16, 16, 16, '#1B1817');
  px(16, 48, 16, 16, '#1B1817');

  return canvas;
}

function normalizeSkinImage(
  img: HTMLImageElement,
  capeCanvas: HTMLCanvasElement | null,
  explicitVariant?: SkinModelVariant,
): LoadedSkinResult {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);

  if (img.height === 32) {
    ctx.drawImage(canvas, 0, 16, 16, 16, 16, 48, 16, 16);
    ctx.drawImage(canvas, 40, 16, 16, 16, 32, 48, 16, 16);
    return {canvas, capeCanvas, variant: explicitVariant ?? 'classic', source: 'mojang'};
  }

  if (explicitVariant) {
    return {canvas, capeCanvas, variant: explicitVariant, source: 'mojang'};
  }

  const data = ctx.getImageData(54, 20, 2, 12).data;
  let allTransparent = true;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 10) {
      allTransparent = false;
      break;
    }
  }

  return {
    canvas,
    capeCanvas,
    variant: allTransparent ? 'slim' : 'classic',
    source: 'mojang',
  };
}

function normalizeCapeImage(img: HTMLImageElement): HTMLCanvasElement {
  const w = Math.max(64, img.naturalWidth || 64);
  const h = Math.max(32, img.naturalHeight || 32);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

function loadCorsImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    const onAbort = () => {
      img.src = '';
      reject(new DOMException('Aborted', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, {once: true});

    img.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(img);
    };
    img.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Failed to load image: ${url}`));
    };
    img.src = url;
  });
}

export async function fetchMinecraftSkin(
  username: string,
  signal?: AbortSignal,
): Promise<LoadedSkinResult> {
  const cleanName = username.trim() || 'ovily';
  const encoded = encodeURIComponent(cleanName);

  try {
    const apiRes = await fetch(`/api/minecraft-skin?username=${encoded}`, {signal});
    if (apiRes.ok) {
      const payload = (await apiRes.json()) as {
        dataUrl?: string;
        capeDataUrl?: string | null;
        variant?: SkinModelVariant;
      };
      if (payload.dataUrl) {
        const [skinImg, capeImg] = await Promise.all([
          loadCorsImage(payload.dataUrl, signal),
          payload.capeDataUrl
            ? loadCorsImage(payload.capeDataUrl, signal).catch(() => null)
            : Promise.resolve(null),
        ]);
        const capeCanvas = capeImg ? normalizeCapeImage(capeImg) : null;
        return normalizeSkinImage(skinImg, capeCanvas, payload.variant);
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
  }

  const fallbackUrls = [
    `https://mc-heads.net/skin/${encoded}`,
    `https://nmsr.nickac.dev/skin/${encoded}`,
  ];

  for (const url of fallbackUrls) {
    try {
      const img = await loadCorsImage(url, signal);
      return normalizeSkinImage(img, null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  return {
    canvas: createOvilyFallbackSkinCanvas(),
    capeCanvas: null,
    variant: 'slim',
    source: 'fallback',
  };
}

/**
 * Builds the sleek studio pedestal column with brushed titanium bevel ring
 * and shadow-receiving slate deck.
 */
export function createPedestalStageGroup(
  maxAnisotropy: number,
  metallicEnvMap?: THREE.Texture | null,
): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: {dispose: () => void}[] = [];

  const deckCanvas = document.createElement('canvas');
  deckCanvas.width = 512;
  deckCanvas.height = 512;
  const dCtx = deckCanvas.getContext('2d')!;
  const grad = dCtx.createRadialGradient(256, 256, 12, 256, 256, 256);
  grad.addColorStop(0, '#444954');
  grad.addColorStop(0.72, '#353942');
  grad.addColorStop(1, '#262A32');
  dCtx.fillStyle = grad;
  dCtx.fillRect(0, 0, 512, 512);

  const deckTexture = new THREE.CanvasTexture(deckCanvas);
  deckTexture.colorSpace = THREE.SRGBColorSpace;
  deckTexture.anisotropy = maxAnisotropy;
  disposables.push(deckTexture);

  const fadeCanvas = document.createElement('canvas');
  fadeCanvas.width = 64;
  fadeCanvas.height = 256;
  const fCtx = fadeCanvas.getContext('2d')!;
  const fGrad = fCtx.createLinearGradient(0, 0, 0, 256);
  fGrad.addColorStop(0, '#FFFFFF');
  fGrad.addColorStop(0.5, '#D8D8D8');
  fGrad.addColorStop(1, '#000000');
  fCtx.fillStyle = fGrad;
  fCtx.fillRect(0, 0, 64, 256);
  const fadeAlphaTex = new THREE.CanvasTexture(fadeCanvas);
  disposables.push(fadeAlphaTex);

  const columnGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.56, 72, 1, true);
  const columnMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e25,
    roughness: 0.48,
    metalness: 0.25,
    alphaMap: fadeAlphaTex,
    transparent: true,
    depthWrite: true,
    envMapIntensity: 0.28,
  });
  const columnMesh = new THREE.Mesh(columnGeo, columnMat);
  columnMesh.position.y = -0.31;
  columnMesh.receiveShadow = true;
  group.add(columnMesh);
  disposables.push(columnGeo, columnMat);

  // Compact crisp satin-silver bevel rim tightly framing the boots
  const rimPoints = [
    new THREE.Vector2(0.57, -0.024),
    new THREE.Vector2(0.635, -0.024),
    new THREE.Vector2(0.642, -0.006),
    new THREE.Vector2(0.615, 0.006),
    new THREE.Vector2(0.57, 0.006),
  ];
  const rimGeo = new THREE.LatheGeometry(rimPoints, 80);
  rimGeo.computeVertexNormals();
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd4dae3,
    metalness: 0.42,
    roughness: 0.34,
    envMap: metallicEnvMap ?? null,
    envMapIntensity: 0.85,
  });
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.receiveShadow = true;
  group.add(rimMesh);
  disposables.push(rimGeo, rimMat);

  const deckGeo = new THREE.CylinderGeometry(0.59, 0.59, 0.03, 72);
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTexture,
    roughness: 0.72,
    metalness: 0.08,
    envMapIntensity: 0.16,
  });
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.y = -0.015;
  deckMesh.receiveShadow = true;
  group.add(deckMesh);
  disposables.push(deckGeo, deckMat);

  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sCtx = shadowCanvas.getContext('2d')!;
  const sGrad = sCtx.createRadialGradient(128, 128, 10, 128, 128, 124);
  sGrad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  sGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  sGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 256, 256);

  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  const contactGeo = new THREE.PlaneGeometry(0.76, 0.76);
  contactGeo.rotateX(-Math.PI / 2);
  const contactMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const contactMesh = new THREE.Mesh(contactGeo, contactMat);
  contactMesh.position.y = 0.004;
  group.add(contactMesh);
  disposables.push(shadowTex, contactGeo, contactMat);

  return {
    group,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

const MC_PIXEL_GLYPHS: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#..##', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  J: ['..###', '....#', '....#', '....#', '#...#', '#...#', '.###.'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#...#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  a: ['.....', '.....', '.###.', '....#', '.####', '#...#', '.####'],
  b: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '####.'],
  c: ['.....', '.....', '.####', '#....', '#....', '#....', '.####'],
  d: ['....#', '....#', '.####', '#...#', '#...#', '#...#', '.####'],
  e: ['.....', '.....', '.###.', '#...#', '#####', '#....', '.###.'],
  f: ['..##', '.#..', '###.', '.#..', '.#..', '.#..', '.#..'],
  g: ['.....', '.....', '.####', '#...#', '#...#', '.####', '....#', '.###.'],
  h: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '#...#'],
  i: ['#', '.', '#', '#', '#', '#', '#'],
  j: ['..#', '...', '..#', '..#', '..#', '..#', '#.#', '.#.'],
  k: ['#...', '#...', '#..#', '#.#.', '##..', '#.#.', '#..#'],
  l: ['#.', '#.', '#.', '#.', '#.', '#.', '.#'],
  m: ['.....', '.....', '##.#.', '#.#.#', '#.#.#', '#...#', '#...#'],
  n: ['.....', '.....', '####.', '#...#', '#...#', '#...#', '#...#'],
  o: ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.'],
  p: ['.....', '.....', '####.', '#...#', '#...#', '####.', '#....', '#....'],
  q: ['.....', '.....', '.####', '#...#', '#...#', '.####', '....#', '....#'],
  r: ['.....', '.....', '#.##.', '##..#', '#....', '#....', '#....'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.'],
  t: ['.#.', '.#.', '###', '.#.', '.#.', '.#.', '..#'],
  u: ['.....', '.....', '#...#', '#...#', '#...#', '#...#', '.####'],
  v: ['.....', '.....', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  w: ['.....', '.....', '#...#', '#...#', '#.#.#', '#.#.#', '.#.#.'],
  x: ['.....', '.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  y: ['.....', '.....', '#...#', '#...#', '#...#', '.####', '....#', '.###.'],
  z: ['.....', '.....', '#####', '...#.', '..#..', '.#...', '#####'],
  '0': ['.###.', '#..##', '#.#.#', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'],
  '2': ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['#...#', '#...#', '#...#', '#####', '....#', '....#', '....#'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '####.', '#...#', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  _: ['.....', '.....', '.....', '.....', '.....', '.....', '.....', '#####'],
  '-': ['...', '...', '...', '###', '...', '...', '...'],
  '.': ['.', '.', '.', '.', '.', '.', '#'],
  ' ': ['...', '...', '...', '...', '...', '...', '...'],
};

function drawCirrusMarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  logoImg: HTMLImageElement | null,
): void {
  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.drawImage(logoImg, x, y, size, size);
    return;
  }

  ctx.save();
  ctx.translate(x, y);
  const s = size / 36;
  ctx.scale(s, s);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(11, 24.5);
  ctx.bezierCurveTo(7.4, 24.5, 4.5, 21.6, 4.5, 18);
  ctx.bezierCurveTo(4.5, 14.7, 6.9, 12, 10.1, 11.6);
  ctx.bezierCurveTo(11.4, 8.3, 14.6, 6, 18.4, 6);
  ctx.bezierCurveTo(23.1, 6, 26.9, 9.5, 27.3, 14.1);
  ctx.bezierCurveTo(29.7, 14.8, 31.5, 17, 31.5, 19.6);
  ctx.bezierCurveTo(31.5, 22.4, 29.3, 24.6, 26.5, 24.6);
  ctx.lineTo(11, 24.6);
  ctx.stroke();
  ctx.fillStyle = '#B9DEFF';
  ctx.beginPath();
  ctx.moveTo(28, 7);
  ctx.lineTo(28.8, 9.2);
  ctx.lineTo(31, 10);
  ctx.lineTo(28.8, 10.8);
  ctx.lineTo(28, 13);
  ctx.lineTo(27.2, 10.8);
  ctx.lineTo(25, 10);
  ctx.lineTo(27.2, 9.2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export interface NametagController {
  sprite: THREE.Sprite;
  setName: (ign: string) => void;
  dispose: () => void;
}

/**
 * Renders the authentic Minecraft nametag onto a fixed-dimension (1024x128) CanvasTexture
 * so WebGL texture storage never mutates or clips when typing names of any length.
 */
export function createMinecraftNametagSprite(
  initialIgn: string,
  maxAnisotropy: number,
  onRedraw?: () => void,
): NametagController {
  const CANVAS_W = 1024;
  const CANVAS_H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });

  // Match exact 8:1 aspect ratio of 1024x128 so pixels stay crisp and never stretch
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.08, 0.26, 1);
  sprite.position.set(0, 2.23, 0);
  sprite.renderOrder = 10;

  let currentIgn = initialIgn.trim() || 'ovily';
  let logoImg: HTMLImageElement | null = null;
  let disposed = false;

  const redraw = () => {
    if (disposed) return;

    const displayName = currentIgn.slice(0, 16);
    const pxUnit = 7;
    const glyphList = Array.from(displayName).map((ch) => {
      if (MC_PIXEL_GLYPHS[ch]) return MC_PIXEL_GLYPHS[ch];
      const upper = ch.toUpperCase();
      if (MC_PIXEL_GLYPHS[upper]) return MC_PIXEL_GLYPHS[upper];
      return MC_PIXEL_GLYPHS[' '];
    });

    const textPixelWidth = glyphList.reduce(
      (acc, glyph, i) => acc + glyph[0].length + (i < glyphList.length - 1 ? 1 : 0),
      0,
    );

    const iconSize = 9 * pxUnit; // 63px
    const iconGap = 2 * pxUnit; // 14px
    const padX = 3 * pxUnit; // 21px
    const padTop = 2 * pxUnit; // 14px
    const padBottom = 2 * pxUnit; // 14px
    const glyphBoxHeight = 8 * pxUnit; // 56px

    const boxW = Math.min(
      CANVAS_W - 16,
      Math.ceil(padX * 2 + iconSize + iconGap + textPixelWidth * pxUnit),
    );
    const boxH = Math.ceil(padTop + glyphBoxHeight + padBottom); // 84px
    const boxX = Math.round((CANVAS_W - boxW) / 2);
    const boxY = Math.round((CANVAS_H - boxH) / 2);

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.imageSmoothingEnabled = false;

    // Centered tight translucent Minecraft nametag box
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.fillRect(boxX, boxY, boxW, boxH);

    // Transparent Cirrus Client icon right before the IGN
    const iconX = boxX + Math.round(padX);
    const iconY = boxY + Math.round((boxH - iconSize) / 2);
    ctx.imageSmoothingEnabled = true;
    drawCirrusMarkOnCanvas(ctx, iconX, iconY, iconSize, logoImg);
    ctx.imageSmoothingEnabled = false;

    const cursorX = iconX + iconSize + iconGap;
    const baseY = boxY + Math.round(padTop);

    const drawTextPass = (color: string, ox: number, oy: number) => {
      ctx.fillStyle = color;
      let cx = cursorX;
      for (const glyph of glyphList) {
        for (let r = 0; r < glyph.length; r++) {
          const rowStr = glyph[r];
          for (let c = 0; c < rowStr.length; c++) {
            if (rowStr[c] === '#') {
              ctx.fillRect(cx + c * pxUnit + ox, baseY + r * pxUnit + oy, pxUnit, pxUnit);
            }
          }
        }
        cx += (glyph[0].length + 1) * pxUnit;
      }
    };

    drawTextPass('#3E3E3E', pxUnit, pxUnit);
    drawTextPass('#FFFFFF', 0, 0);

    texture.needsUpdate = true;
    onRedraw?.();
  };

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (disposed) return;
    logoImg = img;
    redraw();
  };
  img.src = siteConfig.assets.logoMark;

  redraw();

  return {
    sprite,
    setName: (ign: string) => {
      currentIgn = ign.trim() || 'ovily';
      redraw();
    },
    dispose: () => {
      disposed = true;
      texture.dispose();
      material.dispose();
    },
  };
}

export interface MinecraftCharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  capePivot: THREE.Group;
  setSkin: (result: LoadedSkinResult) => void;
  dispose: () => void;
}

/**
 * Builds an articulated 64x64 Minecraft player rig with true 3D extruded voxel overlays,
 * joint ambient occlusion shading, draped cape geometry, and clean PBR surface materials.
 */
export function createMinecraftCharacterRig(initialSkin: LoadedSkinResult): MinecraftCharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const createTextureFromCanvas = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  };

  let currentSkinTexture = createTextureFromCanvas(initialSkin.canvas);
  let currentCapeTexture: THREE.CanvasTexture | null = initialSkin.capeCanvas
    ? createTextureFromCanvas(initialSkin.capeCanvas)
    : null;

  const baseMaterial = new THREE.MeshStandardMaterial({
    map: currentSkinTexture,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });

  const voxelOverlayMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });

  const capeMaterial = new THREE.MeshStandardMaterial({
    map: currentCapeTexture,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.16,
    alphaTest: 0.1,
  });

  // Head pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 24 * SKIN_PIXEL_SCALE, 0);
  bodyPivot.add(headPivot);

  const headMesh = createSkinBoxMesh(8, 8, 8, 0, 0, 8, baseMaterial, 1.0, 0.92);
  headMesh.position.y = 4 * SKIN_PIXEL_SCALE;
  headPivot.add(headMesh);

  // Torso (subtle under-chin neck ambient occlusion at top)
  const torsoMesh = createSkinBoxMesh(8, 12, 4, 16, 16, 8, baseMaterial, 0.84, 0.96);
  torsoMesh.position.set(0, 18 * SKIN_PIXEL_SCALE, 0);
  bodyPivot.add(torsoMesh);

  // Cape mounted cleanly behind back jacket layer at shoulder line
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 23.6 * SKIN_PIXEL_SCALE, -2.55 * SKIN_PIXEL_SCALE);
  capePivot.visible = Boolean(currentCapeTexture);
  bodyPivot.add(capePivot);

  const capeMesh = createCapeBoxMesh(capeMaterial);
  capeMesh.position.set(0, -8 * SKIN_PIXEL_SCALE, -0.55 * SKIN_PIXEL_SCALE);
  capePivot.add(capeMesh);

  // Legs (subtle waist crease AO at top)
  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(-2 * SKIN_PIXEL_SCALE, 12 * SKIN_PIXEL_SCALE, 0);
  bodyPivot.add(rightLegPivot);

  const rightLegMesh = createSkinBoxMesh(4, 12, 4, 0, 16, 4, baseMaterial, 0.86, 1.0);
  rightLegMesh.position.y = -6 * SKIN_PIXEL_SCALE;
  rightLegPivot.add(rightLegMesh);

  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(2 * SKIN_PIXEL_SCALE, 12 * SKIN_PIXEL_SCALE, 0);
  bodyPivot.add(leftLegPivot);

  const leftLegMesh = createSkinBoxMesh(4, 12, 4, 16, 48, 4, baseMaterial, 0.86, 1.0);
  leftLegMesh.position.y = -6 * SKIN_PIXEL_SCALE;
  leftLegPivot.add(leftLegMesh);

  // Arms
  const rightArmPivot = new THREE.Group();
  const leftArmPivot = new THREE.Group();
  bodyPivot.add(rightArmPivot, leftArmPivot);

  let dynamicMeshes: THREE.Mesh[] = [];

  const rebuildOverlaysAndArms = (skinCanvas: HTMLCanvasElement, variant: SkinModelVariant) => {
    dynamicMeshes.forEach((m) => {
      m.parent?.remove(m);
      m.geometry.dispose();
    });
    dynamicMeshes = [];

    const armW = variant === 'slim' ? 3 : 4;
    const armOffsetX = (4 + armW / 2) * SKIN_PIXEL_SCALE;

    rightArmPivot.position.set(-armOffsetX, 22 * SKIN_PIXEL_SCALE, 0);
    leftArmPivot.position.set(armOffsetX, 22 * SKIN_PIXEL_SCALE, 0);

    const rArm = createSkinBoxMesh(armW, 12, 4, 40, 16, armW, baseMaterial, 0.9, 1.0);
    rArm.position.y = -4 * SKIN_PIXEL_SCALE;
    rightArmPivot.add(rArm);

    const lArm = createSkinBoxMesh(armW, 12, 4, 32, 48, armW, baseMaterial, 0.9, 1.0);
    lArm.position.y = -4 * SKIN_PIXEL_SCALE;
    leftArmPivot.add(lArm);

    dynamicMeshes.push(rArm, lArm);

    const addVoxelOverlay = (
      parent: THREE.Object3D,
      posY: number,
      u: number,
      v: number,
      w: number,
      h: number,
      d: number,
      extrudePx: number,
    ) => {
      const geo = buildExtrudedOverlayGeometry(skinCanvas, u, v, w, h, d, extrudePx);
      if (!geo) return;
      const mesh = new THREE.Mesh(geo, voxelOverlayMaterial);
      mesh.position.y = posY;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      dynamicMeshes.push(mesh);
    };

    addVoxelOverlay(headPivot, 4 * SKIN_PIXEL_SCALE, 32, 0, 8, 8, 8, 0.62);
    addVoxelOverlay(bodyPivot, 18 * SKIN_PIXEL_SCALE, 16, 32, 8, 12, 4, 0.4);
    addVoxelOverlay(rightArmPivot, -4 * SKIN_PIXEL_SCALE, 40, 32, armW, 12, 4, 0.4);
    addVoxelOverlay(leftArmPivot, -4 * SKIN_PIXEL_SCALE, 48, 48, armW, 12, 4, 0.4);
    addVoxelOverlay(rightLegPivot, -6 * SKIN_PIXEL_SCALE, 0, 32, 4, 12, 4, 0.36);
    addVoxelOverlay(leftLegPivot, -6 * SKIN_PIXEL_SCALE, 0, 48, 4, 12, 4, 0.36);
  };

  rebuildOverlaysAndArms(initialSkin.canvas, initialSkin.variant);

  return {
    root,
    bodyPivot,
    headPivot,
    rightArmPivot,
    leftArmPivot,
    rightLegPivot,
    leftLegPivot,
    capePivot,
    setSkin: (result: LoadedSkinResult) => {
      const nextTexture = createTextureFromCanvas(result.canvas);
      currentSkinTexture.dispose();
      currentSkinTexture = nextTexture;
      baseMaterial.map = currentSkinTexture;
      baseMaterial.needsUpdate = true;

      rebuildOverlaysAndArms(result.canvas, result.variant);

      if (currentCapeTexture) {
        currentCapeTexture.dispose();
        currentCapeTexture = null;
      }
      if (result.capeCanvas) {
        currentCapeTexture = createTextureFromCanvas(result.capeCanvas);
        capeMaterial.map = currentCapeTexture;
        capeMaterial.needsUpdate = true;
        capePivot.visible = true;
      } else {
        capeMaterial.map = null;
        capeMaterial.needsUpdate = true;
        capePivot.visible = false;
      }
    },
    dispose: () => {
      [headMesh, torsoMesh, capeMesh, rightLegMesh, leftLegMesh, ...dynamicMeshes].forEach((m) =>
        m.geometry.dispose(),
      );
      currentSkinTexture.dispose();
      currentCapeTexture?.dispose();
      baseMaterial.dispose();
      voxelOverlayMaterial.dispose();
      capeMaterial.dispose();
    },
  };
}
