export type CosmeticCategory =
  | 'cloaks'
  | 'wings'
  | 'hats'
  | 'back_items'
  | 'nametags'
  | 'pets'
  | 'other';

export const COSMETIC_CATEGORY_LABELS: Record<CosmeticCategory, string> = {
  cloaks: 'Cloaks & Capes',
  wings: 'Wings & Auras',
  hats: 'Hats & Crowns',
  back_items: 'Back Items',
  nametags: 'Nametags & Emblems',
  pets: 'Companions & Pets',
  other: 'Custom Cosmetics',
};

export const VALID_COSMETIC_CATEGORIES = new Set<CosmeticCategory>([
  'cloaks',
  'wings',
  'hats',
  'back_items',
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
  /** Kept intact for clients that support Blockbench keyframes. */
  animations?: Array<Record<string, unknown>>;
}

export interface BbmodelSummary {
  cubeCount: number;
  textureCount: number;
  resolution: {width: number; height: number};
  dimensions: {width: number; height: number; depth: number};
}

export const SUPPORTED_COSMETIC_MODEL_FORMATS = ['bbmodel'] as const;
export type SupportedCosmeticModelFormat = (typeof SUPPORTED_COSMETIC_MODEL_FORMATS)[number];

export type CosmeticStorageBackend = 'database' | 'r2' | 'hybrid';

export interface CosmeticAnimationMetadataDto {
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  frameTimeMs: number;
  frameDelaysMs?: number[];
  loop?: boolean;
}

export interface CosmeticTextureAssetDto {
  index: number;
  id: string;
  name: string;
  contentType: string;
  byteLength: number;
  sha256: string;
  url: string;
  storageKey?: string | null;
  animated?: boolean;
  width: number | null;
  height: number | null;
}

export interface BbmodelCompatibilityWarning {
  code:
    | 'animations_partial'
    | 'non_cube_helpers_skipped'
    | 'mesh_elements_partial'
    | 'missing_texture_source'
    | 'high_complexity'
    | 'unused_display_transforms';
  severity: 'info' | 'warning';
  message: string;
}

export interface StoreCosmeticDto {
  id: string;
  slug: string;
  name: string;
  category: CosmeticCategory;
  description: string;
  priceShards: number;
  originalPriceShards?: number | null;
  priceUsdCents: number | null;
  originalPriceUsdCents?: number | null;
  discountPercent?: number | null;
  bbmodel: NormalizedBbmodel;
  bbmodelFilename: string;
  cubeCount: number;
  textureCount: number;
  compatibility: string;
  compatibilityWarnings?: BbmodelCompatibilityWarning[];
  tebexPackageId: string | null;
  isPublished: boolean;
  isArchived?: boolean;
  archivedAtIso?: string | null;
  previewImageUrl?: string | null;
  previewUrl?: string | null;
  thumbnailUrl?: string | null;
  thumbnailSha256?: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationSpriteSha256?: string | null;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  storageBackend?: CosmeticStorageBackend;
  modelStorageKey?: string | null;
  r2SyncedAtIso?: string | null;
  sortOrder: number;
  modelFormat?: SupportedCosmeticModelFormat;
  assetVersion?: string;
  modelUrl?: string;
  modelSha256?: string;
  /** Active immutable Maple runtime package revision, when one has been published. */
  runtimePackageVersion?: string | null;
  textureUrl?: string | null;
  textureSha256?: string | null;
  textures?: CosmeticTextureAssetDto[];
  createdAtIso: string;
  updatedAtIso: string;
  // Phase 2 management fields (optional for backwards compatibility with older payloads)
  isFree?: boolean;
  priceCurrency?: 'LEAF' | 'USD' | 'FREE';
  promoPriceShards?: number | null;
  promoPriceUsdCents?: number | null;
  promoStartsAtIso?: string | null;
  promoEndsAtIso?: string | null;
  purchaseEnabled?: boolean;
  giftable?: boolean;
  availabilityMode?: 'unlimited' | 'limited';
  maxTotalPurchases?: number | null;
  purchasesCount?: number;
  maxPurchasesPerAccount?: number;
  maxTotalClaims?: number | null;
  claimsCount?: number;
  autoCloseAtLimit?: boolean;
  manuallyDisabled?: boolean;
  publishStartsAtIso?: string | null;
  publishEndsAtIso?: string | null;
  claimStartsAtIso?: string | null;
  claimEndsAtIso?: string | null;
  equippable?: boolean;
  allowDuplicateOwnership?: boolean;
  ownershipDurationType?: 'permanent' | 'time_limited';
  ownershipDurationDays?: number | null;
  retainAfterCampaignEnd?: boolean;
  staffNotes?: string;
  // Independent distribution & free-claim fields (decoupled from store listing & pricing)
  visibilityMode?: 'public' | 'unlisted' | 'hidden';
  claimEnabled?: boolean;
  claimEligibilityMode?: 'everyone' | 'restricted';
  claimRequireVerifiedMinecraft?: boolean;
  claimAllowedUserIds?: string[];
  claimAllowedMinecraftUuids?: string[];
  maxClaimsPerAccount?: number;
  autoGrantEnabled?: boolean;
  publicClaimEnabled?: boolean;
  claimVisibility?: 'public' | 'targeted';
  claimAllowedRoles?: string[];
  claimAllowedUuids?: string[];
  claimRequireVerifiedMc?: boolean;
  claimRequireMaplePlus?: boolean;
  autoGrantOnEligible?: boolean;
  storeListed?: boolean;
  distributionState?: {
    mode: 'owned' | 'free_claim' | 'purchase' | 'unavailable';
    source: 'owned' | 'direct_free' | 'campaign' | 'purchase' | 'unavailable';
    isFreeDisplay: boolean;
    canClaimFree: boolean;
    canPurchase: boolean;
    requiresCheckout: boolean;
    requiresSignIn: boolean;
    requiresMinecraftLink: boolean;
    priceLabel: string;
    actionLabel: string;
    statusBadge: string;
    reason: string | null;
    message: string | null;
    campaignId: string | null;
    autoGrantOnEligible: boolean;
    remainingClaims: number | null;
    remainingPurchases: number | null;
  } | null;
  activeClaimCampaign?: {
    id: string;
    cosmeticId: string;
    name: string;
    description: string;
    status: 'draft' | 'active' | 'paused' | 'closed' | 'ended';
    effectiveStatus: 'upcoming' | 'active' | 'paused' | 'sold_out' | 'ended' | 'closed' | 'draft';
    visibility: 'public' | 'targeted';
    maxTotalClaims: number | null;
    claimedCount: number;
    remainingCount: number | null;
    perAccountLimit: number;
    startsAtIso: string | null;
    endsAtIso: string | null;
    autoCloseAtLimit: boolean;
    requiredRole: string | null;
    requireVerifiedMinecraft: boolean;
    requireMaplePlus: boolean;
    retainAfterEnd: boolean;
    emergencyPaused: boolean;
    userEligible?: boolean;
    userAlreadyClaimed?: boolean;
    userRejectionReason?: string | null;
    userRejectionMessage?: string | null;
  } | null;
}

export function computeCosmeticDiscountPercent(params: {
  priceUsdCents: number | null | undefined;
  originalPriceUsdCents?: number | null;
  priceShards: number;
  originalPriceShards?: number | null;
}): number | null {
  const {priceUsdCents, originalPriceUsdCents, priceShards, originalPriceShards} = params;
  if (
    typeof priceUsdCents === 'number' &&
    typeof originalPriceUsdCents === 'number' &&
    priceUsdCents > 0 &&
    originalPriceUsdCents > priceUsdCents
  ) {
    const pct = Math.round(((originalPriceUsdCents - priceUsdCents) / originalPriceUsdCents) * 100);
    return pct >= 1 && pct <= 99 ? pct : null;
  }
  if (
    typeof originalPriceShards === 'number' &&
    priceShards > 0 &&
    originalPriceShards > priceShards
  ) {
    const pct = Math.round(((originalPriceShards - priceShards) / originalPriceShards) * 100);
    return pct >= 1 && pct <= 99 ? pct : null;
  }
  return null;
}

const MAX_BBMODEL_JSON_CHARS = 8_000_000;
const MAX_ANIMATION_SECONDS = 86_400;
const MAX_ANIMATION_NODES = 100_000;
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
  let inputJson: string | undefined;
  try {
    inputJson = typeof rawInput === 'string' ? rawInput.replace(/^\uFEFF/, '').trim() : JSON.stringify(rawInput);
  } catch {
    return {ok: false, error: 'Invalid .bbmodel file: model data must be JSON-safe.'};
  }
  if (!inputJson) return {ok: false, error: 'Invalid .bbmodel file: unable to parse JSON.'};
  if (inputJson.length > MAX_BBMODEL_JSON_CHARS) {
    return {ok: false, error: 'Model file exceeds 8 MB maximum .bbmodel JSON size.'};
  }

  let parsed: unknown;
  try {
    // Object inputs pass through the same bounded JSON representation as uploaded strings.
    parsed = JSON.parse(inputJson);
  } catch {
    return {ok: false, error: 'Invalid .bbmodel file: unable to parse JSON.'};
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

  if (obj.animations !== undefined && !Array.isArray(obj.animations)) {
    return {ok: false, error: 'Blockbench animations must be an array.'};
  }
  const rawAnimations = Array.isArray(obj.animations) ? obj.animations : [];
  if (rawAnimations.length > 128) {
    return {ok: false, error: 'Model cannot contain more than 128 Blockbench animations.'};
  }
  const animations: Array<Record<string, unknown>> = [];
  let animationKeyframes = 0;
  let animationNodes = 0;
  for (const candidate of rawAnimations) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return {ok: false, error: 'Blockbench animation entries must be objects.'};
    }
    const animation = candidate as Record<string, unknown>;
    if (
      animation.length !== undefined &&
      (typeof animation.length !== 'number' ||
        !Number.isFinite(animation.length) ||
        animation.length < 0 ||
        animation.length > MAX_ANIMATION_SECONDS)
    ) {
      return {ok: false, error: 'Blockbench animation length must be a finite value between 0 and 24 hours.'};
    }
    if (
      animation.loop !== undefined &&
      animation.loop !== true &&
      animation.loop !== false &&
      animation.loop !== 'once' &&
      animation.loop !== 'loop' &&
      animation.loop !== 'hold'
    ) {
      return {ok: false, error: 'Blockbench animation loop mode is invalid.'};
    }
    if (animation.animators !== undefined && (!animation.animators || typeof animation.animators !== 'object' || Array.isArray(animation.animators))) {
      return {ok: false, error: 'Blockbench animation animators must be an object.'};
    }
    if (
      animation.animators &&
      Object.values(animation.animators as Record<string, unknown>).some(
        (animator) => !animator || typeof animator !== 'object' || Array.isArray(animator),
      )
    ) {
      return {ok: false, error: 'Blockbench animation animator entries must be objects.'};
    }
    if (animation.effects !== undefined && (!animation.effects || typeof animation.effects !== 'object' || Array.isArray(animation.effects))) {
      return {ok: false, error: 'Blockbench animation effects must be an object.'};
    }
    // Walk iteratively: input is already capped at 8 MB, and this also avoids recursion on hostile JSON.
    const pending: Array<{value: unknown; depth: number}> = [{value: candidate, depth: 0}];
    while (pending.length) {
      const current = pending.pop()!;
      animationNodes += 1;
      if (animationNodes > MAX_ANIMATION_NODES) {
        return {ok: false, error: 'Blockbench animation data contains too many values.'};
      }
      if (current.depth > 64) return {ok: false, error: 'Blockbench animation data is nested too deeply.'};
      if (Array.isArray(current.value)) {
        for (const value of current.value) {
          if (value && typeof value === 'object') pending.push({value, depth: current.depth + 1});
        }
      } else if (current.value && typeof current.value === 'object') {
        const currentObject = current.value as Record<string, unknown>;
        for (const [key, value] of Object.entries(currentObject)) {
          if (key === 'keyframes') {
            if (!Array.isArray(value)) return {ok: false, error: 'Blockbench keyframes must be an array.'};
            animationKeyframes += value.length;
            if (animationKeyframes > 20_000) {
              return {ok: false, error: 'Model cannot contain more than 20,000 Blockbench animation keyframes.'};
            }
            for (const [index, keyframe] of value.entries()) {
              if (!keyframe || typeof keyframe !== 'object' || Array.isArray(keyframe)) {
                return {ok: false, error: `Blockbench keyframe #${index + 1} must be an object.`};
              }
              const frame = keyframe as Record<string, unknown>;
              if (
                typeof frame.time !== 'number' ||
                !Number.isFinite(frame.time) ||
                frame.time < 0 ||
                frame.time > MAX_ANIMATION_SECONDS
              ) {
                return {ok: false, error: `Blockbench keyframe #${index + 1} has an invalid time.`};
              }
              if (
                frame.channel !== undefined &&
                (typeof frame.channel !== 'string' || frame.channel.length > 64)
              ) {
                return {ok: false, error: `Blockbench keyframe #${index + 1} has an invalid channel.`};
              }
              if (
                frame.interpolation !== undefined &&
                (typeof frame.interpolation !== 'string' || frame.interpolation.length > 64)
              ) {
                return {ok: false, error: `Blockbench keyframe #${index + 1} has an invalid interpolation.`};
              }
              if (
                !Array.isArray(frame.data_points) ||
                frame.data_points.length > 16 ||
                frame.data_points.some((point) => !point || typeof point !== 'object' || Array.isArray(point))
              ) {
                return {ok: false, error: `Blockbench keyframe #${index + 1} has invalid data points.`};
              }
            }
          }
          if (value && typeof value === 'object') pending.push({value, depth: current.depth + 1});
        }
      }
    }
    animations.push(animation);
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
    ...(animations.length ? {animations} : {}),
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

export function inspectBbmodelCompatibilityWarnings(
  rawInput: unknown,
  normalizedModel?: NormalizedBbmodel,
): BbmodelCompatibilityWarning[] {
  const warnings: BbmodelCompatibilityWarning[] = [];
  let rawObj: Record<string, unknown> | null = null;
  if (typeof rawInput === 'string') {
    try {
      const parsed = JSON.parse(rawInput.replace(/^\uFEFF/, '').trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rawObj = parsed as Record<string, unknown>;
      }
    } catch {
      rawObj = null;
    }
  } else if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    rawObj = rawInput as Record<string, unknown>;
  }

  if (rawObj && Array.isArray(rawObj.animations) && rawObj.animations.length > 0) {
    warnings.push({
      code: 'animations_partial',
      severity: 'warning',
      message: `Contains ${rawObj.animations.length} Blockbench keyframe animation(s). Launcher previews can play pet model keyframes; the Website viewer, other launcher categories and current in-game renderer show static geometry.`,
    });
  }

  if (rawObj && Array.isArray(rawObj.elements)) {
    const skippedCount = rawObj.elements.filter((el) => {
      if (!el || typeof el !== 'object') return false;
      const t = String((el as Record<string, unknown>).type ?? 'cube')
        .trim()
        .toLowerCase();
      return t !== 'cube' && t !== 'mesh';
    }).length;
    if (skippedCount > 0) {
      warnings.push({
        code: 'non_cube_helpers_skipped',
        severity: 'info',
        message: `Contains ${skippedCount} non-geometry helper node(s) (locators/null objects) that are omitted from rendered meshes.`,
      });
    }
  }

  if (rawObj && rawObj.display && typeof rawObj.display === 'object' && Object.keys(rawObj.display).length > 0) {
    warnings.push({
      code: 'unused_display_transforms',
      severity: 'info',
      message: 'Includes Blockbench item display transforms which do not alter cosmetic anchor positioning in-client.',
    });
  }

  const model = normalizedModel;
  if (model) {
    const meshCount = model.elements.filter((el) => el.type === 'mesh').length;
    if (meshCount > 0) {
      warnings.push({
        code: 'mesh_elements_partial',
        severity: 'warning',
        message: `Uses ${meshCount} freeform mesh element(s); web viewer renders triangulated preview, verify in-client Fabric renderer support.`,
      });
    }
    const missingTextures = model.textures.filter((t) => !t.source || !t.source.trim()).length;
    if (model.textures.length === 0 || missingTextures > 0) {
      warnings.push({
        code: 'missing_texture_source',
        severity: 'warning',
        message:
          model.textures.length === 0
            ? 'No embedded textures detected; upload a PNG/WebP texture or the model will render untextured.'
            : `${missingTextures} of ${model.textures.length} texture slot(s) lack embedded image data.`,
      });
    }
    if (model.elements.length > 350 || model.textures.length > 8) {
      warnings.push({
        code: 'high_complexity',
        severity: 'warning',
        message: `High element/texture count (${model.elements.length} elements, ${model.textures.length} textures) may reduce FPS on lower-end clients.`,
      });
    }
  }

  return warnings;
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
