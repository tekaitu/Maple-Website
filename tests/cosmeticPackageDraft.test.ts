import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareRuntimePackageVersions,
  defaultCosmeticRuntimeDraftConfig,
  runtimeDraftTypeMapping,
  validateCosmeticRuntimeDraftConfig,
} from '../shared/cosmeticPackageDraft.ts';

test('runtime package draft type mapping only enables verified static attachment categories', () => {
  assert.equal(runtimeDraftTypeMapping('hats')?.anchor, 'head_top');
  assert.equal(runtimeDraftTypeMapping('wings')?.subcategory, 'wings');
  assert.equal(runtimeDraftTypeMapping('back_items')?.anchor, 'back');
  assert.match(runtimeDraftTypeMapping('cloaks')?.limitation ?? '', /static attachment/i);
  for (const category of ['pets', 'nametags', 'other']) assert.equal(runtimeDraftTypeMapping(category), null);
});

test('draft config rejects type spoofing and out-of-range transforms', () => {
  const draft = defaultCosmeticRuntimeDraftConfig('hats', 'source-1');
  assert.ok(draft);
  assert.equal(validateCosmeticRuntimeDraftConfig(draft, 'hats').ok, true);
  assert.equal(validateCosmeticRuntimeDraftConfig({...draft, catalogCategory: 'pets'}, 'hats').ok, false);
  assert.equal(validateCosmeticRuntimeDraftConfig({...draft, scale: [100, 1, 1]}, 'hats').ok, false);
  assert.equal(validateCosmeticRuntimeDraftConfig({...draft, sourceAssetId: ''}, 'hats').ok, false);
  assert.equal(validateCosmeticRuntimeDraftConfig(draft, 'pets').ok, false);
});

test('runtime package comparison reports type, asset, and part differences', () => {
  const result = compareRuntimePackageVersions(
    {category: 'headwear', assets: {model: 'a'}, parts: [{anchor: 'head_top'}]},
    {category: 'back', assets: {model: 'b'}, parts: [{anchor: 'back'}]},
  );
  assert.deepEqual(result.map((difference) => difference.key), ['category', 'assets', 'parts']);
});
