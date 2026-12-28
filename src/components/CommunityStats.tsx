import {ComponentType, useCallback, useEffect, useState} from 'react';
import {motion, useReducedMotion} from 'motion/react';
import {Download, Star, Tag, Sliders, RefreshCw} from 'lucide-react';
import {BUILT_IN_MODULE_COUNT} from './CirrusModMenu';
import {CirrusGitHubData, fetchCirrusGitHubData} from '../lib/github';
import {Reveal} from './Reveal';

interface StatCardItem {
  id: string;
  label: string;
  value: string;
  description: string;
  icon: ComponentType<{className?: string}>;
}

export function CommunityStats() {
  const [data, setData] = useState<CirrusGitHubData | null>(null);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const shouldReduceMotion = useReducedMotion();

  const loadStats = useCallback(async (force = false, signal?: AbortSignal) => {
    setStatus('loading');
    try {
      const result = await fetchCirrusGitHubData({force, signal});
      setData(result);
      setStatus('success');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadStats(false, controller.signal);
    return () => controller.abort();
  }, [loadStats]);

  const cards: StatCardItem[] = [
    {
      id: 'downloads',
      label: 'Release Downloads',
      value:
        status === 'loading'
          ? '...'
          : status === 'error'
            ? '—'
            : (data?.totalDownloads ?? 0).toLocaleString(),
      description: 'Verified release downloads tracked across published builds.',
      icon: Download,
    },
    {
      id: 'stars',
      label: 'Community Stars',
      value:
        status === 'loading'
          ? '...'
          : status === 'error'
            ? '—'
            : (data?.stars ?? 0).toLocaleString(),
      description: 'Community supporters starring the Maple Client project.',
      icon: Star,
    },
    {
      id: 'releases',
      label: 'Published Releases',
      value:
        status === 'loading'
          ? '...'
          : status === 'error'
            ? '—'
            : (data?.releases.length ?? 0).toLocaleString(),
      description: data?.latestRelease
        ? `Latest release: ${data.latestRelease.tag_name}`
        : 'Builds are delivered as direct installer downloads.',
      icon: Tag,
    },
    {
      id: 'total-mods',
      label: 'Mod Menu Modules',
      value: BUILT_IN_MODULE_COUNT.toString(),
      description: 'Core HUD, performance, and visual modules in the menu.',
      icon: Sliders,
    },
  ];

  const statDarkAccents: Record<string, {card: string; icon: string; value: string}> = {
    downloads: {
      card: 'dark:border-[#E47735]/25 dark:bg-gradient-to-br dark:from-[#2C1306]/95 dark:to-[#180A05]/95 dark:hover:border-[#E47735]/45',
      icon: 'dark:border-[#E47735]/30 dark:bg-[#E25303]/20 dark:text-[#F09A5A]',
      value: 'dark:text-[#FFE3D1]',
    },
    stars: {
      card: 'dark:border-amber-400/25 dark:bg-gradient-to-br dark:from-[#2A1906]/95 dark:to-[#180A05]/95 dark:hover:border-amber-400/45',
      icon: 'dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300',
      value: 'dark:text-amber-100',
    },
    releases: {
      card: 'dark:border-orange-300/25 dark:bg-gradient-to-br dark:from-[#27140A]/95 dark:to-[#180A05]/95 dark:hover:border-orange-300/45',
      icon: 'dark:border-orange-300/30 dark:bg-orange-500/15 dark:text-orange-200',
      value: 'dark:text-orange-100',
    },
    'total-mods': {
      card: 'dark:border-rose-400/25 dark:bg-gradient-to-br dark:from-[#2A1013]/95 dark:to-[#180A05]/95 dark:hover:border-rose-400/45',
      icon: 'dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-200',
      value: 'dark:text-rose-100',
    },
  };

  return (
    <section
      id="community-stats"
      className="border-y border-[#E25303]/12 bg-white/60 py-20 backdrop-blur-xs sm:py-24 dark:border-white/[0.08] dark:bg-[#141416]/50"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
                Project Stats
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
                Live project &amp; release metrics.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
                Real-time release downloads, community stars, and published Maple Client builds.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void loadStats(true)}
                disabled={status === 'loading'}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg border border-slate-900/12 bg-white/90 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-all duration-150 hover:bg-white dark:hover:bg-[#3B1909] hover:text-[#E25303] active:translate-y-px disabled:cursor-wait disabled:opacity-60 dark:border-amber-400/25 dark:bg-[#2E1306]/90 dark:text-[#FFD7BE] dark:hover:border-amber-400/45 dark:hover:text-white"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </Reveal>

        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((stat, idx) => {
            const Icon = stat.icon;
            const delayClass = `cirrus-float-delay-${(idx % 4) + 1}`;
            const accent = statDarkAccents[stat.id] ?? statDarkAccents.downloads;
            return (
              <div key={stat.id} className={`cirrus-float-soft ${delayClass} h-full`}>
                <motion.article
                  initial={shouldReduceMotion ? undefined : {opacity: 0, y: 16}}
                  whileInView={shouldReduceMotion ? undefined : {opacity: 1, y: 0}}
                  viewport={{once: true, amount: 0.15}}
                  transition={{
                    duration: 0.35,
                    delay: shouldReduceMotion ? 0 : idx * 0.06,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  whileHover={shouldReduceMotion ? undefined : {y: -3}}
                  className={`flex h-full flex-col justify-between rounded-2xl border border-[#E25303]/15 bg-white/90 p-6 shadow-[0_12px_30px_rgba(15,23,42,0.05)] transition-colors duration-150 hover:border-[#E25303]/45 dark:shadow-[0_12px_30px_rgba(0,0,0,0.45)] ${accent.card}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-slate-600 dark:text-[#D2CCC6]">
                        {stat.label}
                      </span>
                      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E25303]/15 bg-[#FFF3EC] text-[#E25303] ${accent.icon}`}>
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                    </div>

                    <div className={`mt-5 font-display text-3xl font-bold tracking-tight tabular-nums text-slate-950 sm:text-4xl ${accent.value}`}>
                      {stat.value}
                    </div>
                  </div>

                  <p className="mt-4 border-t border-slate-900/[0.06] pt-3.5 text-xs leading-relaxed text-slate-500 dark:border-white/[0.08] dark:text-[#A5A09B]">
                    {stat.description}
                  </p>
                </motion.article>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
