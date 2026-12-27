import * as THREE from 'three';
import {siteConfig} from '../config/site';

import {resolveCapeUvLayout, type CapeTextureUvLayout} from '../../shared/cape';

export type SkinVariant = 'classic' | 'slim';

export type {CapeTextureUvLayout};

export type SkinDataSource = 'official' | 'mojang' | 'fallback';

export type CosmeticAttachmentSlot = 'head' | 'back' | 'nametag' | 'pet' | 'none';

export interface MinecraftSkinData {
  canvas: HTMLCanvasElement;
  capeCanvas: HTMLCanvasElement | null;
  variant: SkinVariant;
  source: SkinDataSource;
}

export interface MinecraftCharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  upperBodyPivot: THREE.Group;
  headPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  capePivot: THREE.Group;
  cosmeticPivot: THREE.Group;
  setSkin: (
    skin: MinecraftSkinData,
    options?: {preserveCape?: boolean; preserveCosmetic?: boolean},
  ) => void;
  setCapeTexture: (source: HTMLCanvasElement | null, layout?: CapeTextureUvLayout) => void;
  setAttachedCosmetic: (object: THREE.Object3D | null, slot: CosmeticAttachmentSlot) => void;
  setCharacterVisible: (visible: boolean) => void;
  hasBackJacket: () => boolean;
  refreshCapeTexture: () => void;
  dispose: () => void;
}

export interface NametagController {
  sprite: THREE.Sprite;
  setName: (username: string) => void;
  dispose: () => void;
}

export interface PedestalStageController {
  group: THREE.Group;
  dispose: () => void;
}

// Scale tuned so character (32px) + plinth (y: 0.09 -> 0.22) + nametag (y: 2.23) frame cleanly
const SKIN_PIXEL_SCALE = 0.0555;
const PLINTH_TOP_Y = 0.22;

interface FaceUVRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface BoxUVSpec {
  right: FaceUVRect; // +X
  left: FaceUVRect; // -X
  top: FaceUVRect; // +Y
  bottom: FaceUVRect; // -Y
  front: FaceUVRect; // +Z
  back: FaceUVRect; // -Z
}

function setBoxUVs(
  geometry: THREE.BoxGeometry,
  spec: BoxUVSpec,
  texW = 64,
  texH = 64,
): void {
  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;
  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  const indexAttr = geometry.index;

  const faceOrder: Array<keyof BoxUVSpec> = ['left', 'right', 'top', 'bottom', 'front', 'back'];
  const groups =
    geometry.groups.length === 6
      ? geometry.groups
      : faceOrder.map((_, idx) => ({start: idx * 6, count: 6, materialIndex: idx}));

  for (let faceIdx = 0; faceIdx < 6; faceIdx++) {
    const faceName = faceOrder[faceIdx];
    const rect = spec[faceName];
    const group = groups[faceIdx];
    if (!rect || !group) continue;

    // Collect all unique vertices belonging to this BoxGeometry face group
    const vertSet = new Set<number>();
    for (let i = group.start; i < group.start + group.count; i++) {
      const vi = indexAttr ? indexAttr.getX(i) : i;
      vertSet.add(vi);
    }

    // Determine bounding range along the face's 2D tangent axes for proper subdivided (e.g. 4x10 cape) UV mapping
    const verts = Array.from(vertSet);
    let minA = Infinity;
    let maxA = -Infinity;
    let minB = Infinity;
    let maxB = -Infinity;

    const getLocalAxes = (vi: number): [number, number] => {
      const x = posAttr.getX(vi);
      const y = posAttr.getY(vi);
      const z = posAttr.getZ(vi);
      switch (faceName) {
        case 'left': // +X (character's left side): front (+Z) -> back (-Z)
          return [-z, y];
        case 'right': // -X (character's right side): back (-Z) -> front (+Z)
          return [z, y];
        case 'top': // +Y
          return [x, -z];
        case 'bottom': // -Y
          return [x, z];
        case 'front': // +Z
          return [x, y];
        case 'back': // -Z
          return [-x, y];
      }
    };

    for (const vi of verts) {
      const [a, b] = getLocalAxes(vi);
      if (a < minA) minA = a;
      if (a > maxA) maxA = a;
      if (b < minB) minB = b;
      if (b > maxB) maxB = b;
    }

    const spanA = maxA - minA || 1;
    const spanB = maxB - minB || 1;

    const u0 = rect.x / texW;
    const u1 = (rect.x + rect.w) / texW;
    const vTop = 1 - rect.y / texH;
    const vBottom = 1 - (rect.y + rect.h) / texH;

    for (const vi of verts) {
      const [a, b] = getLocalAxes(vi);
      const tx = (a - minA) / spanA;
      const ty = (b - minB) / spanB;
      const u = u0 + tx * (u1 - u0);
      const v = vBottom + ty * (vTop - vBottom);
      uvAttr.setXY(vi, u, v);
    }
  }

  uvAttr.needsUpdate = true;
}

function makeSkinBoxSpec(
  u: number,
  v: number,
  w: number,
  h: number,
  d: number,
): BoxUVSpec {
  return {
    right: {x: u, y: v + d, w: d, h},
    front: {x: u + d, y: v + d, w, h},
    left: {x: u + d + w, y: v + d, w: d, h},
    back: {x: u + d + w + d, y: v + d, w, h},
    top: {x: u + d, y: v, w, h: d},
    bottom: {x: u + d + w, y: v, w, h: d},
  };
}

function createExtrudedOverlayMesh(
  canvas: HTMLCanvasElement,
  imgData: Uint8ClampedArray | null,
  spec: BoxUVSpec,
  boxW: number,
  boxH: number,
  boxD: number,
  expandPx: number,
  material: THREE.MeshStandardMaterial,
  disposables: Array<{dispose: () => void}>,
  castShadow: boolean,
  receiveShadow: boolean,
): THREE.Mesh | null {
  // Build crisp 3D extruded pixel voxels with inward & adjacent-neighbor face culling
  if (!imgData) {
    const fallbackGeo = new THREE.BoxGeometry(
      (boxW + expandPx * 2) * SKIN_PIXEL_SCALE,
      (boxH + expandPx * 2) * SKIN_PIXEL_SCALE,
      (boxD + expandPx * 2) * SKIN_PIXEL_SCALE,
    );
    setBoxUVs(fallbackGeo, spec, 64, 64);
    disposables.push(fallbackGeo);
    const fallbackMesh = new THREE.Mesh(fallbackGeo, material);
    fallbackMesh.castShadow = castShadow;
    fallbackMesh.receiveShadow = receiveShadow;
    return fallbackMesh;
  }

  const texW = canvas.width || 64;
  const texH = canvas.height || 64;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const px = SKIN_PIXEL_SCALE;
  const voxelDepth = expandPx * px;
  const halfW = (boxW * px) / 2;
  const halfH = (boxH * px) / 2;
  const halfD = (boxD * px) / 2;

  const isPixelOpaque = (tx: number, ty: number): boolean => {
    if (tx < 0 || tx >= texW || ty < 0 || ty >= texH) return false;
    return imgData[(ty * texW + tx) * 4 + 3] > 28;
  };

  let vertCount = 0;
  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    n: [number, number, number],
    u0: number,
    v0: number,
    u1: number,
    v1: number,
  ) => {
    positions.push(...p0, ...p1, ...p2, ...p3);
    normals.push(...n, ...n, ...n, ...n);
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    indices.push(
      vertCount,
      vertCount + 1,
      vertCount + 2,
      vertCount,
      vertCount + 2,
      vertCount + 3,
    );
    vertCount += 4;
  };

  const addVoxelFace = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    texX: number,
    texY: number,
    outerMask: {
      posZ: boolean;
      negZ: boolean;
      posX: boolean;
      negX: boolean;
      posY: boolean;
      negY: boolean;
    },
  ) => {
    const x0 = cx - sx / 2;
    const x1 = cx + sx / 2;
    const y0 = cy - sy / 2;
    const y1 = cy + sy / 2;
    const z0 = cz - sz / 2;
    const z1 = cz + sz / 2;

    const u0 = (texX + 0.12) / 64;
    const u1 = (texX + 0.88) / 64;
    const vTop = 1 - (texY + 0.12) / 64;
    const vBot = 1 - (texY + 0.88) / 64;

    if (outerMask.posZ) {
      pushQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], u0, vBot, u1, vTop);
    }
    if (outerMask.negZ) {
      pushQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], u0, vBot, u1, vTop);
    }
    if (outerMask.posX) {
      pushQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], u0, vBot, u1, vTop);
    }
    if (outerMask.negX) {
      pushQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], u0, vBot, u1, vTop);
    }
    if (outerMask.posY) {
      pushQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], u0, vBot, u1, vTop);
    }
    if (outerMask.negY) {
      pushQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], u0, vBot, u1, vTop);
    }
  };

  // Helper: only emit side walls if the adjacent pixel on the same overlay face is transparent;
  // always skip the inward face buried directly against the solid base limb/head/torso box.
  const isLocalOpaque = (rect: FaceUVRect, row: number, col: number): boolean => {
    if (row < 0 || row >= rect.h || col < 0 || col >= rect.w) return false;
    return isPixelOpaque(rect.x + col, rect.y + row);
  };

  // Front (+Z): inward face is -Z (culled)
  for (let row = 0; row < spec.front.h; row++) {
    for (let col = 0; col < spec.front.w; col++) {
      const tx = spec.front.x + col;
      const ty = spec.front.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = -halfW + (col + 0.5) * px;
      const cy = halfH - (row + 0.5) * px;
      const cz = halfD + voxelDepth / 2;
      addVoxelFace(cx, cy, cz, px, px, voxelDepth, tx, ty, {
        posZ: true,
        negZ: false,
        posX: !isLocalOpaque(spec.front, row, col + 1),
        negX: !isLocalOpaque(spec.front, row, col - 1),
        posY: !isLocalOpaque(spec.front, row - 1, col),
        negY: !isLocalOpaque(spec.front, row + 1, col),
      });
    }
  }

  // Back (-Z): inward face is +Z (culled)
  for (let row = 0; row < spec.back.h; row++) {
    for (let col = 0; col < spec.back.w; col++) {
      const tx = spec.back.x + col;
      const ty = spec.back.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = halfW - (col + 0.5) * px;
      const cy = halfH - (row + 0.5) * px;
      const cz = -halfD - voxelDepth / 2;
      addVoxelFace(cx, cy, cz, px, px, voxelDepth, tx, ty, {
        posZ: false,
        negZ: true,
        posX: !isLocalOpaque(spec.back, row, col - 1),
        negX: !isLocalOpaque(spec.back, row, col + 1),
        posY: !isLocalOpaque(spec.back, row - 1, col),
        negY: !isLocalOpaque(spec.back, row + 1, col),
      });
    }
  }

  // Character's Left (+X of model, spec.left: col 0 at +Z front -> col d-1 at -Z back): inward is -X
  for (let row = 0; row < spec.left.h; row++) {
    for (let col = 0; col < spec.left.w; col++) {
      const tx = spec.left.x + col;
      const ty = spec.left.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = halfW + voxelDepth / 2;
      const cy = halfH - (row + 0.5) * px;
      const cz = halfD - (col + 0.5) * px;
      addVoxelFace(cx, cy, cz, voxelDepth, px, px, tx, ty, {
        posZ: !isLocalOpaque(spec.left, row, col - 1),
        negZ: !isLocalOpaque(spec.left, row, col + 1),
        posX: true,
        negX: false,
        posY: !isLocalOpaque(spec.left, row - 1, col),
        negY: !isLocalOpaque(spec.left, row + 1, col),
      });
    }
  }

  // Character's Right (-X of model, spec.right: col 0 at -Z back -> col d-1 at +Z front): inward is +X
  for (let row = 0; row < spec.right.h; row++) {
    for (let col = 0; col < spec.right.w; col++) {
      const tx = spec.right.x + col;
      const ty = spec.right.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = -halfW - voxelDepth / 2;
      const cy = halfH - (row + 0.5) * px;
      const cz = -halfD + (col + 0.5) * px;
      addVoxelFace(cx, cy, cz, voxelDepth, px, px, tx, ty, {
        posZ: !isLocalOpaque(spec.right, row, col + 1),
        negZ: !isLocalOpaque(spec.right, row, col - 1),
        posX: false,
        negX: true,
        posY: !isLocalOpaque(spec.right, row - 1, col),
        negY: !isLocalOpaque(spec.right, row + 1, col),
      });
    }
  }

  // Top (+Y): inward is -Y
  for (let row = 0; row < spec.top.h; row++) {
    for (let col = 0; col < spec.top.w; col++) {
      const tx = spec.top.x + col;
      const ty = spec.top.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = -halfW + (col + 0.5) * px;
      const cy = halfH + voxelDepth / 2;
      const cz = -halfD + (row + 0.5) * px;
      addVoxelFace(cx, cy, cz, px, voxelDepth, px, tx, ty, {
        posZ: !isLocalOpaque(spec.top, row + 1, col),
        negZ: !isLocalOpaque(spec.top, row - 1, col),
        posX: !isLocalOpaque(spec.top, row, col + 1),
        negX: !isLocalOpaque(spec.top, row, col - 1),
        posY: true,
        negY: false,
      });
    }
  }

  // Bottom (-Y): inward is +Y
  for (let row = 0; row < spec.bottom.h; row++) {
    for (let col = 0; col < spec.bottom.w; col++) {
      const tx = spec.bottom.x + col;
      const ty = spec.bottom.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = -halfW + (col + 0.5) * px;
      const cy = -halfH - voxelDepth / 2;
      const cz = halfD - (row + 0.5) * px;
      addVoxelFace(cx, cy, cz, px, voxelDepth, px, tx, ty, {
        posZ: !isLocalOpaque(spec.bottom, row - 1, col),
        negZ: !isLocalOpaque(spec.bottom, row + 1, col),
        posX: !isLocalOpaque(spec.bottom, row, col + 1),
        negX: !isLocalOpaque(spec.bottom, row, col - 1),
        posY: false,
        negY: true,
      });
    }
  }

  if (indices.length === 0) {
    return null;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  disposables.push(geo);

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

export function createSteveFallbackSkinCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  const fillRect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  fillRect(0, 0, 64, 64, 'rgba(0,0,0,0)');

  // Head base (classic Steve palette)
  fillRect(0, 8, 32, 8, '#b58463');
  fillRect(8, 0, 16, 8, '#b58463');
  // Hair cap
  fillRect(8, 0, 8, 8, '#3f2918');
  fillRect(0, 8, 8, 3, '#3b2515');
  fillRect(16, 8, 16, 5, '#3b2515');
  fillRect(24, 13, 8, 2, '#4a311e');
  fillRect(8, 8, 8, 2, '#3f2918');
  fillRect(8, 10, 1, 1, '#3f2918');
  fillRect(15, 10, 1, 1, '#3f2918');
  // Subtle facial features (eyes, nose, beard)
  fillRect(9, 12, 1, 1, '#e8e8e8');
  fillRect(10, 12, 1, 1, '#4f46a5');
  fillRect(13, 12, 1, 1, '#4f46a5');
  fillRect(14, 12, 1, 1, '#e8e8e8');
  fillRect(11, 13, 2, 1, '#8c5e42');
  fillRect(10, 14, 4, 1, '#5c3c28');
  fillRect(10, 15, 4, 1, '#6f4830');

  // Torso (cyan tee 16,20..40,32 + top/bottom 20,16..36,20)
  fillRect(16, 20, 24, 12, '#00a8a8');
  fillRect(20, 16, 8, 4, '#00b4b4');
  fillRect(28, 16, 8, 4, '#2f326b');
  fillRect(22, 20, 4, 1, '#b58463');
  fillRect(23, 21, 2, 1, '#a07253');
  // Slight shading on sides/back
  fillRect(16, 20, 4, 12, '#009696');
  fillRect(28, 20, 4, 12, '#009696');
  fillRect(32, 20, 8, 12, '#009e9e');
  fillRect(20, 31, 8, 1, '#008c8c');

  // Arms (classic 4px width: right at 40,16, left at 32,48)
  fillRect(40, 20, 16, 4, '#00a8a8');
  fillRect(44, 16, 4, 4, '#00b4b4');
  fillRect(40, 24, 16, 8, '#b58463');
  fillRect(48, 16, 4, 4, '#9a6d50');

  fillRect(32, 52, 16, 4, '#00a8a8');
  fillRect(36, 48, 4, 4, '#00b4b4');
  fillRect(32, 56, 16, 8, '#b58463');
  fillRect(40, 48, 4, 4, '#9a6d50');

  // Legs (indigo jeans + grey shoes: right at 0,16, left at 16,48)
  fillRect(0, 20, 16, 10, '#3a3b82');
  fillRect(4, 16, 8, 4, '#3a3b82');
  fillRect(0, 20, 4, 10, '#31326e');
  fillRect(0, 30, 16, 2, '#626266');

  fillRect(16, 52, 16, 10, '#3a3b82');
  fillRect(20, 48, 8, 4, '#3a3b82');
  fillRect(24, 52, 4, 10, '#31326e');
  fillRect(16, 62, 16, 2, '#626266');

  return canvas;
}

export function createAlexFallbackSkinCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  const fillRect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  fillRect(0, 0, 64, 64, 'rgba(0,0,0,0)');

  // Head base (classic Alex palette)
  fillRect(0, 8, 32, 8, '#f0cbb0');
  fillRect(8, 0, 16, 8, '#f0cbb0');
  // Ginger hair
  fillRect(8, 0, 8, 8, '#d47c38');
  fillRect(0, 8, 8, 5, '#c96f2c');
  fillRect(16, 8, 16, 6, '#c96f2c');
  fillRect(8, 8, 8, 2, '#dc8642');
  fillRect(8, 10, 3, 1, '#d47c38');
  fillRect(14, 10, 2, 1, '#d47c38');
  // Ponytail detail on left shoulder/back hair layer (32,0)
  fillRect(48, 10, 8, 6, '#c96f2c');
  fillRect(40, 8, 8, 2, '#dc8642');
  // Eyes & mouth
  fillRect(9, 12, 1, 1, '#ededed');
  fillRect(10, 12, 1, 1, '#3b7d3b');
  fillRect(13, 12, 1, 1, '#3b7d3b');
  fillRect(14, 12, 1, 1, '#ededed');
  fillRect(11, 14, 2, 1, '#cf9478');

  // Torso (olive green tunic + brown belt)
  fillRect(16, 20, 24, 10, '#6a8e43');
  fillRect(20, 16, 8, 4, '#769c4d');
  fillRect(28, 16, 8, 4, '#5a3d29');
  fillRect(22, 20, 4, 2, '#f0cbb0');
  fillRect(23, 22, 2, 1, '#5a3d29');
  fillRect(16, 30, 24, 2, '#6d4b31');
  fillRect(23, 30, 2, 2, '#a38d6d');

  // Arms (slim 3px width: right at 40,16, left at 32,48)
  fillRect(40, 20, 14, 4, '#6a8e43');
  fillRect(44, 16, 3, 4, '#769c4d');
  fillRect(40, 24, 14, 8, '#f0cbb0');
  fillRect(47, 16, 3, 4, '#d8b096');

  fillRect(32, 52, 14, 4, '#6a8e43');
  fillRect(36, 48, 3, 4, '#769c4d');
  fillRect(32, 56, 14, 8, '#f0cbb0');
  fillRect(39, 48, 3, 4, '#d8b096');

  // Legs (brown trousers + grey boots)
  fillRect(0, 20, 16, 9, '#5e4532');
  fillRect(4, 16, 8, 4, '#5e4532');
  fillRect(0, 29, 16, 3, '#6e6e72');

  fillRect(16, 52, 16, 9, '#5e4532');
  fillRect(20, 48, 8, 4, '#5e4532');
  fillRect(16, 61, 16, 3, '#6e6e72');

  return canvas;
}

export function createOvilyFallbackSkinCanvas(): HTMLCanvasElement {
  return createSteveFallbackSkinCanvas();
}

export type BuiltInSkinId =
  | 'steve'
  | 'alex'
  | 'ari'
  | 'efe'
  | 'kai'
  | 'makena'
  | 'noor'
  | 'sunny'
  | 'zuri';

export interface BuiltInSkinDefinition {
  id: BuiltInSkinId;
  name: string;
  variant: SkinVariant;
  texturePath: string;
  wideTexturePath: string;
  slimTexturePath: string;
  source: 'Mojang client.jar 26.4.1';
  createCanvas: () => HTMLCanvasElement;
}

function makeOfficialSkinDef(
  id: BuiltInSkinId,
  name: string,
  variant: SkinVariant,
  fallbackFactory: () => HTMLCanvasElement,
): BuiltInSkinDefinition {
  const folder = variant === 'slim' ? 'slim' : 'wide';
  return {
    id,
    name,
    variant,
    texturePath: `/assets/minecraft-skins/${folder}/${id}.png`,
    wideTexturePath: `/assets/minecraft-skins/wide/${id}.png`,
    slimTexturePath: `/assets/minecraft-skins/slim/${id}.png`,
    source: 'Mojang client.jar 26.4.1',
    createCanvas: fallbackFactory,
  };
}

/**
 * Official Minecraft Java Edition default player skins extracted directly from
 * Mojang's SHA-1 verified 26.4.1 client.jar (piston-meta.mojang.com).
 */
export const BUILTIN_PREVIEW_SKINS: BuiltInSkinDefinition[] = [
  makeOfficialSkinDef('steve', 'Steve', 'classic', createSteveFallbackSkinCanvas),
  makeOfficialSkinDef('alex', 'Alex', 'slim', createAlexFallbackSkinCanvas),
  makeOfficialSkinDef('ari', 'Ari', 'classic', createSteveFallbackSkinCanvas),
  makeOfficialSkinDef('efe', 'Efe', 'slim', createAlexFallbackSkinCanvas),
  makeOfficialSkinDef('kai', 'Kai', 'classic', createSteveFallbackSkinCanvas),
  makeOfficialSkinDef('makena', 'Makena', 'slim', createAlexFallbackSkinCanvas),
  makeOfficialSkinDef('noor', 'Noor', 'slim', createAlexFallbackSkinCanvas),
  makeOfficialSkinDef('sunny', 'Sunny', 'classic', createSteveFallbackSkinCanvas),
  makeOfficialSkinDef('zuri', 'Zuri', 'classic', createSteveFallbackSkinCanvas),
];

const officialSkinCache = new Map<string, MinecraftSkinData>();
const officialSkinInflight = new Map<string, Promise<MinecraftSkinData>>();
const officialThumbCache = new Map<string, string>();

export function getOfficialSkinDefinition(id: BuiltInSkinId): BuiltInSkinDefinition {
  return BUILTIN_PREVIEW_SKINS.find((s) => s.id === id) ?? BUILTIN_PREVIEW_SKINS[0];
}

export async function loadOfficialDefaultSkin(
  id: BuiltInSkinId,
  options: {variantOverride?: SkinVariant; signal?: AbortSignal} = {},
): Promise<MinecraftSkinData> {
  const def = getOfficialSkinDefinition(id);
  const variant = options.variantOverride ?? def.variant;
  const cacheKey = `${def.id}:${variant}`;

  const cached = officialSkinCache.get(cacheKey);
  if (cached) return cached;

  const inflight = officialSkinInflight.get(cacheKey);
  if (inflight) return inflight;

  const url = variant === 'slim' ? def.slimTexturePath : def.wideTexturePath;
  const promise = (async (): Promise<MinecraftSkinData> => {
    const canvas = await loadImageToCanvas(url, 64, 64, options.signal);
    if (canvas && !options.signal?.aborted) {
      const data: MinecraftSkinData = {
        canvas,
        capeCanvas: null,
        variant,
        source: 'official',
      };
      officialSkinCache.set(cacheKey, data);
      const thumb = renderSkinHeadThumbnailDataUrl(canvas, 48);
      if (thumb) officialThumbCache.set(def.id, thumb);
      return data;
    }
    return {
      canvas: def.createCanvas(),
      capeCanvas: null,
      variant,
      source: 'fallback',
    };
  })().finally(() => {
    officialSkinInflight.delete(cacheKey);
  });

  officialSkinInflight.set(cacheKey, promise);
  return promise;
}

export function getCachedOfficialSkinThumbnail(id: BuiltInSkinId): string {
  return officialThumbCache.get(id) ?? '';
}

export function validateMinecraftUsername(raw: string): {ok: true; username: string} | {ok: false; error: string} {
  const trimmed = raw.trim();
  if (!trimmed) return {ok: false, error: 'Enter a Minecraft username.'};
  if (trimmed.length < 2 || trimmed.length > 16 || !/^[a-zA-Z0-9_]+$/.test(trimmed)) {
    return {ok: false, error: 'Use 2–16 letters, numbers, or underscores.'};
  }
  return {ok: true, username: trimmed};
}

export function renderSkinHeadThumbnailDataUrl(
  skinCanvas: HTMLCanvasElement,
  size = 48,
): string {
  try {
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const ctx = out.getContext('2d');
    if (!ctx) return '';
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);
    // Base face (8,8,8,8) + hat overlay (40,8,8,8)
    ctx.drawImage(skinCanvas, 8, 8, 8, 8, 0, 0, size, size);
    ctx.drawImage(skinCanvas, 40, 8, 8, 8, 0, 0, size, size);
    return out.toDataURL('image/png');
  } catch {
    return '';
  }
}

function createBrushedSlateDeckTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const baseGrad = ctx.createRadialGradient(half, half, 20, half, half, half);
  baseGrad.addColorStop(0, '#3a404b');
  baseGrad.addColorStop(0.65, '#2b303a');
  baseGrad.addColorStop(0.94, '#22262f');
  baseGrad.addColorStop(1, '#1b1f27');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  return texture;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, half * 0.28, half, half, half);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(0.88, 'rgba(0, 0, 0, 0.08)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createPedestalStageGroup(
  maxAnisotropy: number,
  envTexture: THREE.Texture,
): PedestalStageController {
  const group = new THREE.Group();
  const disposables: Array<{dispose: () => void}> = [];

  const shadowTex = createContactShadowTexture();
  const deckTex = createBrushedSlateDeckTexture(maxAnisotropy);
  disposables.push(shadowTex, deckTex);

  // Soft studio contact shadow beneath pedestal base
  const shadowGeo = new THREE.CircleGeometry(1.22, 64);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = -0.02;
  group.add(shadowMesh);
  disposables.push(shadowGeo, shadowMat);

  // Clean cylindrical studio pedestal (grounded from y=-0.02 up to y=0.22)
  const drumGeo = new THREE.CylinderGeometry(0.64, 0.68, 0.24, 64);
  const drumMat = new THREE.MeshStandardMaterial({
    color: 0x161a22,
    roughness: 0.48,
    metalness: 0.42,
    envMap: envTexture,
    envMapIntensity: 0.48,
  });
  const drumMesh = new THREE.Mesh(drumGeo, drumMat);
  drumMesh.position.y = 0.1;
  drumMesh.receiveShadow = true;
  group.add(drumMesh);
  disposables.push(drumGeo, drumMat);

  // Subtle warm-charcoal bezel edge
  const bevelGeo = new THREE.CylinderGeometry(0.662, 0.64, 0.024, 64);
  const bevelMat = new THREE.MeshStandardMaterial({
    color: 0x5c4c44,
    roughness: 0.56,
    metalness: 0.42,
    envMap: envTexture,
    envMapIntensity: 0.28,
  });
  const bevelMesh = new THREE.Mesh(bevelGeo, bevelMat);
  bevelMesh.position.y = PLINTH_TOP_Y - 0.012;
  bevelMesh.receiveShadow = true;
  group.add(bevelMesh);
  disposables.push(bevelGeo, bevelMat);

  // Matte dark studio display top surface at y = PLINTH_TOP_Y (0.22)
  const deckGeo = new THREE.CircleGeometry(0.64, 64);
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x454146,
    map: deckTex,
    roughness: 0.78,
    metalness: 0.12,
    envMap: envTexture,
    envMapIntensity: 0.16,
  });
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.rotation.x = -Math.PI / 2;
  deckMesh.position.y = PLINTH_TOP_Y + 0.001;
  deckMesh.receiveShadow = true;
  group.add(deckMesh);
  disposables.push(deckGeo, deckMat);

  return {
    group,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export interface MinecraftCharacterRigOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
}

export function createMinecraftCharacterRig(
  initialSkin: MinecraftSkinData,
  rigOptions: MinecraftCharacterRigOptions = {},
): MinecraftCharacterRig {
  const meshCastShadow = rigOptions.castShadow ?? true;
  const meshReceiveShadow = rigOptions.receiveShadow ?? true;
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.position.y = PLINTH_TOP_Y + 0.008;
  root.add(bodyPivot);

  // Waist/hip pivot at y = 12 * px lets upper body bend, bow, and twist independently of planted legs.
  const upperBodyPivot = new THREE.Group();
  upperBodyPivot.position.set(0, 12 * SKIN_PIXEL_SCALE, 0);
  bodyPivot.add(upperBodyPivot);

  const headPivot = new THREE.Group();
  const rightArmPivot = new THREE.Group();
  const leftArmPivot = new THREE.Group();
  const rightLegPivot = new THREE.Group();
  const leftLegPivot = new THREE.Group();
  const capePivot = new THREE.Group();
  const cosmeticPivot = new THREE.Group();
  let attachedCosmeticSlot: CosmeticAttachmentSlot = 'none';
  let attachedCosmeticObject: THREE.Object3D | null = null;

  upperBodyPivot.add(headPivot, rightArmPivot, leftArmPivot, capePivot);
  bodyPivot.add(rightLegPivot, leftLegPivot);

  let skinDisposables: Array<{dispose: () => void}> = [];
  let capeTex: THREE.CanvasTexture | null = null;
  let capeMat: THREE.MeshStandardMaterial | null = null;
  let capeGeo: THREE.BoxGeometry | null = null;
  let capeMesh: THREE.Mesh | null = null;
  let capeTexLayoutKey = '';
  let capeTexCanvas: HTMLCanvasElement | null = null;

  const disposeCape = () => {
    if (capeMesh) {
      capePivot.remove(capeMesh);
      capeMesh = null;
    }
    if (capeGeo) {
      capeGeo.dispose();
      capeGeo = null;
    }
    if (capeMat) {
      capeMat.dispose();
      capeMat = null;
    }
    if (capeTex) {
      capeTex.dispose();
      capeTex = null;
    }
    capeTexCanvas = null;
    capeTexLayoutKey = '';
  };

  let hasBackJacketOverlay = false;
  let characterVisible = true;

  const updateCapePivotPosition = () => {
    const px = SKIN_PIXEL_SCALE;
    if (!characterVisible) {
      // Center the standalone cape vertically over the pedestal when the player model is hidden.
      capePivot.position.set(0, 11.8 * px, 0);
      return;
    }
    // Seat the cape flush against the torso back (-2.0px) or just outside the
    // extruded jacket back layer (-2.38px) so there is neither a floating gap nor clipping.
    // Local Y is relative to upperBodyPivot at y = 12 * px (11.8 + 12 = 23.8 * px).
    const zOffset = hasBackJacketOverlay ? -2.42 * px : -2.06 * px;
    capePivot.position.set(0, 11.8 * px, zOffset);
  };

  const applyCharacterVisibility = () => {
    headPivot.visible = characterVisible;
    rightArmPivot.visible = characterVisible;
    leftArmPivot.visible = characterVisible;
    rightLegPivot.visible = characterVisible;
    leftLegPivot.visible = characterVisible;
    cosmeticPivot.visible = characterVisible;
    for (const child of upperBodyPivot.children) {
      if (child === capePivot) {
        child.visible = true;
      } else {
        child.visible = characterVisible;
      }
    }
    updateCapePivotPosition();
  };

  const setCharacterVisible = (visible: boolean) => {
    characterVisible = visible;
    applyCharacterVisibility();
  };

  const reattachCosmeticPivot = () => {
    const px = SKIN_PIXEL_SCALE;
    if (cosmeticPivot.parent) {
      cosmeticPivot.parent.remove(cosmeticPivot);
    }
    const zBack = hasBackJacketOverlay ? -2.46 * px : -2.1 * px;
    switch (attachedCosmeticSlot) {
      case 'head':
        cosmeticPivot.position.set(0, 8.1 * px, 0);
        headPivot.add(cosmeticPivot);
        break;
      case 'back':
        cosmeticPivot.position.set(0, 6.5 * px, zBack);
        upperBodyPivot.add(cosmeticPivot);
        break;
      case 'nametag':
        cosmeticPivot.position.set(0, 10.6 * px, 0);
        headPivot.add(cosmeticPivot);
        break;
      case 'pet':
        cosmeticPivot.position.set(11.5 * px, 10 * px, 1 * px);
        upperBodyPivot.add(cosmeticPivot);
        break;
      default:
        cosmeticPivot.position.set(13 * px, 2 * px, 0);
        upperBodyPivot.add(cosmeticPivot);
        break;
    }
  };

  const setAttachedCosmetic = (object: THREE.Object3D | null, slot: CosmeticAttachmentSlot) => {
    if (attachedCosmeticObject) {
      cosmeticPivot.remove(attachedCosmeticObject);
      attachedCosmeticObject = null;
    }
    attachedCosmeticSlot = slot;
    reattachCosmeticPivot();
    if (object) {
      attachedCosmeticObject = object;
      cosmeticPivot.add(object);
    }
  };

  const setCapeTexture = (source: HTMLCanvasElement | null, layout?: CapeTextureUvLayout) => {
    updateCapePivotPosition();

    if (!source || source.width <= 0 || source.height <= 0) {
      disposeCape();
      return;
    }

    const resolved = layout ?? resolveCapeUvLayout(source.width, source.height);
    const nextLayoutKey = `${resolved.texW}x${resolved.texH}`;

    // Allocate or resize reusable offscreen canvas texture only when dimensions change
    if (
      !capeTex ||
      !capeTexCanvas ||
      capeTexCanvas.width !== source.width ||
      capeTexCanvas.height !== source.height
    ) {
      if (capeTex) capeTex.dispose();
      capeTexCanvas = document.createElement('canvas');
      capeTexCanvas.width = source.width;
      capeTexCanvas.height = source.height;
      capeTex = new THREE.CanvasTexture(capeTexCanvas);
      capeTex.colorSpace = THREE.SRGBColorSpace;
      capeTex.magFilter = THREE.NearestFilter;
      capeTex.minFilter = THREE.NearestFilter;
      capeTex.generateMipmaps = false;
      if (capeMat) {
        capeMat.map = capeTex;
        capeMat.needsUpdate = true;
      }
    }

    const cCtx = capeTexCanvas.getContext('2d');
    if (cCtx) {
      cCtx.imageSmoothingEnabled = false;
      cCtx.clearRect(0, 0, capeTexCanvas.width, capeTexCanvas.height);
      cCtx.drawImage(source, 0, 0, source.width, source.height);
    }
    capeTex.needsUpdate = true;

    if (!capeMat) {
      capeMat = new THREE.MeshStandardMaterial({
        map: capeTex,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.16,
        transparent: true,
        alphaTest: 0.02,
        side: THREE.FrontSide,
      });
    }

    if (!capeGeo || capeTexLayoutKey !== nextLayoutKey) {
      if (capeMesh) {
        capePivot.remove(capeMesh);
        capeMesh = null;
      }
      if (capeGeo) {
        capeGeo.dispose();
      }
      const px = SKIN_PIXEL_SCALE;
      capeGeo = new THREE.BoxGeometry(10 * px, 16 * px, 1 * px, 4, 10, 1);
      // Slight gentle fabric billow along height (clamp normDown >= 0 to prevent Math.pow NaN)
      const capePos = capeGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < capePos.count; i++) {
        const py = capePos.getY(i);
        const normDown = Math.max(0, (8 * px - py) / (16 * px));
        const curveZ = -Math.pow(normDown, 1.35) * 1.15 * px;
        capePos.setZ(i, capePos.getZ(i) + curveZ);
      }
      capeGeo.computeVertexNormals();
      // Minecraft cape UV layout: outer visible design at (1,1,10,16) faces -Z (back)
      setBoxUVs(
        capeGeo,
        {
          right: {x: 0, y: 1, w: 1, h: 16},
          back: {x: 1, y: 1, w: 10, h: 16},
          left: {x: 11, y: 1, w: 1, h: 16},
          front: {x: 12, y: 1, w: 10, h: 16},
          top: {x: 1, y: 0, w: 10, h: 1},
          bottom: {x: 11, y: 0, w: 10, h: 1},
        },
        resolved.texW,
        resolved.texH,
      );
      capeTexLayoutKey = nextLayoutKey;
      capeMesh = new THREE.Mesh(capeGeo, capeMat);
      capeMesh.position.set(0, -8 * SKIN_PIXEL_SCALE, -0.5 * SKIN_PIXEL_SCALE);
      capeMesh.castShadow = meshCastShadow;
      capeMesh.receiveShadow = meshReceiveShadow;
      capePivot.add(capeMesh);
    }
  };

  const clearGroup = (g: THREE.Group) => {
    while (g.children.length > 0) {
      g.remove(g.children[0]);
    }
  };

  const buildSkinGeometry = (
    skin: MinecraftSkinData,
    options?: {preserveCape?: boolean; preserveCosmetic?: boolean},
  ) => {
    for (const d of skinDisposables) d.dispose();
    skinDisposables = [];

    clearGroup(headPivot);
    clearGroup(rightArmPivot);
    clearGroup(leftArmPivot);
    clearGroup(rightLegPivot);
    clearGroup(leftLegPivot);

    // Remove static torso meshes directly on upperBodyPivot (keep persistent pivot groups)
    const keepUpperSet = new Set<THREE.Object3D>([
      headPivot,
      rightArmPivot,
      leftArmPivot,
      capePivot,
      cosmeticPivot,
    ]);
    for (let i = upperBodyPivot.children.length - 1; i >= 0; i--) {
      if (!keepUpperSet.has(upperBodyPivot.children[i])) {
        upperBodyPivot.remove(upperBodyPivot.children[i]);
      }
    }

    const skinTex = new THREE.CanvasTexture(skin.canvas);
    skinTex.colorSpace = THREE.SRGBColorSpace;
    skinTex.magFilter = THREE.NearestFilter;
    skinTex.minFilter = THREE.NearestFilter;
    skinTex.generateMipmaps = false;
    skinDisposables.push(skinTex);

    // Single 64x64 canvas readback shared by all 6 overlay meshes, transparency check, and sole/jacket checks
    const skinReadCtx = skin.canvas.getContext('2d', {willReadFrequently: true});
    const skinImgData = skinReadCtx
      ? skinReadCtx.getImageData(0, 0, skin.canvas.width || 64, skin.canvas.height || 64).data
      : null;

    const px = SKIN_PIXEL_SCALE;
    const isSlim = skin.variant === 'slim';
    const armW = isSlim ? 3 : 4;

    const headOverlaySpec = makeSkinBoxSpec(32, 0, 8, 8, 8);
    const jacketSpec = makeSkinBoxSpec(16, 32, 8, 12, 4);
    const rSleeveSpec = makeSkinBoxSpec(40, 32, armW, 12, 4);
    const lSleeveSpec = makeSkinBoxSpec(48, 48, armW, 12, 4);
    const rPantsSpec = makeSkinBoxSpec(0, 32, 4, 12, 4);
    const lPantsSpec = makeSkinBoxSpec(0, 48, 4, 12, 4);

    // Check whether any overlay region actually uses semi-transparent pixels (e.g. tinted glasses)
    let hasSemiTransparentOverlay = false;
    if (skinImgData) {
      const texW = skin.canvas.width || 64;
      const texH = skin.canvas.height || 64;
      const checkSpecSemiAlpha = (spec: BoxUVSpec): boolean => {
        const rects = [spec.front, spec.back, spec.left, spec.right, spec.top, spec.bottom];
        for (const rect of rects) {
          for (let ry = rect.y; ry < rect.y + rect.h; ry++) {
            if (ry < 0 || ry >= texH) continue;
            for (let rx = rect.x; rx < rect.x + rect.w; rx++) {
              if (rx < 0 || rx >= texW) continue;
              const alpha = skinImgData[(ry * texW + rx) * 4 + 3];
              if (alpha > 28 && alpha < 250) return true;
            }
          }
        }
        return false;
      };
      hasSemiTransparentOverlay =
        checkSpecSemiAlpha(headOverlaySpec) ||
        checkSpecSemiAlpha(jacketSpec) ||
        checkSpecSemiAlpha(rSleeveSpec) ||
        checkSpecSemiAlpha(lSleeveSpec) ||
        checkSpecSemiAlpha(rPantsSpec) ||
        checkSpecSemiAlpha(lPantsSpec);
    }

    // Matte standard material preserving vivid Mojang skin pigments without highlight washout
    const baseMat = new THREE.MeshStandardMaterial({
      map: skinTex,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.16,
      alphaTest: 0.1,
    });
    // Skip transparent blending/sorting overhead on GPUs when all overlay pixels are strictly opaque or cutout
    const overlayMat = hasSemiTransparentOverlay
      ? new THREE.MeshStandardMaterial({
          map: skinTex,
          roughness: 0.9,
          metalness: 0.02,
          envMapIntensity: 0.16,
          transparent: true,
          alphaTest: 0.1,
        })
      : baseMat;
    if (overlayMat !== baseMat) {
      skinDisposables.push(overlayMat);
    }
    skinDisposables.push(baseMat);

    // 1. Head (8x8x8) pivoted at neck y = 12px relative to upperBodyPivot (world 24px)
    headPivot.position.set(0, 12 * px, 0);
    const headGeo = new THREE.BoxGeometry(8 * px, 8 * px, 8 * px);
    setBoxUVs(headGeo, makeSkinBoxSpec(0, 0, 8, 8, 8));
    const headMesh = new THREE.Mesh(headGeo, baseMat);
    headMesh.position.y = 4 * px;
    headMesh.castShadow = meshCastShadow;
    headMesh.receiveShadow = meshReceiveShadow;
    headPivot.add(headMesh);
    skinDisposables.push(headGeo);

    const hatMesh = createExtrudedOverlayMesh(
      skin.canvas,
      skinImgData,
      headOverlaySpec,
      8,
      8,
      8,
      0.55,
      overlayMat,
      skinDisposables,
      false,
      false,
    );
    if (hatMesh) {
      hatMesh.position.y = 4 * px;
      headPivot.add(hatMesh);
    }

    // 2. Torso (8x12x4) centered at y = 6px relative to upperBodyPivot (world 18px)
    const torsoGeo = new THREE.BoxGeometry(8 * px, 12 * px, 4 * px);
    setBoxUVs(torsoGeo, makeSkinBoxSpec(16, 16, 8, 12, 4));
    const torsoMesh = new THREE.Mesh(torsoGeo, baseMat);
    torsoMesh.position.y = 6 * px;
    torsoMesh.castShadow = meshCastShadow;
    torsoMesh.receiveShadow = meshReceiveShadow;
    upperBodyPivot.add(torsoMesh);
    skinDisposables.push(torsoGeo);

    const jacketMesh = createExtrudedOverlayMesh(
      skin.canvas,
      skinImgData,
      jacketSpec,
      8,
      12,
      4,
      0.38,
      overlayMat,
      skinDisposables,
      meshCastShadow,
      meshReceiveShadow,
    );
    if (jacketMesh) {
      jacketMesh.position.y = 6 * px;
      upperBodyPivot.add(jacketMesh);
    }

    // 3. Right Arm (-X side in character space = screen-left when facing +Z)
    const armOffsetX = (4 + armW / 2) * px;
    rightArmPivot.position.set(-armOffsetX, 10 * px, 0);
    const rArmGeo = new THREE.BoxGeometry(armW * px, 12 * px, 4 * px);
    setBoxUVs(rArmGeo, makeSkinBoxSpec(40, 16, armW, 12, 4));
    const rArmMesh = new THREE.Mesh(rArmGeo, baseMat);
    rArmMesh.position.y = -4 * px;
    rArmMesh.castShadow = meshCastShadow;
    rArmMesh.receiveShadow = meshReceiveShadow;
    rightArmPivot.add(rArmMesh);
    skinDisposables.push(rArmGeo);

    const rSleeveMesh = createExtrudedOverlayMesh(
      skin.canvas,
      skinImgData,
      rSleeveSpec,
      armW,
      12,
      4,
      0.34,
      overlayMat,
      skinDisposables,
      meshCastShadow,
      meshReceiveShadow,
    );
    if (rSleeveMesh) {
      rSleeveMesh.position.y = -4 * px;
      rightArmPivot.add(rSleeveMesh);
    }

    // 4. Left Arm (+X side)
    leftArmPivot.position.set(armOffsetX, 10 * px, 0);
    const lArmGeo = new THREE.BoxGeometry(armW * px, 12 * px, 4 * px);
    setBoxUVs(lArmGeo, makeSkinBoxSpec(32, 48, armW, 12, 4));
    const lArmMesh = new THREE.Mesh(lArmGeo, baseMat);
    lArmMesh.position.y = -4 * px;
    lArmMesh.castShadow = meshCastShadow;
    lArmMesh.receiveShadow = meshReceiveShadow;
    leftArmPivot.add(lArmMesh);
    skinDisposables.push(lArmGeo);

    const lSleeveMesh = createExtrudedOverlayMesh(
      skin.canvas,
      skinImgData,
      lSleeveSpec,
      armW,
      12,
      4,
      0.34,
      overlayMat,
      skinDisposables,
      meshCastShadow,
      meshReceiveShadow,
    );
    if (lSleeveMesh) {
      lSleeveMesh.position.y = -4 * px;
      leftArmPivot.add(lSleeveMesh);
    }

    // 5. Right Leg (-2px X)
    rightLegPivot.position.set(-2 * px, 12 * px, 0);
    const rLegGeo = new THREE.BoxGeometry(4 * px, 12 * px, 4 * px);
    setBoxUVs(rLegGeo, makeSkinBoxSpec(0, 16, 4, 12, 4));
    const rLegMesh = new THREE.Mesh(rLegGeo, baseMat);
    rLegMesh.position.y = -6 * px;
    rLegMesh.castShadow = meshCastShadow;
    rLegMesh.receiveShadow = meshReceiveShadow;
    rightLegPivot.add(rLegMesh);
    skinDisposables.push(rLegGeo);

    const rPantsMesh = createExtrudedOverlayMesh(
      skin.canvas,
      skinImgData,
      rPantsSpec,
      4,
      12,
      4,
      0.34,
      overlayMat,
      skinDisposables,
      meshCastShadow,
      meshReceiveShadow,
    );
    if (rPantsMesh) {
      rPantsMesh.position.y = -6 * px;
      rightLegPivot.add(rPantsMesh);
    }

    // 6. Left Leg (+2px X)
    leftLegPivot.position.set(2 * px, 12 * px, 0);
    const lLegGeo = new THREE.BoxGeometry(4 * px, 12 * px, 4 * px);
    setBoxUVs(lLegGeo, makeSkinBoxSpec(16, 48, 4, 12, 4));
    const lLegMesh = new THREE.Mesh(lLegGeo, baseMat);
    lLegMesh.position.y = -6 * px;
    lLegMesh.castShadow = meshCastShadow;
    lLegMesh.receiveShadow = meshReceiveShadow;
    leftLegPivot.add(lLegMesh);
    skinDisposables.push(lLegGeo);

    const lPantsMesh = createExtrudedOverlayMesh(
      skin.canvas,
      skinImgData,
      lPantsSpec,
      4,
      12,
      4,
      0.34,
      overlayMat,
      skinDisposables,
      meshCastShadow,
      meshReceiveShadow,
    );
    if (lPantsMesh) {
      lPantsMesh.position.y = -6 * px;
      leftLegPivot.add(lPantsMesh);
    }

    // Adjust root.position.y so feet rest flush on plinth deckMesh & detect back jacket overlay
    let hasSoleOverlay = false;
    hasBackJacketOverlay = false;
    if (skinImgData) {
      const texW = skin.canvas.width || 64;
      const hasOpaqueRect = (rx: number, ry: number, rw: number, rh: number): boolean => {
        for (let py = ry; py < ry + rh; py++) {
          for (let pxIdx = rx; pxIdx < rx + rw; pxIdx++) {
            if (skinImgData[(py * texW + pxIdx) * 4 + 3] > 28) return true;
          }
        }
        return false;
      };
      // Check bottom faces & lowest pixel rows of right/left leg overlays
      hasSoleOverlay =
        hasOpaqueRect(8, 32, 4, 4) ||
        hasOpaqueRect(8, 48, 4, 4) ||
        hasOpaqueRect(0, 47, 16, 1) ||
        hasOpaqueRect(0, 63, 16, 1);
      // Check back face of torso jacket overlay (32, 36, 8, 12)
      hasBackJacketOverlay = hasOpaqueRect(32, 36, 8, 12);
    }
    const soleClearance = hasSoleOverlay ? 0.34 * px + 0.006 : 0.006;
    root.position.y = PLINTH_TOP_Y + 0.001 + soleClearance;

    // 7. Draped Cape — preserve attached cape when only changing skin unless explicitly replaced
    if (options?.preserveCape) {
      updateCapePivotPosition();
    } else {
      setCapeTexture(skin.capeCanvas);
    }

    // 8. Re-seat any attached cosmetic model cleanly on the updated head/back/body pivot
    if (options?.preserveCosmetic !== false && attachedCosmeticObject) {
      reattachCosmeticPivot();
    } else if (options?.preserveCosmetic === false && attachedCosmeticObject) {
      setAttachedCosmetic(null, 'none');
    }

    applyCharacterVisibility();
  };

  buildSkinGeometry(initialSkin);

  return {
    root,
    bodyPivot,
    upperBodyPivot,
    headPivot,
    rightArmPivot,
    leftArmPivot,
    rightLegPivot,
    leftLegPivot,
    capePivot,
    cosmeticPivot,
    setSkin: buildSkinGeometry,
    setCapeTexture,
    setAttachedCosmetic,
    setCharacterVisible,
    hasBackJacket: () => hasBackJacketOverlay,
    refreshCapeTexture: () => {
      if (capeTex) capeTex.needsUpdate = true;
      if (capeMat) capeMat.needsUpdate = true;
    },
    dispose: () => {
      for (const d of skinDisposables) d.dispose();
      disposeCape();
      if (attachedCosmeticObject) {
        cosmeticPivot.remove(attachedCosmeticObject);
        attachedCosmeticObject = null;
      }
    },
  };
}

function drawMapleMarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 100;
  ctx.scale(s, s);
  ctx.fillStyle = '#E25303';
  ctx.fill(
    new Path2D(
      'M50 6L60 28L76 22L70 42L92 48L74 60L79 75L56 71L52 94H48L44 71L21 75L26 60L8 48L30 42L24 22L40 28L50 6Z',
    ),
  );
  ctx.restore();
}

export function createMinecraftNametagSprite(
  initialUsername: string,
  maxAnisotropy: number,
): NametagController {
  // Fixed 1024x128 CanvasTexture so WebGL texture allocation never shifts across username lengths
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.08, 0.26, 1);
  sprite.position.set(0, 2.23, 0);

  let currentName = initialUsername || 'ovily';
  let logoImage: HTMLImageElement | null = null;
  let disposed = false;

  const redraw = (username: string) => {
    if (disposed) return;
    currentName = username || 'ovily';

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const fontSize = 52;
    ctx.font = `600 ${fontSize}px "JetBrains Mono", "Inter", monospace`;
    ctx.textBaseline = 'middle';

    const iconSize = 58;
    const iconGap = 18;
    const padX = 28;
    const textWidth = ctx.measureText(currentName).width;
    const boxW = Math.min(canvas.width - 24, padX * 2 + iconSize + iconGap + textWidth);
    const boxH = 88;
    const boxX = (canvas.width - boxW) / 2;
    const boxY = (canvas.height - boxH) / 2;

    // Centered translucent Minecraft nametag box
    ctx.fillStyle = 'rgba(0, 0, 0, 0.46)';
    ctx.fillRect(boxX, boxY, boxW, boxH);

    const iconX = boxX + padX;
    const iconY = boxY + (boxH - iconSize) / 2;

    if (logoImage && logoImage.complete && logoImage.naturalWidth > 0) {
      const nw = logoImage.naturalWidth;
      const nh = logoImage.naturalHeight;
      ctx.drawImage(
        logoImage,
        nw * 0.18,
        nh * 0.17,
        nw * 0.65,
        nh * 0.65,
        iconX,
        iconY,
        iconSize,
        iconSize,
      );
    } else {
      drawMapleMarkOnCanvas(ctx, iconX, iconY, iconSize);
    }

    // Crisp Minecraft nametag text shadow + foreground white text
    const textX = iconX + iconSize + iconGap;
    const textY = boxY + boxH / 2 + 2;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillText(currentName, textX + 3, textY + 3);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(currentName, textX, textY);

    texture.needsUpdate = true;
  };

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    logoImage = img;
    redraw(currentName);
  };
  img.src = siteConfig.assets.logoMark;

  redraw(currentName);

  return {
    sprite,
    setName: (username: string) => redraw(username),
    dispose: () => {
      disposed = true;
      texture.dispose();
      material.dispose();
    },
  };
}

function loadImageToCanvas(
  src: string,
  expectedW: number,
  expectedH: number,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement | null> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const onAbort = () => {
      img.src = '';
      resolve(null);
    };
    signal?.addEventListener('abort', onAbort, {once: true});

    img.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      const canvas = document.createElement('canvas');
      canvas.width = expectedW;
      canvas.height = expectedH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, expectedW, expectedH);
      resolve(canvas);
    };
    img.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(null);
    };
    img.src = src;
  });
}

function convertLegacy64x32To64x64(srcCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = 64;
  out.height = 64;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(srcCanvas, 0, 0);
  // Mirror right leg -> left leg & right arm -> left arm for 64x32 skins
  ctx.drawImage(srcCanvas, 0, 16, 16, 16, 16, 48, 16, 16);
  ctx.drawImage(srcCanvas, 40, 16, 16, 16, 32, 48, 16, 16);
  return out;
}

const SKIN_CACHE_TTL_MS = 10 * 60 * 1000;
const skinTextureCache = new Map<string, {expiresAt: number; data: MinecraftSkinData}>();
const skinInflightCache = new Map<string, Promise<MinecraftSkinData>>();

export function clearMinecraftSkinCache(): void {
  skinTextureCache.clear();
  skinInflightCache.clear();
}

function normalizeLookupUuid(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/-/g, '');
  return /^[0-9a-f]{32}$/.test(cleaned) ? cleaned : null;
}

async function decodeDataUrlToSkinCanvas(
  dataUrl: string,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement | null> {
  const rawImg = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    const onAbort = () => {
      img.src = '';
      resolve(null);
    };
    signal?.addEventListener('abort', onAbort, {once: true});
    img.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(img);
    };
    img.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(null);
    };
    img.crossOrigin = 'anonymous';
    img.src = dataUrl;
  });
  if (!rawImg || signal?.aborted) return null;
  const rawCanvas = document.createElement('canvas');
  rawCanvas.width = rawImg.naturalWidth || 64;
  rawCanvas.height = rawImg.naturalHeight || 64;
  const ctx = rawCanvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(rawImg, 0, 0);
  if (rawCanvas.width !== 64 || (rawCanvas.height !== 64 && rawCanvas.height !== 32)) {
    return null;
  }
  return rawCanvas.height === 32 ? convertLegacy64x32To64x64(rawCanvas) : rawCanvas;
}

export interface FetchMinecraftSkinProfileOptions {
  uuid?: string | null;
  username?: string | null;
  includeCape?: boolean;
  signal?: AbortSignal;
}

export async function fetchMinecraftSkinByProfile(
  options: FetchMinecraftSkinProfileOptions,
): Promise<MinecraftSkinData> {
  const cleanUuid = normalizeLookupUuid(options.uuid);
  const cleanName = options.username?.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16) || '';
  const includeCape = options.includeCape !== false;
  const signal = options.signal;

  if (!cleanUuid && !cleanName) {
    return {
      canvas: createSteveFallbackSkinCanvas(),
      capeCanvas: null,
      variant: 'classic',
      source: 'fallback',
    };
  }

  const cacheKey = `${cleanUuid ? `uuid:${cleanUuid}` : `user:${cleanName.toLowerCase()}`}:cape=${includeCape ? 1 : 0}`;
  const cached = skinTextureCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const existingInflight = skinInflightCache.get(cacheKey);
  if (existingInflight) {
    return existingInflight;
  }

  const loadPromise = (async (): Promise<MinecraftSkinData> => {
    const query = cleanUuid
      ? `uuid=${encodeURIComponent(cleanUuid)}&includeCape=${includeCape ? '1' : '0'}`
      : `username=${encodeURIComponent(cleanName)}&includeCape=${includeCape ? '1' : '0'}`;

    // Authoritative Mojang lookup via server-side /api/minecraft-skin resolver only.
    // Never falls back to unverified third-party skin scraping websites.
    try {
      const apiRes = await fetch(`/api/minecraft-skin?${query}`, {signal});
      if (apiRes.ok) {
        const data = (await apiRes.json()) as {
          variant?: SkinVariant;
          dataUrl?: string;
          capeDataUrl?: string | null;
        };
        if (data.dataUrl) {
          const skinCanvas = await decodeDataUrlToSkinCanvas(data.dataUrl, signal);
          if (skinCanvas && !signal?.aborted) {
            const capeCanvas =
              includeCape && data.capeDataUrl
                ? await loadImageToCanvas(data.capeDataUrl, 64, 32, signal)
                : null;
            const resolved: MinecraftSkinData = {
              canvas: skinCanvas,
              capeCanvas,
              variant: data.variant === 'slim' ? 'slim' : 'classic',
              source: 'mojang',
            };
            skinTextureCache.set(cacheKey, {
              expiresAt: Date.now() + SKIN_CACHE_TTL_MS,
              data: resolved,
            });
            return resolved;
          }
        }
      } else if (apiRes.status === 429) {
        throw new Error('Mojang rate limit reached. Please wait a moment and try again.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      if (err instanceof Error && /rate limit/i.test(err.message)) {
        throw err;
      }
    }

    // Fallback cleanly to official Mojang default Steve PNG when Mojang lookup is unavailable
    const fallbackSteve = await loadOfficialDefaultSkin('steve', {signal});
    return {
      canvas: fallbackSteve.canvas,
      capeCanvas: null,
      variant: 'classic',
      source: 'fallback',
    };
  })().finally(() => {
    skinInflightCache.delete(cacheKey);
  });

  skinInflightCache.set(cacheKey, loadPromise);
  return loadPromise;
}

export async function fetchMinecraftSkin(
  username: string,
  signal?: AbortSignal,
): Promise<MinecraftSkinData> {
  return fetchMinecraftSkinByProfile({username, includeCape: true, signal});
}
