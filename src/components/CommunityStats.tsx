import {ComponentType, useCallback, useEffect, useState} from 'react';
import {motion, useReducedMotion} from 'motion/react';
import {Download, Star, Tag, Sliders, RefreshCw, ExternalLink} from 'lucide-react';
import {BUILT_IN_MODULE_COUNT} from './CirrusModMenu';
import {CirrusGitHubData, fetchCirrusGitHubData} from '../lib/github';
import {siteConfig} from '../config/site';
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
      description: 'Verified asset downloads tracked across GitHub Releases.',
      icon: Download,
    },
    {
      id: 'stars',
      label: 'GitHub Stars',
      value:
        status === 'loading'
          ? '...'
          : status === 'error'
            ? '—'
            : (data?.stars ?? 0).toLocaleString(),
      description: 'Community members starring tekaitu/Cirrus-Client on GitHub.',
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
        ? `Latest release tag: ${data.latestRelease.tag_name}`
        : 'Builds are published directly to GitHub Releases.',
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

  return (
    <section
      id="community-stats"
      className="border-y border-[#246BFD]/[0.08] bg-white/40 py-20 backdrop-blur-xs sm:py-24 dark:border-white/[0.08] dark:bg-[#12151E]/60"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-[#246BFD] dark:text-[#689BFF]">
                Project Stats
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
                Live metrics from GitHub.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
                Real-time release downloads, stars, and published versions pulled directly from
                the official repository.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void loadStats(true)}
                disabled={status === 'loading'}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg border border-slate-900/[0.08] bg-white/85 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-all duration-150 hover:bg-white hover:text-[#246BFD] active:translate-y-px disabled:cursor-wait disabled:opacity-60 dark:border-white/12 dark:bg-[#191D28] dark:text-[#A0A5B0] dark:hover:text-white"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>

              <a
                href={data?.repoUrl ?? siteConfig.links.githubRepo ?? '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg border border-slate-900/[0.08] bg-white/85 px-3.5 py-2 text-xs font-semibold text-slate-900 transition-all duration-150 hover:border-[#246BFD]/50 hover:bg-white active:translate-y-px dark:border-white/12 dark:bg-[#191D28] dark:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#246BFD] dark:text-[#689BFF]" aria-hidden="true" />
                <span>tekaitu/Cirrus-Client</span>
              </a>
            </div>
          </div>
        </Reveal>

        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((stat, idx) => {
            const Icon = stat.icon;
            const delayClass = `cirrus-float-delay-${(idx % 4) + 1}`;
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
                  className="flex h-full flex-col justify-between rounded-2xl border border-[#246BFD]/12 bg-white/85 p-6 shadow-[0_12px_30px_rgba(36,107,253,0.06)] transition-colors duration-150 hover:border-[#246BFD]/45 dark:border-white/[0.08] dark:bg-[#161A24]/95 dark:shadow-[0_12px_30px_rgba(0,0,0,0.4)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-slate-600 dark:text-[#A0A5B0]">
                        {stat.label}
                      </span>
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#246BFD]/15 bg-[#EEF3FF] text-[#246BFD] dark:border-white/[0.08] dark:bg-[#1E2434] dark:text-[#689BFF]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                    </div>

                    <div className="mt-5 font-display text-3xl font-bold tracking-tight tabular-nums text-slate-950 sm:text-4xl dark:text-white">
                      {stat.value}
                    </div>
                  </div>

                  <p className="mt-4 border-t border-slate-900/[0.07] pt-3.5 text-xs leading-relaxed text-slate-500 dark:border-white/[0.06] dark:text-[#A0A5B0]">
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
