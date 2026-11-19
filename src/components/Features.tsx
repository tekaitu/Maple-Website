import {ComponentType} from 'react';
import {motion, useReducedMotion} from 'motion/react';
import {Gauge, LayoutGrid, Sliders, Layers, Monitor, RefreshCw} from 'lucide-react';
import {FEATURES} from '../config/site';
import {Reveal} from './Reveal';

const FEATURE_ICONS: Record<string, ComponentType<{className?: string}>> = {
  performance: Gauge,
  hud: LayoutGrid,
  'mod-menu': Sliders,
  configs: Layers,
  interface: Monitor,
  updates: RefreshCw,
};

export function Features() {
  const shouldReduceMotion = useReducedMotion();

  return (
    <section
      id="features"
      className="border-y border-[#246BFD]/[0.08] bg-white/40 py-20 backdrop-blur-xs sm:py-24 dark:border-white/[0.08] dark:bg-[#12151E]/60"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#246BFD] dark:text-[#689BFF]">
              Core Features
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Built for speed, clarity, and control.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
              Every part of Cirrus Client is designed to give you responsive gameplay and clean
              customization without bloated overlays.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, idx) => {
            const Icon = FEATURE_ICONS[feature.id] ?? Gauge;
            const delayClass = `cirrus-float-delay-${(idx % 5) + 1}`;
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
                  className="flex h-full flex-col justify-between rounded-2xl border border-[#246BFD]/12 bg-white/85 p-6 shadow-[0_12px_30px_rgba(36,107,253,0.06)] transition-colors duration-150 hover:border-[#246BFD]/45 dark:border-white/[0.08] dark:bg-[#161A24]/95 dark:shadow-[0_12px_30px_rgba(0,0,0,0.4)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-mono text-xs font-semibold text-[#246BFD] dark:text-[#689BFF]">
                        {feature.index}
                      </span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#246BFD]/15 bg-[#EEF3FF] text-[#246BFD] dark:border-white/[0.08] dark:bg-[#1E2434] dark:text-[#689BFF]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                    </div>

                    <h3 className="mt-5 font-display text-lg font-bold text-slate-900 dark:text-white">
                      {feature.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
                      {feature.description}
                    </p>
                  </div>

                  <p className="mt-5 border-t border-slate-900/[0.07] pt-4 text-xs text-slate-500 dark:border-white/[0.06] dark:text-[#A0A5B0]/90">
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
