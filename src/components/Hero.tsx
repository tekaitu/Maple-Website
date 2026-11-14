import {useState} from 'react';
import {motion, useReducedMotion} from 'motion/react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {ActionLink} from './ActionLink';
import {CirrusLogo} from './CirrusLogo';
import {CirrusModMenu} from './CirrusModMenu';
import {WindowsIcon, DiscordIcon} from './Icons';

interface HeroProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function Hero({onExternalAction}: HeroProps) {
  const [bgError, setBgError] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  const scrollToDownload = () => {
    const el = document.getElementById('download');
    if (el) {
      el.scrollIntoView({behavior: 'smooth'});
    }
  };

  return (
    <section
      id="home"
      className="relative overflow-hidden bg-[#111214] pt-16 pb-20 sm:pt-24 sm:pb-28"
    >
      {/* Full-bleed Hero background image */}
      {!bgError && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
          <img
            src={siteConfig.assets.websiteBackground}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBgError(true)}
            className="h-full w-full object-cover object-center opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#111214]/95 via-[#111214]/45 to-[#111214]/85" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#111214]/65 via-transparent to-[#111214]" />
        </div>
      )}

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Left column: Brand lockup, headline, CTAs */}
          <motion.div
            initial={shouldReduceMotion ? undefined : {opacity: 0, y: 18}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.42, ease: [0.16, 1, 0.3, 1]}}
            className="lg:col-span-6"
          >
            <div className="inline-flex items-center gap-4">
              <CirrusLogo size="lg" className="h-14 w-14 sm:h-16 sm:w-16" />
              <div className="flex flex-col">
                <span className="font-display text-3xl leading-none font-bold tracking-tight text-white sm:text-4xl">
                  Cirrus
                </span>
                <span className="mt-1.5 text-xs font-medium tracking-[0.38em] text-[#A0A5B0] uppercase">
                  Client
                </span>
              </div>
            </div>

            <h1 className="mt-7 max-w-xl font-display text-[clamp(2.25rem,4.2vw,3.5rem)] leading-[1.08] font-bold tracking-tight text-white text-balance">
              A Better Way to Experience Minecraft.
            </h1>

            <p className="mt-5 max-w-lg text-base leading-relaxed text-[#A0A5B0] sm:text-lg">
              Cirrus Client is built for performance, deep customization and a cleaner, more
              polished Minecraft experience.
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={scrollToDownload}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-md border border-[#3B7DFF] bg-[#246BFD] px-5 py-3 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF]"
              >
                <WindowsIcon className="h-4 w-4 shrink-0" />
                <span>Download for Windows</span>
              </button>

              <ActionLink
                linkType="discord"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-md border border-white/15 bg-[#191B20]/95 px-5 py-3 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-all duration-150 hover:border-[#246BFD]/60 hover:bg-[#202329] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BFD]"
              >
                <DiscordIcon className="h-4 w-4 shrink-0 text-[#B9DEFF]" />
                <span>Join Discord</span>
              </ActionLink>
            </div>

            <p className="mt-6 text-xs text-[#A0A5B0]">
              Available on Windows. Linux is in development.
            </p>
          </motion.div>

          {/* Right column: Upgraded Cirrus Mod Menu */}
          <motion.div
            initial={shouldReduceMotion ? undefined : {opacity: 0, y: 20}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.48, delay: 0.08, ease: [0.16, 1, 0.3, 1]}}
            className="lg:col-span-6 lg:pl-4"
          >
            <CirrusModMenu />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
