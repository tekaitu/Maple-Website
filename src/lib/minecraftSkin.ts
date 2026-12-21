import * as THREE from 'three';
import {siteConfig} from '../config/site';

import {resolveCapeUvLayout, type CapeTextureUvLayout} from '../../shared/cape';

export type SkinVariant = 'classic' | 'slim';

export type {CapeTextureUvLayout};

export interface MinecraftSkinData {
  canvas: HTMLCanvasElement;
  capeCanvas: HTMLCanvasElement | null;
  variant: SkinVariant;
  source: 'mojang' | 'fallback';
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
  setSkin: (skin: MinecraftSkinData, options?: {preserveCape?: boolean}) => void;
  setCapeTexture: (source: HTMLCanvasElement | null, layout?: CapeTextureUvLayout) => void;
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
  spec: BoxUVSpec,
  boxW: number,
  boxH: number,
  boxD: number,
  expandPx: number,
  material: THREE.MeshStandardMaterial,
  disposables: Array<{dispose: () => void}>,
): THREE.Mesh {
  // Build crisp 3D extruded pixel voxels for every opaque pixel on the 6 overlay faces
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) {
    const fallbackGeo = new THREE.BoxGeometry(
      (boxW + expandPx * 2) * SKIN_PIXEL_SCALE,
      (boxH + expandPx * 2) * SKIN_PIXEL_SCALE,
      (boxD + expandPx * 2) * SKIN_PIXEL_SCALE,
    );
    setBoxUVs(fallbackGeo, spec, 64, 64);
    disposables.push(fallbackGeo);
    return new THREE.Mesh(fallbackGeo, material);
  }

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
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
    if (tx < 0 || tx >= 64 || ty < 0 || ty >= 64) return false;
    return imgData[(ty * 64 + tx) * 4 + 3] > 28;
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

  const addVoxel = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    texX: number,
    texY: number,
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

    // +Z
    pushQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], u0, vBot, u1, vTop);
    // -Z
    pushQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], u0, vBot, u1, vTop);
    // +X
    pushQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], u0, vBot, u1, vTop);
    // -X
    pushQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], u0, vBot, u1, vTop);
    // +Y
    pushQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], u0, vBot, u1, vTop);
    // -Y
    pushQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], u0, vBot, u1, vTop);
  };

  // Front (+Z)
  for (let row = 0; row < spec.front.h; row++) {
    for (let col = 0; col < spec.front.w; col++) {
      const tx = spec.front.x + col;
      const ty = spec.front.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = -halfW + (col + 0.5) * px;
      const cy = halfH - (row + 0.5) * px;
      const cz = halfD + voxelDepth / 2;
      addVoxel(cx, cy, cz, px, px, voxelDepth, tx, ty);
    }
  }

  // Back (-Z)
  for (let row = 0; row < spec.back.h; row++) {
    for (let col = 0; col < spec.back.w; col++) {
      const tx = spec.back.x + col;
      const ty = spec.back.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = halfW - (col + 0.5) * px;
      const cy = halfH - (row + 0.5) * px;
      const cz = -halfD - voxelDepth / 2;
      addVoxel(cx, cy, cz, px, px, voxelDepth, tx, ty);
    }
  }

  // Character's Left (+X of model, spec.left: col 0 at +Z front -> col d-1 at -Z back)
  for (let row = 0; row < spec.left.h; row++) {
    for (let col = 0; col < spec.left.w; col++) {
      const tx = spec.left.x + col;
      const ty = spec.left.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = halfW + voxelDepth / 2;
      const cy = halfH - (row + 0.5) * px;
      const cz = halfD - (col + 0.5) * px;
      addVoxel(cx, cy, cz, voxelDepth, px, px, tx, ty);
    }
  }

  // Character's Right (-X of model, spec.right: col 0 at -Z back -> col d-1 at +Z front)
  for (let row = 0; row < spec.right.h; row++) {
    for (let col = 0; col < spec.right.w; col++) {
      const tx = spec.right.x + col;
      const ty = spec.right.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = -halfW - voxelDepth / 2;
      const cy = halfH - (row + 0.5) * px;
      const cz = -halfD + (col + 0.5) * px;
      addVoxel(cx, cy, cz, voxelDepth, px, px, tx, ty);
    }
  }

  // Top (+Y)
  for (let row = 0; row < spec.top.h; row++) {
    for (let col = 0; col < spec.top.w; col++) {
      const tx = spec.top.x + col;
      const ty = spec.top.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = -halfW + (col + 0.5) * px;
      const cy = halfH + voxelDepth / 2;
      const cz = -halfD + (row + 0.5) * px;
      addVoxel(cx, cy, cz, px, voxelDepth, px, tx, ty);
    }
  }

  // Bottom (-Y)
  for (let row = 0; row < spec.bottom.h; row++) {
    for (let col = 0; col < spec.bottom.w; col++) {
      const tx = spec.bottom.x + col;
      const ty = spec.bottom.y + row;
      if (!isPixelOpaque(tx, ty)) continue;
      const cx = -halfW + (col + 0.5) * px;
      const cy = -halfH - voxelDepth / 2;
      const cz = halfD - (row + 0.5) * px;
      addVoxel(cx, cy, cz, px, voxelDepth, px, tx, ty);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  disposables.push(geo);

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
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

export type BuiltInSkinId = 'steve' | 'alex' | 'maple' | 'blaze' | 'frost' | 'moss';

export interface BuiltInSkinDefinition {
  id: BuiltInSkinId;
  name: string;
  variant: SkinVariant;
  accentHex: string;
  createCanvas: () => HTMLCanvasElement;
}

function createStyledPreviewSkinCanvas(palette: {
  skin: string;
  skinShade: string;
  hair: string;
  hairLight: string;
  eye: string;
  top: string;
  topShade: string;
  topTrim: string;
  accent?: string;
  pants: string;
  pantsShade: string;
  shoes: string;
  slim: boolean;
}): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const fill = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  fill(0, 0, 64, 64, 'rgba(0,0,0,0)');

  // Head base + hair cap
  fill(0, 8, 32, 8, palette.skin);
  fill(8, 0, 16, 8, palette.skin);
  fill(8, 0, 8, 8, palette.hair);
  fill(0, 8, 8, 3, palette.hair);
  fill(16, 8, 16, 6, palette.hair);
  fill(8, 8, 8, 2, palette.hairLight);
  fill(8, 10, 1, 1, palette.hair);
  fill(15, 10, 1, 1, palette.hair);
  // Hat layer subtle bangs
  fill(40, 8, 8, 1, palette.hairLight);
  fill(40, 9, 2, 1, palette.hair);
  fill(46, 9, 2, 1, palette.hair);
  // Eyes & soft mouth
  fill(9, 12, 1, 1, '#f0f0f0');
  fill(10, 12, 1, 1, palette.eye);
  fill(13, 12, 1, 1, palette.eye);
  fill(14, 12, 1, 1, '#f0f0f0');
  fill(11, 14, 2, 1, palette.skinShade);

  // Torso (hoodie / jacket)
  fill(16, 20, 24, 12, palette.top);
  fill(20, 16, 8, 4, palette.top);
  fill(28, 16, 8, 4, palette.topShade);
  fill(16, 20, 4, 12, palette.topShade);
  fill(28, 20, 4, 12, palette.topShade);
  fill(22, 20, 4, 1, palette.skin);
  fill(20, 31, 8, 1, palette.topTrim);
  fill(32, 31, 8, 1, palette.topTrim);
  if (palette.accent) {
    // Crisp small emblem on chest & hood strings
    fill(23, 24, 2, 2, palette.accent);
    fill(22, 22, 1, 2, palette.topTrim);
    fill(25, 22, 1, 2, palette.topTrim);
    // Subtle back collar stripe
    fill(34, 20, 4, 1, palette.accent);
  }
  // Jacket overlay hood back edge
  fill(32, 36, 8, 2, palette.topShade);

  // Arms
  const armW = palette.slim ? 3 : 4;
  const armSpan = armW * 2 + 8;
  // Right arm (40,16)
  fill(40, 20, armSpan, 9, palette.top);
  fill(40 + 4, 16, armW, 4, palette.top);
  fill(40, 29, armSpan, 1, palette.topTrim);
  fill(40, 30, armSpan, 2, palette.skin);
  fill(40 + 4 + armW, 16, armW, 4, palette.skinShade);
  // Left arm (32,48)
  fill(32, 52, armSpan, 9, palette.top);
  fill(32 + 4, 48, armW, 4, palette.top);
  fill(32, 61, armSpan, 1, palette.topTrim);
  fill(32, 62, armSpan, 2, palette.skin);
  fill(32 + 4 + armW, 48, armW, 4, palette.skinShade);

  // Legs
  fill(0, 20, 16, 10, palette.pants);
  fill(4, 16, 8, 4, palette.pants);
  fill(0, 20, 4, 10, palette.pantsShade);
  fill(0, 30, 16, 2, palette.shoes);

  fill(16, 52, 16, 10, palette.pants);
  fill(20, 48, 8, 4, palette.pants);
  fill(24, 52, 4, 10, palette.pantsShade);
  fill(16, 62, 16, 2, palette.shoes);

  return canvas;
}

export function createMaplePreviewSkinCanvas(): HTMLCanvasElement {
  return createStyledPreviewSkinCanvas({
    skin: '#d9b193',
    skinShade: '#b88c6f',
    hair: '#3b2419',
    hairLight: '#523426',
    eye: '#e25303',
    top: '#24242a',
    topShade: '#18181d',
    topTrim: '#403b38',
    accent: '#e25303',
    pants: '#1d1f29',
    pantsShade: '#15171f',
    shoes: '#e25303',
    slim: false,
  });
}

export function createBlazePreviewSkinCanvas(): HTMLCanvasElement {
  return createStyledPreviewSkinCanvas({
    skin: '#c48f6c',
    skinShade: '#9e6c4c',
    hair: '#1f1b1d',
    hairLight: '#362d30',
    eye: '#f09a5a',
    top: '#322624',
    topShade: '#211918',
    topTrim: '#5c4138',
    accent: '#f09a5a',
    pants: '#18171b',
    pantsShade: '#111014',
    shoes: '#d4c9c0',
    slim: true,
  });
}

export function createFrostPreviewSkinCanvas(): HTMLCanvasElement {
  return createStyledPreviewSkinCanvas({
    skin: '#e8c9b5',
    skinShade: '#c9a38c',
    hair: '#4a5568',
    hairLight: '#64748b',
    eye: '#38bdf8',
    top: '#dce4ed',
    topShade: '#bac8d8',
    topTrim: '#8fa3ba',
    accent: '#3b82f6',
    pants: '#2c3545',
    pantsShade: '#202733',
    shoes: '#cbd5e1',
    slim: false,
  });
}

export function createMossPreviewSkinCanvas(): HTMLCanvasElement {
  return createStyledPreviewSkinCanvas({
    skin: '#d6ac8b',
    skinShade: '#b38564',
    hair: '#4e3928',
    hairLight: '#694e38',
    eye: '#4d7c0f',
    top: '#445940',
    topShade: '#31422e',
    topTrim: '#d8d0be',
    accent: '#c7b38e',
    pants: '#2c2925',
    pantsShade: '#1f1d1a',
    shoes: '#665b50',
    slim: true,
  });
}

export const BUILTIN_PREVIEW_SKINS: BuiltInSkinDefinition[] = [
  {
    id: 'steve',
    name: 'Steve',
    variant: 'classic',
    accentHex: '#00a8a8',
    createCanvas: createSteveFallbackSkinCanvas,
  },
  {
    id: 'alex',
    name: 'Alex',
    variant: 'slim',
    accentHex: '#6a8e43',
    createCanvas: createAlexFallbackSkinCanvas,
  },
  {
    id: 'maple',
    name: 'Maple',
    variant: 'classic',
    accentHex: '#E25303',
    createCanvas: createMaplePreviewSkinCanvas,
  },
  {
    id: 'blaze',
    name: 'Blaze',
    variant: 'slim',
    accentHex: '#F09A5A',
    createCanvas: createBlazePreviewSkinCanvas,
  },
  {
    id: 'frost',
    name: 'Frost',
    variant: 'classic',
    accentHex: '#94A3B8',
    createCanvas: createFrostPreviewSkinCanvas,
  },
  {
    id: 'moss',
    name: 'Moss',
    variant: 'slim',
    accentHex: '#6A8E43',
    createCanvas: createMossPreviewSkinCanvas,
  },
];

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

export function createMinecraftCharacterRig(initialSkin: MinecraftSkinData): MinecraftCharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.position.y = PLINTH_TOP_Y + 0.008;
  root.add(bodyPivot);

  const headPivot = new THREE.Group();
  const rightArmPivot = new THREE.Group();
  const leftArmPivot = new THREE.Group();
  const rightLegPivot = new THREE.Group();
  const leftLegPivot = new THREE.Group();
  const capePivot = new THREE.Group();

  bodyPivot.add(headPivot, rightArmPivot, leftArmPivot, rightLegPivot, leftLegPivot, capePivot);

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

  const updateCapePivotPosition = () => {
    const px = SKIN_PIXEL_SCALE;
    // Seat the cape flush against the torso back (-2.0px) or just outside the
    // extruded jacket back layer (-2.38px) so there is neither a floating gap nor clipping.
    const zOffset = hasBackJacketOverlay ? -2.42 * px : -2.06 * px;
    capePivot.position.set(0, 23.8 * px, zOffset);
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
      capeMesh.castShadow = true;
      capeMesh.receiveShadow = true;
      capePivot.add(capeMesh);
    }
  };

  const clearGroup = (g: THREE.Group) => {
    while (g.children.length > 0) {
      g.remove(g.children[0]);
    }
  };

  const buildSkinGeometry = (skin: MinecraftSkinData, options?: {preserveCape?: boolean}) => {
    for (const d of skinDisposables) d.dispose();
    skinDisposables = [];

    clearGroup(headPivot);
    clearGroup(rightArmPivot);
    clearGroup(leftArmPivot);
    clearGroup(rightLegPivot);
    clearGroup(leftLegPivot);

    // Also remove any static torso meshes directly on bodyPivot (keep the 6 pivot groups)
    const keepSet = new Set<THREE.Object3D>([
      headPivot,
      rightArmPivot,
      leftArmPivot,
      rightLegPivot,
      leftLegPivot,
      capePivot,
    ]);
    for (let i = bodyPivot.children.length - 1; i >= 0; i--) {
      if (!keepSet.has(bodyPivot.children[i])) {
        bodyPivot.remove(bodyPivot.children[i]);
      }
    }

    const skinTex = new THREE.CanvasTexture(skin.canvas);
    skinTex.colorSpace = THREE.SRGBColorSpace;
    skinTex.magFilter = THREE.NearestFilter;
    skinTex.minFilter = THREE.NearestFilter;
    skinTex.generateMipmaps = false;
    skinDisposables.push(skinTex);

    // Matte standard material preserving vivid Mojang skin pigments without highlight washout
    const baseMat = new THREE.MeshStandardMaterial({
      map: skinTex,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.16,
      alphaTest: 0.1,
    });
    const overlayMat = new THREE.MeshStandardMaterial({
      map: skinTex,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.16,
      transparent: true,
      alphaTest: 0.1,
    });
    skinDisposables.push(baseMat, overlayMat);

    const px = SKIN_PIXEL_SCALE;
    const isSlim = skin.variant === 'slim';
    const armW = isSlim ? 3 : 4;

    // 1. Head (8x8x8) pivoted at neck y = 24px
    headPivot.position.set(0, 24 * px, 0);
    const headGeo = new THREE.BoxGeometry(8 * px, 8 * px, 8 * px);
    setBoxUVs(headGeo, makeSkinBoxSpec(0, 0, 8, 8, 8));
    const headMesh = new THREE.Mesh(headGeo, baseMat);
    headMesh.position.y = 4 * px;
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headPivot.add(headMesh);
    skinDisposables.push(headGeo);

    const hatMesh = createExtrudedOverlayMesh(
      skin.canvas,
      makeSkinBoxSpec(32, 0, 8, 8, 8),
      8,
      8,
      8,
      0.55,
      overlayMat,
      skinDisposables,
    );
    hatMesh.castShadow = false;
    hatMesh.receiveShadow = false;
    hatMesh.position.y = 4 * px;
    headPivot.add(hatMesh);

    // 2. Torso (8x12x4) centered at y = 18px
    const torsoGeo = new THREE.BoxGeometry(8 * px, 12 * px, 4 * px);
    setBoxUVs(torsoGeo, makeSkinBoxSpec(16, 16, 8, 12, 4));
    const torsoMesh = new THREE.Mesh(torsoGeo, baseMat);
    torsoMesh.position.y = 18 * px;
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    bodyPivot.add(torsoMesh);
    skinDisposables.push(torsoGeo);

    const jacketMesh = createExtrudedOverlayMesh(
      skin.canvas,
      makeSkinBoxSpec(16, 32, 8, 12, 4),
      8,
      12,
      4,
      0.38,
      overlayMat,
      skinDisposables,
    );
    jacketMesh.position.y = 18 * px;
    bodyPivot.add(jacketMesh);

    // 3. Right Arm (-X side in character space = screen-left when facing +Z)
    const armOffsetX = (4 + armW / 2) * px;
    rightArmPivot.position.set(-armOffsetX, 22 * px, 0);
    const rArmGeo = new THREE.BoxGeometry(armW * px, 12 * px, 4 * px);
    setBoxUVs(rArmGeo, makeSkinBoxSpec(40, 16, armW, 12, 4));
    const rArmMesh = new THREE.Mesh(rArmGeo, baseMat);
    rArmMesh.position.y = -4 * px;
    rArmMesh.castShadow = true;
    rArmMesh.receiveShadow = true;
    rightArmPivot.add(rArmMesh);
    skinDisposables.push(rArmGeo);

    const rSleeveMesh = createExtrudedOverlayMesh(
      skin.canvas,
      makeSkinBoxSpec(40, 32, armW, 12, 4),
      armW,
      12,
      4,
      0.34,
      overlayMat,
      skinDisposables,
    );
    rSleeveMesh.position.y = -4 * px;
    rightArmPivot.add(rSleeveMesh);

    // 4. Left Arm (+X side)
    leftArmPivot.position.set(armOffsetX, 22 * px, 0);
    const lArmGeo = new THREE.BoxGeometry(armW * px, 12 * px, 4 * px);
    setBoxUVs(lArmGeo, makeSkinBoxSpec(32, 48, armW, 12, 4));
    const lArmMesh = new THREE.Mesh(lArmGeo, baseMat);
    lArmMesh.position.y = -4 * px;
    lArmMesh.castShadow = true;
    lArmMesh.receiveShadow = true;
    leftArmPivot.add(lArmMesh);
    skinDisposables.push(lArmGeo);

    const lSleeveMesh = createExtrudedOverlayMesh(
      skin.canvas,
      makeSkinBoxSpec(48, 48, armW, 12, 4),
      armW,
      12,
      4,
      0.34,
      overlayMat,
      skinDisposables,
    );
    lSleeveMesh.position.y = -4 * px;
    leftArmPivot.add(lSleeveMesh);

    // 5. Right Leg (-2px X)
    rightLegPivot.position.set(-2 * px, 12 * px, 0);
    const rLegGeo = new THREE.BoxGeometry(4 * px, 12 * px, 4 * px);
    setBoxUVs(rLegGeo, makeSkinBoxSpec(0, 16, 4, 12, 4));
    const rLegMesh = new THREE.Mesh(rLegGeo, baseMat);
    rLegMesh.position.y = -6 * px;
    rLegMesh.castShadow = true;
    rLegMesh.receiveShadow = true;
    rightLegPivot.add(rLegMesh);
    skinDisposables.push(rLegGeo);

    const rPantsMesh = createExtrudedOverlayMesh(
      skin.canvas,
      makeSkinBoxSpec(0, 32, 4, 12, 4),
      4,
      12,
      4,
      0.34,
      overlayMat,
      skinDisposables,
    );
    rPantsMesh.position.y = -6 * px;
    rightLegPivot.add(rPantsMesh);

    // 6. Left Leg (+2px X)
    leftLegPivot.position.set(2 * px, 12 * px, 0);
    const lLegGeo = new THREE.BoxGeometry(4 * px, 12 * px, 4 * px);
    setBoxUVs(lLegGeo, makeSkinBoxSpec(16, 48, 4, 12, 4));
    const lLegMesh = new THREE.Mesh(lLegGeo, baseMat);
    lLegMesh.position.y = -6 * px;
    lLegMesh.castShadow = true;
    lLegMesh.receiveShadow = true;
    leftLegPivot.add(lLegMesh);
    skinDisposables.push(lLegGeo);

    const lPantsMesh = createExtrudedOverlayMesh(
      skin.canvas,
      makeSkinBoxSpec(0, 48, 4, 12, 4),
      4,
      12,
      4,
      0.34,
      overlayMat,
      skinDisposables,
    );
    lPantsMesh.position.y = -6 * px;
    leftLegPivot.add(lPantsMesh);

    // Adjust root.position.y so feet rest flush on plinth deckMesh & detect back jacket overlay
    let hasSoleOverlay = false;
    hasBackJacketOverlay = false;
    const legCtx = skin.canvas.getContext('2d', {willReadFrequently: true});
    if (legCtx) {
      const skinImg = legCtx.getImageData(0, 0, 64, 64).data;
      const hasOpaqueRect = (rx: number, ry: number, rw: number, rh: number): boolean => {
        for (let py = ry; py < ry + rh; py++) {
          for (let pxIdx = rx; pxIdx < rx + rw; pxIdx++) {
            if (skinImg[(py * 64 + pxIdx) * 4 + 3] > 28) return true;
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
  };

  buildSkinGeometry(initialSkin);

  return {
    root,
    bodyPivot,
    headPivot,
    rightArmPivot,
    leftArmPivot,
    rightLegPivot,
    leftLegPivot,
    capePivot,
    setSkin: buildSkinGeometry,
    setCapeTexture,
    refreshCapeTexture: () => {
      if (capeTex) capeTex.needsUpdate = true;
      if (capeMat) capeMat.needsUpdate = true;
    },
    dispose: () => {
      for (const d of skinDisposables) d.dispose();
      disposeCape();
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

    // 1. Primary server-side Mojang resolver (/api/minecraft-skin)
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
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }

    // 2. Fallback to Ashcon Mojang proxy (supports both UUID and username)
    const ashconKey = encodeURIComponent(cleanUuid || cleanName);
    try {
      const res = await fetch(`https://api.ashcon.app/mojang/v2/user/${ashconKey}`, {signal});
      if (res.ok) {
        const data = (await res.json()) as {
          textures?: {
            slim?: boolean;
            skin?: {data?: string; url?: string};
            cape?: {data?: string; url?: string};
          };
        };

        const variant: SkinVariant = data.textures?.slim ? 'slim' : 'classic';
        const skinSrc = data.textures?.skin?.data
          ? `data:image/png;base64,${data.textures.skin.data}`
          : data.textures?.skin?.url;

        if (skinSrc) {
          const skinCanvas = await decodeDataUrlToSkinCanvas(skinSrc, signal);
          if (skinCanvas && !signal?.aborted) {
            let capeCanvas: HTMLCanvasElement | null = null;
            if (includeCape) {
              const capeSrc = data.textures?.cape?.data
                ? `data:image/png;base64,${data.textures.cape.data}`
                : data.textures?.cape?.url;
              if (capeSrc) {
                capeCanvas = await loadImageToCanvas(capeSrc, 64, 32, signal);
              }
            }
            const resolved: MinecraftSkinData = {
              canvas: skinCanvas,
              capeCanvas,
              variant,
              source: 'mojang',
            };
            skinTextureCache.set(cacheKey, {
              expiresAt: Date.now() + SKIN_CACHE_TTL_MS,
              data: resolved,
            });
            return resolved;
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }

    // 3. Fallback to Minotar skin endpoint
    const minotarCanvas = await loadImageToCanvas(
      `https://minotar.net/skin/${encodeURIComponent(cleanUuid || cleanName)}`,
      64,
      64,
      signal,
    );
    if (minotarCanvas) {
      const resolved: MinecraftSkinData = {
        canvas: minotarCanvas,
        capeCanvas: null,
        variant: 'classic',
        source: 'mojang',
      };
      skinTextureCache.set(cacheKey, {
        expiresAt: Date.now() + SKIN_CACHE_TTL_MS,
        data: resolved,
      });
      return resolved;
    }

    return {
      canvas: createSteveFallbackSkinCanvas(),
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
