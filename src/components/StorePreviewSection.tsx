import {ArrowRight, ShoppingBag, Sparkles} from 'lucide-react';
import {useEffect, useState} from 'react';
import {COSMETIC_CATEGORY_LABELS} from '../../shared/bbmodel';
import {usePlatform} from '../context/PlatformContext';
import type {StoreCosmeticItem} from '../types/platform';
import {Reveal} from './Reveal';

export function StorePreviewSection() {
  const {navigate} = usePlatform();
  const [items, setItems] = useState<StoreCosmeticItem[]>([]);
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/store/cosmetics?summary=true', {credentials: 'include'})
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{cosmetics?: StoreCosmeticItem[]; enabled?: boolean}>)
          : null,
      )
      .then((data) => {
        if (cancelled || !data) return;
        setEnabled(data.enabled !== false);
        setItems(Array.isArray(data.cosmetics) ? data.cosmetics.slice(0, 3) : []);
      })
      .catch(() => {
        // Leave empty on network failure — never show fake items
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section id="store" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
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
                Inspect capes in interactive 3D and equip unlocked cosmetics directly on your
                verified Minecraft UUID.
              </p>
            </div>

            <a
              href="/store"
              onClick={(e) => {
                e.preventDefault();
                navigate('store');
              }}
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
              return (
                <Reveal key={item.id} delay={0.05 * (idx + 1)}>
                  <button
                    type="button"
                    onClick={() => navigate('store')}
                    className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-slate-900/10 bg-white/90 text-left transition-colors hover:border-[#E25303]/45 dark:border-white/10 dark:bg-[#19191D] dark:hover:border-[#E25303]/50"
                  >
                    <div className="flex aspect-[4/3] w-full items-center justify-center border-b border-slate-900/10 bg-[#141418] p-6 dark:border-white/10">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={item.name}
                          loading="lazy"
                          decoding="async"
                          className={`h-full max-h-36 w-auto object-contain transition-transform duration-200 group-hover:scale-105 ${
                            item.category === 'cloaks' ? '[image-rendering:pixelated]' : ''
                          }`}
                        />
                      ) : (
                        <Sparkles className="h-7 w-7 text-[#E25303]/70" aria-hidden="true" />
                      )}
                    </div>
                    <div className="p-5">
                      <p className="text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
                        {COSMETIC_CATEGORY_LABELS[item.category] ?? item.category}
                      </p>
                      <h3 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-white">
                        {item.name}
                      </h3>
                    </div>
                  </button>
                </Reveal>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
