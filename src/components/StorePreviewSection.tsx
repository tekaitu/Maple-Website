import {ArrowRight, ShoppingBag} from 'lucide-react';
import {usePlatform} from '../context/PlatformContext';
import {MapleShardIcon} from './MapleShardIcon';
import {Reveal} from './Reveal';
import {SectionBetaTag, useSectionFlag} from './SectionBetaTag';

export function StorePreviewSection() {
  const {navigate, openShardsModal} = usePlatform();
  const bundlesFlag = useSectionFlag('section_store_bundles');

  if (!bundlesFlag.isVisible) {
    return null;
  }

  return (
    <section id="store" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col justify-between gap-6 border-b border-slate-900/10 pb-8 md:flex-row md:items-end dark:border-white/10">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  <span>Maple Store</span>
                </p>
                {bundlesFlag.isBeta && <SectionBetaTag flagKey="section_store_bundles" />}
              </div>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 text-balance sm:text-4xl dark:text-white">
                Maple Leaf&apos;s &amp; Maple+ Membership.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
                Top up Maple Leaf&apos;s bundles and manage your Maple+ membership safely through
                Tebex at{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  /store
                </span>
                .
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
      </div>
    </section>
  );
}
