import {useEffect, useState} from 'react';
import {CheckCircle2, Clock} from 'lucide-react';
import {ExternalLinkType} from '../config/site';
import {fetchCirrusGitHubData} from '../lib/github';
import {ActionLink} from './ActionLink';
import {WindowsIcon, LinuxIcon, DiscordIcon} from './Icons';
import {TiltCard} from './TiltCard';
import {Reveal} from './Reveal';

const BETA_DOWNLOAD_NOTICE = 'You can download our client once we enter the beta phase.';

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
            <p className="text-sm font-semibold text-[#E25303] dark:text-[#FFB58A]">
              Download
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Get the latest Maple Client release.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#F4D9CA]">
              Official builds download directly from our release server with full support for all
              Minecraft versions (1.8.9 through 1.21.4+). Select your operating system below.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Windows Platform Card */}
          <Reveal delay={0.05}>
            <div className="cirrus-float-soft cirrus-float-delay-1 h-full">
              <TiltCard>
              <div className="flex h-full flex-col justify-between rounded-2xl border border-[#E25303]/15 bg-white/88 p-6 shadow-[0_14px_36px_rgba(226,83,3,0.1)] transition-colors duration-150 hover:border-[#E25303]/50 sm:p-8 dark:border-white/[0.14] dark:bg-[#220B02]/92 dark:shadow-[0_14px_36px_rgba(0,0,0,0.45)]">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E25303]/25 bg-[#FFF1E8] text-[#E25303] dark:border-[#E25303]/40 dark:bg-[#381402] dark:text-[#FF9E66]">
                        <WindowsIcon className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                          Windows
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-[#E8C5B3]">
                          Windows 10 / 11 (64-bit)
                          {latestReleaseTag ? ` · ${latestReleaseTag}` : ''}
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#E25303]/30 bg-[#FFF1E8] px-2.5 py-1 text-xs font-semibold tracking-wide text-[#E25303] dark:border-[#E25303]/45 dark:bg-[#381402] dark:text-[#FF9E66]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>AVAILABLE</span>
                    </span>
                  </div>

                  <p className="mt-5 text-sm leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                    Download the latest stable Windows installer directly. Includes the Maple Client
                    launcher and automatic update support.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/[0.08] pt-6 dark:border-white/[0.1]">
                  <span
                    title={BETA_DOWNLOAD_NOTICE}
                    className="group/dl relative inline-flex cursor-not-allowed"
                  >
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="pointer-events-none inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white opacity-60 shadow-[0_8px_22px_rgba(226,83,3,0.28)] dark:bg-white dark:text-black dark:shadow-[0_8px_22px_rgba(255,255,255,0.12)]"
                    >
                      <WindowsIcon className="h-4 w-4 shrink-0" />
                      <span>Download for Windows</span>
                    </button>
                    <span
                      role="tooltip"
                      className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-2.5 w-64 -translate-x-1/2 rounded-xl border border-[#E25303]/20 bg-white px-3.5 py-2 text-center text-xs font-medium leading-snug text-slate-800 opacity-0 shadow-xl transition-all duration-150 group-hover/dl:visible group-hover/dl:opacity-100 dark:border-white/[0.16] dark:bg-[#220B02] dark:text-[#FCEFE8]"
                    >
                      {BETA_DOWNLOAD_NOTICE}
                    </span>
                  </span>

                  {assetName && (
                    <span className="font-mono text-xs text-slate-500 dark:text-[#C99B83]">
                      {assetName}
                    </span>
                  )}
                </div>
              </div>
              </TiltCard>
            </div>
          </Reveal>

          {/* Linux Platform Card */}
          <Reveal delay={0.1}>
            <div className="cirrus-float-soft cirrus-float-delay-3 h-full">
              <TiltCard>
              <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-900/[0.08] bg-white/80 p-6 shadow-[0_12px_32px_rgba(15,23,42,0.05)] transition-colors duration-150 hover:border-[#E25303]/35 sm:p-8 dark:border-white/[0.14] dark:bg-[#220B02]/92 dark:shadow-[0_12px_32px_rgba(0,0,0,0.4)]">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-900/[0.08] bg-slate-100 text-slate-600 dark:border-white/12 dark:bg-[#381402] dark:text-[#E8C5B3]">
                        <LinuxIcon className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                          Linux
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-[#E8C5B3]">
                          x86_64 Desktop Distributions
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-900/[0.08] bg-slate-100 px-2.5 py-1 text-xs font-semibold tracking-wide text-slate-600 dark:border-white/12 dark:bg-[#381402] dark:text-[#E8C5B3]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>COMING SOON</span>
                    </span>
                  </div>

                  <p className="mt-5 text-sm leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                    Native Linux support is still in development. A Linux build is not yet
                    available for download and will be unlocked here once testing is complete.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-900/[0.08] pt-6 dark:border-white/[0.1]">
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="inline-flex whitespace-nowrap shrink-0 cursor-not-allowed items-center gap-2.5 rounded-xl border border-slate-900/[0.07] bg-slate-100 px-5 py-2.5 text-sm font-semibold text-slate-400 dark:border-white/[0.08] dark:bg-[#331507]/70 dark:text-[#E8C5B3]/55"
                  >
                    <LinuxIcon className="h-4 w-4 shrink-0" />
                    <span>Linux Build Unavailable</span>
                  </button>

                  <ActionLink
                    linkType="discord"
                    onMissingLink={onExternalAction}
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/[0.1] bg-white px-4 py-2.5 text-sm font-semibold text-[#E25303] transition-all duration-150 hover:border-[#E25303]/45 hover:bg-[#FFF1E8] active:translate-y-px dark:border-white/15 dark:bg-[#381402] dark:text-[#FF9E66] dark:hover:text-white"
                  >
                    <DiscordIcon className="h-4 w-4 shrink-0" />
                    <span>Follow progress on Discord</span>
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
