import {RotateCcw} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {
  computeBoxUvFaces,
  type BbmodelElement,
  type BbmodelFaceKey,
  type BbmodelFaceUv,
  type BbmodelOutlinerNode,
  type NormalizedBbmodel,
} from '../../shared/bbmodel';

const UNIT_SCALE = 1 / 16;

// BoxGeometry material group order: 0:+X (east), 1:-X (west), 2:+Y (up), 3:-Y (down), 4:+Z (south), 5:-Z (north)
const BOX_FACE_ORDER: BbmodelFaceKey[] = ['east', 'west', 'up', 'down', 'south', 'north'];

// Official Blockbench outliner marker palette (only used when model has no textures and specifies a marker index)
const BLOCKBENCH_MARKER_PALETTE = [
  0x7eb6ff, // 0: light blue
  0xf6d55c, // 1: yellow
  0xff9f43, // 2: orange
  0xee5253, // 3: red
  0xa55eea, // 4: purple
  0x48dbfb, // 5: cyan
  0x1dd1a1, // 6: mint
  0x10ac84, // 7: green
  0x94a3b8, // 8: neutral slate
];
const NEUTRAL_UNTEXTURED_COLOR = 0xcbd5e1;

function detectSoftwareWebGl(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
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

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.11)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function rotateUvCorners(
  corners: [[number, number], [number, number], [number, number], [number, number]],
  rotationDeg: number | undefined,
): [[number, number], [number, number], [number, number], [number, number]] {
  const steps = ((((rotationDeg ?? 0) % 360) + 360) % 360) / 90;
  let [tl, tr, bl, br] = corners;
  for (let i = 0; i < Math.round(steps); i += 1) {
    // Rotate UVs 90 degrees clockwise around face
    const nextTl = bl;
    const nextTr = tl;
    const nextBr = tr;
    const nextBl = br;
    tl = nextTl;
    tr = nextTr;
    bl = nextBl;
    br = nextBr;
  }
  return [tl, tr, bl, br];
}

function applyBoxFaceUv(
  geometry: THREE.BoxGeometry,
  faceIndex: number,
  face: BbmodelFaceUv | undefined,
  uvWidth: number,
  uvHeight: number,
): void {
  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;
  const raw = face?.uv;
  if (!raw || raw.length !== 4) return;

  const u1 = raw[0] / uvWidth;
  const v1 = 1 - raw[1] / uvHeight;
  const u2 = raw[2] / uvWidth;
  const v2 = 1 - raw[3] / uvHeight;

  const corners = rotateUvCorners(
    [
      [u1, v1], // TL
      [u2, v1], // TR
      [u1, v2], // BL
      [u2, v2], // BR
    ],
    face?.rotation,
  );

  const base = faceIndex * 4;
  uvAttr.setXY(base + 0, corners[0][0], corners[0][1]);
  uvAttr.setXY(base + 1, corners[1][0], corners[1][1]);
  uvAttr.setXY(base + 2, corners[2][0], corners[2][1]);
  uvAttr.setXY(base + 3, corners[3][0], corners[3][1]);
  uvAttr.needsUpdate = true;
}

function resolveFaceTextureIndex(
  model: NormalizedBbmodel,
  textureRef: number | string | null | undefined,
  hasFaceDef: boolean,
): number | null {
  if (!model.textures || model.textures.length === 0) return null;
  if (!hasFaceDef) return model.textures[0]?.source ? 0 : null;
  if (textureRef === null) return null;

  if (typeof textureRef === 'string') {
    const idx = model.textures.findIndex(
      (t, i) => String(t.id ?? i) === textureRef || t.uuid === textureRef || String(i) === textureRef,
    );
    if (idx !== -1) return idx;
    const parsedNum = Number(textureRef);
    if (Number.isInteger(parsedNum) && parsedNum >= 0 && parsedNum < model.textures.length) {
      return parsedNum;
    }
  }

  if (typeof textureRef === 'number' && Number.isFinite(textureRef)) {
    if (textureRef >= 0 && textureRef < model.textures.length) {
      return textureRef;
    }
    const idMatch = model.textures.findIndex((t) => String(t.id ?? '') === String(textureRef));
    if (idMatch !== -1) return idMatch;
    return 0;
  }

  return model.textures[0]?.source ? 0 : null;
}

function modelNeedsRepeatWrapping(model: NormalizedBbmodel): boolean {
  const globalW = model.resolution?.width || 16;
  const globalH = model.resolution?.height || 16;
  for (const el of model.elements) {
    if (el.faces) {
      for (const face of Object.values(el.faces)) {
        const uv = face?.uv;
        if (!uv) continue;
        if (
          uv[0] < -0.01 ||
          uv[1] < -0.01 ||
          uv[2] < -0.01 ||
          uv[3] < -0.01 ||
          uv[0] > globalW + 0.01 ||
          uv[2] > globalW + 0.01 ||
          uv[1] > globalH + 0.01 ||
          uv[3] > globalH + 0.01
        ) {
          return true;
        }
      }
    }
    if (el.meshFaces) {
      for (const mf of Object.values(el.meshFaces)) {
        if (!mf.uv) continue;
        for (const pair of Object.values(mf.uv)) {
          if (pair[0] < -0.01 || pair[1] < -0.01 || pair[0] > globalW + 0.01 || pair[1] > globalH + 0.01) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

interface BuiltSceneResources {
  root: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
}

function buildBbmodelObject(
  model: NormalizedBbmodel,
  isSoftwareGl: boolean,
  onTextureReady: () => void,
): BuiltSceneResources {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const textureMaterials: Array<THREE.MeshStandardMaterial | null> = [];
  const hasAnyEmbeddedSource = model.textures.some((t) => Boolean(t.source));
  const useRepeatWrapping = modelNeedsRepeatWrapping(model);

  for (let i = 0; i < model.textures.length; i += 1) {
    const texDef = model.textures[i];
    if (!texDef.source) {
      textureMaterials.push(null);
      continue;
    }

    const mat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0, // Neutral pre-decode tint until texture binds and switches to pure 0xffffff
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0,
      side: THREE.DoubleSide,
    });
    materials.push(mat);
    textureMaterials.push(mat);

    const img = new Image();
    img.onload = () => {
      const w = Math.max(img.naturalWidth || img.width || 16, 1);
      const h = Math.max(img.naturalHeight || img.height || 16, 1);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      let hasTransparency = false;
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        try {
          const pixels = ctx.getImageData(0, 0, w, h).data;
          for (let p = 3; p < pixels.length; p += 4) {
            if (pixels[p] < 250) {
              hasTransparency = true;
              break;
            }
          }
        } catch {
          hasTransparency = false;
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.wrapS = useRepeatWrapping ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      tex.wrapT = useRepeatWrapping ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      textures.push(tex);

      mat.map = tex;
      mat.color.setHex(0xffffff);
      if (hasTransparency) {
        mat.transparent = true;
        mat.alphaTest = 0.05;
      }
      mat.needsUpdate = true;
      onTextureReady();
    };
    img.onerror = () => {
      mat.color.setHex(NEUTRAL_UNTEXTURED_COLOR);
      mat.needsUpdate = true;
      onTextureReady();
    };
    img.src = texDef.source;
  }

  const hiddenMaterial = new THREE.MeshBasicMaterial({
    visible: false,
  });
  materials.push(hiddenMaterial);

  const fallbackMaterials = new Map<string, THREE.MeshStandardMaterial>();
  const getFallbackMaterial = (rawColor: number | string | undefined): THREE.MeshStandardMaterial => {
    let hexNum = NEUTRAL_UNTEXTURED_COLOR;
    if (typeof rawColor === 'string' && rawColor.startsWith('#')) {
      const parsed = Number.parseInt(rawColor.slice(1), 16);
      if (Number.isFinite(parsed)) hexNum = parsed;
    } else if (typeof rawColor === 'number' && Number.isFinite(rawColor) && !hasAnyEmbeddedSource) {
      hexNum = BLOCKBENCH_MARKER_PALETTE[Math.abs(rawColor) % BLOCKBENCH_MARKER_PALETTE.length];
    }

    const key = String(hexNum);
    const existing = fallbackMaterials.get(key);
    if (existing) return existing;
    const mat = new THREE.MeshStandardMaterial({
      color: hexNum,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0,
      side: THREE.DoubleSide,
    });
    fallbackMaterials.set(key, mat);
    materials.push(mat);
    return mat;
  };

  const elementsByUuid = new Map<string, BbmodelElement>();
  model.elements.forEach((el, idx) => {
    if (el.uuid) elementsByUuid.set(el.uuid, el);
    elementsByUuid.set(`__idx_${idx}`, el);
  });

  const placedElements = new Set<BbmodelElement>();
  const globalUvW = model.resolution?.width || 16;
  const globalUvH = model.resolution?.height || 16;

  const buildMeshElement = (
    el: BbmodelElement,
    parentOriginModel: [number, number, number],
  ): THREE.Object3D | null => {
    if (!el.vertices || !el.meshFaces) return null;

    const positions: number[] = [];
    const uvs: number[] = [];
    const faceMatList: THREE.Material[] = [];
    const groups: Array<{start: number; count: number; materialIndex: number}> = [];
    const fallbackMat = getFallbackMaterial(el.color);

    let vertexCursor = 0;
    for (const faceDef of Object.values(el.meshFaces)) {
      if (!faceDef.vertices || faceDef.vertices.length < 3) continue;
      const texIdx = resolveFaceTextureIndex(model, faceDef.texture, true);
      let mat: THREE.Material;
      let uvW = globalUvW;
      let uvH = globalUvH;
      if (texIdx !== null && textureMaterials[texIdx]) {
        mat = textureMaterials[texIdx]!;
        const texDef = model.textures[texIdx];
        uvW = texDef?.uv_width ?? texDef?.width ?? globalUvW;
        uvH = texDef?.uv_height ?? texDef?.height ?? globalUvH;
      } else if (hasAnyEmbeddedSource && faceDef.texture === null) {
        mat = hiddenMaterial;
      } else {
        mat = fallbackMat;
      }

      const matIndex = faceMatList.length;
      faceMatList.push(mat);
      const groupStart = vertexCursor;

      // Fan-triangulate polygons (triangles, quads, n-gons)
      const v0Key = faceDef.vertices[0];
      const v0 = el.vertices[v0Key];
      if (!v0) continue;
      const uv0 = faceDef.uv?.[v0Key] ?? [0, 0];

      for (let t = 1; t < faceDef.vertices.length - 1; t += 1) {
        const v1Key = faceDef.vertices[t];
        const v2Key = faceDef.vertices[t + 1];
        const v1 = el.vertices[v1Key];
        const v2 = el.vertices[v2Key];
        if (!v1 || !v2) continue;
        const uv1 = faceDef.uv?.[v1Key] ?? [0, 0];
        const uv2 = faceDef.uv?.[v2Key] ?? [0, 0];

        positions.push(
          v0[0] * UNIT_SCALE,
          v0[1] * UNIT_SCALE,
          v0[2] * UNIT_SCALE,
          v1[0] * UNIT_SCALE,
          v1[1] * UNIT_SCALE,
          v1[2] * UNIT_SCALE,
          v2[0] * UNIT_SCALE,
          v2[1] * UNIT_SCALE,
          v2[2] * UNIT_SCALE,
        );
        uvs.push(
          uv0[0] / uvW,
          1 - uv0[1] / uvH,
          uv1[0] / uvW,
          1 - uv1[1] / uvH,
          uv2[0] / uvW,
          1 - uv2[1] / uvH,
        );
        vertexCursor += 3;
      }

      const added = vertexCursor - groupStart;
      if (added > 0) {
        groups.push({start: groupStart, count: added, materialIndex: matIndex});
      }
    }

    if (positions.length === 0) return null;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    for (const g of groups) {
      geo.addGroup(g.start, g.count, g.materialIndex);
    }
    geometries.push(geo);

    const mesh = new THREE.Mesh(geo, faceMatList);
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = !isSoftwareGl;

    const originModel = el.origin ?? [0, 0, 0];
    const pivot = new THREE.Group();
    pivot.position.set(
      (originModel[0] - parentOriginModel[0]) * UNIT_SCALE,
      (originModel[1] - parentOriginModel[1]) * UNIT_SCALE,
      (originModel[2] - parentOriginModel[2]) * UNIT_SCALE,
    );
    const rot = el.rotation ?? [0, 0, 0];
    pivot.rotation.set(
      THREE.MathUtils.degToRad(rot[0]),
      THREE.MathUtils.degToRad(rot[1]),
      THREE.MathUtils.degToRad(rot[2]),
      'ZYX',
    );
    pivot.add(mesh);
    return pivot;
  };

  const buildElementMesh = (
    el: BbmodelElement,
    parentOriginModel: [number, number, number],
  ): THREE.Object3D | null => {
    if (el.visibility === false) return null;
    placedElements.add(el);

    if (el.type === 'mesh') {
      return buildMeshElement(el, parentOriginModel);
    }

    const from = el.from ?? [0, 0, 0];
    const to = el.to ?? [0, 0, 0];
    const inflate = el.inflate ?? 0;
    const sx = Math.max(0.015, Math.abs(to[0] - from[0]) + inflate * 2) * UNIT_SCALE;
    const sy = Math.max(0.015, Math.abs(to[1] - from[1]) + inflate * 2) * UNIT_SCALE;
    const sz = Math.max(0.015, Math.abs(to[2] - from[2]) + inflate * 2) * UNIT_SCALE;

    const geo = new THREE.BoxGeometry(sx, sy, sz);
    geometries.push(geo);

    const cx = ((from[0] + to[0]) / 2) * UNIT_SCALE;
    const cy = ((from[1] + to[1]) / 2) * UNIT_SCALE;
    const cz = ((from[2] + to[2]) / 2) * UNIT_SCALE;

    const originModel = el.origin ?? [0, 0, 0];
    const ox = originModel[0] * UNIT_SCALE;
    const oy = originModel[1] * UNIT_SCALE;
    const oz = originModel[2] * UNIT_SCALE;

    const isBoxUv = Boolean(model.meta.box_uv || el.box_uv) && Boolean(el.uv_offset);
    const boxUvFaces = isBoxUv ? computeBoxUvFaces(el) : null;
    const fallbackMat = getFallbackMaterial(el.color);

    const faceMaterials: THREE.Material[] = [];
    for (let f = 0; f < BOX_FACE_ORDER.length; f += 1) {
      const faceKey = BOX_FACE_ORDER[f];
      const explicitFaceDef = el.faces?.[faceKey];
      const faceDef =
        explicitFaceDef?.uv || !boxUvFaces ? explicitFaceDef : boxUvFaces[faceKey];
      const hasFaceDef = Boolean(faceDef);
      const texIdx = resolveFaceTextureIndex(model, faceDef?.texture, hasFaceDef);
      if (texIdx !== null && textureMaterials[texIdx]) {
        const texDef = model.textures[texIdx];
        const uvW = texDef?.uv_width ?? texDef?.width ?? globalUvW;
        const uvH = texDef?.uv_height ?? texDef?.height ?? globalUvH;
        applyBoxFaceUv(geo, f, faceDef, uvW, uvH);
        faceMaterials.push(textureMaterials[texIdx]!);
      } else if (hasAnyEmbeddedSource && faceDef?.texture === null) {
        faceMaterials.push(hiddenMaterial);
      } else {
        faceMaterials.push(fallbackMat);
      }
    }

    const mesh = new THREE.Mesh(geo, faceMaterials);
    mesh.position.set(cx - ox, cy - oy, cz - oz);
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = !isSoftwareGl;

    const pivot = new THREE.Group();
    pivot.position.set(
      (originModel[0] - parentOriginModel[0]) * UNIT_SCALE,
      (originModel[1] - parentOriginModel[1]) * UNIT_SCALE,
      (originModel[2] - parentOriginModel[2]) * UNIT_SCALE,
    );
    const rot = el.rotation ?? [0, 0, 0];
    pivot.rotation.set(
      THREE.MathUtils.degToRad(rot[0]),
      THREE.MathUtils.degToRad(rot[1]),
      THREE.MathUtils.degToRad(rot[2]),
      'ZYX',
    );
    pivot.add(mesh);
    return pivot;
  };

  const buildOutlinerItem = (
    node: string | BbmodelOutlinerNode,
    parentOriginModel: [number, number, number],
  ): THREE.Object3D | null => {
    if (typeof node === 'string') {
      const el = elementsByUuid.get(node);
      return el ? buildElementMesh(el, parentOriginModel) : null;
    }
    if (!node || typeof node !== 'object' || node.visibility === false) return null;

    const groupOrigin = node.origin ?? [0, 0, 0];
    const group = new THREE.Group();
    group.position.set(
      (groupOrigin[0] - parentOriginModel[0]) * UNIT_SCALE,
      (groupOrigin[1] - parentOriginModel[1]) * UNIT_SCALE,
      (groupOrigin[2] - parentOriginModel[2]) * UNIT_SCALE,
    );
    const rot = node.rotation ?? [0, 0, 0];
    group.rotation.set(
      THREE.MathUtils.degToRad(rot[0]),
      THREE.MathUtils.degToRad(rot[1]),
      THREE.MathUtils.degToRad(rot[2]),
      'ZYX',
    );
    for (const child of node.children ?? []) {
      const built = buildOutlinerItem(child, groupOrigin);
      if (built) group.add(built);
    }
    return group;
  };

  for (const item of model.outliner ?? []) {
    const built = buildOutlinerItem(item, [0, 0, 0]);
    if (built) root.add(built);
  }

  for (const el of model.elements) {
    if (!placedElements.has(el)) {
      const built = buildElementMesh(el, [0, 0, 0]);
      if (built) root.add(built);
    }
  }

  // Center & normalize scale cleanly so any cosmetic fills the showcase viewport consistently
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z, 0.25);
    const scaleFactor = 1.65 / maxDim;

    const wrapper = new THREE.Group();
    root.position.set(-center.x * scaleFactor, -box.min.y * scaleFactor, -center.z * scaleFactor);
    root.scale.setScalar(scaleFactor);
    wrapper.add(root);

    // Offset wrapper vertically so centered at (0, 0, 0)
    const normalizedBox = new THREE.Box3().setFromObject(wrapper);
    const normalizedCenter = new THREE.Vector3();
    normalizedBox.getCenter(normalizedCenter);
    wrapper.position.y -= normalizedCenter.y;

    return {root: wrapper, geometries, materials, textures};
  }

  return {root, geometries, materials, textures};
}

export type BbmodelCameraPreset = 'threeQuarter' | 'front' | 'side' | 'back' | 'top';

const CAMERA_PRESET_POSITIONS: Record<BbmodelCameraPreset, [number, number, number]> = {
  threeQuarter: [2.2, 1.35, 2.75],
  front: [0, 0.25, 3.4],
  side: [3.4, 0.35, 0.05],
  back: [0, 0.25, -3.4],
  top: [0.01, 3.55, 0.35],
};

interface BbmodelViewerProps {
  model: NormalizedBbmodel;
  title?: string;
  interactive?: boolean;
  autoRotate?: boolean;
  viewPreset?: BbmodelCameraPreset;
  presetTrigger?: number;
  className?: string;
  showControlsHint?: boolean;
}

export function BbmodelViewer({
  model,
  title = '3D Cosmetic Model',
  interactive = true,
  autoRotate = true,
  viewPreset = 'threeQuarter',
  presetTrigger = 0,
  className = 'h-60 w-full',
  showControlsHint = false,
}: BbmodelViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const resetHandlerRef = useRef<(() => void) | null>(null);
  const presetHandlerRef = useRef<((preset: BbmodelCameraPreset) => void) | null>(null);
  const autoRotateToggleRef = useRef<((enabled: boolean) => void) | null>(null);
  const autoRotatePropRef = useRef<boolean>(autoRotate);
  autoRotatePropRef.current = autoRotate;
  const [webglFailed, setWebglFailed] = useState(false);

  const modelKey = JSON.stringify(model);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let loopRafId = 0;
    let timeoutId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let built: BuiltSceneResources | null = null;
    let shadowGeo: THREE.BufferGeometry | null = null;
    let shadowMat: THREE.Material | null = null;
    let shadowTex: THREE.Texture | null = null;

    try {
      const isSoftwareGl = detectSoftwareWebGl();
      const width = Math.max(container.clientWidth || 320, 120);
      const height = Math.max(container.clientHeight || 220, 120);

      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
      // NoToneMapping + SRGBColorSpace preserves exact uploaded Blockbench pixel colors without hue shifting
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();

      // Strictly color-neutral white lighting rig calibrated so uploaded colors stay true
      const hemi = new THREE.HemisphereLight(0xffffff, 0xe5e7eb, 1.02);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xffffff, 0.88);
      keyLight.position.set(2.8, 4.0, 3.2);
      if (!isSoftwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.normalBias = 0.02;
        keyLight.shadow.camera.left = -2.2;
        keyLight.shadow.camera.right = 2.2;
        keyLight.shadow.camera.top = 2.2;
        keyLight.shadow.camera.bottom = -2.2;
      }
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xffffff, 0.48);
      fillLight.position.set(-2.6, 1.4, 2.2);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xffffff, 0.32);
      rimLight.position.set(-3.0, 2.2, -2.8);
      scene.add(rimLight);

      const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 50);
      const initialTuple = CAMERA_PRESET_POSITIONS[viewPreset] ?? CAMERA_PRESET_POSITIONS.threeQuarter;
      const initialPos = new THREE.Vector3(initialTuple[0], initialTuple[1], initialTuple[2]);
      camera.position.copy(initialPos);
      camera.lookAt(0, 0, 0);

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enablePan = false;
      controls.enableZoom = interactive;
      controls.enableRotate = interactive;
      controls.minDistance = 1.4;
      controls.maxDistance = 6.2;
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.autoRotate = !isSoftwareGl && autoRotatePropRef.current;
      controls.autoRotateSpeed = 1.65;
      controls.target.set(0, 0, 0);
      controls.update();

      let renderBusy = false;
      let renderDirty = false;
      const activeRenderer = renderer;
      const activeControls = controls;

      const afterDraw = (cb: () => void) => {
        try {
          const gl = activeRenderer.getContext() as WebGL2RenderingContext;
          if (gl && typeof gl.fenceSync === 'function') {
            const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            if (sync) {
              gl.flush();
              const started = performance.now();
              const poll = () => {
                if (disposed) {
                  gl.deleteSync(sync);
                  return;
                }
                const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
                if (state === gl.UNSIGNALED && performance.now() - started < 180) {
                  timeoutId = window.setTimeout(poll, 5);
                } else {
                  gl.deleteSync(sync);
                  timeoutId = window.setTimeout(cb, 24);
                }
              };
              timeoutId = window.setTimeout(poll, 5);
              return;
            }
          }
        } catch {
          // Fallback delay below
        }
        timeoutId = window.setTimeout(cb, 24);
      };

      const requestRender = () => {
        if (disposed) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        rafId = window.requestAnimationFrame(() => {
          if (disposed) return;
          renderDirty = false;
          activeControls.update();
          activeRenderer.render(scene, camera);
          const done = () => {
            renderBusy = false;
            if (renderDirty && !disposed) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      };

      built = buildBbmodelObject(model, isSoftwareGl, requestRender);
      // Slight 3/4 showcase tilt on initial frame unless caller requested exact ortho preset
      built.root.rotation.y = -0.35;
      scene.add(built.root);

      const modelBox = new THREE.Box3().setFromObject(built.root);
      const shadowY = modelBox.isEmpty() ? -0.9 : modelBox.min.y - 0.08;
      shadowTex = createContactShadowTexture();
      shadowGeo = new THREE.CircleGeometry(0.95, 32);
      shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      });
      const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = shadowY;
      scene.add(shadowDisc);

      if (!isSoftwareGl) {
        activeRenderer.compile(scene, camera);
      }

      controls.addEventListener('change', requestRender);

      const applyPreset = (preset: BbmodelCameraPreset) => {
        const tuple = CAMERA_PRESET_POSITIONS[preset] ?? CAMERA_PRESET_POSITIONS.threeQuarter;
        camera.position.set(tuple[0], tuple[1], tuple[2]);
        activeControls.target.set(0, 0, 0);
        if (built) {
          built.root.rotation.y = preset === 'threeQuarter' ? -0.35 : 0;
        }
        activeControls.update();
        requestRender();
      };

      presetHandlerRef.current = applyPreset;
      resetHandlerRef.current = () => applyPreset('threeQuarter');

      const startSpinLoop = () => {
        if (disposed || isSoftwareGl || loopRafId !== 0) return;
        const loop = () => {
          if (disposed || !activeControls.autoRotate) {
            loopRafId = 0;
            return;
          }
          activeControls.update();
          activeRenderer.render(scene, camera);
          loopRafId = window.requestAnimationFrame(loop);
        };
        loopRafId = window.requestAnimationFrame(loop);
      };

      autoRotateToggleRef.current = (enabled: boolean) => {
        activeControls.autoRotate = !isSoftwareGl && enabled;
        if (activeControls.autoRotate) {
          startSpinLoop();
        } else {
          if (loopRafId !== 0) {
            window.cancelAnimationFrame(loopRafId);
            loopRafId = 0;
          }
          requestRender();
        }
      };

      resizeObserver = new ResizeObserver((entries) => {
        if (disposed) return;
        for (const entry of entries) {
          const w = Math.max(Math.round(entry.contentRect.width), 120);
          const h = Math.max(Math.round(entry.contentRect.height), 120);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          activeRenderer.setSize(w, h, false);
          requestRender();
        }
      });
      resizeObserver.observe(container);

      if (!isSoftwareGl && autoRotatePropRef.current) {
        startSpinLoop();
      } else {
        requestRender();
      }
    } catch {
      setWebglFailed(true);
    }

    return () => {
      disposed = true;
      resetHandlerRef.current = null;
      presetHandlerRef.current = null;
      autoRotateToggleRef.current = null;
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(loopRafId);
      window.clearTimeout(timeoutId);
      resizeObserver?.disconnect();
      controls?.dispose();
      built?.geometries.forEach((g) => g.dispose());
      built?.materials.forEach((m) => m.dispose());
      built?.textures.forEach((t) => t.dispose());
      shadowGeo?.dispose();
      shadowMat?.dispose();
      shadowTex?.dispose();
      renderer?.dispose();
    };
  }, [modelKey, interactive]);

  useEffect(() => {
    autoRotateToggleRef.current?.(autoRotate);
  }, [autoRotate]);

  useEffect(() => {
    if (presetTrigger > 0) {
      presetHandlerRef.current?.(viewPreset);
    }
  }, [viewPreset, presetTrigger]);

  if (webglFailed) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-xl border border-slate-900/10 bg-slate-100 p-4 text-center text-xs text-slate-600 dark:border-white/10 dark:bg-[#18181c] dark:text-slate-300 ${className}`}
      >
        <p className="font-semibold text-slate-900 dark:text-white">{title}</p>
        <p className="mt-1">3D Cosmetic Preview</p>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden select-none ${className}`}>
      <div
        ref={mountRef}
        data-testid="bbmodel-canvas-mount"
        aria-label={`Interactive 3D preview of ${title}`}
        className="h-full w-full"
      />
      {interactive && showControlsHint && (
        <div className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 flex items-center justify-between gap-2">
          <span className="rounded-md bg-slate-950/70 px-2 py-1 text-[10px] font-medium text-white">
            Drag to orbit · Scroll to zoom
          </span>
          <button
            type="button"
            onClick={() => resetHandlerRef.current?.()}
            className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-white/15 bg-slate-950/75 px-2 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-[#E25303]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      )}
    </div>
  );
}
