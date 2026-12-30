import {ChevronDown} from 'lucide-react';
import {motion, useReducedMotion} from 'motion/react';
import {useEffect, useRef, useState} from 'react';
import {ACTIVE_SEASONAL_THEME} from '../../shared/seasonalTheme';
import {ExternalLinkType} from '../config/site';
import {useHomepageConfig} from '../context/HomepageConfigContext';
import {getHeroDownloadButtonLabel} from '../lib/downloadPlatforms';
import {fetchCirrusGitHubData} from '../lib/github';
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';
import {CirrusModMenu} from './CirrusModMenu';
import {DownloadMenuPopover} from './DownloadMenuPopover';
import {WindowsIcon} from './Icons';
import {MapleBrandReveal, shouldAnimateBrandRevealNow} from './MapleBrandReveal';
import {Reveal} from './Reveal';
import {ButtonSnowfall} from './seasonal/ButtonSnowfall';
import {SeasonalParticles} from './seasonal/SeasonalParticles';

interface HeroProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

const DEFIANT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

export function Hero({onExternalAction}: HeroProps) {
  const {config} = useHomepageConfig();
  const prefersReduced = useReducedMotion();
  const [latestTag, setLatestTag] = useState<string | null>(null);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  const backdropUrl = config.assets.heroBackdropImageUrl;

  useEffect(() => {
    setBackdropFailed(false);
  }, [backdropUrl]);

  // Capture once on mount so the CTA entrance stays synced with MapleBrandReveal without replaying.
  const animateEntranceRef = useRef<boolean | null>(null);
  if (animateEntranceRef.current === null) {
    const domReduced =
      typeof document !== 'undefined' &&
      document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true';
    animateEntranceRef.current = shouldAnimateBrandRevealNow(Boolean(prefersReduced || domReduced));
  }
  const animateEntrance = Boolean(animateEntranceRef.current && !prefersReduced);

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

  const showBackdropImage = Boolean(backdropUrl && !backdropFailed);

  return (
    <section
      id="home"
      className="relative overflow-hidden border-b border-white/[0.06] bg-[#0A0A0C] pt-20 pb-16 text-[#F5F3F1] sm:pt-28 sm:pb-24 lg:pt-32"
    >
      {/* Optional staff-uploaded atmospheric backdrop image behind Maple hero content */}
      {showBackdropImage && (
        <>
          <img
            src={backdropUrl!}
            alt=""
            aria-hidden="true"
            onError={() => setBackdropFailed(true)}
            className="pointer-events-none absolute inset-0 z-0 h-full w-full select-none object-cover object-center opacity-55"
            draggable={false}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-b from-[#0A0A0C]/75 via-[#0A0A0C]/45 to-[#070709]"
          />
        </>
      )}

      {/* Restrained dark atmospheric depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(ellipse_56%_44%_at_50%_26%,rgba(226,83,3,0.085),rgba(10,10,12,0)_72%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-32 bg-gradient-to-t from-[#070709] to-transparent"
      />

      {/* Ambient seasonal falling particles kept strictly behind interactive content */}
      <SeasonalParticles season={ACTIVE_SEASONAL_THEME} density="light" surface="dark" />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl text-center">
          <MapleBrandReveal
            wordmark={config.copy.heroTitlePrefix}
            tagline={config.copy.heroTitleHighlight}
          />

          <motion.p
            initial={animateEntrance ? {opacity: 0, y: 10} : false}
            animate={{opacity: 1, y: 0}}
            transition={
              animateEntrance
                ? {duration: 0.44, delay: 1.28, ease: DEFIANT_EASE}
                : {duration: 0}
            }
            className="mx-auto mt-8 max-w-2xl text-sm leading-relaxed text-[#AEA7A1] sm:mt-9 sm:text-base"
          >
            {config.copy.heroSubtitle}
          </motion.p>

          <motion.div
            initial={animateEntrance ? {opacity: 0, y: 10} : false}
            animate={{opacity: 1, y: 0}}
            transition={
              animateEntrance
                ? {duration: 0.42, delay: 1.4, ease: DEFIANT_EASE}
                : {duration: 0}
            }
            className="mt-8 flex flex-wrap items-center justify-center gap-3.5"
          >
            <span className="relative inline-flex">
              <button
                ref={downloadBtnRef}
                type="button"
                onClick={handleToggleDownloadMenu}
                aria-expanded={downloadMenuOpen}
                aria-haspopup="menu"
                aria-controls="hero-download-menu"
                className="relative inline-flex min-w-[300px] shrink-0 cursor-pointer items-center justify-between gap-4 whitespace-nowrap rounded-[14px] border border-white/[0.14] bg-[#222224] px-6 py-4 text-[15px] font-semibold text-white shadow-[0_10px_28px_rgba(0,0,0,0.42)] transition-colors duration-150 hover:border-white/[0.24] hover:bg-[#2C2C30] active:translate-y-px sm:min-w-[328px]"
              >
                <span className="inline-flex items-center gap-3">
                  <WindowsIcon className="h-[18px] w-[18px] shrink-0" />
                  <span>{getHeroDownloadButtonLabel(latestTag)}</span>
                </span>
                <span className="inline-flex items-center gap-3">
                  <span aria-hidden="true" className="h-[18px] w-px bg-white/25" />
                  <ChevronDown
                    className={`h-[18px] w-[18px] shrink-0 transition-transform duration-200 ${
                      downloadMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </span>
              </button>
              <ButtonSnowfall targetRef={downloadBtnRef} season={ACTIVE_SEASONAL_THEME} />
            </span>

          </motion.div>

          {downloadMenuOpen && (
            <DownloadMenuPopover
              anchorRef={downloadBtnRef}
              latestTag={latestTag}
              onClose={() => setDownloadMenuOpen(false)}
              onExternalAction={onExternalAction}
            />
          )}

          <motion.p
            initial={animateEntrance ? {opacity: 0} : false}
            animate={{opacity: 1}}
            transition={
              animateEntrance
                ? {duration: 0.36, delay: 1.54, ease: DEFIANT_EASE}
                : {duration: 0}
            }
            className="mt-4 text-xs text-[#7E7873]"
          >
            {config.copy.heroNote}
          </motion.p>
        </div>

        {config.visibility.showHeroPreview && (
          <Reveal delay={0.14} className="relative mt-14 sm:mt-16 lg:mt-20">
            <div className="relative">
              <CirrusModMenu
                imageUrl={config.assets.heroImageUrl}
                frameLabel={config.copy.heroFrameLabel}
              />
            </div>
          </Reveal>
        )}
      </div>
    </section>
  );
}

