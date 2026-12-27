import {ArrowRight, Smile, Sparkles} from 'lucide-react';
import {useEffect, useState} from 'react';
import {dashboardApiFetch, type InventoryCosmeticItem} from '../../lib/dashboardApi';
import {getStoreAbsoluteUrl} from '../../lib/surface';
import {DashboardCosmeticThumb} from './DashboardCosmeticThumb';

export function EmotesTab() {
  const [emotes, setEmotes] = useState<InventoryCosmeticItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void dashboardApiFetch<{items?: InventoryCosmeticItem[]}>('/api/v1/account/inventory').then(
      (res) => {
        if (!active) return;
        setLoading(false);
        if (!res.ok) {
          setError(res.data.error ?? 'Could not load your emotes.');
          return;
        }
        const filtered = (res.data.items ?? []).filter((item) => /emote/i.test(item.kind));
        setEmotes(filtered);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-mono text-sm font-bold tracking-wider text-slate-900 uppercase dark:text-[#F5F5F7]">
            Emotes
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
            In-game emotes synced with your Maple Client account
          </p>
        </div>
        <a
          href={getStoreAbsoluteUrl('/category/emotes')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602]"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Browse Store</span>
        </a>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/25 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({length: 4}).map((_, i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.08] dark:bg-[#141418]"
            />
          ))}
        </div>
      ) : emotes.length === 0 ? (
        <div className="maple-dash-surface maple-widget-snow-cap flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#E25303]/30 bg-white/[0.97] px-6 py-16 text-center ring-1 ring-slate-900/[0.06] dark:border-white/[0.14] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
          <Smile className="h-10 w-10 text-[#E25303]/70 dark:text-[#FF8A45]" aria-hidden="true" />
          <h3 className="mt-3 font-display text-lg font-bold text-slate-950 dark:text-white">
            No emotes unlocked yet
          </h3>
          <p className="mt-1 max-w-sm text-xs text-slate-600 dark:text-zinc-400">
            Unlock emotes from the Maple Store or events to equip and trigger them in-game with Maple Client.
          </p>
          <a
            href={getStoreAbsoluteUrl('/')}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602]"
          >
            <span>Explore Maple Store</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {emotes.map((item) => (
            <div
              key={item.cosmeticId}
              className="group maple-dash-surface flex flex-col overflow-hidden rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]"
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
              </div>
              <div className="p-3">
                <p className="truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                  {item.cosmeticName}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                  {item.equipped ? 'Equipped' : 'Owned'}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
