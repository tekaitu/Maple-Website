import {ComponentType} from 'react';
import {motion, useReducedMotion} from 'motion/react';
import {Gauge, LayoutGrid, Sliders, Layers, Monitor, RefreshCw} from 'lucide-react';
import {FEATURES} from '../config/site';
import {Reveal} from './Reveal';
import {SectionBetaTag, useSectionFlag} from './SectionBetaTag';

const FEATURE_ICONS: Record<string, ComponentType<{className?: string}>> = {
  performance: Gauge,
  hud: LayoutGrid,
  'mod-menu': Sliders,
  configs: Layers,
  interface: Monitor,
  updates: RefreshCw,
};

const FEATURE_DARK_ACCENTS: Record<
  string,
  {card: string; indexText: string; iconBox: string}
> = {
  performance: {
    card: 'dark:border-[#E47735]/25 dark:bg-gradient-to-br dark:from-[#2C1306]/92 dark:to-[#180A05]/95 dark:hover:border-[#E47735]/45',
    indexText: 'dark:text-[#F09A5A]',
    iconBox: 'dark:border-[#E47735]/28 dark:bg-[#E25303]/18 dark:text-[#F09A5A]',
  },
  hud: {
    card: 'dark:border-amber-400/22 dark:bg-gradient-to-br dark:from-[#2A1906]/92 dark:to-[#180A05]/95 dark:hover:border-amber-400/45',
    indexText: 'dark:text-amber-300',
    iconBox: 'dark:border-amber-400/28 dark:bg-amber-500/15 dark:text-amber-300',
  },
  'mod-menu': {
    card: 'dark:border-orange-300/22 dark:bg-gradient-to-br dark:from-[#27150A]/92 dark:to-[#180A05]/95 dark:hover:border-orange-300/45',
    indexText: 'dark:text-orange-300',
    iconBox: 'dark:border-orange-300/28 dark:bg-orange-500/15 dark:text-orange-200',
  },
  configs: {
    card: 'dark:border-yellow-400/20 dark:bg-gradient-to-br dark:from-[#261B07]/92 dark:to-[#180A05]/95 dark:hover:border-yellow-400/40',
    indexText: 'dark:text-amber-200',
    iconBox: 'dark:border-yellow-400/25 dark:bg-yellow-500/15 dark:text-amber-200',
  },
  interface: {
    card: 'dark:border-rose-400/22 dark:bg-gradient-to-br dark:from-[#2A1013]/92 dark:to-[#180A05]/95 dark:hover:border-rose-400/45',
    indexText: 'dark:text-rose-300',
    iconBox: 'dark:border-rose-400/28 dark:bg-rose-500/15 dark:text-rose-200',
  },
  updates: {
    card: 'dark:border-[#FDBA74]/22 dark:bg-gradient-to-br dark:from-[#2B1408]/92 dark:to-[#180A05]/95 dark:hover:border-[#FDBA74]/45',
    indexText: 'dark:text-[#FDBA74]',
    iconBox: 'dark:border-[#FDBA74]/28 dark:bg-orange-400/15 dark:text-[#FDBA74]',
  },
};

export function Features() {
  const {isVisible} = useSectionFlag('section_features');
  const shouldReduceMotion = useReducedMotion();

  if (!isVisible) return null;

  return (
    <section
      id="features"
      className="border-y border-[#E25303]/12 bg-white/60 py-20 backdrop-blur-xs sm:py-24 dark:border-white/[0.08] dark:bg-[#141416]/50"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
                Core Features
              </p>
              <SectionBetaTag flagKey="section_features" />
            </div>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Built for speed, clarity, and control.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
              Every part of Maple Client is designed to give you responsive gameplay and clean
              customization without bloated overlays.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, idx) => {
            const Icon = FEATURE_ICONS[feature.id] ?? Gauge;
            const delayClass = `cirrus-float-delay-${(idx % 5) + 1}`;
            const darkAccent = FEATURE_DARK_ACCENTS[feature.id] ?? FEATURE_DARK_ACCENTS.performance;
            return (
              <div
                key={feature.id}
                className={`cirrus-float-soft ${delayClass} h-full ${
                  feature.spanWide ? 'lg:col-span-2' : 'lg:col-span-1'
                }`}
              >
                <motion.article
                  initial={shouldReduceMotion ? undefined : {opacity: 0, y: 18}}
                  whileInView={shouldReduceMotion ? undefined : {opacity: 1, y: 0}}
                  viewport={{once: true, amount: 0.15}}
                  transition={{
                    duration: 0.36,
                    delay: shouldReduceMotion ? 0 : idx * 0.05,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  whileHover={shouldReduceMotion ? undefined : {y: -3}}
                  className={`flex h-full flex-col justify-between rounded-2xl border border-[#E25303]/15 bg-white/90 p-6 shadow-[0_12px_30px_rgba(15,23,42,0.05)] transition-colors duration-150 hover:border-[#E25303]/45 dark:shadow-[0_12px_30px_rgba(0,0,0,0.45)] ${darkAccent.card}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-4">
                      <span className={`font-mono text-xs font-semibold text-[#E25303] ${darkAccent.indexText}`}>
                        {feature.index}
                      </span>
                      <div className={`flex h-9 w-9 items-center justify-center rounded-lg border border-[#E25303]/15 bg-[#FFF3EC] text-[#E25303] ${darkAccent.iconBox}`}>
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                    </div>

                    <h3 className="mt-5 font-display text-lg font-bold text-slate-950 dark:text-white">
                      {feature.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
                      {feature.description}
                    </p>
                  </div>

                  <p className="mt-5 border-t border-slate-900/[0.06] pt-4 text-xs text-slate-500 dark:border-white/[0.08] dark:text-[#A5A09B]">
                    {feature.detail}
                  </p>
                </motion.article>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
