import * as THREE from 'three';
import {
  computeBoxUvFaces,
  type BbmodelElement,
  type BbmodelFaceKey,
  type BbmodelFaceUv,
  type BbmodelOutlinerNode,
  type NormalizedBbmodel,
} from '../../shared/bbmodel';

export const BOX_FACE_ORDER: readonly BbmodelFaceKey[] = [
  'east', // +X
  'west', // -X
  'up', // +Y
  'down', // -Y
  'south', // +Z
  'north', // -Z
];

export interface CubeTransformSpec {
  size: [number, number, number];
  pivotPosition: [number, number, number];
  meshOffset: [number, number, number];
  rotationRad: [number, number, number];
}

export function computeCubeTransformSpec(
  el: BbmodelElement,
  parentOrigin: readonly [number, number, number] = [0, 0, 0],
): CubeTransformSpec {
  const from = el.from ?? [0, 0, 0];
  const to = el.to ?? [0, 0, 0];
  const inflate = typeof el.inflate === 'number' && Number.isFinite(el.inflate) ? el.inflate : 0;
  const origin = el.origin ?? [0, 0, 0];
  const rotDeg = el.rotation ?? [0, 0, 0];

  const sx = Math.max(0.001, Math.abs(to[0] - from[0]) + inflate * 2);
  const sy = Math.max(0.001, Math.abs(to[1] - from[1]) + inflate * 2);
  const sz = Math.max(0.001, Math.abs(to[2] - from[2]) + inflate * 2);

  const cx = (from[0] + to[0]) * 0.5;
  const cy = (from[1] + to[1]) * 0.5;
  const cz = (from[2] + to[2]) * 0.5;

  return {
    size: [sx, sy, sz],
    pivotPosition: [
      origin[0] - parentOrigin[0],
      origin[1] - parentOrigin[1],
      origin[2] - parentOrigin[2],
    ],
    meshOffset: [cx - origin[0], cy - origin[1], cz - origin[2]],
    rotationRad: [
      THREE.MathUtils.degToRad(rotDeg[0]),
      THREE.MathUtils.degToRad(rotDeg[1]),
      THREE.MathUtils.degToRad(rotDeg[2]),
    ],
  };
}

/**
 * Returns 4 [u, v] pairs in Three.js BoxGeometry corner order:
 * [top-left, top-right, bottom-left, bottom-right].
 */
export function computeFaceUvCorners(
  uvRect: readonly [number, number, number, number] | undefined,
  resWidth: number,
  resHeight: number,
  rotationDeg = 0,
): [[number, number], [number, number], [number, number], [number, number]] {
  const safeW = resWidth > 0 ? resWidth : 16;
  const safeH = resHeight > 0 ? resHeight : 16;
  if (!uvRect) {
    return [
      [0, 1],
      [1, 1],
      [0, 0],
      [1, 0],
    ];
  }

  const [u1, v1, u2, v2] = uvRect;
  const nu1 = u1 / safeW;
  const nu2 = u2 / safeW;
  const nv1 = 1 - v1 / safeH;
  const nv2 = 1 - v2 / safeH;

  // Clockwise cycle: TL -> TR -> BR -> BL
  const cw: [number, number][] = [
    [nu1, nv1],
    [nu2, nv1],
    [nu2, nv2],
    [nu1, nv2],
  ];

  const steps = ((((Math.round(rotationDeg / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3);
  const rotated = cw.map((_, idx) => cw[(idx - steps + 4) % 4]);

  // BoxGeometry expects [TL, TR, BL, BR]
  return [rotated[0], rotated[1], rotated[3], rotated[2]];
}

export function resolveBbmodelTextureIndex(
  texRef: number | string | null | undefined,
  model: NormalizedBbmodel,
): number {
  if (texRef === null || texRef === undefined) return -1;
  if (typeof texRef === 'number') {
    return texRef >= 0 && texRef < model.textures.length ? texRef : -1;
  }
  const trimmed = texRef.trim();
  if (!trimmed) return -1;
  const asNum = Number(trimmed);
  if (Number.isInteger(asNum) && asNum >= 0 && asNum < model.textures.length) {
    return asNum;
  }
  return model.textures.findIndex(
    (t) => String(t.id ?? '') === trimmed || String(t.uuid ?? '') === trimmed || t.name === trimmed,
  );
}

export function resolveFallbackElementColor(color: number | string | undefined): number {
  if (typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color.trim())) {
    const hex = color.trim().slice(1, 7);
    const parsed = Number.parseInt(hex.length === 3 ? hex.replace(/(.)/g, '$1$1') : hex, 16);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof color === 'number' && Number.isFinite(color)) {
    const palette = [0xe25303, 0xf09a5a, 0x38bdf8, 0x22c55e, 0xa855f7, 0xf59e0b, 0xec4899, 0x94a3b8];
    return palette[Math.abs(Math.round(color)) % palette.length];
  }
  return 0xd4cdc7;
}

export function triangulateMeshFaceIndices(vertexCount: number): number[] {
  if (vertexCount < 3) return [];
  const indices: number[] = [];
  for (let i = 1; i < vertexCount - 1; i += 1) {
    indices.push(0, i, i + 1);
  }
  return indices;
}

function buildCubeObject(
  el: BbmodelElement,
  model: NormalizedBbmodel,
  texturedMaterials: (THREE.MeshStandardMaterial | null)[],
  fallbackMaterialCache: Map<number, THREE.MeshStandardMaterial>,
  parentOrigin: readonly [number, number, number],
): THREE.Object3D | null {
  if (el.visibility === false) return null;

  const spec = computeCubeTransformSpec(el, parentOrigin);
  const geometry = new THREE.BoxGeometry(spec.size[0], spec.size[1], spec.size[2]);

  const effectiveFaces: Partial<Record<BbmodelFaceKey, BbmodelFaceUv>> =
    el.box_uv || model.meta.box_uv
      ? {...computeBoxUvFaces(el), ...(el.faces ?? {})}
      : (el.faces ?? {});

  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;
  const fallbackColorHex = resolveFallbackElementColor(el.color);
  let fallbackMat = fallbackMaterialCache.get(fallbackColorHex);
  if (!fallbackMat) {
    fallbackMat = new THREE.MeshStandardMaterial({
      color: fallbackColorHex,
      roughness: 0.62,
      metalness: 0.08,
    });
    fallbackMaterialCache.set(fallbackColorHex, fallbackMat);
  }

  const faceMaterials: THREE.Material[] = [];

  BOX_FACE_ORDER.forEach((faceKey, faceIndex) => {
    const face = effectiveFaces[faceKey];
    const texIdx = resolveBbmodelTextureIndex(face?.texture, model);
    const texSpec = texIdx >= 0 ? model.textures[texIdx] : undefined;
    const texW = texSpec?.uv_width ?? model.resolution.width ?? 16;
    const texH = texSpec?.uv_height ?? model.resolution.height ?? 16;

    const corners = computeFaceUvCorners(face?.uv, texW, texH, face?.rotation ?? 0);
    const baseVertex = faceIndex * 4;
    uvAttr.setXY(baseVertex, corners[0][0], corners[0][1]);
    uvAttr.setXY(baseVertex + 1, corners[1][0], corners[1][1]);
    uvAttr.setXY(baseVertex + 2, corners[2][0], corners[2][1]);
    uvAttr.setXY(baseVertex + 3, corners[3][0], corners[3][1]);

    const texMat = texIdx >= 0 ? texturedMaterials[texIdx] : null;
    faceMaterials.push(texMat ?? fallbackMat!);
  });
  uvAttr.needsUpdate = true;

  const mesh = new THREE.Mesh(geometry, faceMaterials);
  mesh.position.set(spec.meshOffset[0], spec.meshOffset[1], spec.meshOffset[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const pivot = new THREE.Group();
  pivot.position.set(spec.pivotPosition[0], spec.pivotPosition[1], spec.pivotPosition[2]);
  pivot.rotation.set(spec.rotationRad[0], spec.rotationRad[1], spec.rotationRad[2], 'ZYX');
  pivot.add(mesh);
  return pivot;
}

function buildMeshObject(
  el: BbmodelElement,
  model: NormalizedBbmodel,
  texturedMaterials: (THREE.MeshStandardMaterial | null)[],
  fallbackMaterialCache: Map<number, THREE.MeshStandardMaterial>,
  parentOrigin: readonly [number, number, number],
): THREE.Object3D | null {
  if (el.visibility === false || !el.vertices || !el.meshFaces) return null;

  const origin = el.origin ?? [0, 0, 0];
  const rotDeg = el.rotation ?? [0, 0, 0];
  const fallbackColorHex = resolveFallbackElementColor(el.color);

  let fallbackMat = fallbackMaterialCache.get(fallbackColorHex);
  if (!fallbackMat) {
    fallbackMat = new THREE.MeshStandardMaterial({
      color: fallbackColorHex,
      roughness: 0.62,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    fallbackMaterialCache.set(fallbackColorHex, fallbackMat);
  }

  const group = new THREE.Group();
  group.position.set(
    origin[0] - parentOrigin[0],
    origin[1] - parentOrigin[1],
    origin[2] - parentOrigin[2],
  );
  group.rotation.set(
    THREE.MathUtils.degToRad(rotDeg[0]),
    THREE.MathUtils.degToRad(rotDeg[1]),
    THREE.MathUtils.degToRad(rotDeg[2]),
    'ZYX',
  );

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const matList: THREE.Material[] = [];
  const matIndexByKey = new Map<string, number>();

  const facesByMatIndex = new Map<number, number[]>();

  for (const face of Object.values(el.meshFaces)) {
    const validVerts = face.vertices.filter((vKey) => Boolean(el.vertices?.[vKey]));
    const triList = triangulateMeshFaceIndices(validVerts.length);
    if (triList.length === 0) continue;

    const texIdx = resolveBbmodelTextureIndex(face.texture, model);
    const texSpec = texIdx >= 0 ? model.textures[texIdx] : undefined;
    const texMat = texIdx >= 0 ? texturedMaterials[texIdx] : null;
    const matKey = texMat ? `tex:${texIdx}` : `fb:${fallbackColorHex}`;

    let matIdx = matIndexByKey.get(matKey);
    if (matIdx === undefined) {
      matIdx = matList.length;
      matIndexByKey.set(matKey, matIdx);
      matList.push(texMat ?? fallbackMat);
    }

    const resW = texSpec?.uv_width ?? model.resolution.width ?? 16;
    const resH = texSpec?.uv_height ?? model.resolution.height ?? 16;
    const startVert = positions.length / 3;

    for (const vKey of validVerts) {
      const p = el.vertices[vKey];
      positions.push(p[0], p[1], p[2]);
      const pair = face.uv?.[vKey];
      if (pair) {
        uvs.push(pair[0] / (resW || 16), 1 - pair[1] / (resH || 16));
      } else {
        uvs.push(0.5, 0.5);
      }
    }

    const bucket = facesByMatIndex.get(matIdx) ?? [];
    for (const localIdx of triList) {
      bucket.push(startVert + localIdx);
    }
    facesByMatIndex.set(matIdx, bucket);
  }

  if (positions.length === 0 || matList.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));

  for (let mIdx = 0; mIdx < matList.length; mIdx += 1) {
    const bucket = facesByMatIndex.get(mIdx) ?? [];
    if (bucket.length === 0) continue;
    const groupStart = indices.length;
    for (const idx of bucket) indices.push(idx);
    geometry.addGroup(groupStart, bucket.length, mIdx);
  }

  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const mesh = new THREE.Mesh(geometry, matList.length === 1 ? matList[0] : matList);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}

export interface BuiltBbmodelScene {
  root: THREE.Group;
  center: THREE.Vector3;
  radius: number;
  dispose: () => void;
}

export function buildBbmodelThreeGroup(
  model: NormalizedBbmodel,
  maxAnisotropy: number,
  onTextureReady?: () => void,
  onTextureError?: () => void,
): BuiltBbmodelScene {
  let isDisposed = false;
  const textures: THREE.Texture[] = [];
  const pendingImages: HTMLImageElement[] = [];
  const texturedMaterials: (THREE.MeshStandardMaterial | null)[] = model.textures.map((tex) => {
    if (!tex.source) return null;
    const texture = new THREE.Texture();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));

    const img = new Image();
    if (!/^data:/i.test(tex.source.trim())) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    img.onload = () => {
      if (isDisposed) return;
      texture.image = img;
      texture.needsUpdate = true;
      onTextureReady?.();
    };
    img.onerror = () => {
      if (isDisposed) return;
      onTextureError?.();
    };
    img.src = tex.source;
    pendingImages.push(img);

    textures.push(texture);
    return new THREE.MeshStandardMaterial({
      map: texture,
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.04,
      transparent: true,
      alphaTest: 0.1,
      side: THREE.DoubleSide,
    });
  });

  const fallbackMaterialCache = new Map<number, THREE.MeshStandardMaterial>();
  const elementByUuid = new Map<string, BbmodelElement>();
  for (const el of model.elements) {
    if (el.uuid) elementByUuid.set(el.uuid, el);
  }

  const placedUuids = new Set<string>();
  const modelContent = new THREE.Group();

  const addElement = (
    el: BbmodelElement,
    targetParent: THREE.Group,
    parentOrigin: readonly [number, number, number],
  ) => {
    const obj =
      el.type === 'mesh'
        ? buildMeshObject(el, model, texturedMaterials, fallbackMaterialCache, parentOrigin)
        : buildCubeObject(el, model, texturedMaterials, fallbackMaterialCache, parentOrigin);
    if (obj) targetParent.add(obj);
  };

  const traverseOutliner = (
    nodes: Array<string | BbmodelOutlinerNode>,
    targetParent: THREE.Group,
    parentOrigin: readonly [number, number, number],
  ) => {
    for (const node of nodes) {
      if (typeof node === 'string') {
        const el = elementByUuid.get(node);
        if (el && !placedUuids.has(node)) {
          placedUuids.add(node);
          addElement(el, targetParent, parentOrigin);
        }
        continue;
      }

      if (node.visibility === false) continue;
      const nodeOrigin = node.origin ?? [0, 0, 0];
      const nodeRot = node.rotation ?? [0, 0, 0];
      const group = new THREE.Group();
      group.position.set(
        nodeOrigin[0] - parentOrigin[0],
        nodeOrigin[1] - parentOrigin[1],
        nodeOrigin[2] - parentOrigin[2],
      );
      group.rotation.set(
        THREE.MathUtils.degToRad(nodeRot[0]),
        THREE.MathUtils.degToRad(nodeRot[1]),
        THREE.MathUtils.degToRad(nodeRot[2]),
        'ZYX',
      );
      if (Array.isArray(node.children)) {
        traverseOutliner(node.children, group, nodeOrigin);
      }
      targetParent.add(group);
    }
  };

  if (Array.isArray(model.outliner) && model.outliner.length > 0) {
    traverseOutliner(model.outliner, modelContent, [0, 0, 0]);
  }

  // Add any remaining elements not explicitly referenced in outliner
  for (const el of model.elements) {
    if (el.uuid && placedUuids.has(el.uuid)) continue;
    addElement(el, modelContent, [0, 0, 0]);
  }

  // Convert Blockbench units (16 units = 1 block) to world meters and center nicely
  modelContent.scale.setScalar(1 / 16);
  modelContent.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(modelContent);
  const size = new THREE.Vector3();
  const boxCenter = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
    box.getCenter(boxCenter);
  } else {
    size.set(1, 1, 1);
  }

  const maxDim = Math.max(size.x, size.y, size.z, 0.25);
  const normalizedScale = 1.65 / maxDim;
  modelContent.scale.multiplyScalar(normalizedScale);
  modelContent.position.set(
    -boxCenter.x * normalizedScale,
    -box.min.y * normalizedScale,
    -boxCenter.z * normalizedScale,
  );

  const root = new THREE.Group();
  root.add(modelContent);
  root.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3(0, 0.6, 0);
  const sphere = new THREE.Sphere();
  if (!finalBox.isEmpty()) {
    finalBox.getCenter(center);
    finalBox.getBoundingSphere(sphere);
  } else {
    sphere.radius = 1.2;
  }

  const dispose = () => {
    isDisposed = true;
    for (const img of pendingImages) {
      img.onload = null;
      img.onerror = null;
    }
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).geometry.dispose();
      }
    });
    for (const mat of texturedMaterials) mat?.dispose();
    for (const mat of fallbackMaterialCache.values()) mat.dispose();
    for (const tex of textures) tex.dispose();
  };

  return {
    root,
    center,
    radius: Math.max(sphere.radius, 0.65),
    dispose,
  };
}

const CHARACTER_PIXEL_SCALE = 0.0555;

export type BbmodelAttachmentCategory =
  | 'cloaks'
  | 'wings'
  | 'hats'
  | 'back_items'
  | 'nametags'
  | 'pets'
  | 'other';

export interface BuiltBbmodelAttachment {
  object: THREE.Group;
  slot: 'head' | 'back' | 'nametag' | 'pet' | 'none';
  dispose: () => void;
}

/**
 * Builds a Blockbench .bbmodel cosmetic scaled and pivoted for direct attachment
 * to a MinecraftCharacterRig (hats on head, wings/back_items on torso back,
 * nametags above head, pets beside shoulder).
 */
export function buildBbmodelCharacterAttachment(
  model: NormalizedBbmodel,
  category: BbmodelAttachmentCategory,
  maxAnisotropy: number,
  onTextureReady?: () => void,
  onTextureError?: () => void,
): BuiltBbmodelAttachment {
  let isDisposed = false;
  const textures: THREE.Texture[] = [];
  const pendingImages: HTMLImageElement[] = [];

  const texturedMaterials: (THREE.MeshStandardMaterial | null)[] = model.textures.map((tex) => {
    if (!tex.source) return null;
    const texture = new THREE.Texture();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));

    const img = new Image();
    if (!/^data:/i.test(tex.source.trim())) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    img.onload = () => {
      if (isDisposed) return;
      texture.image = img;
      texture.needsUpdate = true;
      onTextureReady?.();
    };
    img.onerror = () => {
      if (isDisposed) return;
      onTextureError?.();
    };
    img.src = tex.source;
    pendingImages.push(img);

    textures.push(texture);
    return new THREE.MeshStandardMaterial({
      map: texture,
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.04,
      transparent: true,
      alphaTest: 0.08,
      side: THREE.DoubleSide,
    });
  });

  const fallbackMaterialCache = new Map<number, THREE.MeshStandardMaterial>();
  const elementByUuid = new Map<string, BbmodelElement>();
  for (const el of model.elements) {
    if (el.uuid) elementByUuid.set(el.uuid, el);
  }

  const placedUuids = new Set<string>();
  const content = new THREE.Group();

  const addElement = (
    el: BbmodelElement,
    targetParent: THREE.Group,
    parentOrigin: readonly [number, number, number],
  ) => {
    const obj =
      el.type === 'mesh'
        ? buildMeshObject(el, model, texturedMaterials, fallbackMaterialCache, parentOrigin)
        : buildCubeObject(el, model, texturedMaterials, fallbackMaterialCache, parentOrigin);
    if (obj) targetParent.add(obj);
  };

  const traverseOutliner = (
    nodes: Array<string | BbmodelOutlinerNode>,
    targetParent: THREE.Group,
    parentOrigin: readonly [number, number, number],
  ) => {
    for (const node of nodes) {
      if (typeof node === 'string') {
        const el = elementByUuid.get(node);
        if (el && !placedUuids.has(node)) {
          placedUuids.add(node);
          addElement(el, targetParent, parentOrigin);
        }
        continue;
      }
      if (node.visibility === false) continue;
      const nodeOrigin = node.origin ?? [0, 0, 0];
      const nodeRot = node.rotation ?? [0, 0, 0];
      const group = new THREE.Group();
      group.position.set(
        nodeOrigin[0] - parentOrigin[0],
        nodeOrigin[1] - parentOrigin[1],
        nodeOrigin[2] - parentOrigin[2],
      );
      group.rotation.set(
        THREE.MathUtils.degToRad(nodeRot[0]),
        THREE.MathUtils.degToRad(nodeRot[1]),
        THREE.MathUtils.degToRad(nodeRot[2]),
        'ZYX',
      );
      if (Array.isArray(node.children)) {
        traverseOutliner(node.children, group, nodeOrigin);
      }
      targetParent.add(group);
    }
  };

  if (Array.isArray(model.outliner) && model.outliner.length > 0) {
    traverseOutliner(model.outliner, content, [0, 0, 0]);
  }
  for (const el of model.elements) {
    if (el.uuid && placedUuids.has(el.uuid)) continue;
    addElement(el, content, [0, 0, 0]);
  }

  content.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(content);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
    box.getCenter(center);
  } else {
    size.set(8, 8, 8);
  }

  let slot: BuiltBbmodelAttachment['slot'] = 'none';
  let fitScale = 1;
  const maxDim = Math.max(size.x, size.y, size.z, 1);

  if (category === 'hats') {
    slot = 'head';
    const horiz = Math.max(size.x, size.z, 1);
    fitScale = horiz < 7 || horiz > 14 ? 10.5 / horiz : 1;
    content.position.set(-center.x * fitScale, -box.min.y * fitScale, -center.z * fitScale);
  } else if (category === 'wings') {
    slot = 'back';
    const span = Math.max(size.x, size.y, 1);
    fitScale = span < 14 || span > 38 ? 26 / span : 1;
    // Align wings' front face (+Z) right against torso back (0), extending toward -Z
    content.position.set(-center.x * fitScale, -center.y * fitScale, -box.max.z * fitScale);
  } else if (category === 'back_items') {
    slot = 'back';
    fitScale = maxDim < 6 || maxDim > 18 ? 11.5 / maxDim : 1;
    content.position.set(-center.x * fitScale, -center.y * fitScale, -box.max.z * fitScale);
  } else if (category === 'nametags') {
    slot = 'nametag';
    const w = Math.max(size.x, 1);
    fitScale = w < 8 || w > 24 ? 16 / w : 1;
    content.position.set(-center.x * fitScale, -box.min.y * fitScale, -center.z * fitScale);
  } else if (category === 'pets') {
    slot = 'pet';
    fitScale = maxDim < 5 || maxDim > 14 ? 9 / maxDim : 1;
    content.position.set(-center.x * fitScale, -center.y * fitScale, -center.z * fitScale);
  } else {
    slot = 'none';
    fitScale = maxDim < 6 || maxDim > 16 ? 11 / maxDim : 1;
    content.position.set(-center.x * fitScale, -center.y * fitScale, -center.z * fitScale);
  }

  content.scale.setScalar(fitScale * CHARACTER_PIXEL_SCALE);
  content.position.multiplyScalar(CHARACTER_PIXEL_SCALE);

  const wrapper = new THREE.Group();
  wrapper.add(content);

  const dispose = () => {
    isDisposed = true;
    for (const img of pendingImages) {
      img.onload = null;
      img.onerror = null;
    }
    wrapper.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).geometry.dispose();
      }
    });
    for (const mat of texturedMaterials) mat?.dispose();
    for (const mat of fallbackMaterialCache.values()) mat.dispose();
    for (const tex of textures) tex.dispose();
  };

  return {object: wrapper, slot, dispose};
}

