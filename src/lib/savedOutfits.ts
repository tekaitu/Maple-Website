export interface SavedOutfit {
  id: string;
  name: string;
  cosmeticIds: string[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface EquippableCosmeticRef {
  cosmeticId: string;
  equipped: boolean;
  kind?: string | null;
}

export interface OutfitSwapPlan {
  toEquip: string[];
  toUnequip: string[];
  missingIds: string[];
  isAlreadyActive: boolean;
}

export const SAVED_OUTFITS_STORAGE_PREFIX = 'maple_saved_outfits_v1:';
export const MAX_SAVED_OUTFITS = 12;
export const MAX_OUTFIT_NAME_LENGTH = 32;

export function getSavedOutfitsStorageKey(ownerKey: string | null | undefined): string {
  const clean = (ownerKey ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return `${SAVED_OUTFITS_STORAGE_PREFIX}${clean || 'guest'}`;
}

export function normalizeOutfitName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_OUTFIT_NAME_LENGTH);
}

export function dedupeCosmeticIds(ids: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function validateOutfitDraft(
  name: string,
  cosmeticIds: ReadonlyArray<string>,
): {ok: true; name: string; cosmeticIds: string[]} | {ok: false; error: string} {
  const cleanName = normalizeOutfitName(name);
  if (!cleanName) {
    return {ok: false, error: 'Give your outfit a name.'};
  }
  const cleanIds = dedupeCosmeticIds(cosmeticIds);
  if (cleanIds.length === 0) {
    return {ok: false, error: 'Equip or select at least one cosmetic to save an outfit.'};
  }
  return {ok: true, name: cleanName, cosmeticIds: cleanIds};
}

function makeOutfitId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `outfit_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `outfit_${Math.random().toString(36).slice(2, 14)}`;
}

export function createSavedOutfit(
  existing: ReadonlyArray<SavedOutfit>,
  name: string,
  cosmeticIds: ReadonlyArray<string>,
  nowIso = new Date().toISOString(),
): {ok: true; outfit: SavedOutfit; outfits: SavedOutfit[]} | {ok: false; error: string} {
  if (existing.length >= MAX_SAVED_OUTFITS) {
    return {ok: false, error: `You can save up to ${MAX_SAVED_OUTFITS} outfits.`};
  }
  const validated = validateOutfitDraft(name, cosmeticIds);
  if (!validated.ok) return validated;

  const outfit: SavedOutfit = {
    id: makeOutfitId(),
    name: validated.name,
    cosmeticIds: validated.cosmeticIds,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  return {ok: true, outfit, outfits: [outfit, ...existing]};
}

export function updateSavedOutfit(
  existing: ReadonlyArray<SavedOutfit>,
  outfitId: string,
  patch: {name?: string; cosmeticIds?: ReadonlyArray<string>},
  nowIso = new Date().toISOString(),
): {ok: true; outfits: SavedOutfit[]} | {ok: false; error: string} {
  const target = existing.find((item) => item.id === outfitId);
  if (!target) {
    return {ok: false, error: 'Outfit not found.'};
  }
  const nextName = patch.name !== undefined ? patch.name : target.name;
  const nextIds = patch.cosmeticIds !== undefined ? patch.cosmeticIds : target.cosmeticIds;
  const validated = validateOutfitDraft(nextName, nextIds);
  if (!validated.ok) return validated;

  const outfits = existing.map((item) =>
    item.id === outfitId
      ? {
          ...item,
          name: validated.name,
          cosmeticIds: validated.cosmeticIds,
          updatedAtIso: nowIso,
        }
      : item,
  );
  return {ok: true, outfits};
}

export function deleteSavedOutfit(
  existing: ReadonlyArray<SavedOutfit>,
  outfitId: string,
): SavedOutfit[] {
  return existing.filter((item) => item.id !== outfitId);
}

/**
 * Computes the minimal sequence of unequip/equip calls to transition the player's
 * currently equipped cosmetics to the target outfit atomically per slot.
 */
export function computeOutfitSwapPlan(
  inventory: ReadonlyArray<EquippableCosmeticRef>,
  targetCosmeticIds: ReadonlyArray<string>,
): OutfitSwapPlan {
  const ownedMap = new Map<string, EquippableCosmeticRef>();
  for (const item of inventory) {
    ownedMap.set(item.cosmeticId, item);
  }

  const dedupedTargets = dedupeCosmeticIds(targetCosmeticIds);
  const targetOwnedSet = new Set<string>();
  const missingIds: string[] = [];

  for (const id of dedupedTargets) {
    if (ownedMap.has(id)) {
      targetOwnedSet.add(id);
    } else {
      missingIds.push(id);
    }
  }

  const toUnequip: string[] = [];
  const toEquip: string[] = [];

  for (const item of inventory) {
    if (item.equipped && !targetOwnedSet.has(item.cosmeticId)) {
      toUnequip.push(item.cosmeticId);
    }
  }

  for (const id of dedupedTargets) {
    const owned = ownedMap.get(id);
    if (owned && !owned.equipped) {
      toEquip.push(id);
    }
  }

  return {
    toEquip,
    toUnequip,
    missingIds,
    isAlreadyActive: targetOwnedSet.size > 0 && toEquip.length === 0 && toUnequip.length === 0,
  };
}

export function findActiveOutfitId(
  outfits: ReadonlyArray<SavedOutfit>,
  inventory: ReadonlyArray<EquippableCosmeticRef>,
): string | null {
  const equippedSet = new Set(
    inventory.filter((item) => item.equipped).map((item) => item.cosmeticId),
  );
  if (equippedSet.size === 0) return null;

  for (const outfit of outfits) {
    const outfitIds = dedupeCosmeticIds(outfit.cosmeticIds);
    if (outfitIds.length !== equippedSet.size) continue;
    if (outfitIds.every((id) => equippedSet.has(id))) {
      return outfit.id;
    }
  }
  return null;
}

export function parseSavedOutfitsJson(raw: string | null | undefined): SavedOutfit[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const results: SavedOutfit[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Partial<SavedOutfit>;
      if (typeof obj.id !== 'string' || !obj.id.trim()) continue;
      if (typeof obj.name !== 'string') continue;
      if (!Array.isArray(obj.cosmeticIds)) continue;
      const validated = validateOutfitDraft(obj.name, obj.cosmeticIds);
      if (!validated.ok) continue;
      results.push({
        id: obj.id.trim(),
        name: validated.name,
        cosmeticIds: validated.cosmeticIds,
        createdAtIso: typeof obj.createdAtIso === 'string' ? obj.createdAtIso : new Date(0).toISOString(),
        updatedAtIso: typeof obj.updatedAtIso === 'string' ? obj.updatedAtIso : new Date(0).toISOString(),
      });
      if (results.length >= MAX_SAVED_OUTFITS) break;
    }
    return results;
  } catch {
    return [];
  }
}

export function loadSavedOutfits(ownerKey: string | null | undefined): SavedOutfit[] {
  if (typeof window === 'undefined') return [];
  try {
    return parseSavedOutfitsJson(window.localStorage.getItem(getSavedOutfitsStorageKey(ownerKey)));
  } catch {
    return [];
  }
}

export function persistSavedOutfits(
  ownerKey: string | null | undefined,
  outfits: ReadonlyArray<SavedOutfit>,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getSavedOutfitsStorageKey(ownerKey),
      JSON.stringify(outfits.slice(0, MAX_SAVED_OUTFITS)),
    );
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}
