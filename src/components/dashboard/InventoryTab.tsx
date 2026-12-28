import {
  Archive,
  ArrowUpDown,
  Check,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {useSavedOutfits} from '../../hooks/useSavedOutfits';
import {
  dashboardApiFetch,
  formatCosmeticKindLabel,
  type InventoryCosmeticItem,
} from '../../lib/dashboardApi';
import type {SavedOutfit} from '../../lib/savedOutfits';
import {getStoreAbsoluteUrl} from '../../lib/surface';
import {MapleShardIcon} from '../MapleShardIcon';
import {DashboardCosmeticThumb} from './DashboardCosmeticThumb';

interface InventoryTabProps {
  onListingCreated: () => void;
  onInventoryChanged?: () => void;
}

type StatusFilter = 'all' | 'equipped' | 'listed';
type SortKey = 'equipped' | 'name' | 'listed' | 'kind';

export function InventoryTab({onListingCreated, onInventoryChanged}: InventoryTabProps) {
  const {account} = usePlatform();
  const ownerKey = account?.linkedMinecraft?.minecraftUuid || account?.id || null;

  const [items, setItems] = useState<InventoryCosmeticItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [kindFilter, setKindFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('equipped');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [sellTarget, setSellTarget] = useState<InventoryCosmeticItem | null>(null);
  const [sellPrice, setSellPrice] = useState('');
  const [sellSubmitting, setSellSubmitting] = useState(false);
  const [sellError, setSellError] = useState<string | null>(null);

  // Saved Outfit creation / rename modals
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [outfitName, setOutfitName] = useState('');
  const [selectedOutfitIds, setSelectedOutfitIds] = useState<string[]>([]);
  const [outfitFormError, setOutfitFormError] = useState<string | null>(null);
  const [editingOutfit, setEditingOutfit] = useState<SavedOutfit | null>(null);

  const loadInventory = useCallback(async () => {
    setError(null);
    const res = await dashboardApiFetch<{items?: InventoryCosmeticItem[]}>(
      '/api/v1/account/inventory',
    );
    if (!res.ok) {
      setError(res.data.error ?? 'Unable to load your cosmetics.');
      setLoading(false);
      return;
    }
    setItems(res.data.items ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const {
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
  } = useSavedOutfits({
    ownerKey,
    items,
    onItemsUpdated: setItems,
    onChanged: onInventoryChanged,
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (sellTarget && !sellSubmitting) setSellTarget(null);
      if (saveModalOpen) {
        setSaveModalOpen(false);
        setEditingOutfit(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sellTarget, sellSubmitting, saveModalOpen]);

  const itemMap = useMemo(() => {
    const map = new Map<string, InventoryCosmeticItem>();
    for (const item of items) map.set(item.cosmeticId, item);
    return map;
  }, [items]);

  const equippedCount = useMemo(() => items.filter((i) => i.equipped).length, [items]);
  const listedCount = useMemo(() => items.filter((i) => Boolean(i.activeListing)).length, [items]);

  const availableKinds = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const key = item.kind.trim().toLowerCase() || 'cosmetic';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (statusFilter === 'equipped' && !item.equipped) return false;
      if (statusFilter === 'listed' && !item.activeListing) return false;
      if (kindFilter !== 'all' && (item.kind.trim().toLowerCase() || 'cosmetic') !== kindFilter) {
        return false;
      }
      if (query) {
        const haystack = `${item.cosmeticName} ${formatCosmeticKindLabel(item.kind)}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'equipped') {
        if (a.equipped !== b.equipped) return a.equipped ? -1 : 1;
        return a.cosmeticName.localeCompare(b.cosmeticName);
      }
      if (sortBy === 'listed') {
        const aListed = Boolean(a.activeListing);
        const bListed = Boolean(b.activeListing);
        if (aListed !== bListed) return aListed ? -1 : 1;
        const aPrice = a.activeListing?.priceShards ?? 0;
        const bPrice = b.activeListing?.priceShards ?? 0;
        if (aPrice !== bPrice) return bPrice - aPrice;
        return a.cosmeticName.localeCompare(b.cosmeticName);
      }
      if (sortBy === 'kind') {
        const kindCmp = formatCosmeticKindLabel(a.kind).localeCompare(
          formatCosmeticKindLabel(b.kind),
        );
        if (kindCmp !== 0) return kindCmp;
        return a.cosmeticName.localeCompare(b.cosmeticName);
      }
      return a.cosmeticName.localeCompare(b.cosmeticName);
    });
    return sorted;
  }, [items, statusFilter, kindFilter, searchQuery, sortBy]);

  const hasActiveFilters =
    statusFilter !== 'all' || kindFilter !== 'all' || searchQuery.trim().length > 0;

  const clearFilters = () => {
    setStatusFilter('all');
    setKindFilter('all');
    setSearchQuery('');
  };

  const handleToggleEquip = async (item: InventoryCosmeticItem) => {
    setBusyId(item.cosmeticId);
    setNotice(null);
    setError(null);
    const res = await dashboardApiFetch<{items?: InventoryCosmeticItem[]}>(
      '/api/v1/account/inventory/equip',
      {
        method: 'POST',
        body: JSON.stringify({
          cosmeticId: item.cosmeticId,
          equipped: !item.equipped,
        }),
      },
    );
    setBusyId(null);
    if (!res.ok) {
      setError(res.data.error ?? 'Could not update equip state.');
      return;
    }
    if (res.data.items) {
      setItems(res.data.items);
    } else {
      void loadInventory();
    }
    setNotice(
      !item.equipped
        ? `Equipped ${item.cosmeticName}.`
        : `Unequipped ${item.cosmeticName}.`,
    );
    onInventoryChanged?.();
  };

  const handleUnequipAll = async () => {
    setError(null);
    setNotice(null);
    const res = await unequipAll();
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setNotice(res.message);
  };

  const handleOpenSaveOutfit = () => {
    setEditingOutfit(null);
    setOutfitName('');
    setSelectedOutfitIds(items.filter((i) => i.equipped).map((i) => i.cosmeticId));
    setOutfitFormError(null);
    setSaveModalOpen(true);
  };

  const handleOpenRenameOutfit = (outfit: SavedOutfit) => {
    setEditingOutfit(outfit);
    setOutfitName(outfit.name);
    setSelectedOutfitIds(outfit.cosmeticIds);
    setOutfitFormError(null);
    setSaveModalOpen(true);
  };

  const handleToggleOutfitItem = (item: InventoryCosmeticItem) => {
    const kindKey = (item.kind || 'cosmetic').toLowerCase();
    setSelectedOutfitIds((prev) => {
      if (prev.includes(item.cosmeticId)) {
        return prev.filter((id) => id !== item.cosmeticId);
      }
      // Enforce one cosmetic per slot kind in an outfit preview
      const filtered = prev.filter((id) => {
        const existing = itemMap.get(id);
        if (!existing) return true;
        return (existing.kind || 'cosmetic').toLowerCase() !== kindKey;
      });
      return [...filtered, item.cosmeticId];
    });
  };

  const handleSubmitOutfit = (event: FormEvent) => {
    event.preventDefault();
    setOutfitFormError(null);
    if (editingOutfit) {
      const renamed = renameOutfit(editingOutfit.id, outfitName);
      if (!renamed.ok) {
        setOutfitFormError(renamed.error);
        return;
      }
      setNotice(`Renamed outfit to "${outfitName.trim()}".`);
      setSaveModalOpen(false);
      setEditingOutfit(null);
      return;
    }

    const res = saveCurrentOutfit(outfitName, selectedOutfitIds);
    if (!res.ok) {
      setOutfitFormError(res.error);
      return;
    }
    setNotice(`Saved outfit "${res.outfit.name}" (${res.outfit.cosmeticIds.length} cosmetics).`);
    setSaveModalOpen(false);
  };

  const handleApplyOutfit = async (outfit: SavedOutfit) => {
    setError(null);
    setNotice(null);
    const res = await applyOutfit(outfit);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setNotice(res.message);
  };

  const handleOverwriteOutfit = (outfit: SavedOutfit) => {
    setError(null);
    setNotice(null);
    const res = overwriteOutfitWithCurrent(outfit.id);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setNotice(`Updated "${outfit.name}" with your currently equipped cosmetics.`);
  };

  const handleDeleteOutfit = (outfit: SavedOutfit) => {
    removeOutfit(outfit.id);
    setNotice(`Deleted outfit "${outfit.name}".`);
  };

  const handleOpenSell = (item: InventoryCosmeticItem) => {
    setSellTarget(item);
    setSellPrice('');
    setSellError(null);
  };

  const handleSubmitSale = async (event: FormEvent) => {
    event.preventDefault();
    if (!sellTarget) return;
    const parsed = Number(sellPrice.trim());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1_000_000) {
      setSellError('Enter a whole number between 1 and 1,000,000 Shards.');
      return;
    }
    setSellSubmitting(true);
    setSellError(null);
    const res = await dashboardApiFetch('/api/v1/market/listings', {
      method: 'POST',
      body: JSON.stringify({
        cosmeticId: sellTarget.cosmeticId,
        priceShards: parsed,
      }),
    });
    setSellSubmitting(false);
    if (!res.ok) {
      setSellError(res.data.error ?? 'Unable to put cosmetic up for sale.');
      return;
    }
    const soldName = sellTarget.cosmeticName;
    setSellTarget(null);
    setSellPrice('');
    setNotice(`Listed ${soldName} for ${parsed.toLocaleString()} Shards.`);
    await loadInventory();
    onListingCreated();
  };

  const handleCancelListing = async (listingId: string, name: string) => {
    setBusyId(listingId);
    setError(null);
    const res = await dashboardApiFetch(
      `/api/v1/market/listings/${encodeURIComponent(listingId)}`,
      {method: 'DELETE'},
    );
    setBusyId(null);
    if (!res.ok) {
      setError(res.data.error ?? 'Could not cancel listing.');
      return;
    }
    setNotice(`Cancelled listing for ${name}.`);
    await loadInventory();
    onListingCreated();
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Saved Outfits Quick-Swap Section */}
      <div className="maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-gradient-to-br from-[#FFF6EE] via-white to-[#FFF0E4] p-4 ring-1 ring-slate-900/[0.08] sm:p-5 dark:border-white/[0.11] dark:bg-gradient-to-br dark:from-[#191920] dark:via-[#141418] dark:to-[#111115] dark:ring-white/[0.04]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="maple-icon-float flex h-9 w-9 items-center justify-center rounded-lg border border-[#E25303]/18 bg-[#E25303]/12 text-[#E25303] dark:border-[#F09A5A]/20 dark:bg-[#E25303]/22 dark:text-[#F09A5A]">
              <Layers className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
                Saved Outfits
              </h2>
              <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                Save combinations and quick-swap multiple cosmetics at once.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {equippedCount > 0 && (
              <button
                type="button"
                disabled={unequippingAll}
                onClick={() => void handleUnequipAll()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-red-300 hover:text-red-600 disabled:opacity-60 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:border-red-500/40 dark:hover:text-red-400"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{unequippingAll ? 'Clearing...' : 'Unequip All'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={items.length === 0}
              onClick={handleOpenSaveOutfit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#C74602] disabled:opacity-50 dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Outfit</span>
            </button>
          </div>
        </div>

        {outfits.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-[#E25303]/22 bg-white/60 px-4 py-5 text-center text-xs text-slate-600 dark:border-white/12 dark:bg-black/20 dark:text-[#A5A09B]">
            No saved outfits yet. Equip your favorite cosmetics below and click{' '}
            <strong className="font-semibold text-slate-900 dark:text-white">Save Outfit</strong> to swap them all in one click.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {outfits.map((outfit) => {
              const isActive = activeOutfitId === outfit.id;
              const isBusy = applyingOutfitId === outfit.id;
              const thumbs = outfit.cosmeticIds
                .map((id) => itemMap.get(id))
                .filter((i): i is InventoryCosmeticItem => Boolean(i));
              const missingCount = outfit.cosmeticIds.length - thumbs.length;

              return (
                <div
                  key={outfit.id}
                  className={`flex flex-col justify-between rounded-xl border bg-white/95 p-3.5 ring-1 transition-colors dark:bg-[#141418]/95 ${
                    isActive
                      ? 'border-emerald-500/45 ring-emerald-500/20'
                      : 'border-white/75 ring-slate-900/[0.07] hover:border-[#E25303]/45 dark:border-white/[0.14] dark:ring-white/[0.05] dark:hover:border-[#E47735]/45'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                          {outfit.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          {outfit.cosmeticIds.length}{' '}
                          {outfit.cosmeticIds.length === 1 ? 'cosmetic' : 'cosmetics'}
                          {missingCount > 0 ? ` · ${missingCount} unavailable` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleOverwriteOutfit(outfit)}
                          title="Overwrite with currently equipped"
                          aria-label={`Overwrite ${outfit.name} with equipped cosmetics`}
                          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#E25303] dark:hover:bg-white/10 dark:hover:text-[#F09A5A]"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenRenameOutfit(outfit)}
                          title="Rename outfit"
                          aria-label={`Rename ${outfit.name}`}
                          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/10 dark:hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOutfit(outfit)}
                          title="Delete outfit"
                          aria-label={`Delete ${outfit.name}`}
                          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {thumbs.slice(0, 4).map((t) => (
                        <div
                          key={t.cosmeticId}
                          title={t.cosmeticName}
                          className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-[#E25303]/12 bg-[#FFF6F0] dark:border-white/10 dark:bg-[#1E1E24]"
                        >
                          <DashboardCosmeticThumb
                            cosmeticId={t.cosmeticId}
                            slug={t.slug}
                            name={t.cosmeticName}
                            kind={t.kind}
                            textureUrl={t.textureUrl}
                            isAnimated={t.isAnimated}
                            animationSpriteUrl={t.animationSpriteUrl}
                            animationMetadata={t.animationMetadata}
                            thumbnailUrl={t.thumbnailUrl}
                            previewImageUrl={t.previewImageUrl}
                            variant="mini"
                          />
                        </div>
                      ))}
                      {thumbs.length > 4 && (
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-50 font-mono text-[11px] font-bold text-slate-600 dark:border-white/10 dark:bg-white/[0.06] dark:text-[#C4BDB6]">
                          +{thumbs.length - 4}
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleApplyOutfit(outfit)}
                    className={`mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
                      isActive
                        ? 'bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : 'bg-[#E25303] text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]'
                    }`}
                  >
                    {isActive ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Equipped</span>
                      </>
                    ) : (
                      <span>{isBusy ? 'Swapping...' : 'Equip Outfit'}</span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Compact Toolbar: Status tabs, search, sort, store CTA */}
      <div className="maple-dash-surface maple-widget-snow-cap flex flex-col gap-3 rounded-2xl border border-white/80 bg-white/[0.97] p-3.5 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#FFF6F0] p-1 dark:bg-[#141416]">
            {(
              [
                {id: 'all', label: 'All', count: items.length},
                {id: 'equipped', label: 'Equipped', count: equippedCount},
                {id: 'listed', label: 'For Sale', count: listedCount},
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#E25303] text-white shadow-2xs dark:bg-[#C65A24]'
                      : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.2 font-mono text-[10px] tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-900/[0.06] text-slate-600 dark:bg-white/[0.08] dark:text-[#B8B2AC]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <div className="relative min-w-[180px] flex-1 max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-[#8E8882]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search cosmetics..."
                aria-label="Search cosmetics"
                className="h-9 w-full rounded-xl border border-[#E25303]/14 bg-[#FFF8F4] pr-3 pl-8.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:placeholder:text-[#88827C] dark:focus:border-[#F09A5A]"
              />
            </div>

            <div className="relative inline-flex items-center">
              <ArrowUpDown
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400 dark:text-[#8E8882]"
                aria-hidden="true"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Sort cosmetics"
                className="h-9 rounded-xl border border-[#E25303]/14 bg-[#FFF8F4] pr-3 pl-8 text-xs font-semibold text-slate-700 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6] dark:focus:border-[#F09A5A]"
              >
                <option value="equipped">Equipped first</option>
                <option value="name">Name (A–Z)</option>
                <option value="listed">For sale first</option>
                <option value="kind">Type</option>
              </select>
            </div>

            <a
              href={getStoreAbsoluteUrl('/')}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#E25303]/10 px-3 text-xs font-semibold text-[#C74602] transition-colors hover:bg-[#E25303] hover:text-white dark:bg-[#E25303]/18 dark:text-[#F09A5A] dark:hover:bg-[#C65A24] dark:hover:text-white"
            >
              <Sparkles className="maple-sparkle-twinkle h-3.5 w-3.5" aria-hidden="true" />
              <span>Store</span>
            </a>
          </div>
        </div>

        {/* Dynamic category filter chips when user owns multiple cosmetic types */}
        {availableKinds.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-900/[0.06] pt-2.5 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => setKindFilter('all')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                kindFilter === 'all'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-[#B8B2AC] dark:hover:bg-white/[0.12]'
              }`}
            >
              All types
            </button>
            {availableKinds.map(([kind, count]) => {
              const active = kindFilter === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setKindFilter(kind)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-[#B8B2AC] dark:hover:bg-white/[0.12]'
                  }`}
                >
                  {formatCosmeticKindLabel(kind)} ({count})
                </button>
              );
            })}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#E25303] hover:bg-[#FFF3EC] dark:text-[#F09A5A] dark:hover:bg-white/[0.08]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="rounded-md p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#FFF3EC] px-3.5 py-2.5 text-xs font-medium text-[#B44100] dark:bg-[#E25303]/18 dark:text-[#F09A5A]">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="rounded-md p-0.5 hover:bg-[#E25303]/15"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="h-60 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]"
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-14 text-center dark:border-white/[0.14] dark:bg-[#19191D]/60">
          <Archive className="h-9 w-9 text-slate-400" aria-hidden="true" />
          <h3 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
            {items.length === 0 ? 'No cosmetics owned yet' : 'No cosmetics match your filters'}
          </h3>
          <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
            {items.length === 0
              ? 'Unlock capes, wings, hats, and more in the Maple Store to equip, save outfits, or list them here.'
              : 'Try clearing your search or switching back to All.'}
          </p>
          {items.length > 0 && hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-4 rounded-xl bg-[#E25303] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {filteredItems.map((item) => {
            const isBusy =
              busyId === item.cosmeticId ||
              (item.activeListing && busyId === item.activeListing.id);
            return (
              <div
                key={item.cosmeticId}
                className={`group maple-dash-surface flex flex-col overflow-hidden rounded-2xl border bg-white/[0.97] ring-1 transition-all hover:-translate-y-0.5 dark:bg-[#141418]/[0.98] ${
                  item.equipped
                    ? 'border-emerald-500/45 ring-emerald-500/20 dark:border-emerald-500/45'
                    : 'border-white/80 ring-slate-900/[0.08] hover:border-[#E25303]/40 dark:border-white/[0.15] dark:ring-white/[0.05] dark:hover:border-[#E47735]/45'
                }`}
              >
                <div className="relative flex aspect-[4/3] items-center justify-center bg-gradient-to-br from-[#FFF6F0] to-[#FFE8D9] p-3.5 dark:from-[#202024] dark:to-[#141416]">
                  <DashboardCosmeticThumb
                    cosmeticId={item.cosmeticId}
                    slug={item.slug}
                    name={item.cosmeticName}
                    kind={item.kind}
                    textureUrl={item.textureUrl}
                    isAnimated={item.isAnimated}
                    animationSpriteUrl={item.animationSpriteUrl}
                    animationMetadata={item.animationMetadata}
                    thumbnailUrl={item.thumbnailUrl}
                    previewImageUrl={item.previewImageUrl}
                    variant="card"
                  />
                  {item.equipped && (
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                      <Check className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>Equipped</span>
                    </span>
                  )}
                  {item.activeListing && (
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md bg-[#E25303] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs dark:bg-[#C65A24]">
                      <MapleShardIcon className="h-3 w-3" />
                      <span className="tabular-nums">
                        {item.activeListing.priceShards.toLocaleString()}
                      </span>
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-3">
                  <p className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
                    {formatCosmeticKindLabel(item.kind)}
                  </p>
                  <h3
                    title={item.cosmeticName}
                    className="mt-0.5 truncate font-display text-sm font-bold text-slate-900 dark:text-white"
                  >
                    {item.cosmeticName}
                  </h3>

                  <div className="mt-auto flex items-center gap-1.5 pt-3">
                    <button
                      type="button"
                      disabled={Boolean(isBusy)}
                      onClick={() => handleToggleEquip(item)}
                      className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                        item.equipped
                          ? 'border border-[#E25303]/16 bg-[#FFF8F4] text-slate-700 hover:bg-[#FFF3EC] dark:border-[#302A27] dark:bg-white/[0.06] dark:text-[#F5F3F1] dark:hover:bg-white/[0.1]'
                          : 'bg-[#E25303] text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]'
                      }`}
                    >
                      {item.equipped ? 'Unequip' : 'Equip'}
                    </button>

                    {item.activeListing ? (
                      <button
                        type="button"
                        disabled={Boolean(isBusy)}
                        onClick={() =>
                          handleCancelListing(item.activeListing!.id, item.cosmeticName)
                        }
                        className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-60 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300"
                      >
                        Unlist
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenSell(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E25303]/16 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-[#E25303]/50 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:hover:border-[#F09A5A]/50 dark:hover:text-[#F09A5A]"
                      >
                        <Tag className="h-3 w-3" aria-hidden="true" />
                        <span>Sell</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Save / Rename Outfit Modal */}
      {saveModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingOutfit ? `Rename ${editingOutfit.name}` : 'Save outfit'}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSaveModalOpen(false);
              setEditingOutfit(null);
            }
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#E25303]/16 bg-white p-5 shadow-2xl dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {editingOutfit ? 'Rename Outfit' : 'Save Outfit'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                  {editingOutfit
                    ? 'Give this saved outfit a new name.'
                    : 'Choose a name and the cosmetics to include in this quick-swap set.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSaveModalOpen(false);
                  setEditingOutfit(null);
                }}
                aria-label="Close outfit dialog"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitOutfit} className="mt-4 flex flex-col gap-4">
              <div>
                <label
                  htmlFor="outfit-name-input"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                >
                  Outfit Name
                </label>
                <input
                  id="outfit-name-input"
                  type="text"
                  maxLength={32}
                  required
                  value={outfitName}
                  onChange={(e) => setOutfitName(e.target.value)}
                  placeholder="e.g. PvP Main, Cozy Ember..."
                  className="h-11 w-full rounded-xl border border-[#E25303]/16 bg-[#FFF8F4] px-3.5 text-sm font-semibold text-slate-900 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#F09A5A]"
                />
              </div>

              {!editingOutfit && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                      Included Cosmetics ({selectedOutfitIds.length})
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                      One per slot
                    </span>
                  </div>
                  <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-slate-900/[0.08] bg-[#FFF8F4]/70 p-2 dark:border-white/10 dark:bg-[#141416]">
                    {items.map((item) => {
                      const selected = selectedOutfitIds.includes(item.cosmeticId);
                      return (
                        <button
                          key={item.cosmeticId}
                          type="button"
                          onClick={() => handleToggleOutfitItem(item)}
                          className={`flex items-center gap-2 rounded-xl border p-2 text-left transition-colors ${
                            selected
                              ? 'border-[#E25303] bg-[#E25303]/10 dark:border-[#F09A5A] dark:bg-[#E25303]/20'
                              : 'border-slate-900/[0.06] bg-white hover:border-[#E25303]/40 dark:border-white/10 dark:bg-[#1B1B21]'
                          }`}
                        >
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#FFF6F0] dark:bg-[#232026]">
                            <DashboardCosmeticThumb
                              cosmeticId={item.cosmeticId}
                              slug={item.slug}
                              name={item.cosmeticName}
                              kind={item.kind}
                              textureUrl={item.textureUrl}
                              isAnimated={item.isAnimated}
                              animationSpriteUrl={item.animationSpriteUrl}
                              animationMetadata={item.animationMetadata}
                              thumbnailUrl={item.thumbnailUrl}
                              previewImageUrl={item.previewImageUrl}
                              variant="mini"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {item.cosmeticName}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-[#A5A09B]">
                              {formatCosmeticKindLabel(item.kind)}
                            </p>
                          </div>
                          {selected && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {outfitFormError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">
                  {outfitFormError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSaveModalOpen(false);
                    setEditingOutfit(null);
                  }}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-[#B8B2AC] dark:hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602]"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{editingOutfit ? 'Save Name' : 'Save Outfit'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Put for Sale Modal */}
      {sellTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Sell ${sellTarget.cosmeticName}`}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !sellSubmitting) setSellTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E25303]/16 bg-white p-5 shadow-2xl dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Put Cosmetic for Sale
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                  {sellTarget.cosmeticName} · {formatCosmeticKindLabel(sellTarget.kind)}
                </p>
              </div>
              <button
                type="button"
                disabled={sellSubmitting}
                onClick={() => setSellTarget(null)}
                aria-label="Close sell dialog"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitSale} className="mt-4 flex flex-col gap-3">
              <div>
                <label
                  htmlFor="sell-price-shards"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                >
                  Price in Maple Shards
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                    <MapleShardIcon className="h-4 w-4" />
                  </span>
                  <input
                    id="sell-price-shards"
                    type="number"
                    min={1}
                    max={1000000}
                    step={1}
                    required
                    value={sellPrice}
                    onChange={(e) => setSellPrice(e.target.value)}
                    placeholder="e.g. 500"
                    className="h-11 w-full rounded-xl border border-[#E25303]/16 bg-[#FFF8F4] pr-3.5 pl-9 text-sm font-semibold text-slate-900 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#F09A5A]"
                  />
                </div>
              </div>

              {sellError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">{sellError}</p>
              )}

              <div className="mt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={sellSubmitting}
                  onClick={() => setSellTarget(null)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-[#B8B2AC] dark:hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sellSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                >
                  <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{sellSubmitting ? 'Listing...' : 'List for Sale'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
