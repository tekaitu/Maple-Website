import {useEffect, useState} from 'react';
import {Bug} from 'lucide-react';
import {ExternalLinkType} from '../config/site';
import {fetchCirrusGitHubData} from '../lib/github';
import {ActionLink} from './ActionLink';
import {CirrusModMenu} from './CirrusModMenu';
import {DiscordIcon, GitHubIcon, WindowsIcon} from './Icons';
import {Reveal} from './Reveal';

const BETA_DOWNLOAD_NOTICE =
  'Beta Tester access required — apply in Discord #support to unlock downloads.';

interface HeroProps {
  onExternalAction: (type: ExternalLinkType) => void;
  onApplyBeta: () => void;
}

export function Hero({onExternalAction, onApplyBeta}: HeroProps) {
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
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="font-display text-4xl font-light tracking-tight text-slate-900 sm:text-5xl lg:text-[56px] lg:leading-[1.08] text-balance dark:text-white">
              Maple —{' '}
              <span className="font-extrabold text-slate-950 dark:text-white">
                built for pure FPS.
              </span>
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#F4D9CA]">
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
                  className="pointer-events-none inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#E25303] px-6 py-3.5 text-sm font-semibold text-white opacity-60 shadow-[0_10px_28px_rgba(226,83,3,0.28)] dark:bg-white dark:text-black dark:shadow-[0_10px_28px_rgba(255,255,255,0.12)]"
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
                  className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-2.5 w-64 -translate-x-1/2 rounded-xl border border-[#E25303]/20 bg-white px-3.5 py-2 text-center text-xs font-medium leading-snug text-slate-800 opacity-0 shadow-xl transition-all duration-150 group-hover/dl:visible group-hover/dl:opacity-100 dark:border-white/[0.16] dark:bg-[#220B02] dark:text-[#FCEFE8]"
                >
                  {BETA_DOWNLOAD_NOTICE}
                </span>
              </span>

              <button
                type="button"
                onClick={onApplyBeta}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-50 px-5 py-3.5 text-sm font-semibold text-emerald-700 shadow-[0_6px_18px_rgba(16,185,129,0.16)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-emerald-600 hover:text-white dark:border-emerald-400/35 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-500 dark:hover:text-slate-950"
              >
                <Bug className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Apply for Beta Tester</span>
              </button>

              <ActionLink
                linkType="discord"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/[0.08] bg-white/85 px-5 py-3.5 text-sm font-semibold text-slate-800 shadow-[0_6px_18px_rgba(15,23,42,0.06)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-white dark:border-white/[0.16] dark:bg-[#220B01]/85 dark:text-white dark:hover:bg-[#381402]"
              >
                <DiscordIcon className="h-4 w-4 shrink-0" />
                <span>Support</span>
              </ActionLink>

              <button
                type="button"
                disabled
                aria-disabled="true"
                className="inline-flex whitespace-nowrap shrink-0 cursor-not-allowed items-center gap-2 rounded-xl border border-slate-900/[0.07] bg-slate-100/75 px-5 py-3.5 text-sm font-semibold text-slate-400 opacity-70 dark:border-white/[0.1] dark:bg-[#220B01]/55 dark:text-[#F4D9CA]/55"
              >
                <GitHubIcon className="h-4 w-4 shrink-0" />
                <span>View on GitHub</span>
              </button>
            </div>

            <p className="mt-4 text-xs text-slate-500 dark:text-[#F4D9CA]/85">
              Supports all Minecraft versions (1.8.9 – 1.21.4+) · Direct Windows installer
              download · Native Linux support in development.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.12} className="relative mt-12 sm:mt-14">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-8 left-1/2 h-64 w-3/4 -translate-x-1/2 rounded-full bg-slate-900/10 blur-3xl dark:bg-[#E25303]/28"
          />
          <div className="relative">
            <CirrusModMenu />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
