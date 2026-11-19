import {useState} from 'react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {ChevronDown} from 'lucide-react';
import {FAQS} from '../config/site';
import {Reveal} from './Reveal';

export function FaqSection() {
  const [openId, setOpenId] = useState<string | null>(FAQS[0]?.id ?? null);
  const shouldReduceMotion = useReducedMotion();

  const toggleItem = (id: string) => {
    setOpenId((current) => (current === id ? null : id));
  };

  return (
    <section id="faq" className="py-20 sm:py-24">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div>
            <p className="text-sm font-semibold text-[#246BFD] dark:text-[#689BFF]">FAQ</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Frequently asked questions.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
              Straight answers about platform availability, installation, and supported
              versions.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="cirrus-float-soft cirrus-float-delay-1 mt-10 divide-y divide-slate-900/[0.08] overflow-hidden rounded-2xl border border-[#246BFD]/12 bg-white/85 shadow-[0_12px_32px_rgba(36,107,253,0.06)] dark:divide-white/[0.08] dark:border-white/[0.08] dark:bg-[#161A24]/95">
            {FAQS.map((item) => {
              const isOpen = openId === item.id;
              const buttonId = `faq-btn-${item.id}`;
              const panelId = `faq-panel-${item.id}`;

              return (
                <div key={item.id}>
                  <h3>
                    <button
                      id={buttonId}
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => toggleItem(item.id)}
                      className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left transition-colors duration-150 hover:bg-slate-900/[0.02] dark:hover:bg-white/[0.02]"
                    >
                      <span className="font-display text-base font-bold text-slate-900 dark:text-white">
                        {item.question}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 dark:text-[#A0A5B0] ${
                          isOpen ? 'rotate-180 text-[#246BFD] dark:text-[#689BFF]' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </h3>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        id={panelId}
                        role="region"
                        aria-labelledby={buttonId}
                        initial={
                          shouldReduceMotion ? {opacity: 1} : {opacity: 0, height: 0}
                        }
                        animate={{opacity: 1, height: 'auto'}}
                        exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, height: 0}}
                        transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
                        className="overflow-hidden"
                      >
                        <div className="px-6 pb-5 text-sm leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
                          {item.answer}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
