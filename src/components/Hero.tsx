import {useEffect, useState} from 'react';
import {ExternalLinkType} from '../config/site';
import {fetchCirrusGitHubData} from '../lib/github';
import {ActionLink} from './ActionLink';
import {CirrusModMenu} from './CirrusModMenu';
import {HomepageSectionsNav} from './HomepageSectionsNav';
import {DiscordIcon, GitHubIcon, WindowsIcon} from './Icons';
import {Reveal} from './Reveal';

const BETA_DOWNLOAD_NOTICE =
  'Beta Tester access required — check the Beta announcement in Notifications or Discord #support.';

interface HeroProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function Hero({onExternalAction}: HeroProps) {
  const [latestTag, setLatestTag] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchCirrusGitHubData({signal: controller.signal})
      .then((data) => {
        setLatestTag(data.latestRelease?.tag_name ?? null);
      })
      .catch(() => {
        // Keep clean UI if rate-limited
      });
    return () => controller.abort();
  }, []);

  return (
    <section id="home" className="relative overflow-hidden pt-16 pb-16 sm:pt-24 sm:pb-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="lg:grid lg:grid-cols-[228px_minmax(0,1fr)] lg:items-start lg:gap-8 xl:grid-cols-[248px_minmax(0,1fr)] xl:gap-12">
          <aside className="hidden lg:block lg:pt-10 xl:pt-14">
            <Reveal delay={0.08}>
              <HomepageSectionsNav variant="rail" />
            </Reveal>
          </aside>

          <div className="min-w-0">
            <Reveal>
              <div className="mx-auto max-w-3xl text-center">
            <h1 className="font-display text-4xl font-light tracking-tight text-slate-900 sm:text-5xl lg:text-[56px] lg:leading-[1.08] text-balance dark:text-white">
              Maple —{' '}
              <span className="font-extrabold text-slate-950 dark:text-white">
                built for pure FPS.
              </span>
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#D2CCC6]">
              Maple Client ships maximum FPS optimizations and clean HUD modules across{' '}
              <span className="font-semibold text-slate-900 dark:text-white">
                all Minecraft versions
              </span>
              , built open source and community driven.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <span
                title={BETA_DOWNLOAD_NOTICE}
                className="group/dl relative inline-flex cursor-not-allowed"
              >
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="pointer-events-none inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#E25303] px-6 py-3.5 text-sm font-semibold text-white opacity-60 shadow-[0_12px_32px_rgba(226,83,3,0.28)] dark:bg-white dark:text-black dark:shadow-[0_10px_28px_rgba(255,255,255,0.12)]"
                >
                  <WindowsIcon className="h-4 w-4 shrink-0" />
                  <span>
                    {latestTag
                      ? `Download for Windows (${latestTag})`
                      : 'Download for Windows'}
                  </span>
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-2.5 w-64 -translate-x-1/2 rounded-xl border border-slate-900/10 bg-slate-950 px-3.5 py-2 text-center text-xs font-medium leading-snug text-white opacity-0 shadow-xl transition-all duration-150 group-hover/dl:visible group-hover/dl:opacity-100 dark:border-white/15 dark:bg-[#202024]"
                >
                  {BETA_DOWNLOAD_NOTICE}
                </span>
              </span>

              <ActionLink
                linkType="discord"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/12 bg-white/90 px-5 py-3.5 text-sm font-semibold text-slate-900 shadow-[0_6px_18px_rgba(15,23,42,0.06)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-white dark:border-white/15 dark:bg-[#19191D]/80 dark:text-white dark:hover:bg-[#19191D]"
              >
                <DiscordIcon className="h-4 w-4 shrink-0" />
                <span>Support</span>
              </ActionLink>

              <button
                type="button"
                disabled
                aria-disabled="true"
                className="inline-flex whitespace-nowrap shrink-0 cursor-not-allowed items-center gap-2 rounded-xl border border-slate-900/10 bg-white/60 px-5 py-3.5 text-sm font-semibold text-slate-400 opacity-70 dark:border-white/12 dark:bg-[#19191D]/50 dark:text-[#A5A09B]/60"
              >
                <GitHubIcon className="h-4 w-4 shrink-0" />
                <span>View on GitHub</span>
              </button>
            </div>

            <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">
              Supports all Minecraft versions (1.8.9 – 1.21.4+) · Direct Windows installer
              download · Native Linux support in development.
            </p>
          </div>
        </Reveal>

            <div className="mx-auto mt-8 max-w-2xl lg:hidden">
              <Reveal delay={0.08}>
                <HomepageSectionsNav variant="grid" />
              </Reveal>
            </div>

            <Reveal delay={0.12} className="relative mt-10 sm:mt-12 lg:mt-14">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-8 left-1/2 h-64 w-3/4 -translate-x-1/2 rounded-full bg-[#E25303]/12 blur-3xl dark:bg-[#E25303]/22"
              />
              <div className="relative">
                <CirrusModMenu />
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
