import {useCallback, useEffect, useMemo, useState} from 'react';
import {dashboardApiFetch, type InventoryCosmeticItem} from '../lib/dashboardApi';
import {
  computeOutfitSwapPlan,
  createSavedOutfit,
  deleteSavedOutfit,
  findActiveOutfitId,
  loadSavedOutfits,
  persistSavedOutfits,
  type SavedOutfit,
  updateSavedOutfit,
} from '../lib/savedOutfits';

interface UseSavedOutfitsOptions {
  ownerKey: string | null | undefined;
  items: InventoryCosmeticItem[];
  onItemsUpdated: (nextItems: InventoryCosmeticItem[]) => void;
  onChanged?: () => void;
}

export function useSavedOutfits({
  ownerKey,
  items,
  onItemsUpdated,
  onChanged,
}: UseSavedOutfitsOptions) {
  const [outfits, setOutfits] = useState<SavedOutfit[]>(() => loadSavedOutfits(ownerKey));
  const [applyingOutfitId, setApplyingOutfitId] = useState<string | null>(null);
  const [unequippingAll, setUnequippingAll] = useState(false);

  useEffect(() => {
    setOutfits(loadSavedOutfits(ownerKey));
  }, [ownerKey]);

  const commitOutfits = useCallback(
    (next: SavedOutfit[]) => {
      setOutfits(next);
      persistSavedOutfits(ownerKey, next);
    },
    [ownerKey],
  );

  const activeOutfitId = useMemo(
    () => findActiveOutfitId(outfits, items),
    [outfits, items],
  );

  const saveCurrentOutfit = useCallback(
    (name: string, explicitIds?: string[]) => {
      const ids =
        explicitIds && explicitIds.length > 0
          ? explicitIds
          : items.filter((item) => item.equipped).map((item) => item.cosmeticId);
      const res = createSavedOutfit(outfits, name, ids);
      if (!res.ok) return res;
      commitOutfits(res.outfits);
      return {ok: true as const, outfit: res.outfit};
    },
    [commitOutfits, items, outfits],
  );

  const overwriteOutfitWithCurrent = useCallback(
    (outfitId: string) => {
      const ids = items.filter((item) => item.equipped).map((item) => item.cosmeticId);
      const res = updateSavedOutfit(outfits, outfitId, {cosmeticIds: ids});
      if (!res.ok) return res;
      commitOutfits(res.outfits);
      return {ok: true as const};
    },
    [commitOutfits, items, outfits],
  );

  const renameOutfit = useCallback(
    (outfitId: string, name: string) => {
      const res = updateSavedOutfit(outfits, outfitId, {name});
      if (!res.ok) return res;
      commitOutfits(res.outfits);
      return {ok: true as const};
    },
    [commitOutfits, outfits],
  );

  const removeOutfit = useCallback(
    (outfitId: string) => {
      commitOutfits(deleteSavedOutfit(outfits, outfitId));
    },
    [commitOutfits, outfits],
  );

  const applyOutfit = useCallback(
    async (
      outfit: SavedOutfit,
    ): Promise<{ok: true; message: string} | {ok: false; error: string}> => {
      const plan = computeOutfitSwapPlan(items, outfit.cosmeticIds);
      if (plan.toEquip.length === 0 && plan.toUnequip.length === 0) {
        if (plan.missingIds.length === outfit.cosmeticIds.length) {
          return {
            ok: false,
            error: `None of the cosmetics in "${outfit.name}" are currently in your account.`,
          };
        }
        return {
          ok: true,
          message: `"${outfit.name}" is already equipped.`,
        };
      }

      setApplyingOutfitId(outfit.id);
      let latestItems: InventoryCosmeticItem[] | null = null;
      try {
        for (const cosmeticId of plan.toUnequip) {
          const res = await dashboardApiFetch<{items?: InventoryCosmeticItem[]}>(
            '/api/v1/account/inventory/equip',
            {
              method: 'POST',
              body: JSON.stringify({cosmeticId, equipped: false}),
            },
          );
          if (!res.ok) {
            return {ok: false, error: res.data.error ?? 'Could not unequip previous cosmetic.'};
          }
          if (res.data.items) latestItems = res.data.items;
        }

        for (const cosmeticId of plan.toEquip) {
          const res = await dashboardApiFetch<{items?: InventoryCosmeticItem[]}>(
            '/api/v1/account/inventory/equip',
            {
              method: 'POST',
              body: JSON.stringify({cosmeticId, equipped: true}),
            },
          );
          if (!res.ok) {
            if (latestItems) onItemsUpdated(latestItems);
            return {ok: false, error: res.data.error ?? 'Could not equip outfit cosmetic.'};
          }
          if (res.data.items) latestItems = res.data.items;
        }

        if (latestItems) {
          onItemsUpdated(latestItems);
        }
        onChanged?.();

        const missingSuffix =
          plan.missingIds.length > 0
            ? ` (${plan.missingIds.length} no longer owned)`
            : '';
        return {
          ok: true,
          message: `Equipped "${outfit.name}"${missingSuffix}.`,
        };
      } finally {
        setApplyingOutfitId(null);
      }
    },
    [items, onChanged, onItemsUpdated],
  );

  const unequipAll = useCallback(async (): Promise<
    {ok: true; message: string} | {ok: false; error: string}
  > => {
    const equippedIds = items.filter((item) => item.equipped).map((item) => item.cosmeticId);
    if (equippedIds.length === 0) {
      return {ok: true, message: 'No cosmetics are currently equipped.'};
    }

    setUnequippingAll(true);
    let latestItems: InventoryCosmeticItem[] | null = null;
    try {
      for (const cosmeticId of equippedIds) {
        const res = await dashboardApiFetch<{items?: InventoryCosmeticItem[]}>(
          '/api/v1/account/inventory/equip',
          {
            method: 'POST',
            body: JSON.stringify({cosmeticId, equipped: false}),
          },
        );
        if (!res.ok) {
          if (latestItems) onItemsUpdated(latestItems);
          return {ok: false, error: res.data.error ?? 'Could not unequip cosmetics.'};
        }
        if (res.data.items) latestItems = res.data.items;
      }
      if (latestItems) onItemsUpdated(latestItems);
      onChanged?.();
      return {
        ok: true,
        message: `Unequipped ${equippedIds.length} ${equippedIds.length === 1 ? 'cosmetic' : 'cosmetics'}.`,
      };
    } finally {
      setUnequippingAll(false);
    }
  }, [items, onChanged, onItemsUpdated]);

  return {
    outfits,
    activeOutfitId,
    applyingOutfitId,
    unequippingAll,
    saveCurrentOutfit,
    overwriteOutfitWithCurrent,
    renameOutfit,
    removeOutfit,
    applyOutfit,
    unequipAll,
  };
}
