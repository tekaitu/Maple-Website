import {Sparkles, Tag} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {
  dashboardApiFetch,
  formatCosmeticKindLabel,
  type MarketListingItem,
} from '../../lib/dashboardApi';
import {MapleShardIcon} from '../MapleShardIcon';
import {DashboardCosmeticThumb} from './DashboardCosmeticThumb';

interface ListingsTabProps {
  onGoToInventory: () => void;
}

export function ListingsTab({onGoToInventory}: ListingsTabProps) {
  const [listings, setListings] = useState<MarketListingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadListings = useCallback(async () => {
    setError(null);
    const res = await dashboardApiFetch<{listings?: MarketListingItem[]}>(
      '/api/v1/market/listings/mine',
    );
    if (!res.ok) {
      setError(res.data.error ?? 'Unable to load your listings.');
      setLoading(false);
      return;
    }
    setListings(res.data.listings ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadListings();
  }, [loadListings]);

  const handleCancel = async (listing: MarketListingItem) => {
    setBusyId(listing.id);
    setError(null);
    setNotice(null);
    const res = await dashboardApiFetch(
      `/api/v1/market/listings/${encodeURIComponent(listing.id)}`,
      {method: 'DELETE'},
    );
    setBusyId(null);
    if (!res.ok) {
      setError(res.data.error ?? 'Unable to cancel listing.');
      return;
    }
    setNotice(`Cancelled listing for ${listing.cosmeticName}.`);
    void loadListings();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-[#B8B2AC]">
          Manage cosmetics you currently have listed for Maple Shards.
        </p>
        <button
          type="button"
          onClick={onGoToInventory}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#C74602]"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Sell from Cosmetics</span>
        </button>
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
        <div className="h-44 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]" />
      ) : listings.length === 0 ? (
        <div className="maple-dash-surface maple-widget-snow-cap flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#E25303]/30 bg-white/[0.97] px-6 py-14 text-center ring-1 ring-slate-900/[0.06] dark:border-white/[0.14] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
          <Tag className="h-9 w-9 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
          <h3 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-[#F5F5F7]">
            No listings yet
          </h3>
          <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-zinc-400">
            Open Cosmetics to put any owned cosmetic up for sale for Maple Shards.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {listings.map((listing) => (
            <div
              key={listing.id}
              className="maple-dash-surface maple-widget-snow-cap flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/80 bg-white/[0.97] p-4 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#FFF5EE] to-[#FFE7D8] p-1.5 dark:from-[#202024] dark:to-[#141416]">
                  <DashboardCosmeticThumb
                    cosmeticId={listing.cosmeticId}
                    slug={listing.slug}
                    name={listing.cosmeticName}
                    kind={listing.kind}
                    textureUrl={listing.textureUrl}
                    isAnimated={listing.isAnimated}
                    animationSpriteUrl={listing.animationSpriteUrl}
                    animationMetadata={listing.animationMetadata}
                    thumbnailUrl={listing.thumbnailUrl}
                    previewImageUrl={listing.previewImageUrl}
                    variant="mini"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                    {listing.cosmeticName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    {formatCosmeticKindLabel(listing.kind)} · Listed{' '}
                    {new Date(listing.createdAtIso).toLocaleDateString()}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF3EC] px-3 py-1.5 text-sm font-bold text-[#E25303] tabular-nums dark:bg-[#E25303]/18 dark:text-[#F09A5A]">
                  <MapleShardIcon className="h-4 w-4" />
                  <span>{listing.priceShards.toLocaleString()}</span>
                </span>

                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ${
                    listing.status === 'active'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : listing.status === 'sold'
                        ? 'bg-[#FFF3EC] text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                        : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-[#A5A09B]'
                  }`}
                >
                  {listing.status}
                </span>

                {listing.status === 'active' && (
                  <button
                    type="button"
                    disabled={busyId === listing.id}
                    onClick={() => handleCancel(listing)}
                    className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-60 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
