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
      className="border-y border-white/[0.08] bg-[#191B20] py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-[#B9DEFF]">Core Features</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl text-balance">
              Built for speed, clarity, and control.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[#A0A5B0]">
              Every part of Cirrus Client is designed to give you responsive gameplay and clean
              customization without bloated overlays.
            </p>
          </div>
        </Reveal>

        {/* Asymmetric bento grid with staggered entrance and subtle hover lift */}
        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, idx) => {
            const Icon = FEATURE_ICONS[feature.id] ?? Gauge;
            return (
              <motion.article
                key={feature.id}
                initial={shouldReduceMotion ? undefined : {opacity: 0, y: 18}}
                whileInView={shouldReduceMotion ? undefined : {opacity: 1, y: 0}}
                viewport={{once: true, amount: 0.15}}
                transition={{
                  duration: 0.36,
                  delay: shouldReduceMotion ? 0 : idx * 0.05,
                  ease: [0.16, 1, 0.3, 1],
                }}
                whileHover={shouldReduceMotion ? undefined : {y: -3}}
                className={`flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#202329] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors duration-150 hover:border-[#246BFD]/50 ${
                  feature.spanWide ? 'lg:col-span-2' : 'lg:col-span-1'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono text-xs font-medium text-[#B9DEFF]">
                      {feature.index}
                    </span>
                    <div className="flex h-9 w-9 items-center justify-center rounded-md border border-white/[0.08] bg-[#191B20] text-[#B9DEFF]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                  </div>

                  <h3 className="mt-5 font-display text-lg font-semibold text-white">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#A0A5B0]">
                    {feature.description}
                  </p>
                </div>

                <p className="mt-5 border-t border-white/[0.06] pt-4 text-xs text-[#A0A5B0]/90">
                  {feature.detail}
                </p>
              </motion.article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
