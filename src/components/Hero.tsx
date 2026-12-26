import {ChevronDown} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {ExternalLinkType} from '../config/site';
import {getHeroDownloadButtonLabel} from '../lib/downloadPlatforms';
import {fetchCirrusGitHubData} from '../lib/github';
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';
import {CirrusModMenu} from './CirrusModMenu';
import {DownloadMenuPopover} from './DownloadMenuPopover';
import {HomepageSectionsNav} from './HomepageSectionsNav';
import {WindowsIcon} from './Icons';
import {Reveal} from './Reveal';

interface HeroProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function Hero({onExternalAction}: HeroProps) {
  const [latestTag, setLatestTag] = useState<string | null>(null);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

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

  useEffect(() => {
    return subscribeOverlayClose('hero-download', () => {
      setDownloadMenuOpen(false);
    });
  }, []);

  const handleToggleDownloadMenu = () => {
    setDownloadMenuOpen((prev) => {
      const next = !prev;
      if (next) {
        announceOverlayOpen('hero-download');
      }
      return next;
    });
  };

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

            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#D2CCC6]">
              Maple Client ships maximum FPS optimizations and clean HUD modules across{' '}
              <span className="font-semibold text-slate-900 dark:text-white">
                all Minecraft versions
              </span>
              , built open source and community driven.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <button
                ref={downloadBtnRef}
                type="button"
                onClick={handleToggleDownloadMenu}
                aria-expanded={downloadMenuOpen}
                aria-haspopup="menu"
                aria-controls="hero-download-menu"
                className="inline-flex min-w-[276px] shrink-0 cursor-pointer items-center justify-between gap-3 whitespace-nowrap rounded-xl bg-[#E25303] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_12px_32px_rgba(226,83,3,0.3)] transition-all duration-150 hover:bg-[#cf4b02] active:translate-y-px sm:min-w-[288px] dark:bg-white dark:text-black dark:shadow-[0_10px_28px_rgba(255,255,255,0.14)] dark:hover:bg-white/92"
              >
                <span className="inline-flex items-center gap-2.5">
                  <WindowsIcon className="h-4 w-4 shrink-0" />
                  <span>{getHeroDownloadButtonLabel(latestTag)}</span>
                </span>
                <span className="inline-flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="h-4 w-px bg-white/30 dark:bg-black/20"
                  />
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                      downloadMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </span>
              </button>

              {downloadMenuOpen && (
                <DownloadMenuPopover
                  anchorRef={downloadBtnRef}
                  latestTag={latestTag}
                  onClose={() => setDownloadMenuOpen(false)}
                  onExternalAction={onExternalAction}
                />
              )}
            </div>

            <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">
              Supports all Minecraft versions (1.8.9 – 1.21.4+) · Direct Windows installer
              download · macOS &amp; Linux coming soon.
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
    </section>
  );
}
