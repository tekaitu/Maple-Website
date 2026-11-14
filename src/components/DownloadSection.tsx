import {ExternalLink, CheckCircle2, Clock} from 'lucide-react';
import {ExternalLinkType} from '../config/site';
import {ActionLink} from './ActionLink';
import {WindowsIcon, LinuxIcon, DiscordIcon} from './Icons';

interface DownloadSectionProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function DownloadSection({onExternalAction}: DownloadSectionProps) {
  return (
    <section
      id="download"
      className="border-y border-white/[0.08] bg-[#191B20] py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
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

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Windows Platform Card */}
          <div className="flex flex-col justify-between rounded-lg border border-white/[0.1] bg-[#202329] p-6 sm:p-8">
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
                    <p className="text-xs text-[#A0A5B0]">Windows 10 / 11 (64-bit)</p>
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
              <ActionLink
                linkType="windowsDownload"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-md border border-[#3B7DFF] bg-[#246BFD] px-5 py-2.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF]"
              >
                <WindowsIcon className="h-4 w-4 shrink-0" />
                <span>Download for Windows</span>
              </ActionLink>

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

          {/* Linux Platform Card */}
          <div className="flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#202329] p-6 sm:p-8">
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
                    <p className="text-xs text-[#A0A5B0]">x86_64 Desktop Distributions</p>
                  </div>
                </div>

                <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-white/10 bg-[#191B20] px-2.5 py-1 text-xs font-semibold tracking-wide text-[#A0A5B0]">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>COMING SOON</span>
                </span>
              </div>

              <p className="mt-5 text-sm leading-relaxed text-[#A0A5B0]">
                Native Linux support is still in development. A Linux build is not yet
                available for download and will be published to GitHub Releases once testing
                is complete.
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
        </div>
      </div>
    </section>
  );
}
