import {Archive, Check, Sparkles, Tag, X} from 'lucide-react';
import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {
  dashboardApiFetch,
  formatCosmeticKindLabel,
  type InventoryCosmeticItem,
} from '../../lib/dashboardApi';
import {getStoreAbsoluteUrl} from '../../lib/surface';
import {MapleShardIcon} from '../MapleShardIcon';

interface InventoryTabProps {
  onListingCreated: () => void;
  onInventoryChanged?: () => void;
}

export function InventoryTab({onListingCreated, onInventoryChanged}: InventoryTabProps) {
  const [items, setItems] = useState<InventoryCosmeticItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'equipped' | 'listed'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [sellTarget, setSellTarget] = useState<InventoryCosmeticItem | null>(null);
  const [sellPrice, setSellPrice] = useState('');
  const [sellSubmitting, setSellSubmitting] = useState(false);
  const [sellError, setSellError] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setError(null);
    const res = await dashboardApiFetch<{items?: InventoryCosmeticItem[]}>(
      '/api/v1/account/inventory',
    );
    if (!res.ok) {
      setError(res.data.error ?? 'Unable to load your cosmetic inventory.');
      setLoading(false);
      return;
    }
    setItems(res.data.items ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const filteredItems = useMemo(() => {
    if (filter === 'equipped') return items.filter((item) => item.equipped);
    if (filter === 'listed') return items.filter((item) => Boolean(item.activeListing));
    return items;
  }, [items, filter]);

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
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 rounded-xl border border-[#E25303]/14 bg-white p-1 shadow-2xs dark:border-[#302A27] dark:bg-[#19191D]">
          {(
            [
              {id: 'all', label: `All (${items.length})`},
              {id: 'equipped', label: `Equipped (${items.filter((i) => i.equipped).length})`},
              {id: 'listed', label: `For Sale (${items.filter((i) => i.activeListing).length})`},
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                filter === tab.id
                  ? 'bg-[#E25303] text-white dark:bg-[#C65A24]'
                  : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <a
          href={getStoreAbsoluteUrl('/')}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E25303]/16 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:hover:border-[#F09A5A]/50 dark:hover:text-[#F09A5A]"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Browse Store</span>
        </a>
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-xl bg-[#FFF3EC] px-3.5 py-2.5 text-xs font-medium text-[#B44100] dark:bg-[#E25303]/18 dark:text-[#F09A5A]">
          {notice}
        </p>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]"
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-14 text-center dark:border-white/[0.14] dark:bg-[#19191D]/60">
          <Archive className="h-9 w-9 text-slate-400" aria-hidden="true" />
          <h3 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
            {items.length === 0 ? 'Your inventory is empty' : 'No cosmetics match this filter'}
          </h3>
          <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
            {items.length === 0
              ? 'Unlock capes, wings, hats, and more in the Maple Store to equip or list them here.'
              : 'Switch back to All to see every cosmetic in your collection.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredItems.map((item) => {
            const isBusy =
              busyId === item.cosmeticId ||
              (item.activeListing && busyId === item.activeListing.id);
            return (
              <div
                key={item.cosmeticId}
                className="flex flex-col overflow-hidden rounded-2xl border border-[#E25303]/14 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-[#302A27] dark:bg-[#19191D]"
              >
                <div className="relative flex aspect-[4/3] items-center justify-center bg-gradient-to-br from-[#FFF5EE] to-[#FFE7D8] p-4 dark:from-[#202024] dark:to-[#141416]">
                  {item.textureUrl ? (
                    <img
                      src={item.textureUrl}
                      alt={item.cosmeticName}
                      className="max-h-full max-w-full object-contain drop-shadow-sm"
                    />
                  ) : (
                    <Archive
                      className="h-12 w-12 text-[#E25303]/40 dark:text-[#F09A5A]/40"
                      aria-hidden="true"
                    />
                  )}
                  {item.equipped && (
                    <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-xs">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>Equipped</span>
                    </span>
                  )}
                  {item.activeListing && (
                    <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-[#E25303] px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-xs dark:bg-[#C65A24]">
                      <MapleShardIcon className="h-3 w-3" />
                      <span>{item.activeListing.priceShards.toLocaleString()}</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
                    {formatCosmeticKindLabel(item.kind)}
                  </p>
                  <h3 className="mt-0.5 truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                    {item.cosmeticName}
                  </h3>

                  <div className="mt-auto flex items-center gap-2 pt-4">
                    <button
                      type="button"
                      disabled={Boolean(isBusy)}
                      onClick={() => handleToggleEquip(item)}
                      className={`flex-1 rounded-xl px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-60 ${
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
                        className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-60 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300"
                      >
                        Unlist
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenSell(item)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E25303]/16 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-[#E25303]/50 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:hover:border-[#F09A5A]/50 dark:hover:text-[#F09A5A]"
                      >
                        <Tag className="h-3.5 w-3.5" aria-hidden="true" />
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

      {/* Put for Sale Modal */}
      {sellTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Sell ${sellTarget.cosmeticName}`}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSellTarget(null);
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
                onClick={() => setSellTarget(null)}
                aria-label="Close sell dialog"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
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
                    className="h-11 w-full rounded-xl border border-[#E25303]/16 bg-[#FFF8F4] pr-3.5 pl-9 text-sm font-semibold text-slate-900 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#F09A5A]"
                  />
                </div>
              </div>

              {sellError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">{sellError}</p>
              )}

              <div className="mt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSellTarget(null)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-[#B8B2AC] dark:hover:bg-white/10"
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
