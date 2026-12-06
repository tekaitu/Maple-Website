export type CosmeticCategory = 'cloaks' | 'wings' | 'hats' | 'nametags' | 'pets' | 'other';

export const COSMETIC_CATEGORY_LABELS: Record<CosmeticCategory, string> = {
  cloaks: 'Cloaks & Capes',
  wings: 'Wings & Auras',
  hats: 'Hats & Crowns',
  nametags: 'Nametags & Emblems',
  pets: 'Companions & Pets',
  other: 'Custom Cosmetics',
};

export const VALID_COSMETIC_CATEGORIES = new Set<CosmeticCategory>([
  'cloaks',
  'wings',
  'hats',
  'nametags',
  'pets',
  'other',
]);

export function normalizeCosmeticCategory(raw: unknown): CosmeticCategory {
  if (typeof raw !== 'string') return 'other';
  const clean = raw.trim().toLowerCase() as CosmeticCategory;
  return VALID_COSMETIC_CATEGORIES.has(clean) ? clean : 'other';
}

export type BbmodelFaceKey = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';

export interface BbmodelFaceUv {
  uv?: [number, number, number, number];
  texture?: number | string | null;
  rotation?: number;
}

export interface BbmodelMeshFace {
  vertices: string[];
  uv?: Record<string, [number, number]>;
  texture?: number | string | null;
}

export interface BbmodelElement {
  uuid?: string;
  name?: string;
  type?: string;
  from?: [number, number, number];
  to?: [number, number, number];
  origin?: [number, number, number];
  rotation?: [number, number, number];
  inflate?: number;
  color?: number | string;
  visibility?: boolean;
  box_uv?: boolean;
  uv_offset?: [number, number];
  mirror_uv?: boolean;
  faces?: Partial<Record<BbmodelFaceKey, BbmodelFaceUv>>;
  vertices?: Record<string, [number, number, number]>;
  meshFaces?: Record<string, BbmodelMeshFace>;
}

export interface BbmodelTexture {
  id?: string | number;
  uuid?: string;
  name?: string;
  source?: string;
  width?: number;
  height?: number;
  uv_width?: number;
  uv_height?: number;
  visible?: boolean;
}

export interface BbmodelOutlinerNode {
  uuid?: string;
  name?: string;
  origin?: [number, number, number];
  rotation?: [number, number, number];
  visibility?: boolean;
  children?: Array<string | BbmodelOutlinerNode>;
}

export interface NormalizedBbmodel {
  meta: {
    format_version: string;
    model_format: string;
    box_uv?: boolean;
  };
  name?: string;
  resolution: {
    width: number;
    height: number;
  };
  elements: BbmodelElement[];
  outliner: Array<string | BbmodelOutlinerNode>;
  textures: BbmodelTexture[];
}

export interface BbmodelSummary {
  cubeCount: number;
  textureCount: number;
  resolution: {width: number; height: number};
  dimensions: {width: number; height: number; depth: number};
}

export interface StoreCosmeticDto {
  id: string;
  slug: string;
  name: string;
  category: CosmeticCategory;
  description: string;
  priceShards: number;
  priceUsdCents: number | null;
  bbmodel: NormalizedBbmodel;
  bbmodelFilename: string;
  cubeCount: number;
  textureCount: number;
  compatibility: string;
  tebexPackageId: string | null;
  isPublished: boolean;
  sortOrder: number;
  createdAtIso: string;
  updatedAtIso: string;
}

const MAX_BBMODEL_JSON_CHARS = 8_000_000;
const MAX_ELEMENTS = 1500;
const MAX_TEXTURES = 48;
const MAX_TEXTURE_DATA_CHARS = 4_000_000;
const FACE_KEYS: BbmodelFaceKey[] = ['north', 'south', 'east', 'west', 'up', 'down'];
const ALLOWED_TEXTURE_DATA_URI_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif|bmp)(?:;[a-z0-9_.-]+=[^;,]+)*;base64,[A-Za-z0-9+/=\s]+$/i;
const HEX_COLOR_RE = /^#[0-9a-f]{3,8}$/i;

function readVec3(raw: unknown, min = -4096, max = 4096): [number, number, number] | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const x = Number(raw[0]);
  const y = Number(raw[1]);
  const z = Number(raw[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  if (x < min || x > max || y < min || y > max || z < min || z > max) return null;
  return [x, y, z];
}

function readVec2(raw: unknown, min = -8192, max = 8192): [number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 2) return undefined;
  const x = Number(raw[0]);
  const y = Number(raw[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  if (x < min || x > max || y < min || y > max) return undefined;
  return [x, y];
}

function readUv4(raw: unknown): [number, number, number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const nums = raw.map((n) => Number(n));
  if (nums.some((n) => !Number.isFinite(n) || n < -8192 || n > 8192)) return undefined;
  return [nums[0], nums[1], nums[2], nums[3]];
}

function readTextureRef(rawTex: unknown): number | string | null | undefined {
  if (rawTex === null || rawTex === false) return null;
  if (typeof rawTex === 'number' && Number.isFinite(rawTex)) return rawTex;
  if (typeof rawTex === 'string') return rawTex.slice(0, 120);
  return undefined;
}

function readElementColor(rawColor: unknown): number | string | undefined {
  if (typeof rawColor === 'string') {
    const trimmed = rawColor.trim();
    if (HEX_COLOR_RE.test(trimmed)) return trimmed;
  }
  if (typeof rawColor === 'number' && Number.isFinite(rawColor)) {
    return Math.round(rawColor);
  }
  return undefined;
}

export function computeBoxUvFaces(el: BbmodelElement): Partial<Record<BbmodelFaceKey, BbmodelFaceUv>> {
  const from = el.from ?? [0, 0, 0];
  const to = el.to ?? [0, 0, 0];
  const [u, v] = el.uv_offset ?? [0, 0];
  const dx = Math.floor(Math.abs(to[0] - from[0]) + 1e-4);
  const dy = Math.floor(Math.abs(to[1] - from[1]) + 1e-4);
  const dz = Math.floor(Math.abs(to[2] - from[2]) + 1e-4);
  const mirror = Boolean(el.mirror_uv);

  const flipU = (coords: [number, number, number, number]): [number, number, number, number] =>
    mirror ? [coords[2], coords[1], coords[0], coords[3]] : coords;

  const eastRaw: [number, number, number, number] = [u + dz + dx, v + dz, u + dz + dx + dz, v + dz + dy];
  const westRaw: [number, number, number, number] = [u, v + dz, u + dz, v + dz + dy];

  return {
    north: {
      uv: flipU([u + dz, v + dz, u + dz + dx, v + dz + dy]),
      texture: el.faces?.north?.texture ?? 0,
      rotation: el.faces?.north?.rotation,
    },
    south: {
      uv: flipU([u + dz + dx + dz, v + dz, u + dz + dx + dz + dx, v + dz + dy]),
      texture: el.faces?.south?.texture ?? 0,
      rotation: el.faces?.south?.rotation,
    },
    east: {
      uv: flipU(mirror ? westRaw : eastRaw),
      texture: el.faces?.east?.texture ?? 0,
      rotation: el.faces?.east?.rotation,
    },
    west: {
      uv: flipU(mirror ? eastRaw : westRaw),
      texture: el.faces?.west?.texture ?? 0,
      rotation: el.faces?.west?.rotation,
    },
    up: {
      uv: flipU([u + dz, v, u + dz + dx, v + dz]),
      texture: el.faces?.up?.texture ?? 0,
      rotation: el.faces?.up?.rotation,
    },
    down: {
      uv: flipU([u + dz + dx, v + dz, u + dz + dx + dx, v]),
      texture: el.faces?.down?.texture ?? 0,
      rotation: el.faces?.down?.rotation,
    },
  };
}

function sanitizeOutlinerList(raw: unknown, depth = 0): Array<string | BbmodelOutlinerNode> {
  if (!Array.isArray(raw) || depth > 24) return [];
  const out: Array<string | BbmodelOutlinerNode> = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      if (item.trim()) out.push(item.trim().slice(0, 120));
      continue;
    }
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const origin = readVec3(obj.origin) ?? [0, 0, 0];
      const rotation = readVec3(obj.rotation, -3600, 3600) ?? [0, 0, 0];
      out.push({
        uuid: typeof obj.uuid === 'string' ? obj.uuid.slice(0, 120) : undefined,
        name: typeof obj.name === 'string' ? obj.name.slice(0, 120) : undefined,
        origin,
        rotation,
        visibility: obj.visibility === false ? false : true,
        children: sanitizeOutlinerList(obj.children, depth + 1),
      });
    }
  }
  return out;
}

export function parseAndValidateBbmodel(
  rawInput: unknown,
): {ok: true; model: NormalizedBbmodel; summary: BbmodelSummary} | {ok: false; error: string} {
  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const cleanedInput = rawInput.replace(/^\uFEFF/, '').trim();
    if (cleanedInput.length > MAX_BBMODEL_JSON_CHARS) {
      return {ok: false, error: 'Model file exceeds 8 MB maximum .bbmodel JSON size.'};
    }
    try {
      parsed = JSON.parse(cleanedInput);
    } catch {
      return {ok: false, error: 'Invalid .bbmodel file: unable to parse JSON.'};
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {ok: false, error: 'Invalid .bbmodel file: root JSON must be an object.'};
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.elements) || obj.elements.length === 0) {
    return {
      ok: false,
      error: 'Invalid .bbmodel file: elements array with at least 1 cube or mesh is required.',
    };
  }

  const rawMeta = obj.meta && typeof obj.meta === 'object' ? (obj.meta as Record<string, unknown>) : {};
  const rawRes =
    obj.resolution && typeof obj.resolution === 'object'
      ? (obj.resolution as Record<string, unknown>)
      : {};
  const resW = Math.round(Number(rawRes.width));
  const resH = Math.round(Number(rawRes.height));
  const resolution = {
    width: Number.isFinite(resW) && resW >= 1 && resW <= 8192 ? resW : 16,
    height: Number.isFinite(resH) && resH >= 1 && resH <= 8192 ? resH : 16,
  };

  const texturesRaw = Array.isArray(obj.textures) ? obj.textures : [];
  if (texturesRaw.length > MAX_TEXTURES) {
    return {ok: false, error: `Model cannot embed more than ${MAX_TEXTURES} textures.`};
  }

  const textures: BbmodelTexture[] = [];
  for (let i = 0; i < texturesRaw.length; i += 1) {
    const tex = texturesRaw[i];
    if (!tex || typeof tex !== 'object') continue;
    const tObj = tex as Record<string, unknown>;
    let cleanSource: string | undefined;
    if (typeof tObj.source === 'string' && tObj.source.trim()) {
      const trimmed = tObj.source.trim();
      if (trimmed.length > MAX_TEXTURE_DATA_CHARS) {
        return {ok: false, error: `Embedded texture #${i + 1} exceeds size limit.`};
      }
      if (!ALLOWED_TEXTURE_DATA_URI_RE.test(trimmed)) {
        return {
          ok: false,
          error: `Texture #${i + 1} must be an embedded base64 PNG, JPG, WEBP, GIF, or BMP data URI.`,
        };
      }
      cleanSource = trimmed.replace(/\s+/g, '');
    }
    const tw = Math.round(Number(tObj.width));
    const th = Math.round(Number(tObj.height));
    const uvw = Math.round(Number(tObj.uv_width));
    const uvh = Math.round(Number(tObj.uv_height));
    textures.push({
      id: typeof tObj.id === 'string' || typeof tObj.id === 'number' ? tObj.id : String(i),
      uuid: typeof tObj.uuid === 'string' ? tObj.uuid.slice(0, 120) : undefined,
      name: typeof tObj.name === 'string' ? tObj.name.slice(0, 120) : `texture_${i}.png`,
      source: cleanSource,
      width: Number.isFinite(tw) && tw > 0 && tw <= 8192 ? tw : undefined,
      height: Number.isFinite(th) && th > 0 && th <= 8192 ? th : undefined,
      uv_width: Number.isFinite(uvw) && uvw > 0 && uvw <= 8192 ? uvw : undefined,
      uv_height: Number.isFinite(uvh) && uvh > 0 && uvh <= 8192 ? uvh : undefined,
      visible: tObj.visible === false ? false : true,
    });
  }

  const elements: BbmodelElement[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < obj.elements.length; i += 1) {
    const el = obj.elements[i];
    if (!el || typeof el !== 'object') continue;
    const eObj = el as Record<string, unknown>;
    const elType = typeof eObj.type === 'string' ? eObj.type.trim().toLowerCase() : 'cube';

    if (elType === 'mesh') {
      if (elements.length >= MAX_ELEMENTS) {
        return {ok: false, error: `Model cannot contain more than ${MAX_ELEMENTS} elements.`};
      }
      const origin: [number, number, number] = eObj.origin
        ? readVec3(eObj.origin) ?? [0, 0, 0]
        : [0, 0, 0];
      const rotation: [number, number, number] = eObj.rotation
        ? readVec3(eObj.rotation, -3600, 3600) ?? [0, 0, 0]
        : [0, 0, 0];
      const elColor = readElementColor(eObj.color);

      const vertices: Record<string, [number, number, number]> = {};
      if (eObj.vertices && typeof eObj.vertices === 'object' && !Array.isArray(eObj.vertices)) {
        for (const [vKey, vVal] of Object.entries(eObj.vertices as Record<string, unknown>)) {
          const coords = readVec3(vVal);
          if (!coords) continue;
          vertices[vKey.slice(0, 64)] = coords;
          minX = Math.min(minX, origin[0] + coords[0]);
          minY = Math.min(minY, origin[1] + coords[1]);
          minZ = Math.min(minZ, origin[2] + coords[2]);
          maxX = Math.max(maxX, origin[0] + coords[0]);
          maxY = Math.max(maxY, origin[1] + coords[1]);
          maxZ = Math.max(maxZ, origin[2] + coords[2]);
        }
      }

      const meshFaces: Record<string, BbmodelMeshFace> = {};
      const rawFacesObj =
        eObj.faces && typeof eObj.faces === 'object' && !Array.isArray(eObj.faces)
          ? (eObj.faces as Record<string, unknown>)
          : eObj.meshFaces && typeof eObj.meshFaces === 'object' && !Array.isArray(eObj.meshFaces)
            ? (eObj.meshFaces as Record<string, unknown>)
            : null;
      if (rawFacesObj) {
        for (const [fKey, fVal] of Object.entries(rawFacesObj)) {
          if (!fVal || typeof fVal !== 'object') continue;
          const rf = fVal as Record<string, unknown>;
          if (!Array.isArray(rf.vertices)) continue;
          const faceVerts = rf.vertices
            .filter((v): v is string => typeof v === 'string' && v in vertices)
            .slice(0, 32);
          if (faceVerts.length < 3) continue;
          const uvMap: Record<string, [number, number]> = {};
          if (rf.uv && typeof rf.uv === 'object' && !Array.isArray(rf.uv)) {
            for (const [uvKey, uvVal] of Object.entries(rf.uv as Record<string, unknown>)) {
              const pair = readVec2(uvVal);
              if (pair) uvMap[uvKey.slice(0, 64)] = pair;
            }
          }
          const texRef = readTextureRef(rf.texture);
          meshFaces[fKey.slice(0, 64)] = {
            vertices: faceVerts,
            ...(Object.keys(uvMap).length > 0 ? {uv: uvMap} : {}),
            ...(texRef !== undefined ? {texture: texRef} : {}),
          };
        }
      }

      if (Object.keys(vertices).length >= 3 && Object.keys(meshFaces).length >= 1) {
        elements.push({
          uuid: typeof eObj.uuid === 'string' ? eObj.uuid.slice(0, 120) : undefined,
          name: typeof eObj.name === 'string' ? eObj.name.slice(0, 120) : `mesh_${i + 1}`,
          type: 'mesh',
          origin,
          rotation,
          ...(elColor !== undefined ? {color: elColor} : {}),
          visibility: eObj.visibility === false ? false : true,
          vertices,
          meshFaces,
        });
      }
      continue;
    }

    if (elType !== 'cube') {
      // Non-geometry helpers like locators/null objects are ignored safely.
      continue;
    }

    const from = readVec3(eObj.from);
    const to = readVec3(eObj.to);
    if (!from || !to) {
      return {ok: false, error: `Cube element #${i + 1} has invalid "from" or "to" coordinates.`};
    }

    if (elements.length >= MAX_ELEMENTS) {
      return {ok: false, error: `Model cannot contain more than ${MAX_ELEMENTS} elements.`};
    }

    const origin: [number, number, number] = eObj.origin
      ? readVec3(eObj.origin) ?? [0, 0, 0]
      : [0, 0, 0];
    const rotation: [number, number, number] = eObj.rotation
      ? readVec3(eObj.rotation, -3600, 3600) ?? [0, 0, 0]
      : [0, 0, 0];
    const rawInflate = eObj.inflate !== undefined ? Number(eObj.inflate) : 0;
    const inflate =
      Number.isFinite(rawInflate) && rawInflate >= -64 && rawInflate <= 64 ? rawInflate : 0;
    const elColor = readElementColor(eObj.color);
    const uvOffset = readVec2(eObj.uv_offset);
    const mirrorUv = typeof eObj.mirror_uv === 'boolean' ? eObj.mirror_uv : undefined;
    const elBoxUv = typeof eObj.box_uv === 'boolean' ? eObj.box_uv : undefined;

    const faces: Partial<Record<BbmodelFaceKey, BbmodelFaceUv>> = {};
    if (eObj.faces && typeof eObj.faces === 'object') {
      const fObj = eObj.faces as Record<string, unknown>;
      for (const faceKey of FACE_KEYS) {
        const rawFace = fObj[faceKey];
        if (!rawFace || typeof rawFace !== 'object') continue;
        const rf = rawFace as Record<string, unknown>;
        const uv = readUv4(rf.uv);
        const texRef = readTextureRef(rf.texture);
        const rawRot = rf.rotation !== undefined ? Math.round(Number(rf.rotation)) : undefined;
        faces[faceKey] = {
          ...(uv ? {uv} : {}),
          ...(texRef !== undefined ? {texture: texRef} : {}),
          ...(rawRot !== undefined && Number.isFinite(rawRot) ? {rotation: rawRot} : {}),
        };
      }
    }

    minX = Math.min(minX, Math.min(from[0], to[0]) - inflate);
    minY = Math.min(minY, Math.min(from[1], to[1]) - inflate);
    minZ = Math.min(minZ, Math.min(from[2], to[2]) - inflate);
    maxX = Math.max(maxX, Math.max(from[0], to[0]) + inflate);
    maxY = Math.max(maxY, Math.max(from[1], to[1]) + inflate);
    maxZ = Math.max(maxZ, Math.max(from[2], to[2]) + inflate);

    elements.push({
      uuid: typeof eObj.uuid === 'string' ? eObj.uuid.slice(0, 120) : undefined,
      name: typeof eObj.name === 'string' ? eObj.name.slice(0, 120) : `cube_${i + 1}`,
      type: 'cube',
      from,
      to,
      origin,
      rotation,
      ...(inflate !== 0 ? {inflate} : {}),
      ...(elColor !== undefined ? {color: elColor} : {}),
      ...(uvOffset ? {uv_offset: uvOffset} : {}),
      ...(mirrorUv !== undefined ? {mirror_uv: mirrorUv} : {}),
      ...(elBoxUv !== undefined ? {box_uv: elBoxUv} : {}),
      visibility: eObj.visibility === false ? false : true,
      faces,
    });
  }

  if (elements.length === 0) {
    return {
      ok: false,
      error: 'Model must contain at least 1 valid cube or mesh element in .bbmodel format.',
    };
  }

  const outliner = sanitizeOutlinerList(obj.outliner);
  const model: NormalizedBbmodel = {
    meta: {
      format_version:
        typeof rawMeta.format_version === 'string' ? rawMeta.format_version.slice(0, 24) : '4.10',
      model_format:
        typeof rawMeta.model_format === 'string' ? rawMeta.model_format.slice(0, 48) : 'free',
      box_uv: Boolean(rawMeta.box_uv),
    },
    name: typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : undefined,
    resolution,
    elements,
    outliner,
    textures,
  };

  const serialized = JSON.stringify(model);
  if (serialized.length > MAX_BBMODEL_JSON_CHARS) {
    return {ok: false, error: 'Normalized .bbmodel JSON exceeds 8 MB size limit.'};
  }

  const safeMinX = Number.isFinite(minX) ? minX : 0;
  const safeMinY = Number.isFinite(minY) ? minY : 0;
  const safeMinZ = Number.isFinite(minZ) ? minZ : 0;
  const safeMaxX = Number.isFinite(maxX) ? maxX : 0;
  const safeMaxY = Number.isFinite(maxY) ? maxY : 0;
  const safeMaxZ = Number.isFinite(maxZ) ? maxZ : 0;

  const summary: BbmodelSummary = {
    cubeCount: elements.length,
    textureCount: textures.length,
    resolution,
    dimensions: {
      width: Number(((safeMaxX - safeMinX) / 16).toFixed(2)),
      height: Number(((safeMaxY - safeMinY) / 16).toFixed(2)),
      depth: Number(((safeMaxZ - safeMinZ) / 16).toFixed(2)),
    },
  };

  return {ok: true, model, summary};
}

// Pure cross-runtime RGBA -> base64 PNG encoder (stored DEFLATE, zero external deps)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32Bytes(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(target: Uint8Array, offset: number, val: number): void {
  target[offset] = (val >>> 24) & 0xff;
  target[offset + 1] = (val >>> 16) & 0xff;
  target[offset + 2] = (val >>> 8) & 0xff;
  target[offset + 3] = val & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32Bytes(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function encodePixelArtPngDataUri(
  width: number,
  height: number,
  paintPixel: (x: number, y: number) => [number, number, number, number],
): string {
  const rawStride = 1 + width * 4;
  const raw = new Uint8Array(rawStride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rawStride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = paintPixel(x, y);
      const px = rowStart + 1 + x * 4;
      raw[px] = r & 0xff;
      raw[px + 1] = g & 0xff;
      raw[px + 2] = b & 0xff;
      raw[px + 3] = a & 0xff;
    }
  }

  // Zlib stored block (supports payloads up to 65535 bytes cleanly; 16x16=1040 bytes)
  const deflate = new Uint8Array(2 + 5 + raw.length + 4);
  deflate[0] = 0x78;
  deflate[1] = 0x01;
  deflate[2] = 0x01;
  deflate[3] = raw.length & 0xff;
  deflate[4] = (raw.length >>> 8) & 0xff;
  deflate[5] = ~raw.length & 0xff;
  deflate[6] = (~raw.length >>> 8) & 0xff;
  deflate.set(raw, 7);
  writeU32BE(deflate, 7 + raw.length, adler32Bytes(raw));

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = makePngChunk('IHDR', ihdr);
  const c2 = makePngChunk('IDAT', deflate);
  const c3 = makePngChunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let pos = 0;
  for (const part of [sig, c1, c2, c3]) {
    out.set(part, pos);
    pos += part.length;
  }
  return `data:image/png;base64,${bytesToBase64(out)}`;
}

function allFacesUv(u1: number, v1: number, u2: number, v2: number, texture = 0): BbmodelElement['faces'] {
  return {
    north: {uv: [u1, v1, u2, v2], texture},
    south: {uv: [u1, v1, u2, v2], texture},
    east: {uv: [u1, v1, u2, v2], texture},
    west: {uv: [u1, v1, u2, v2], texture},
    up: {uv: [u1, v1, u2, v2], texture},
    down: {uv: [u1, v1, u2, v2], texture},
  };
}

export interface SampleCosmeticSeed {
  id: string;
  slug: string;
  name: string;
  category: CosmeticCategory;
  description: string;
  priceShards: number;
  priceUsdCents: number | null;
  compatibility: string;
  bbmodelFilename: string;
  sortOrder: number;
  bbmodel: NormalizedBbmodel;
}

export function createMapleSampleCosmeticSeeds(): SampleCosmeticSeed[] {
  // 1. Maple Autumn Cloak (16x16 crisp ember-weave & gold-trim cape texture)
  const cloakPng = encodePixelArtPngDataUri(16, 16, (x, y) => {
    const isBorder = x === 0 || x === 15 || y === 0 || y === 15;
    if (isBorder) return [245, 166, 35, 255];
    const inLeaf =
      (y >= 4 && y <= 11 && x >= 5 && x <= 10 && Math.abs(x - 7.5) + Math.abs(y - 7.5) <= 4.5) ||
      (y >= 11 && y <= 13 && (x === 7 || x === 8));
    if (inLeaf) return [255, 232, 200, 255];
    const shade = ((x + y) % 3) * 10;
    return [226 - shade, 83 - Math.floor(shade / 2), 14, 255];
  });

  const cloakModel: NormalizedBbmodel = {
    meta: {format_version: '4.10', model_format: 'free', box_uv: false},
    name: 'Maple Autumn Cloak',
    resolution: {width: 16, height: 16},
    textures: [{id: '0', name: 'maple_autumn_cloak.png', source: cloakPng, width: 16, height: 16, visible: true}],
    elements: [
      {
        uuid: 'cloak_panel',
        name: 'cloak_panel',
        type: 'cube',
        from: [-5, 0, 1.2],
        to: [5, 16, 2.2],
        origin: [0, 16, 1.7],
        rotation: [10, 0, 0],
        faces: allFacesUv(0, 0, 16, 16, 0),
      },
      {
        uuid: 'cloak_clasp_left',
        name: 'cloak_clasp_left',
        type: 'cube',
        from: [-5.6, 14.4, 0.2],
        to: [-3.2, 16.4, 2.5],
        origin: [0, 16, 1.7],
        rotation: [10, 0, 0],
        faces: allFacesUv(0, 0, 2, 2, 0),
      },
      {
        uuid: 'cloak_clasp_right',
        name: 'cloak_clasp_right',
        type: 'cube',
        from: [3.2, 14.4, 0.2],
        to: [5.6, 16.4, 2.5],
        origin: [0, 16, 1.7],
        rotation: [10, 0, 0],
        faces: allFacesUv(0, 0, 2, 2, 0),
      },
    ],
    outliner: ['cloak_panel', 'cloak_clasp_left', 'cloak_clasp_right'],
  };

  // 2. Emberlight Wings
  const wingsPng = encodePixelArtPngDataUri(16, 16, (x, y) => {
    if (x < 4) return [124, 45, 18, 255];
    if (x > 12 || y > 12) return [255, 209, 102, 255];
    return [226 - y * 4, 92 + x * 4, 20, 255];
  });

  const wingsModel: NormalizedBbmodel = {
    meta: {format_version: '4.10', model_format: 'free', box_uv: false},
    name: 'Emberlight Wings',
    resolution: {width: 16, height: 16},
    textures: [{id: '0', name: 'emberlight_wings.png', source: wingsPng, width: 16, height: 16, visible: true}],
    elements: [
      {
        uuid: 'wing_l_upper',
        name: 'wing_l_upper',
        type: 'cube',
        from: [1.5, 8, 1.5],
        to: [11.5, 14, 2.4],
        origin: [1.5, 11, 2],
        rotation: [0, -18, 16],
        faces: allFacesUv(0, 0, 16, 10, 0),
      },
      {
        uuid: 'wing_l_lower',
        name: 'wing_l_lower',
        type: 'cube',
        from: [1.5, 3, 1.8],
        to: [8.5, 8.5, 2.5],
        origin: [1.5, 8.5, 2],
        rotation: [0, -14, -10],
        faces: allFacesUv(2, 6, 16, 16, 0),
      },
      {
        uuid: 'wing_r_upper',
        name: 'wing_r_upper',
        type: 'cube',
        from: [-11.5, 8, 1.5],
        to: [-1.5, 14, 2.4],
        origin: [-1.5, 11, 2],
        rotation: [0, 18, -16],
        faces: allFacesUv(0, 0, 16, 10, 0),
      },
      {
        uuid: 'wing_r_lower',
        name: 'wing_r_lower',
        type: 'cube',
        from: [-8.5, 3, 1.8],
        to: [-1.5, 8.5, 2.5],
        origin: [-1.5, 8.5, 2],
        rotation: [0, 14, 10],
        faces: allFacesUv(2, 6, 16, 16, 0),
      },
    ],
    outliner: ['wing_l_upper', 'wing_l_lower', 'wing_r_upper', 'wing_r_lower'],
  };

  // 3. Maple Crown Crest
  const crownPng = encodePixelArtPngDataUri(16, 16, (x, y) => {
    if (y >= 5 && y <= 10 && x >= 6 && x <= 9) return [226, 62, 16, 255];
    if (y <= 2 || y >= 13) return [245, 158, 11, 255];
    return [252, 211, 77, 255];
  });

  const crownModel: NormalizedBbmodel = {
    meta: {format_version: '4.10', model_format: 'free', box_uv: false},
    name: 'Maple Crown Crest',
    resolution: {width: 16, height: 16},
    textures: [{id: '0', name: 'maple_crown_crest.png', source: crownPng, width: 16, height: 16, visible: true}],
    elements: [
      {
        uuid: 'crown_band',
        name: 'crown_band',
        type: 'cube',
        from: [-4.5, 0, -4.5],
        to: [4.5, 2.2, 4.5],
        origin: [0, 0, 0],
        rotation: [0, 0, 0],
        faces: allFacesUv(0, 12, 16, 16, 0),
      },
      {
        uuid: 'crown_front_gem',
        name: 'crown_front_gem',
        type: 'cube',
        from: [-1.2, 2.2, -4.8],
        to: [1.2, 5.2, -3.5],
        origin: [0, 2.2, -4],
        rotation: [-6, 0, 0],
        faces: allFacesUv(5, 5, 11, 11, 0),
      },
      {
        uuid: 'crown_left_spire',
        name: 'crown_left_spire',
        type: 'cube',
        from: [-4.6, 2.2, -1.2],
        to: [-3.3, 4.8, 1.2],
        origin: [-4, 2.2, 0],
        rotation: [0, 0, 8],
        faces: allFacesUv(0, 0, 5, 5, 0),
      },
      {
        uuid: 'crown_right_spire',
        name: 'crown_right_spire',
        type: 'cube',
        from: [3.3, 2.2, -1.2],
        to: [4.6, 4.8, 1.2],
        origin: [4, 2.2, 0],
        rotation: [0, 0, -8],
        faces: allFacesUv(0, 0, 5, 5, 0),
      },
      {
        uuid: 'crown_back_spire',
        name: 'crown_back_spire',
        type: 'cube',
        from: [-1.4, 2.2, 3.4],
        to: [1.4, 4.5, 4.6],
        origin: [0, 2.2, 4],
        rotation: [6, 0, 0],
        faces: allFacesUv(0, 0, 5, 5, 0),
      },
    ],
    outliner: [
      'crown_band',
      'crown_front_gem',
      'crown_left_spire',
      'crown_right_spire',
      'crown_back_spire',
    ],
  };

  return [
    {
      id: 'cos_maple_autumn_cloak',
      slug: 'maple-autumn-cloak',
      name: 'Maple Autumn Cloak',
      category: 'cloaks',
      description:
        'Ember-weave Blockbench cape with crisp gold trim and subtle shoulder clasps synced across 1.8.9 through 1.21.4+.',
      priceShards: 1200,
      priceUsdCents: null,
      compatibility: '1.8.9 – 1.21.4+',
      bbmodelFilename: 'maple-autumn-cloak.bbmodel',
      sortOrder: 10,
      bbmodel: cloakModel,
    },
    {
      id: 'cos_emberlight_wings',
      slug: 'emberlight-wings',
      name: 'Emberlight Wings',
      category: 'wings',
      description:
        'Sculpted dual-layer ember wings crafted for crisp PvP silhouette readability and zero FPS overhead.',
      priceShards: 2400,
      priceUsdCents: null,
      compatibility: '1.8.9 – 1.21.4+',
      bbmodelFilename: 'emberlight-wings.bbmodel',
      sortOrder: 20,
      bbmodel: wingsModel,
    },
    {
      id: 'cos_maple_crown_crest',
      slug: 'maple-crown-crest',
      name: 'Maple Crown Crest',
      category: 'hats',
      description:
        'Royal gold-forged voxel crown topped with a crimson maple emblem synced to your Maple UUID profile.',
      priceShards: 800,
      priceUsdCents: null,
      compatibility: '1.8.9 – 1.21.4+',
      bbmodelFilename: 'maple-crown-crest.bbmodel',
      sortOrder: 30,
      bbmodel: crownModel,
    },
  ];
}
