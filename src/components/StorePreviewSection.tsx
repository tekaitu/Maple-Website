import {ArrowRight, ShoppingBag} from 'lucide-react';
import {useEffect, useState} from 'react';
import {COSMETIC_CATEGORY_LABELS} from '../../shared/bbmodel';
import {fetchPublicStoreCosmeticsSummary} from '../lib/publicStoreCatalog';
import {getStoreAbsoluteUrl} from '../lib/surface';
import type {StoreCosmeticItem} from '../types/platform';
import {ACTIVE_SEASONAL_THEME} from '../../shared/seasonalTheme';
import {Reveal} from './Reveal';
import {SeasonalParticles} from './seasonal/SeasonalParticles';
import {StoreProductImage} from './store/StoreProductImage';

export function StorePreviewSection() {
  const [items, setItems] = useState<StoreCosmeticItem[]>([]);
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void fetchPublicStoreCosmeticsSummary().then((data) => {
      if (cancelled || !data) return;
      setEnabled(data.enabled);
      setItems(data.cosmetics.slice(0, 3));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section id="store" className="relative overflow-hidden py-20 sm:py-24">
      <SeasonalParticles season={ACTIVE_SEASONAL_THEME} density="subtle" />
      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col justify-between gap-6 border-b border-slate-900/10 pb-8 md:flex-row md:items-end dark:border-white/10">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>Maple Store</span>
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 text-balance sm:text-4xl dark:text-white">
                Cosmetics built for Maple Client.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
                Preview capes in interactive 3D and equip your favorites directly in-game.
              </p>
            </div>

            <a
              href={getStoreAbsoluteUrl('/')}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_22px_rgba(226,83,3,0.28)] transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
            >
              <span>Visit Store</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        </Reveal>

        {enabled && items.length > 0 && (
          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {items.map((item, idx) => {
              const thumb = item.thumbnailUrl ?? item.previewImageUrl ?? (!item.isAnimated ? item.textureUrl ?? '' : '');
              const isCape = item.category === 'cloaks';
              return (
                <Reveal key={item.id} delay={0.05 * (idx + 1)}>
                  <a
                    href={getStoreAbsoluteUrl(`/item/${encodeURIComponent(item.slug)}`)}
                    className="maple-dash-surface maple-widget-snow-cap group flex h-full w-full flex-col rounded-2xl border border-white/80 bg-white/[0.97] text-left ring-1 ring-slate-900/[0.08] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-900/20 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:hover:border-white/[0.22]"
                  >
                    <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-t-2xl border-b border-slate-900/[0.08] bg-[radial-gradient(ellipse_at_center,#2B211D_0%,#151519_72%,#101014_100%)] p-6 dark:border-white/[0.08]">
                      <StoreProductImage
                        src={thumb}
                        alt={item.name}
                        pixelated={isCape}
                        fallbackIcon={isCape ? 'box' : 'sparkles'}
                        fallbackLabel={item.name}
                        className="h-full max-h-36 w-auto object-contain transition-transform duration-200 group-hover:scale-105"
                      />
                    </div>
                    <div className="p-5">
                      <p className="font-mono text-[10.5px] font-bold tracking-wider text-[#E25303] uppercase dark:text-[#FF9E66]">
                        {COSMETIC_CATEGORY_LABELS[item.category] ?? item.category}
                      </p>
                      <h3 className="mt-1 truncate font-display text-base font-bold text-slate-950 dark:text-white">
                        {item.name}
                      </h3>
                    </div>
                  </a>
                </Reveal>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
