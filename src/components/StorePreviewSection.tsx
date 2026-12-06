import {ArrowRight, ShoppingBag} from 'lucide-react';
import {useEffect, useState} from 'react';
import {COSMETIC_CATEGORY_LABELS, type StoreCosmeticDto} from '../../shared/bbmodel';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import {BbmodelViewer} from './BbmodelViewer';
import {MapleShardIcon} from './MapleShardIcon';
import {Reveal} from './Reveal';

export function StorePreviewSection() {
  const {capabilities, navigate, openShardsModal} = usePlatform();
  const betaCap = capabilities.featureFlags?.beta_cosmetics_showcase;
  const cosmeticsBetaEnabled = Boolean(betaCap?.enabled);
  const cosmeticsIsBeta = betaCap ? betaCap.isBeta : true;

  const [cosmetics, setCosmetics] = useState<StoreCosmeticDto[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!cosmeticsBetaEnabled) {
      setCosmetics([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void mapleApiRequest<{cosmetics?: StoreCosmeticDto[]; betaEnabled?: boolean}>(
      '/api/v1/store/cosmetics',
    )
      .then((res) => {
        if (cancelled) return;
        if (res.ok && Array.isArray(res.data.cosmetics)) {
          setCosmetics(res.data.cosmetics.slice(0, 3));
        } else {
          setCosmetics([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cosmeticsBetaEnabled]);

  return (
    <section id="store" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col justify-between gap-6 border-b border-slate-900/10 pb-8 md:flex-row md:items-end dark:border-white/10">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  <span>{cosmeticsBetaEnabled ? 'Maple Store · 3D Cosmetics' : 'Maple Store'}</span>
                </p>
                {cosmeticsBetaEnabled && cosmeticsIsBeta && (
                  <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-400/20 dark:text-amber-300">
                    Beta
                  </span>
                )}
              </div>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 text-balance sm:text-4xl dark:text-white">
                {cosmeticsBetaEnabled
                  ? "3D Cosmetics & Maple Leaf's Store."
                  : "Maple Leaf's & Maple+ Membership."}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
                {cosmeticsBetaEnabled ? (
                  <>
                    Inspect custom 3D cosmetics live, unlock designs with Maple Leaf&apos;s, and
                    sync ownership directly to your Maple Account at{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      /store
                    </span>
                    .
                  </>
                ) : (
                  <>
                    Top up Maple Leaf&apos;s bundles and manage your Maple+ membership safely through
                    Tebex at{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      /store
                    </span>
                    .
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={openShardsModal}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-xs transition-colors hover:border-[#E25303]/45 hover:bg-[#FFF3EC] dark:border-white/15 dark:bg-[#202024] dark:text-white dark:hover:bg-[#491B03]"
              >
                <MapleShardIcon className="h-5 w-5" />
                <span>About Maple Leaf&apos;s</span>
              </button>

              <a
                href="/store"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('store');
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_22px_rgba(226,83,3,0.28)] transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
              >
                <span>Open /store</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        </Reveal>

        {cosmeticsBetaEnabled && (
          <div className="mt-10" data-testid="home-cosmetics-preview">
            {loading ? (
              <div className="rounded-2xl border border-slate-900/10 bg-white/80 p-8 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#1E0C04]/80 dark:text-[#C99B83]">
                Loading published cosmetics…
              </div>
            ) : cosmetics.length === 0 ? (
              <div className="rounded-2xl border border-slate-900/10 bg-white/85 p-8 text-center text-sm text-slate-600 dark:border-white/10 dark:bg-[#1E0C04]/80 dark:text-[#E8C5B3]">
                Cosmetics feature is active — visit{' '}
                <button
                  type="button"
                  onClick={() => navigate('store')}
                  className="font-bold text-[#E25303] underline underline-offset-2 dark:text-[#FFB58A]"
                >
                  /store
                </button>{' '}
                to browse as new items are published.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                {cosmetics.map((item, idx) => {
                  const categoryLabel = COSMETIC_CATEGORY_LABELS[item.category] ?? 'Cosmetic';
                  return (
                    <Reveal key={item.id} delay={0.05 * (idx + 1)}>
                      <div className="flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-900/10 bg-white/95 shadow-xs transition-colors hover:border-[#E25303]/40 dark:border-white/12 dark:bg-gradient-to-br dark:from-[#2C1306]/95 dark:to-[#180A05]/95 dark:hover:border-[#E47735]/45">
                        <div>
                          <div className="relative border-b border-slate-900/10 bg-gradient-to-b from-slate-100 to-slate-200 dark:border-white/10 dark:from-[#1f1f24] dark:to-[#131317]">
                            <BbmodelViewer
                              model={item.bbmodel}
                              title={item.name}
                              interactive={true}
                              autoRotate={true}
                              className="h-48 w-full"
                            />
                            <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-slate-950/75 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                              {categoryLabel}
                            </span>
                          </div>

                          <div className="p-6 pb-0">
                            <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                              {item.name}
                            </h3>
                            <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                              {item.description}
                            </p>
                          </div>
                        </div>

                        <div className="mt-5 flex items-center justify-between border-t border-slate-900/[0.06] px-6 py-4 text-xs dark:border-white/[0.08]">
                          <span className="inline-flex items-center gap-1.5 font-mono font-extrabold text-[#E25303] dark:text-amber-300">
                            <MapleShardIcon className="h-4 w-4" />
                            <span>
                              {item.priceShards === 0
                                ? 'FREE'
                                : `${item.priceShards.toLocaleString()} Maple Leaf's`}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate('store')}
                            className="font-semibold text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-white"
                          >
                            Inspect in Store →
                          </button>
                        </div>
                      </div>
                    </Reveal>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
