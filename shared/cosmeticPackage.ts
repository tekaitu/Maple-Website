/**
 * Canonical Maple runtime cosmetic package contract, schema version 1.
 *
 * This is intentionally independent from Blockbench input JSON. The Website owns published
 * packages; renderers consume validated packages and must not infer placement from category.
 */

export const COSMETIC_PACKAGE_SCHEMA = 'maple.cosmetic-package' as const;
export const COSMETIC_PACKAGE_SCHEMA_VERSION = 1 as const;

export const COSMETIC_CATEGORIES = [
  'headwear',
  'facewear',
  'back',
  'shoulder',
  'pet',
  'bodywear',
  'arm_wrist',
  'waist',
  'leg_foot',
  'aura_effect',
  'animated_special',
] as const;
export type CosmeticPackageCategory = (typeof COSMETIC_CATEGORIES)[number];

export const COSMETIC_SUBCATEGORIES = [
  'fitted_hat',
  'head_top',
  'side_headpiece',
  'floating_halo',
  'glasses',
  'mask',
  'cape',
  'wings',
  'backpack',
  'tail',
  'shoulder_companion',
  'shirt',
  'jacket',
  'hoodie',
  'vest',
  'sleeves',
  'gloves',
  'belt',
  'pants',
  'boots',
  'trail',
  'particle_aura',
  'custom',
] as const;
export type CosmeticPackageSubcategory = (typeof COSMETIC_SUBCATEGORIES)[number];

export const COSMETIC_ANCHORS = [
  'head',
  'face',
  'head_top',
  'body',
  'chest',
  'back',
  'left_shoulder',
  'right_shoulder',
  'left_arm',
  'right_arm',
  'left_wrist',
  'right_wrist',
  'waist',
  'left_leg',
  'right_leg',
  'left_foot',
  'right_foot',
  'root',
] as const;
export type CosmeticAnchor = (typeof COSMETIC_ANCHORS)[number];

export const COSMETIC_BEHAVIORS = [
  'static_attachment',
  'animated_attachment',
  'ground_follower',
  'flying_follower',
  'floating_companion',
  'orbiting_companion',
  'shoulder_companion',
  'particle_effect',
  'trail',
  'aura',
  'stationary_companion',
] as const;
export type CosmeticBehaviorType = (typeof COSMETIC_BEHAVIORS)[number];

export type Vec3 = readonly [number, number, number];

export interface CosmeticAssetReference {
  id: string;
  sha256: string;
  byteLength: number;
  contentType: string;
  width?: number;
  height?: number;
}

export interface CosmeticTransform {
  /** Blockbench/model pixels; consumers convert using their version adapter. */
  units: 'model_pixel';
  /** Right, up, back; right-handed; rotations are applied X, then Y, then Z. */
  coordinateSpace: 'anchor_local';
  pivot: Vec3;
  position: Vec3;
  rotationDegrees: Vec3;
  scale: Vec3;
}

export interface CosmeticRenderPolicy {
  layer: 'opaque' | 'cutout' | 'translucent' | 'emissive';
  firstPerson: boolean;
  thirdPerson: boolean;
  multiplayer: boolean;
  armorPolicy: 'allow_under_armor' | 'draw_over_armor' | 'hide_when_armor';
  conflictGroup?: string;
  priority: number;
}

export type CosmeticAnimationState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'swim'
  | 'fly'
  | 'emote';

export interface CosmeticAnimationMapping {
  /** Clip IDs are resolved against the immutable compiled model asset. */
  stateToClip: Partial<Record<CosmeticAnimationState, string>>;
  fallback: 'static' | 'first_clip' | 'idle';
}

export type CosmeticBehavior =
  | {type: 'static_attachment'}
  | {type: 'animated_attachment'}
  | {
      type: 'ground_follower';
      followDistance: number;
      verticalOffset: number;
      maxSpeed: number;
      turnRate: number;
      groundProbeHeight: number;
      maxStepHeight: number;
      teleportDistance: number;
    }
  | {
      type: 'flying_follower';
      followDistance: number;
      verticalOffset: number;
      maxSpeed: number;
      smoothing: number;
    }
  | {
      type: 'floating_companion';
      verticalOffset: number;
      amplitude: number;
      frequencyHz: number;
    }
  | {
      type: 'orbiting_companion';
      radius: number;
      angularSpeedDegreesPerSecond: number;
      height: number;
      phaseDegrees: number;
    }
  | {type: 'shoulder_companion'; side: 'left' | 'right'}
  | {type: 'particle_effect'; assetId: string; maxParticles: number; emissionRate: number}
  | {type: 'trail'; assetId: string; maxSegments: number; lifetimeMs: number; spacing: number}
  | {type: 'aura'; assetId: string; radius: number; height: number; intensity: number}
  | {type: 'stationary_companion'; verticalOffset: number};

export interface CosmeticPackagePart {
  id: string;
  modelAssetId: string;
  textureAssetIds: string[];
  anchor: CosmeticAnchor;
  transform: CosmeticTransform;
  render: CosmeticRenderPolicy;
  behavior: CosmeticBehavior;
  animation?: CosmeticAnimationMapping;
  /** Required for clothing/skin overlays; ignored by other categories. */
  bodyRegion?: 'torso' | 'left_arm' | 'right_arm' | 'left_leg' | 'right_leg' | 'left_foot' | 'right_foot';
}

export interface CosmeticPackageVariant {
  modelAssetId?: string;
  textureAssetIds?: string[];
  transform?: Partial<CosmeticTransform>;
}

export interface CosmeticRuntimePackage {
  schema: typeof COSMETIC_PACKAGE_SCHEMA;
  schemaVersion: typeof COSMETIC_PACKAGE_SCHEMA_VERSION;
  packageVersion: string;
  cosmeticId: string;
  category: CosmeticPackageCategory;
  subcategory: CosmeticPackageSubcategory;
  assets: {
    model: CosmeticAssetReference & {format: 'maple-model-v1'};
    textures: CosmeticAssetReference[];
    preview?: CosmeticAssetReference;
  };
  parts: CosmeticPackagePart[];
  variants: {
    supportedPlayerModels: Array<'classic' | 'slim'>;
    classic?: CosmeticPackageVariant;
    slim?: CosmeticPackageVariant;
  };
  compatibility: {
    supportedMinecraftVersions: string[];
    requiredCapabilities: string[];
  };
  validation: {
    compilerVersion: number;
    sourceSha256: string;
  };
}

export interface CosmeticPackageValidationIssue {
  path: string;
  code: 'type' | 'required' | 'unknown_key' | 'enum' | 'range' | 'format' | 'reference' | 'invariant';
  message: string;
}

export type CosmeticPackageValidationResult =
  | {ok: true; value: CosmeticRuntimePackage}
  | {ok: false; issues: CosmeticPackageValidationIssue[]};

const MAX_SERIALIZED_CODE_UNITS = 1_000_000;
const MAX_ASSETS = 32;
const MAX_PARTS = 32;
const MAX_VECTOR = 256;
const MAX_SCALE = 16;
const MAX_PACKAGE_ID_LENGTH = 96;
const MAX_CLIP_ID_LENGTH = 96;
const SHA256 = /^[a-f0-9]{64}$/;
const ASSET_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9_.+-]{0,63}$/;
const PACKAGE_VERSION = /^(?:[A-Za-z0-9][A-Za-z0-9_.+-]{0,63}|sha256:[a-f0-9]{64})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  issues: CosmeticPackageValidationIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.push({path: `${path}.${key}`, code: 'unknown_key', message: 'Unknown field for package schema version 1.'});
    }
  }
}

function enumValue<const T extends readonly string[]>(
  value: unknown,
  choices: T,
  path: string,
  issues: CosmeticPackageValidationIssue[],
): value is T[number] {
  if (typeof value === 'string' && choices.includes(value)) return true;
  issues.push({path, code: 'enum', message: `Expected one of: ${choices.join(', ')}.`});
  return false;
}

function boundedNumber(
  value: unknown,
  path: string,
  min: number,
  max: number,
  issues: CosmeticPackageValidationIssue[],
): value is number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) return true;
  issues.push({path, code: 'range', message: `Expected a finite number from ${min} to ${max}.`});
  return false;
}

function stringValue(
  value: unknown,
  path: string,
  pattern: RegExp,
  maxLength: number,
  issues: CosmeticPackageValidationIssue[],
): value is string {
  if (typeof value === 'string' && value.length <= maxLength && pattern.test(value)) return true;
  issues.push({path, code: 'format', message: 'Expected a non-empty string with a supported format and length.'});
  return false;
}

function vector(value: unknown, path: string, min: number, max: number, issues: CosmeticPackageValidationIssue[]): value is Vec3 {
  if (!Array.isArray(value) || value.length !== 3) {
    issues.push({path, code: 'type', message: 'Expected a three-number vector.'});
    return false;
  }
  let valid = true;
  value.forEach((component, index) => {
    valid = boundedNumber(component, `${path}[${index}]`, min, max, issues) && valid;
  });
  return valid;
}

function stringList(
  value: unknown,
  path: string,
  maxItems: number,
  pattern: RegExp,
  issues: CosmeticPackageValidationIssue[],
): value is string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    issues.push({path, code: 'range', message: `Expected an array with at most ${maxItems} entries.`});
    return false;
  }
  let valid = true;
  value.forEach((entry, index) => {
    valid = stringValue(entry, `${path}[${index}]`, pattern, 96, issues) && valid;
  });
  return valid;
}

function validateAsset(value: unknown, path: string, issues: CosmeticPackageValidationIssue[]): value is CosmeticAssetReference {
  if (!isRecord(value)) {
    issues.push({path, code: 'type', message: 'Expected an asset reference object.'});
    return false;
  }
  exactKeys(value, ['id', 'sha256', 'byteLength', 'contentType', 'width', 'height', 'format'], path, issues);
  let valid = true;
  valid = stringValue(value.id, `${path}.id`, ASSET_ID, 96, issues) && valid;
  if (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) {
    issues.push({path: `${path}.sha256`, code: 'format', message: 'Expected a lowercase SHA-256 digest.'});
    valid = false;
  }
  valid = boundedNumber(value.byteLength, `${path}.byteLength`, 1, 8 * 1024 * 1024, issues) && valid;
  valid = stringValue(value.contentType, `${path}.contentType`, /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i, 96, issues) && valid;
  for (const key of ['width', 'height'] as const) {
    if (value[key] !== undefined) valid = boundedNumber(value[key], `${path}.${key}`, 1, 8192, issues) && valid;
  }
  if ((value.width === undefined) !== (value.height === undefined)) {
    issues.push({path, code: 'invariant', message: 'Width and height must either both be present or both be absent.'});
    valid = false;
  }
  return valid;
}

function validateTransform(value: unknown, path: string, issues: CosmeticPackageValidationIssue[]): value is CosmeticTransform {
  if (!isRecord(value)) {
    issues.push({path, code: 'type', message: 'Expected a transform object.'});
    return false;
  }
  exactKeys(value, ['units', 'coordinateSpace', 'pivot', 'position', 'rotationDegrees', 'scale'], path, issues);
  let valid = true;
  valid = enumValue(value.units, ['model_pixel'] as const, `${path}.units`, issues) && valid;
  valid = enumValue(value.coordinateSpace, ['anchor_local'] as const, `${path}.coordinateSpace`, issues) && valid;
  valid = vector(value.pivot, `${path}.pivot`, -MAX_VECTOR, MAX_VECTOR, issues) && valid;
  valid = vector(value.position, `${path}.position`, -MAX_VECTOR, MAX_VECTOR, issues) && valid;
  valid = vector(value.rotationDegrees, `${path}.rotationDegrees`, -3600, 3600, issues) && valid;
  valid = vector(value.scale, `${path}.scale`, 0.001, MAX_SCALE, issues) && valid;
  return valid;
}

function validateBehavior(value: unknown, path: string, assetIds: Set<string>, issues: CosmeticPackageValidationIssue[]): value is CosmeticBehavior {
  if (!isRecord(value)) {
    issues.push({path, code: 'type', message: 'Expected a behavior object.'});
    return false;
  }
  const type = value.type;
  if (!enumValue(type, COSMETIC_BEHAVIORS, `${path}.type`, issues)) return false;
  const keys: Record<CosmeticBehaviorType, readonly string[]> = {
    static_attachment: ['type'],
    animated_attachment: ['type'],
    ground_follower: ['type', 'followDistance', 'verticalOffset', 'maxSpeed', 'turnRate', 'groundProbeHeight', 'maxStepHeight', 'teleportDistance'],
    flying_follower: ['type', 'followDistance', 'verticalOffset', 'maxSpeed', 'smoothing'],
    floating_companion: ['type', 'verticalOffset', 'amplitude', 'frequencyHz'],
    orbiting_companion: ['type', 'radius', 'angularSpeedDegreesPerSecond', 'height', 'phaseDegrees'],
    shoulder_companion: ['type', 'side'],
    particle_effect: ['type', 'assetId', 'maxParticles', 'emissionRate'],
    trail: ['type', 'assetId', 'maxSegments', 'lifetimeMs', 'spacing'],
    aura: ['type', 'assetId', 'radius', 'height', 'intensity'],
    stationary_companion: ['type', 'verticalOffset'],
  };
  exactKeys(value, keys[type], path, issues);
  let valid = true;
  const ranges: Partial<Record<CosmeticBehaviorType, Record<string, [number, number]>>> = {
    ground_follower: {followDistance: [0, 64], verticalOffset: [-64, 64], maxSpeed: [0.01, 32], turnRate: [0.01, 1440], groundProbeHeight: [0.1, 32], maxStepHeight: [0, 8], teleportDistance: [1, 128]},
    flying_follower: {followDistance: [0, 64], verticalOffset: [-64, 64], maxSpeed: [0.01, 32], smoothing: [0, 1]},
    floating_companion: {verticalOffset: [-64, 64], amplitude: [0, 16], frequencyHz: [0, 8]},
    orbiting_companion: {radius: [0, 64], angularSpeedDegreesPerSecond: [-1440, 1440], height: [-64, 64], phaseDegrees: [-3600, 3600]},
    particle_effect: {maxParticles: [1, 256], emissionRate: [0, 128]},
    trail: {maxSegments: [1, 256], lifetimeMs: [16, 60_000], spacing: [0.01, 32]},
    aura: {radius: [0.01, 32], height: [0.01, 64], intensity: [0, 1]},
    stationary_companion: {verticalOffset: [-64, 64]},
  };
  for (const [key, [min, max]] of Object.entries(ranges[type] ?? {})) {
    valid = boundedNumber(value[key], `${path}.${key}`, min, max, issues) && valid;
  }
  if (type === 'shoulder_companion') {
    valid = enumValue(value.side, ['left', 'right'] as const, `${path}.side`, issues) && valid;
  }
  if (type === 'particle_effect' || type === 'trail' || type === 'aura') {
    if (typeof value.assetId !== 'string' || !assetIds.has(value.assetId)) {
      issues.push({path: `${path}.assetId`, code: 'reference', message: 'Behavior assetId must reference a declared package asset.'});
      valid = false;
    }
  }
  return valid;
}

function validateAnimation(value: unknown, path: string, issues: CosmeticPackageValidationIssue[]): value is CosmeticAnimationMapping {
  if (!isRecord(value)) {
    issues.push({path, code: 'type', message: 'Expected an animation mapping object.'});
    return false;
  }
  exactKeys(value, ['stateToClip', 'fallback'], path, issues);
  let valid = true;
  valid = enumValue(value.fallback, ['static', 'first_clip', 'idle'] as const, `${path}.fallback`, issues) && valid;
  if (!isRecord(value.stateToClip)) {
    issues.push({path: `${path}.stateToClip`, code: 'type', message: 'Expected a state-to-clip object.'});
    return false;
  }
  const allowedStates: readonly string[] = ['idle', 'walk', 'run', 'jump', 'swim', 'fly', 'emote'];
  for (const [state, clipId] of Object.entries(value.stateToClip)) {
    if (!allowedStates.includes(state)) {
      issues.push({path: `${path}.stateToClip.${state}`, code: 'enum', message: 'Unknown animation state.'});
      valid = false;
    }
    valid = stringValue(clipId, `${path}.stateToClip.${state}`, ASSET_ID, MAX_CLIP_ID_LENGTH, issues) && valid;
  }
  return valid;
}

function validateRender(value: unknown, path: string, issues: CosmeticPackageValidationIssue[]): value is CosmeticRenderPolicy {
  if (!isRecord(value)) {
    issues.push({path, code: 'type', message: 'Expected a render policy object.'});
    return false;
  }
  exactKeys(value, ['layer', 'firstPerson', 'thirdPerson', 'multiplayer', 'armorPolicy', 'conflictGroup', 'priority'], path, issues);
  let valid = true;
  valid = enumValue(value.layer, ['opaque', 'cutout', 'translucent', 'emissive'] as const, `${path}.layer`, issues) && valid;
  valid = enumValue(value.armorPolicy, ['allow_under_armor', 'draw_over_armor', 'hide_when_armor'] as const, `${path}.armorPolicy`, issues) && valid;
  for (const key of ['firstPerson', 'thirdPerson', 'multiplayer'] as const) {
    if (typeof value[key] !== 'boolean') {
      issues.push({path: `${path}.${key}`, code: 'type', message: 'Expected a boolean.'});
      valid = false;
    }
  }
  valid = boundedNumber(value.priority, `${path}.priority`, -1000, 1000, issues) && valid;
  if (value.conflictGroup !== undefined) valid = stringValue(value.conflictGroup, `${path}.conflictGroup`, ASSET_ID, 96, issues) && valid;
  if (value.firstPerson === false && value.thirdPerson === false) {
    issues.push({path, code: 'invariant', message: 'At least one of firstPerson or thirdPerson must be true.'});
    valid = false;
  }
  return valid;
}

function validateVariant(value: unknown, path: string, assetIds: Set<string>, issues: CosmeticPackageValidationIssue[]): boolean {
  if (!isRecord(value)) {
    issues.push({path, code: 'type', message: 'Expected a player-model variant object.'});
    return false;
  }
  exactKeys(value, ['modelAssetId', 'textureAssetIds', 'transform'], path, issues);
  let valid = true;
  if (value.modelAssetId !== undefined && (typeof value.modelAssetId !== 'string' || !assetIds.has(value.modelAssetId))) {
    issues.push({path: `${path}.modelAssetId`, code: 'reference', message: 'Variant modelAssetId must reference a declared package asset.'});
    valid = false;
  }
  if (value.textureAssetIds !== undefined) {
    valid = stringList(value.textureAssetIds, `${path}.textureAssetIds`, MAX_ASSETS, ASSET_ID, issues) && valid;
    if (Array.isArray(value.textureAssetIds)) {
      value.textureAssetIds.forEach((id, index) => {
        if (!assetIds.has(String(id))) {
          issues.push({path: `${path}.textureAssetIds[${index}]`, code: 'reference', message: 'Texture ID must reference a declared package asset.'});
          valid = false;
        }
      });
    }
  }
  if (value.transform !== undefined) {
    if (!isRecord(value.transform)) {
      issues.push({path: `${path}.transform`, code: 'type', message: 'Expected a transform override object.'});
      valid = false;
    } else {
      exactKeys(value.transform, ['units', 'coordinateSpace', 'pivot', 'position', 'rotationDegrees', 'scale'], `${path}.transform`, issues);
      if (value.transform.units !== undefined) valid = enumValue(value.transform.units, ['model_pixel'] as const, `${path}.transform.units`, issues) && valid;
      if (value.transform.coordinateSpace !== undefined) valid = enumValue(value.transform.coordinateSpace, ['anchor_local'] as const, `${path}.transform.coordinateSpace`, issues) && valid;
      for (const key of ['pivot', 'position'] as const) {
        if (value.transform[key] !== undefined) valid = vector(value.transform[key], `${path}.transform.${key}`, -MAX_VECTOR, MAX_VECTOR, issues) && valid;
      }
      if (value.transform.rotationDegrees !== undefined) valid = vector(value.transform.rotationDegrees, `${path}.transform.rotationDegrees`, -3600, 3600, issues) && valid;
      if (value.transform.scale !== undefined) valid = vector(value.transform.scale, `${path}.transform.scale`, 0.001, MAX_SCALE, issues) && valid;
    }
  }
  return valid;
}

function validatePart(value: unknown, path: string, assetIds: Set<string>, issues: CosmeticPackageValidationIssue[]): value is CosmeticPackagePart {
  if (!isRecord(value)) {
    issues.push({path, code: 'type', message: 'Expected a package part object.'});
    return false;
  }
  exactKeys(value, ['id', 'modelAssetId', 'textureAssetIds', 'anchor', 'transform', 'render', 'behavior', 'animation', 'bodyRegion'], path, issues);
  let valid = true;
  valid = stringValue(value.id, `${path}.id`, ASSET_ID, 96, issues) && valid;
  if (typeof value.modelAssetId !== 'string' || !assetIds.has(value.modelAssetId)) {
    issues.push({path: `${path}.modelAssetId`, code: 'reference', message: 'modelAssetId must reference the package model asset.'});
    valid = false;
  }
  valid = stringList(value.textureAssetIds, `${path}.textureAssetIds`, MAX_ASSETS, ASSET_ID, issues) && valid;
  if (Array.isArray(value.textureAssetIds)) {
    value.textureAssetIds.forEach((id, index) => {
      if (!assetIds.has(String(id))) {
        issues.push({path: `${path}.textureAssetIds[${index}]`, code: 'reference', message: 'Texture ID must reference a declared package asset.'});
        valid = false;
      }
    });
  }
  valid = enumValue(value.anchor, COSMETIC_ANCHORS, `${path}.anchor`, issues) && valid;
  valid = validateTransform(value.transform, `${path}.transform`, issues) && valid;
  valid = validateRender(value.render, `${path}.render`, issues) && valid;
  valid = validateBehavior(value.behavior, `${path}.behavior`, assetIds, issues) && valid;
  if (value.animation !== undefined) valid = validateAnimation(value.animation, `${path}.animation`, issues) && valid;
  if (value.bodyRegion !== undefined) {
    valid = enumValue(value.bodyRegion, ['torso', 'left_arm', 'right_arm', 'left_leg', 'right_leg', 'left_foot', 'right_foot'] as const, `${path}.bodyRegion`, issues) && valid;
  }
  if (value.behavior && isRecord(value.behavior) && value.behavior.type === 'animated_attachment' && value.animation === undefined) {
    issues.push({path: `${path}.animation`, code: 'required', message: 'Animated attachments require a state-to-clip mapping.'});
    valid = false;
  }
  return valid;
}

/** Validates untrusted draft or API data and returns a typed package only when all invariants pass. */
export function validateCosmeticRuntimePackage(raw: unknown): CosmeticPackageValidationResult {
  const issues: CosmeticPackageValidationIssue[] = [];
  let encoded: string;
  try {
    encoded = JSON.stringify(raw);
  } catch {
    return {ok: false, issues: [{path: '$', code: 'type', message: 'Package must be JSON serializable.'}]};
  }
  if (encoded === undefined || encoded.length > MAX_SERIALIZED_CODE_UNITS) {
    return {ok: false, issues: [{path: '$', code: 'range', message: `Package JSON must be at most ${MAX_SERIALIZED_CODE_UNITS} UTF-16 code units.`}]};
  }
  if (!isRecord(raw)) return {ok: false, issues: [{path: '$', code: 'type', message: 'Expected a package object.'}]};

  exactKeys(raw, ['schema', 'schemaVersion', 'packageVersion', 'cosmeticId', 'category', 'subcategory', 'assets', 'parts', 'variants', 'compatibility', 'validation'], '$', issues);
  if (raw.schema !== COSMETIC_PACKAGE_SCHEMA) issues.push({path: '$.schema', code: 'format', message: `Expected ${COSMETIC_PACKAGE_SCHEMA}.`});
  if (raw.schemaVersion !== COSMETIC_PACKAGE_SCHEMA_VERSION) issues.push({path: '$.schemaVersion', code: 'enum', message: 'Unsupported package schema version.'});
  stringValue(raw.packageVersion, '$.packageVersion', PACKAGE_VERSION, 72, issues);
  stringValue(raw.cosmeticId, '$.cosmeticId', /^[A-Za-z0-9][A-Za-z0-9_-]*$/, MAX_PACKAGE_ID_LENGTH, issues);
  enumValue(raw.category, COSMETIC_CATEGORIES, '$.category', issues);
  enumValue(raw.subcategory, COSMETIC_SUBCATEGORIES, '$.subcategory', issues);

  const assetIds = new Set<string>();
  const assets = raw.assets;
  if (!isRecord(assets)) {
    issues.push({path: '$.assets', code: 'type', message: 'Expected an assets object.'});
  } else {
    exactKeys(assets, ['model', 'textures', 'preview'], '$.assets', issues);
    const model = assets.model;
    if (validateAsset(model, '$.assets.model', issues)) {
      assetIds.add(model.id);
      if (!isRecord(model) || model.format !== 'maple-model-v1') {
        issues.push({path: '$.assets.model.format', code: 'enum', message: 'Expected maple-model-v1.'});
      }
    }
    if (!Array.isArray(assets.textures) || assets.textures.length > MAX_ASSETS) {
      issues.push({path: '$.assets.textures', code: 'range', message: `Expected at most ${MAX_ASSETS} texture references.`});
    } else {
      assets.textures.forEach((asset, index) => {
        if (validateAsset(asset, `$.assets.textures[${index}]`, issues)) {
          if (assetIds.has(asset.id)) issues.push({path: `$.assets.textures[${index}].id`, code: 'invariant', message: 'Asset IDs must be unique.'});
          assetIds.add(asset.id);
        }
      });
    }
    if (assets.preview !== undefined && validateAsset(assets.preview, '$.assets.preview', issues)) {
      if (assetIds.has(assets.preview.id)) issues.push({path: '$.assets.preview.id', code: 'invariant', message: 'Asset IDs must be unique.'});
      assetIds.add(assets.preview.id);
    }
  }

  if (!Array.isArray(raw.parts) || raw.parts.length < 1 || raw.parts.length > MAX_PARTS) {
    issues.push({path: '$.parts', code: 'range', message: `Expected 1 to ${MAX_PARTS} package parts.`});
  } else {
    const partIds = new Set<string>();
    raw.parts.forEach((part, index) => {
      const partValid = validatePart(part, `$.parts[${index}]`, assetIds, issues);
      if (partValid && partIds.has(part.id)) {
        issues.push({path: `$.parts[${index}].id`, code: 'invariant', message: 'Part IDs must be unique.'});
      }
      if (raw.category === 'bodywear' && (!isRecord(part) || part.bodyRegion === undefined)) {
        issues.push({path: `$.parts[${index}].bodyRegion`, code: 'required', message: 'Bodywear parts must name the body region they cover.'});
      }
      if (isRecord(part) && typeof part.id === 'string') partIds.add(part.id);
    });
  }

  const variants = raw.variants;
  if (!isRecord(variants)) {
    issues.push({path: '$.variants', code: 'type', message: 'Expected a variants object.'});
  } else {
    exactKeys(variants, ['supportedPlayerModels', 'classic', 'slim'], '$.variants', issues);
    if (!Array.isArray(variants.supportedPlayerModels) || variants.supportedPlayerModels.length < 1 || variants.supportedPlayerModels.some((v) => v !== 'classic' && v !== 'slim')) {
      issues.push({path: '$.variants.supportedPlayerModels', code: 'enum', message: 'Expected a non-empty list containing only classic and/or slim.'});
    }
    for (const key of ['classic', 'slim'] as const) {
      if (variants[key] !== undefined) validateVariant(variants[key], `$.variants.${key}`, assetIds, issues);
    }
    if (Array.isArray(variants.supportedPlayerModels)) {
      if (new Set(variants.supportedPlayerModels).size !== variants.supportedPlayerModels.length) {
        issues.push({path: '$.variants.supportedPlayerModels', code: 'invariant', message: 'Player model variants must be unique.'});
      }
      for (const key of ['classic', 'slim'] as const) {
        if (variants[key] !== undefined && !variants.supportedPlayerModels.includes(key)) {
          issues.push({path: `$.variants.${key}`, code: 'invariant', message: `The ${key} variant must be listed as supported.`});
        }
      }
    }
  }

  const compatibility = raw.compatibility;
  if (!isRecord(compatibility)) {
    issues.push({path: '$.compatibility', code: 'type', message: 'Expected a compatibility object.'});
  } else {
    exactKeys(compatibility, ['supportedMinecraftVersions', 'requiredCapabilities'], '$.compatibility', issues);
    stringList(compatibility.supportedMinecraftVersions, '$.compatibility.supportedMinecraftVersions', 32, VERSION, issues);
    stringList(compatibility.requiredCapabilities, '$.compatibility.requiredCapabilities', 64, /^[a-z][a-z0-9_.:-]{0,95}$/, issues);
  }

  const validation = raw.validation;
  if (!isRecord(validation)) {
    issues.push({path: '$.validation', code: 'type', message: 'Expected a validation metadata object.'});
  } else {
    exactKeys(validation, ['compilerVersion', 'sourceSha256'], '$.validation', issues);
    boundedNumber(validation.compilerVersion, '$.validation.compilerVersion', 1, 1_000_000, issues);
    if (typeof validation.sourceSha256 !== 'string' || !SHA256.test(validation.sourceSha256)) {
      issues.push({path: '$.validation.sourceSha256', code: 'format', message: 'Expected a lowercase SHA-256 digest.'});
    }
  }

  if (issues.length > 0) return {ok: false, issues};
  // Return a detached JSON value so a caller cannot mutate an already validated draft in place.
  return {ok: true, value: JSON.parse(encoded) as CosmeticRuntimePackage};
}

/**
 * The pinned Maple-UI v1 renderer currently consumes one static attachment, one atlas, and no
 * first-person or per-player variants. Keep the broader schema validator available for future
 * versions, but refuse to publish v1 packages whose extra fields the shipped renderer ignores.
 */
export function validateCosmeticRuntimePackageForMapleUiV1(raw: unknown): CosmeticPackageValidationResult {
  const parsed = validateCosmeticRuntimePackage(raw);
  if (!parsed.ok) return parsed;

  const {value} = parsed;
  const issues: CosmeticPackageValidationIssue[] = [];
  if (value.assets.textures.length !== 1) {
    issues.push({path: '$.assets.textures', code: 'invariant', message: 'Maple-UI runtime v1 requires exactly one texture atlas.'});
  }
  if (value.parts.length !== 1) {
    issues.push({path: '$.parts', code: 'invariant', message: 'Maple-UI runtime v1 requires exactly one configured attachment part.'});
  }
  for (const [index, part] of value.parts.entries()) {
    if (part.behavior.type !== 'static_attachment') {
      issues.push({path: `$.parts[${index}].behavior`, code: 'invariant', message: 'Maple-UI runtime v1 only renders static attachments.'});
    }
    if (part.animation !== undefined) {
      issues.push({path: `$.parts[${index}].animation`, code: 'invariant', message: 'Maple-UI runtime v1 does not apply package animation mappings.'});
    }
    if (part.render.firstPerson) {
      issues.push({path: `$.parts[${index}].render.firstPerson`, code: 'invariant', message: 'Maple-UI runtime v1 does not render cosmetics in first person.'});
    }
    if (part.render.priority !== 0 || part.render.conflictGroup !== undefined) {
      issues.push({path: `$.parts[${index}].render`, code: 'invariant', message: 'Maple-UI runtime v1 does not apply render priority or conflict groups.'});
    }
  }
  if (value.variants.supportedPlayerModels.length !== 2 ||
    !value.variants.supportedPlayerModels.includes('classic') ||
    !value.variants.supportedPlayerModels.includes('slim') ||
    value.variants.classic !== undefined || value.variants.slim !== undefined) {
    issues.push({path: '$.variants', code: 'invariant', message: 'Maple-UI runtime v1 uses one shared model for Classic and Slim players and does not apply variant overrides.'});
  }

  return issues.length > 0 ? {ok: false, issues} : parsed;
}
