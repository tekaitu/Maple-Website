import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeOutfitSwapPlan,
  createSavedOutfit,
  deleteSavedOutfit,
  findActiveOutfitId,
  MAX_SAVED_OUTFITS,
  parseSavedOutfitsJson,
  updateSavedOutfit,
} from '../src/lib/savedOutfits.ts';

test('createSavedOutfit validates names, deduplicates cosmetic IDs, and enforces cap', () => {
  const emptyName = createSavedOutfit([], '   ', ['cape_1']);
  assert.equal(emptyName.ok, false);

  const emptyIds = createSavedOutfit([], 'Main Look', []);
  assert.equal(emptyIds.ok, false);

  const created = createSavedOutfit([], '  PvP   Main  ', ['cape_1', 'wing_1', 'cape_1'], '2026-12-26T00:00:00.000Z');
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.outfit.name, 'PvP Main');
  assert.deepEqual(created.outfit.cosmeticIds, ['cape_1', 'wing_1']);

  let fullList = created.outfits;
  for (let i = 1; i < MAX_SAVED_OUTFITS; i += 1) {
    const next = createSavedOutfit(fullList, `Look ${i}`, [`item_${i}`]);
    assert.equal(next.ok, true);
    if (next.ok) fullList = next.outfits;
  }
  assert.equal(fullList.length, MAX_SAVED_OUTFITS);
  const overflow = createSavedOutfit(fullList, 'One Too Many', ['extra']);
  assert.equal(overflow.ok, false);
});

test('computeOutfitSwapPlan computes minimal equip/unequip deltas and flags missing items', () => {
  const inventory = [
    {cosmeticId: 'cape_red', equipped: true, kind: 'cloaks'},
    {cosmeticId: 'cape_blue', equipped: false, kind: 'cloaks'},
    {cosmeticId: 'wings_ember', equipped: true, kind: 'wings'},
    {cosmeticId: 'hat_crown', equipped: false, kind: 'hats'},
  ];

  const swap = computeOutfitSwapPlan(inventory, ['cape_blue', 'wings_ember', 'sold_item']);
  assert.deepEqual(swap.toUnequip, ['cape_red']);
  assert.deepEqual(swap.toEquip, ['cape_blue']);
  assert.deepEqual(swap.missingIds, ['sold_item']);
  assert.equal(swap.isAlreadyActive, false);

  const already = computeOutfitSwapPlan(inventory, ['cape_red', 'wings_ember']);
  assert.equal(already.isAlreadyActive, true);
  assert.deepEqual(already.toEquip, []);
  assert.deepEqual(already.toUnequip, []);
});

test('findActiveOutfitId, updateSavedOutfit, deleteSavedOutfit, and parseSavedOutfitsJson work reliably', () => {
  const first = createSavedOutfit([], 'Ember Set', ['cape_red', 'wings_ember'], '2026-12-26T01:00:00.000Z');
  assert.equal(first.ok, true);
  if (!first.ok) return;

  const second = createSavedOutfit(first.outfits, 'Winter Set', ['cape_blue'], '2026-12-26T02:00:00.000Z');
  assert.equal(second.ok, true);
  if (!second.ok) return;

  const inventory = [
    {cosmeticId: 'cape_red', equipped: true},
    {cosmeticId: 'wings_ember', equipped: true},
    {cosmeticId: 'cape_blue', equipped: false},
  ];
  assert.equal(findActiveOutfitId(second.outfits, inventory), first.outfit.id);

  const renamed = updateSavedOutfit(second.outfits, first.outfit.id, {name: 'Main Ember'});
  assert.equal(renamed.ok, true);
  if (!renamed.ok) return;
  assert.equal(renamed.outfits.find((o) => o.id === first.outfit.id)?.name, 'Main Ember');

  const raw = JSON.stringify([...renamed.outfits, {bad: true}]);
  const parsed = parseSavedOutfitsJson(raw);
  assert.equal(parsed.length, 2);

  const afterDelete = deleteSavedOutfit(parsed, first.outfit.id);
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].id, second.outfit.id);
});
