import assert from 'node:assert/strict';
import test from 'node:test';
import {validateCosmeticRuntimePackage} from '../shared/cosmeticPackage.ts';

const hash = 'a'.repeat(64);

function packageDraft() {
  return {
    schema: 'maple.cosmetic-package',
    schemaVersion: 1,
    packageVersion: 'sha256:' + hash,
    cosmeticId: 'maple_hat_01',
    category: 'headwear',
    subcategory: 'head_top',
    assets: {
      model: {id: 'model', format: 'maple-model-v1', sha256: hash, byteLength: 128, contentType: 'application/vnd.maple.model+json'},
      textures: [{id: 'main', sha256: hash, byteLength: 256, contentType: 'image/png', width: 64, height: 64}],
    },
    parts: [{
      id: 'crown',
      modelAssetId: 'model',
      textureAssetIds: ['main'],
      anchor: 'head_top',
      transform: {
        units: 'model_pixel',
        coordinateSpace: 'anchor_local',
        pivot: [0, 0, 0],
        position: [0, 0, 0],
        rotationDegrees: [0, 0, 0],
        scale: [1, 1, 1],
      },
      render: {
        layer: 'cutout',
        firstPerson: false,
        thirdPerson: true,
        multiplayer: true,
        armorPolicy: 'allow_under_armor',
        priority: 0,
      },
      behavior: {type: 'static_attachment'},
    }],
    variants: {supportedPlayerModels: ['classic', 'slim']},
    compatibility: {supportedMinecraftVersions: ['1.21.11'], requiredCapabilities: ['anchor.head_top', 'behavior.static_attachment']},
    validation: {compilerVersion: 1, sourceSha256: hash},
  };
}

test('accepts a complete, typed static attachment package', () => {
  const result = validateCosmeticRuntimePackage(packageDraft());
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) {
    assert.equal(result.value.parts[0]?.anchor, 'head_top');
    assert.equal(result.value.parts[0]?.behavior.type, 'static_attachment');
  }
});

test('rejects unknown fields so clients cannot silently disagree about package meaning', () => {
  const draft = packageDraft() as Record<string, unknown>;
  draft.extraRendererHint = 'guess a placement';
  const result = validateCosmeticRuntimePackage(draft);
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.issues.some((issue) => issue.code === 'unknown_key' && issue.path === '$.extraRendererHint'));
});

test('rejects malformed transforms, unknown anchors, and missing asset references', () => {
  const draft = packageDraft();
  draft.parts[0].anchor = 'floating_over_head';
  draft.parts[0].transform.scale = [1, 0, 1];
  draft.parts[0].textureAssetIds = ['missing'];
  const result = validateCosmeticRuntimePackage(draft);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.issues.some((issue) => issue.path === '$.parts[0].anchor' && issue.code === 'enum'));
    assert.ok(result.issues.some((issue) => issue.path === '$.parts[0].transform.scale[1]' && issue.code === 'range'));
    assert.ok(result.issues.some((issue) => issue.path === '$.parts[0].textureAssetIds[0]' && issue.code === 'reference'));
  }
});

test('requires animation mapping and bounds pet controller parameters', () => {
  const draft = packageDraft();
  draft.parts[0].behavior = {type: 'animated_attachment'};
  const animationResult = validateCosmeticRuntimePackage(draft);
  assert.equal(animationResult.ok, false);
  if (!animationResult.ok) assert.ok(animationResult.issues.some((issue) => issue.path === '$.parts[0].animation' && issue.code === 'required'));

  draft.parts[0].behavior = {
    type: 'orbiting_companion',
    radius: 1000,
    angularSpeedDegreesPerSecond: 90,
    height: 2,
    phaseDegrees: 0,
  };
  const behaviorResult = validateCosmeticRuntimePackage(draft);
  assert.equal(behaviorResult.ok, false);
  if (!behaviorResult.ok) assert.ok(behaviorResult.issues.some((issue) => issue.path === '$.parts[0].behavior.radius' && issue.code === 'range'));
});

test('rejects unsupported package versions and oversized serialized payloads', () => {
  const unsupported = packageDraft();
  unsupported.schemaVersion = 2;
  const result = validateCosmeticRuntimePackage(unsupported);
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.issues.some((issue) => issue.path === '$.schemaVersion'));

  const huge = packageDraft();
  huge.compatibility.requiredCapabilities = ['x'.repeat(1_000_010)];
  assert.equal(validateCosmeticRuntimePackage(huge).ok, false);
});

test('validates Classic/Slim overrides and returns a detached value', () => {
  const draft = packageDraft();
  draft.variants.classic = {transform: {scale: [1, 0, 1]}};
  const invalid = validateCosmeticRuntimePackage(draft);
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.ok(invalid.issues.some((issue) => issue.path === '$.variants.classic.transform.scale[1]'));

  draft.variants.classic = {transform: {scale: [1.1, 1, 1]}};
  const valid = validateCosmeticRuntimePackage(draft);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    draft.parts[0].anchor = 'back';
    assert.equal(valid.value.parts[0]?.anchor, 'head_top');
  }
});

test('requires bodywear packages to declare covered body regions', () => {
  const draft = packageDraft();
  draft.category = 'bodywear';
  const result = validateCosmeticRuntimePackage(draft);
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.issues.some((issue) => issue.path === '$.parts[0].bodyRegion' && issue.code === 'required'));
});
