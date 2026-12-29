import {useEffect, useState} from 'react';
import {ExternalLinkType} from '../config/site';
import {BETA_DOWNLOAD_NOTICE, getDownloadPlatform} from '../lib/downloadPlatforms';
import {fetchCirrusGitHubData} from '../lib/github';
import {ActionLink} from './ActionLink';
import {
  AppleIcon,
  DiscordIcon,
  LinuxColorIcon,
  LinuxIcon,
  WindowsColorIcon,
  WindowsIcon,
} from './Icons';
import {ACTIVE_SEASONAL_THEME} from '../../shared/seasonalTheme';
import {TiltCard} from './TiltCard';
import {Reveal} from './Reveal';
import {SeasonalTrim} from './seasonal/SeasonalTrim';

function BetaTestersLabel() {
  return (
    <span
      tabIndex={0}
      aria-label="Beta Testers"
      className="group/beta absolute left-1/2 top-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold lowercase leading-none tracking-[0.08em] text-black focus:outline-none focus-visible:ring-2 focus-visible:ring-black/30"
    >
      beta
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-slate-900/10 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold normal-case tracking-wide text-white opacity-0 shadow-lg transition-all duration-150 group-hover/beta:visible group-hover/beta:opacity-100 group-focus-visible/beta:visible group-focus-visible/beta:opacity-100 dark:border-white/15 dark:bg-black"
      >
        Beta Testers
      </span>
    </span>
  );
}

interface DownloadSectionProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function DownloadSection({onExternalAction}: DownloadSectionProps) {
  const [latestReleaseTag, setLatestReleaseTag] = useState<string | null>(null);
  const [assetName, setAssetName] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchCirrusGitHubData({signal: controller.signal})
      .then((data) => {
        setLatestReleaseTag(data.latestRelease?.tag_name ?? null);
        setAssetName(data.latestWindowsAssetName);
      })
      .catch(() => {
        // Fallback smoothly via downloadLatestWindowsRelease
      });
    return () => controller.abort();
  }, []);

  return (
    <section id="download" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
              Download
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Get the latest Maple Client release.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
              Official builds download directly from our release server with full support for all
              Minecraft versions (1.8.9 through 1.21.4+). Select your operating system below.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {/* Windows Platform Card */}
          <Reveal delay={0.05}>
            <div className="cirrus-float-soft cirrus-float-delay-1 h-full">
              <TiltCard>
              <div className="relative flex h-full flex-col justify-between rounded-2xl border border-[#E25303]/18 bg-white/92 p-6 shadow-[0_14px_36px_rgba(15,23,42,0.06)] transition-colors duration-150 hover:border-[#E25303]/45 sm:p-7 dark:border-white/80 dark:bg-white/76 dark:ring-1 dark:ring-white/30 dark:backdrop-blur-2xl dark:backdrop-saturate-150 dark:shadow-[0_20px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.92)] dark:hover:border-white/95">
                <SeasonalTrim season={ACTIVE_SEASONAL_THEME} size="card" surface="light" edge="cap" />
                <div>
                  <div className="relative flex items-center justify-between gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-white text-black shadow-xs dark:border-black/15 dark:bg-white/75 dark:text-black">
                      <WindowsColorIcon className="h-5 w-5 dark:hidden" />
                      <WindowsIcon className="hidden h-5 w-5 text-black dark:block" />
                    </div>

                    <BetaTestersLabel />
                  </div>

                  <h3 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-black">
                    Windows
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-black/65">
                    Windows 10 / 11 (64-bit)
                    {latestReleaseTag ? ` · ${latestReleaseTag}` : ''}
                  </p>

                  <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-black/82">
                    Windows builds are currently open to approved Beta Testers. Apply in our Discord{' '}
                    <strong className="font-semibold text-slate-900 dark:text-black">
                      #support
                    </strong>{' '}
                    channel by opening a ticket to unlock your installer download.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-900/[0.06] pt-6 dark:border-black/15">
                  <span
                    title={BETA_DOWNLOAD_NOTICE}
                    className="group/dl relative inline-flex cursor-not-allowed"
                  >
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="pointer-events-none inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white opacity-60 shadow-[0_8px_22px_rgba(226,83,3,0.28)] dark:bg-black dark:text-white dark:opacity-75 dark:shadow-[0_10px_24px_rgba(0,0,0,0.26)]"
                    >
                      <WindowsIcon className="h-4 w-4 shrink-0" />
                      <span>Download for Windows</span>
                    </button>
                    <span
                      role="tooltip"
                      className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-2.5 w-64 -translate-x-1/2 rounded-xl border border-slate-900/10 bg-slate-950 px-3.5 py-2 text-center text-xs font-medium leading-snug text-white opacity-0 shadow-xl transition-all duration-150 group-hover/dl:visible group-hover/dl:opacity-100 dark:border-white/15 dark:bg-black"
                    >
                      {BETA_DOWNLOAD_NOTICE}
                    </span>
                  </span>

                  <ActionLink
                    linkType="discord"
                    onMissingLink={onExternalAction}
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-[#E25303] transition-all duration-150 hover:border-[#E25303]/45 hover:bg-[#FFF3EC] active:translate-y-px dark:border-black dark:bg-black dark:text-white dark:hover:border-neutral-800 dark:hover:bg-neutral-900"
                  >
                    <DiscordIcon className="h-4 w-4 shrink-0" />
                    <span>Apply on Discord</span>
                  </ActionLink>

                  {assetName && (
                    <span className="w-full font-mono text-[11px] text-slate-500 dark:text-black/65">
                      {assetName}
                    </span>
                  )}
                </div>
              </div>
              </TiltCard>
            </div>
          </Reveal>

          {/* macOS Platform Card */}
          <Reveal delay={0.08}>
            <div className="cirrus-float-soft cirrus-float-delay-2 h-full">
              <TiltCard>
              <div className="relative flex h-full flex-col justify-between rounded-2xl border border-[#E25303]/18 bg-white/92 p-6 shadow-[0_14px_36px_rgba(15,23,42,0.06)] transition-colors duration-150 hover:border-[#E25303]/45 sm:p-7 dark:border-white/80 dark:bg-white/76 dark:ring-1 dark:ring-white/30 dark:backdrop-blur-2xl dark:backdrop-saturate-150 dark:shadow-[0_20px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.92)] dark:hover:border-white/95">
                <SeasonalTrim season={ACTIVE_SEASONAL_THEME} size="card" surface="light" edge="cap" />
                <div>
                  <div className="relative flex items-center justify-between gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-white text-[#1D1D1F] shadow-xs dark:border-black/15 dark:bg-white/75 dark:text-black">
                      <AppleIcon className="h-5 w-5" />
                    </div>

                    <BetaTestersLabel />
                  </div>

                  <h3 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-black">
                    {getDownloadPlatform('macos').name}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-black/65">
                    {getDownloadPlatform('macos').subtitle}
                  </p>

                  <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-black/82">
                    macOS builds for Apple Silicon and Intel Macs are currently open to approved
                    Beta Testers. Apply in our Discord{' '}
                    <strong className="font-semibold text-slate-900 dark:text-black">
                      #support
                    </strong>{' '}
                    channel by opening a ticket to unlock your installer download.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-900/[0.06] pt-6 dark:border-black/15">
                  <span
                    title={BETA_DOWNLOAD_NOTICE}
                    className="group/dl relative inline-flex cursor-not-allowed"
                  >
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="pointer-events-none inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white opacity-60 shadow-[0_8px_22px_rgba(226,83,3,0.28)] dark:bg-black dark:text-white dark:opacity-75 dark:shadow-[0_10px_24px_rgba(0,0,0,0.26)]"
                    >
                      <AppleIcon className="h-4 w-4 shrink-0" />
                      <span>{getDownloadPlatform('macos').buttonLabel}</span>
                    </button>
                    <span
                      role="tooltip"
                      className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-2.5 w-64 -translate-x-1/2 rounded-xl border border-slate-900/10 bg-slate-950 px-3.5 py-2 text-center text-xs font-medium leading-snug text-white opacity-0 shadow-xl transition-all duration-150 group-hover/dl:visible group-hover/dl:opacity-100 dark:border-white/15 dark:bg-black"
                    >
                      {BETA_DOWNLOAD_NOTICE}
                    </span>
                  </span>

                  <ActionLink
                    linkType="discord"
                    onMissingLink={onExternalAction}
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-[#E25303] transition-all duration-150 hover:border-[#E25303]/45 hover:bg-[#FFF3EC] active:translate-y-px dark:border-black dark:bg-black dark:text-white dark:hover:border-neutral-800 dark:hover:bg-neutral-900"
                  >
                    <DiscordIcon className="h-4 w-4 shrink-0" />
                    <span>Apply on Discord</span>
                  </ActionLink>
                </div>
              </div>
              </TiltCard>
            </div>
          </Reveal>

          {/* Linux Platform Card */}
          <Reveal delay={0.11} className="md:col-span-2 lg:col-span-1">
            <div className="cirrus-float-soft cirrus-float-delay-3 h-full">
              <TiltCard>
              <div className="relative flex h-full flex-col justify-between rounded-2xl border border-[#E25303]/18 bg-white/92 p-6 shadow-[0_14px_36px_rgba(15,23,42,0.06)] transition-colors duration-150 hover:border-[#E25303]/45 sm:p-7 dark:border-white/80 dark:bg-white/76 dark:ring-1 dark:ring-white/30 dark:backdrop-blur-2xl dark:backdrop-saturate-150 dark:shadow-[0_20px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.92)] dark:hover:border-white/95">
                <SeasonalTrim season={ACTIVE_SEASONAL_THEME} size="card" surface="light" edge="cap" />
                <div>
                  <div className="relative flex items-center justify-between gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-white text-black shadow-xs dark:border-black/15 dark:bg-white/75 dark:text-black">
                      <LinuxColorIcon className="h-6 w-6 dark:hidden" />
                      <LinuxIcon className="hidden h-5 w-5 text-black dark:block" />
                    </div>

                    <BetaTestersLabel />
                  </div>

                  <h3 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-black">
                    {getDownloadPlatform('linux').name}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-black/65">
                    {getDownloadPlatform('linux').subtitle}
                  </p>

                  <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-black/82">
                    Linux builds are currently open to approved Beta Testers. Apply in our Discord{' '}
                    <strong className="font-semibold text-slate-900 dark:text-black">
                      #support
                    </strong>{' '}
                    channel by opening a ticket to unlock your download.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-900/[0.06] pt-6 dark:border-black/15">
                  <span
                    title={BETA_DOWNLOAD_NOTICE}
                    className="group/dl relative inline-flex cursor-not-allowed"
                  >
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="pointer-events-none inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white opacity-60 shadow-[0_8px_22px_rgba(226,83,3,0.28)] dark:bg-black dark:text-white dark:opacity-75 dark:shadow-[0_10px_24px_rgba(0,0,0,0.26)]"
                    >
                      <LinuxIcon className="h-4 w-4 shrink-0" />
                      <span>{getDownloadPlatform('linux').buttonLabel}</span>
                    </button>
                    <span
                      role="tooltip"
                      className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-2.5 w-64 -translate-x-1/2 rounded-xl border border-slate-900/10 bg-slate-950 px-3.5 py-2 text-center text-xs font-medium leading-snug text-white opacity-0 shadow-xl transition-all duration-150 group-hover/dl:visible group-hover/dl:opacity-100 dark:border-white/15 dark:bg-black"
                    >
                      {BETA_DOWNLOAD_NOTICE}
                    </span>
                  </span>

                  <ActionLink
                    linkType="discord"
                    onMissingLink={onExternalAction}
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-[#E25303] transition-all duration-150 hover:border-[#E25303]/45 hover:bg-[#FFF3EC] active:translate-y-px dark:border-black dark:bg-black dark:text-white dark:hover:border-neutral-800 dark:hover:bg-neutral-900"
                  >
                    <DiscordIcon className="h-4 w-4 shrink-0" />
                    <span>Apply on Discord</span>
                  </ActionLink>
                </div>
              </div>
              </TiltCard>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
