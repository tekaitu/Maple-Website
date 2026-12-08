import {ArrowRight, Clock, Feather, Shield, Sparkles, ShoppingBag} from 'lucide-react';
import {usePlatform} from '../context/PlatformContext';
import {MapleShardIcon} from './MapleShardIcon';
import {Reveal} from './Reveal';

const PREVIEW_CATALOG = [
  {
    id: 'maple-cloak',
    category: 'Cloaks & Capes',
    name: 'Maple Autumn Cloak',
    summary: 'Animated ember-weave cape with dynamic sprint trail sync across 1.8.9 through 1.21.4+.',
    icon: Shield,
  },
  {
    id: 'seraph-wings',
    category: 'Wings & Auras',
    name: 'Emberlight Wings',
    summary: 'Lightweight 3D cosmetic wings built for clean PvP visibility with zero FPS drop.',
    icon: Feather,
  },
  {
    id: 'crown-badge',
    category: 'Nametags & Emotes',
    name: 'Seasonal Maple Crest',
    summary: 'Verified nametag crest and custom lobby particle ring synced to your Maple Account.',
    icon: Sparkles,
  },
];

export function StorePreviewSection() {
  const {navigate, openShardsModal} = usePlatform();

  return (
    <section id="store" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col justify-between gap-6 border-b border-slate-900/10 pb-8 md:flex-row md:items-end dark:border-white/10">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>Maple Store · Coming Soon</span>
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 text-balance sm:text-4xl dark:text-white">
                Cosmetics &amp; Maple Leaf&apos;s Store opening soon.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
                We are finishing in-game cosmetic previews, verified Minecraft Java gifting, and
                Maple Leaf&apos;s bundle checkout. Browse the upcoming collection at{' '}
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
                <span>Open /store Preview</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        </Reveal>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
          {PREVIEW_CATALOG.map((item, idx) => {
            const Icon = item.icon;
            const darkStyles = [
              {
                card: 'dark:border-[#E47735]/25 dark:bg-gradient-to-br dark:from-[#2C1306]/95 dark:to-[#180A05]/95 dark:hover:border-[#E47735]/45',
                icon: 'dark:border-[#E47735]/30 dark:bg-[#E25303]/20 dark:text-[#F09A5A]',
                cat: 'dark:text-[#F09A5A]',
              },
              {
                card: 'dark:border-amber-400/25 dark:bg-gradient-to-br dark:from-[#2B1907]/95 dark:to-[#180A05]/95 dark:hover:border-amber-400/45',
                icon: 'dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300',
                cat: 'dark:text-amber-300',
              },
              {
                card: 'dark:border-rose-400/25 dark:bg-gradient-to-br dark:from-[#2B1012]/95 dark:to-[#180A05]/95 dark:hover:border-rose-400/45',
                icon: 'dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-200',
                cat: 'dark:text-rose-300',
              },
            ][idx % 3];
            return (
              <Reveal key={item.id} delay={0.05 * (idx + 1)}>
                <div className={`flex h-full flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/90 p-6 shadow-xs transition-colors hover:border-[#E25303]/40 ${darkStyles.card}`}>
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <div className={`flex h-10 w-10 items-center justify-center rounded-xl border border-[#E25303]/20 bg-[#FFF3EC] text-[#E25303] ${darkStyles.icon}`}>
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-[#A5A09B]">
                        <Clock className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                        <span>Coming Soon</span>
                      </span>
                    </div>

                    <p className={`mt-4 text-xs font-medium text-[#E25303] ${darkStyles.cat}`}>
                      {item.category}
                    </p>
                    <h3 className="mt-1 font-display text-lg font-bold text-slate-950 dark:text-white">
                      {item.name}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {item.summary}
                    </p>
                  </div>

                  <div className="mt-6 flex items-center justify-between border-t border-slate-900/[0.06] pt-4 text-xs dark:border-white/[0.08]">
                    <span className="text-slate-500 dark:text-[#A5A09B]">
                      Synced via Maple Leaf&apos;s
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('store')}
                      className="font-semibold text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-white"
                    >
                      Preview in Store →
                    </button>
                  </div>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
