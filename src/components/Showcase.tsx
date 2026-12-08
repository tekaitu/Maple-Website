import {siteConfig} from '../config/site';
import {Reveal} from './Reveal';

export function Showcase() {
  return (
    <section id="showcase" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
              HUD &amp; Client Interface
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Clean HUD and interface from the moment you launch.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
              Maple Client keeps every screen clean and responsive with quick-pin servers,
              account switching, cosmetics, and screenshots right at your fingertips.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08} className="mt-10">
          <div className="cirrus-float cirrus-float-delay-2 overflow-hidden rounded-2xl border border-[#E25303]/15 bg-[#0F131D] p-1.5 shadow-[0_24px_70px_rgba(15,23,42,0.16)] dark:border-white/[0.12] dark:bg-[#19191D] dark:shadow-[0_24px_70px_rgba(0,0,0,0.45)]">
            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#0D1017]">
              <img
                key="maple-redesigned-showcase"
                src={siteConfig.assets.showcaseScreenshot}
                alt="Maple Client in-game HUD and module menu featuring FPS, Ping, Armor Status, Keystrokes, Hit Color, Hitboxes, and Edit HUD controls"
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
