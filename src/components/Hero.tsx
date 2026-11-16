import {ExternalLinkType} from '../config/site';
import {ActionLink} from './ActionLink';
import {CirrusModMenu} from './CirrusModMenu';
import {DiscordIcon, GitHubIcon, WindowsIcon} from './Icons';
import {Reveal} from './Reveal';

interface HeroProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function Hero({onExternalAction}: HeroProps) {
  return (
    <section id="home" className="relative overflow-hidden pt-16 pb-16 sm:pt-24 sm:pb-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="font-display text-4xl font-light tracking-tight text-slate-900 sm:text-5xl lg:text-[56px] lg:leading-[1.08] text-balance dark:text-white">
              Cirrus —{' '}
              <span className="font-extrabold text-slate-950 dark:text-white">
                the sky is the limit.
              </span>
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#A0A5B0]">
              Cirrus Client ships maximum FPS optimizations and clean HUD modules across{' '}
              <span className="font-semibold text-slate-900 dark:text-white">
                all Minecraft versions
              </span>
              , built open source and community driven.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <ActionLink
                linkType="windowsDownload"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#246BFD] px-6 py-3.5 text-sm font-semibold text-white shadow-[0_10px_28px_rgba(36,107,253,0.36),inset_0_1px_0_rgba(255,255,255,0.22)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#1455FF]"
              >
                <WindowsIcon className="h-4 w-4 shrink-0" />
                <span>Download for Windows</span>
              </ActionLink>

              <ActionLink
                linkType="discord"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/[0.08] bg-white/85 px-5 py-3.5 text-sm font-semibold text-slate-800 shadow-[0_6px_18px_rgba(15,23,42,0.06)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-white dark:border-white/[0.1] dark:bg-[#191D28] dark:text-white dark:hover:bg-[#222736]"
              >
                <DiscordIcon className="h-4 w-4 shrink-0" />
                <span>Support</span>
              </ActionLink>

              <ActionLink
                linkType="githubRepo"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/[0.08] bg-white/85 px-5 py-3.5 text-sm font-semibold text-slate-800 shadow-[0_6px_18px_rgba(15,23,42,0.06)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-white dark:border-white/[0.1] dark:bg-[#191D28] dark:text-white dark:hover:bg-[#222736]"
              >
                <GitHubIcon className="h-4 w-4 shrink-0" />
                <span>View on GitHub</span>
              </ActionLink>
            </div>

            <p className="mt-4 text-xs text-slate-500 dark:text-[#A0A5B0]">
              Supports all Minecraft versions (1.8.9 – 1.21.4+) via{' '}
              <ActionLink
                linkType="githubReleases"
                onMissingLink={onExternalAction}
                className="underline decoration-slate-400 underline-offset-4 transition-colors hover:text-[#246BFD] dark:hover:text-white"
              >
                GitHub Releases
              </ActionLink>{' '}
              · Native Linux support in development.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.12} className="relative mt-12 sm:mt-14">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-8 left-1/2 h-64 w-3/4 -translate-x-1/2 rounded-full bg-slate-900/10 blur-3xl dark:bg-white/10"
          />
          <div className="relative">
            <CirrusModMenu />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
