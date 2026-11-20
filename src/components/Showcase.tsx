import {siteConfig} from '../config/site';
import {Reveal} from './Reveal';

export function Showcase() {
  return (
    <section id="showcase" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#246BFD] dark:text-[#689BFF]">
              HUD &amp; Client Interface
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Clean HUD and interface from the moment you launch.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
              Cirrus Client keeps every screen clean and responsive with quick-pin servers,
              account switching, cosmetics, and screenshots right at your fingertips.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08} className="mt-10">
          <div className="cirrus-float cirrus-float-delay-2 overflow-hidden rounded-2xl border border-[#246BFD]/15 bg-[#0B0F1A] p-1.5 shadow-[0_24px_70px_rgba(36,107,253,0.14)] dark:border-white/[0.1] dark:bg-[#161A24] dark:shadow-[0_24px_70px_rgba(0,0,0,0.45)]">
            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#0B0F1A]">
              <img
                key="cirrus-redesigned-showcase"
                src={siteConfig.assets.showcaseScreenshot}
                alt="Redesigned Cirrus Client 0.3.1 interface showing 1.21.11 Fabric, Microsoft account status, and quick profile cards"
                loading="eager"
                className="h-full w-full object-cover object-center select-none"
                draggable={false}
              />
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
