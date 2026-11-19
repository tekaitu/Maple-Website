import {useEffect, useState} from 'react';
import {ExternalLink, CheckCircle2, Clock} from 'lucide-react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {fetchCirrusGitHubData} from '../lib/github';
import {ActionLink} from './ActionLink';
import {WindowsIcon, LinuxIcon, DiscordIcon} from './Icons';
import {TiltCard} from './TiltCard';
import {Reveal} from './Reveal';

interface DownloadSectionProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function DownloadSection({onExternalAction}: DownloadSectionProps) {
  const [latestReleaseTag, setLatestReleaseTag] = useState<string | null>(null);
  const [directAssetUrl, setDirectAssetUrl] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchCirrusGitHubData({signal: controller.signal})
      .then((data) => {
        setLatestReleaseTag(data.latestRelease?.tag_name ?? null);
        setDirectAssetUrl(data.latestWindowsDownloadUrl);
      })
      .catch(() => {
        // Fallback smoothly to configured GitHub Releases URL
      });
    return () => controller.abort();
  }, []);

  const resolvedWindowsUrl = directAssetUrl ?? siteConfig.links.windowsDownload;

  return (
    <section id="download" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#246BFD] dark:text-[#689BFF]">
              Download
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Get the latest Cirrus Client release.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
              Official builds are published through GitHub Releases with full support for all
              Minecraft versions (1.8.9 through 1.21.4+). Select your operating system below.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Windows Platform Card */}
          <Reveal delay={0.05}>
            <div className="cirrus-float-soft cirrus-float-delay-1 h-full">
              <TiltCard>
              <div className="flex h-full flex-col justify-between rounded-2xl border border-[#246BFD]/15 bg-white/88 p-6 shadow-[0_14px_36px_rgba(36,107,253,0.1)] transition-colors duration-150 hover:border-[#246BFD]/50 sm:p-8 dark:border-white/[0.1] dark:bg-[#161A24]/95 dark:shadow-[0_14px_36px_rgba(0,0,0,0.45)]">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#246BFD]/25 bg-[#EEF3FF] text-[#246BFD] dark:border-[#246BFD]/40 dark:bg-[#246BFD]/15 dark:text-[#689BFF]">
                        <WindowsIcon className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                          Windows
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-[#A0A5B0]">
                          Windows 10 / 11 (64-bit)
                          {latestReleaseTag ? ` · ${latestReleaseTag}` : ''}
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#246BFD]/30 bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold tracking-wide text-[#246BFD] dark:border-[#246BFD]/40 dark:bg-[#246BFD]/15 dark:text-[#B9DEFF]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>AVAILABLE</span>
                    </span>
                  </div>

                  <p className="mt-5 text-sm leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
                    Download the latest stable Windows release from GitHub Releases. Includes
                    the Cirrus Client installer and automatic update support.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-900/[0.08] pt-6 dark:border-white/[0.08]">
                  {resolvedWindowsUrl ? (
                    <a
                      href={resolvedWindowsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#246BFD] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_22px_rgba(36,107,253,0.34),inset_0_1px_0_rgba(255,255,255,0.2)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px"
                    >
                      <WindowsIcon className="h-4 w-4 shrink-0" />
                      <span>Download for Windows</span>
                    </a>
                  ) : (
                    <ActionLink
                      linkType="windowsDownload"
                      onMissingLink={onExternalAction}
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#246BFD] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_22px_rgba(36,107,253,0.34),inset_0_1px_0_rgba(255,255,255,0.2)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px"
                    >
                      <WindowsIcon className="h-4 w-4 shrink-0" />
                      <span>Download for Windows</span>
                    </ActionLink>
                  )}

                  <ActionLink
                    linkType="githubReleases"
                    onMissingLink={onExternalAction}
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/[0.1] bg-slate-100/80 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-all duration-150 hover:bg-slate-200/75 hover:text-slate-950 active:translate-y-px dark:border-white/12 dark:bg-[#1E2331] dark:text-[#A0A5B0] dark:hover:text-white"
                  >
                    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>GitHub Releases</span>
                  </ActionLink>
                </div>
              </div>
              </TiltCard>
            </div>
          </Reveal>

          {/* Linux Platform Card */}
          <Reveal delay={0.1}>
            <div className="cirrus-float-soft cirrus-float-delay-3 h-full">
              <TiltCard>
              <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-900/[0.08] bg-white/80 p-6 shadow-[0_12px_32px_rgba(15,23,42,0.05)] transition-colors duration-150 hover:border-[#246BFD]/35 sm:p-8 dark:border-white/[0.08] dark:bg-[#161A24]/95 dark:shadow-[0_12px_32px_rgba(0,0,0,0.4)]">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-900/[0.08] bg-slate-100 text-slate-600 dark:border-white/10 dark:bg-[#1E2331] dark:text-[#A0A5B0]">
                        <LinuxIcon className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                          Linux
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-[#A0A5B0]">
                          x86_64 Desktop Distributions
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-900/[0.08] bg-slate-100 px-2.5 py-1 text-xs font-semibold tracking-wide text-slate-600 dark:border-white/10 dark:bg-[#1E2331] dark:text-[#A0A5B0]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>COMING SOON</span>
                    </span>
                  </div>

                  <p className="mt-5 text-sm leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
                    Native Linux support is still in development. A Linux build is not yet
                    available for download and will be published to GitHub Releases once
                    testing is complete.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-900/[0.08] pt-6 dark:border-white/[0.08]">
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="inline-flex whitespace-nowrap shrink-0 cursor-not-allowed items-center gap-2.5 rounded-xl border border-slate-900/[0.07] bg-slate-100 px-5 py-2.5 text-sm font-semibold text-slate-400 dark:border-white/[0.06] dark:bg-[#1C202B] dark:text-[#A0A5B0]/55"
                  >
                    <LinuxIcon className="h-4 w-4 shrink-0" />
                    <span>Linux Build Unavailable</span>
                  </button>

                  <ActionLink
                    linkType="discord"
                    onMissingLink={onExternalAction}
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-xl border border-slate-900/[0.1] bg-white px-4 py-2.5 text-sm font-semibold text-[#246BFD] transition-all duration-150 hover:border-[#246BFD]/45 hover:bg-[#EEF3FF] active:translate-y-px dark:border-white/10 dark:bg-[#1E2331] dark:text-[#B9DEFF] dark:hover:text-white"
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
