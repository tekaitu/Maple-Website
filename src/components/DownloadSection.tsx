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
    <section id="download" className="bg-[#111214] py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-[#B9DEFF]">Download</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl text-balance">
              Get the latest Cirrus Client release.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[#A0A5B0]">
              Official builds are published through GitHub Releases. Select your operating
              system below.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Windows Platform Card */}
          <Reveal delay={0.05}>
            <TiltCard>
              <div className="flex h-full flex-col justify-between rounded-lg border border-white/[0.1] bg-[#202329] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] transition-colors duration-150 hover:border-[#246BFD]/50 sm:p-8">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-md border border-[#246BFD]/40 bg-[#246BFD]/15 text-[#B9DEFF]">
                        <WindowsIcon className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-display text-xl font-semibold text-white">
                          Windows
                        </h3>
                        <p className="text-xs text-[#A0A5B0]">
                          Windows 10 / 11 (64-bit)
                          {latestReleaseTag ? ` · ${latestReleaseTag}` : ''}
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[#246BFD]/40 bg-[#246BFD]/15 px-2.5 py-1 text-xs font-semibold tracking-wide text-[#B9DEFF]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>AVAILABLE</span>
                    </span>
                  </div>

                  <p className="mt-5 text-sm leading-relaxed text-[#A0A5B0]">
                    Download the latest stable Windows release from GitHub Releases. Includes
                    the Cirrus Client installer and automatic update support.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-white/[0.08] pt-6">
                  {resolvedWindowsUrl ? (
                    <a
                      href={resolvedWindowsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-md border border-[#3B7DFF] bg-[#246BFD] px-5 py-2.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF]"
                    >
                      <WindowsIcon className="h-4 w-4 shrink-0" />
                      <span>Download for Windows</span>
                    </a>
                  ) : (
                    <ActionLink
                      linkType="windowsDownload"
                      onMissingLink={onExternalAction}
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-md border border-[#3B7DFF] bg-[#246BFD] px-5 py-2.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF]"
                    >
                      <WindowsIcon className="h-4 w-4 shrink-0" />
                      <span>Download for Windows</span>
                    </ActionLink>
                  )}

                  <ActionLink
                    linkType="githubReleases"
                    onMissingLink={onExternalAction}
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-md border border-white/12 bg-[#191B20] px-4 py-2.5 text-sm font-medium text-[#A0A5B0] transition-all duration-150 hover:border-white/25 hover:bg-[#23262E] hover:text-white active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BFD]"
                  >
                    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>GitHub Releases</span>
                  </ActionLink>
                </div>
              </div>
            </TiltCard>
          </Reveal>

          {/* Linux Platform Card */}
          <Reveal delay={0.1}>
            <TiltCard>
              <div className="flex h-full flex-col justify-between rounded-lg border border-white/[0.08] bg-[#202329] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] transition-colors duration-150 hover:border-white/20 sm:p-8">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-[#191B20] text-[#A0A5B0]">
                        <LinuxIcon className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-display text-xl font-semibold text-white">
                          Linux
                        </h3>
                        <p className="text-xs text-[#A0A5B0]">
                          x86_64 Desktop Distributions
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-white/10 bg-[#191B20] px-2.5 py-1 text-xs font-semibold tracking-wide text-[#A0A5B0]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>COMING SOON</span>
                    </span>
                  </div>

                  <p className="mt-5 text-sm leading-relaxed text-[#A0A5B0]">
                    Native Linux support is still in development. A Linux build is not yet
                    available for download and will be published to GitHub Releases once
                    testing is complete.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-white/[0.08] pt-6">
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="inline-flex whitespace-nowrap shrink-0 cursor-not-allowed items-center gap-2.5 rounded-md border border-white/[0.06] bg-[#191B20] px-5 py-2.5 text-sm font-semibold text-[#A0A5B0]/55"
                  >
                    <LinuxIcon className="h-4 w-4 shrink-0" />
                    <span>Linux Build Unavailable</span>
                  </button>

                  <ActionLink
                    linkType="discord"
                    onMissingLink={onExternalAction}
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-md border border-white/10 bg-[#191B20] px-4 py-2.5 text-sm font-medium text-[#B9DEFF] transition-all duration-150 hover:border-[#246BFD]/50 hover:bg-[#23262E] hover:text-white active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BFD]"
                  >
                    <DiscordIcon className="h-4 w-4 shrink-0" />
                    <span>Follow progress on Discord</span>
                  </ActionLink>
                </div>
              </div>
            </TiltCard>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
