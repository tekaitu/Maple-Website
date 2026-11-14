import {useState} from 'react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {Monitor, LayoutTemplate, Sliders, ImageIcon} from 'lucide-react';
import {siteConfig} from '../config/site';
import {CirrusLogo} from './CirrusLogo';
import {Reveal} from './Reveal';

type ShowcaseTab = 'ingame' | 'launcher' | 'hud-editor';

const TABS: {id: ShowcaseTab; label: string; caption: string}[] = [
  {
    id: 'ingame',
    label: 'In-Game Scene',
    caption: 'Clean viewport framing designed to keep focus on the world and your HUD.',
  },
  {
    id: 'launcher',
    label: 'Cirrus Launcher',
    caption: 'Placeholder layout for the standalone Windows launcher interface.',
  },
  {
    id: 'hud-editor',
    label: 'Mod & HUD Editor',
    caption: 'Placeholder layout for the in-game HUD positioning and mod configuration screen.',
  },
];

export function Showcase() {
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('ingame');
  const [imageError, setImageError] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  const currentTab = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  return (
    <section id="showcase" className="bg-[#111214] py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div className="max-w-xl">
              <p className="text-sm font-medium text-[#B9DEFF]">Interface Showcase</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl text-balance">
                Launcher and in-game views.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[#A0A5B0]">
                Preview the visual direction across the in-game environment and upcoming
                official launcher and editor captures.
              </p>
            </div>

            {/* Segmented control tabs with animated active pill */}
            <div
              role="tablist"
              aria-label="Showcase views"
              className="inline-flex flex-wrap items-center gap-1 rounded-md border border-white/[0.08] bg-[#191B20] p-1"
            >
              {TABS.map((tab) => {
                const isActive = tab.id === activeTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative whitespace-nowrap shrink-0 rounded px-3.5 py-2 text-xs font-medium transition-colors duration-150 ${
                      isActive ? 'text-white' : 'text-[#A0A5B0] hover:text-white'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="showcase-active-tab"
                        transition={
                          shouldReduceMotion
                            ? {duration: 0}
                            : {type: 'spring', stiffness: 380, damping: 32}
                        }
                        aria-hidden="true"
                        className="absolute inset-0 rounded bg-[#246BFD]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </Reveal>

        {/* Showcase display frame */}
        <Reveal delay={0.08}>
          <div className="mt-8 overflow-hidden rounded-lg border border-white/[0.08] bg-[#191B20] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3 sm:px-6">
              <div className="flex items-center gap-2.5 text-sm font-medium text-white">
                {activeTab === 'ingame' && (
                  <Monitor className="h-4 w-4 text-[#B9DEFF]" aria-hidden="true" />
                )}
                {activeTab === 'launcher' && (
                  <LayoutTemplate className="h-4 w-4 text-[#B9DEFF]" aria-hidden="true" />
                )}
                {activeTab === 'hud-editor' && (
                  <Sliders className="h-4 w-4 text-[#B9DEFF]" aria-hidden="true" />
                )}
                <span>{currentTab.label}</span>
              </div>
              <span className="text-xs text-[#A0A5B0]">{currentTab.caption}</span>
            </div>

            <div className="aspect-[16/9] w-full overflow-hidden bg-[#111214]">
              <AnimatePresence mode="wait">
                {activeTab === 'ingame' && (
                  <motion.div
                    key="ingame"
                    initial={shouldReduceMotion ? {opacity: 1} : {opacity: 0, scale: 0.99}}
                    animate={{opacity: 1, scale: 1}}
                    exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, scale: 0.99}}
                    transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
                    className="relative h-full w-full"
                  >
                    {!imageError ? (
                      <img
                        src={siteConfig.assets.clientPreview}
                        alt="Minecraft in-game client preview screenshot"
                        referrerPolicy="no-referrer"
                        onError={() => setImageError(true)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
                        <ImageIcon className="h-8 w-8 text-[#A0A5B0]" />
                        <p className="mt-3 text-sm text-[#A0A5B0]">
                          In-game screenshot unavailable
                        </p>
                      </div>
                    )}
                  </motion.div>
                )}

                {activeTab === 'launcher' && (
                  <motion.div
                    key="launcher"
                    initial={shouldReduceMotion ? {opacity: 1} : {opacity: 0, scale: 0.99}}
                    animate={{opacity: 1, scale: 1}}
                    exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, scale: 0.99}}
                    transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
                    className="flex h-full w-full flex-col justify-between p-6 sm:p-10"
                  >
                    <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
                      <div className="flex items-center gap-3">
                        <CirrusLogo size="sm" />
                        <span className="font-display text-sm font-semibold text-white">
                          Cirrus Launcher
                        </span>
                      </div>
                      <span className="rounded border border-white/10 bg-[#191B20] px-2.5 py-1 text-xs font-medium text-[#A0A5B0]">
                        Screenshot Placeholder
                      </span>
                    </div>

                    <div className="my-auto grid grid-cols-1 gap-6 md:grid-cols-12">
                      <div className="hidden space-y-2 border-r border-white/[0.08] pr-6 md:col-span-3 md:block">
                        <div className="rounded bg-[#202329] px-3 py-2 text-xs font-medium text-white">
                          Play
                        </div>
                        <div className="rounded px-3 py-2 text-xs text-[#A0A5B0]">
                          Profiles
                        </div>
                        <div className="rounded px-3 py-2 text-xs text-[#A0A5B0]">
                          Settings
                        </div>
                      </div>
                      <div className="flex flex-col items-start justify-center md:col-span-9">
                        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#B9DEFF]">
                          <ImageIcon className="h-4 w-4" aria-hidden="true" />
                          <span>Launcher Capture Pending</span>
                        </div>
                        <h3 className="mt-2 font-display text-xl font-semibold text-white sm:text-2xl">
                          Official Launcher Screenshot Coming Soon
                        </h3>
                        <p className="mt-2 max-w-lg text-sm leading-relaxed text-[#A0A5B0]">
                          This frame is reserved for a direct capture of the Cirrus Launcher
                          showing account selection, profile switching, and update
                          management.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-white/[0.08] pt-4 text-xs text-[#A0A5B0]">
                      <span>Placeholder Layout · Windows Desktop</span>
                      <span>16:9 Capture Slot</span>
                    </div>
                  </motion.div>
                )}

                {activeTab === 'hud-editor' && (
                  <motion.div
                    key="hud-editor"
                    initial={shouldReduceMotion ? {opacity: 1} : {opacity: 0, scale: 0.99}}
                    animate={{opacity: 1, scale: 1}}
                    exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, scale: 0.99}}
                    transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
                    className="flex h-full w-full flex-col justify-between p-6 sm:p-10"
                  >
                    <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
                      <div className="flex items-center gap-3">
                        <Sliders className="h-4 w-4 text-[#B9DEFF]" aria-hidden="true" />
                        <span className="font-display text-sm font-semibold text-white">
                          Mod Menu &amp; HUD Editor
                        </span>
                      </div>
                      <span className="rounded border border-white/10 bg-[#191B20] px-2.5 py-1 text-xs font-medium text-[#A0A5B0]">
                        Screenshot Placeholder
                      </span>
                    </div>

                    <div className="my-auto flex flex-col items-center justify-center text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-md border border-white/10 bg-[#191B20] text-[#B9DEFF]">
                        <ImageIcon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <h3 className="mt-4 font-display text-xl font-semibold text-white sm:text-2xl">
                        Official In-Game Menu Screenshot Coming Soon
                      </h3>
                      <p className="mt-2 max-w-md text-sm leading-relaxed text-[#A0A5B0]">
                        This slot is reserved for an authentic capture of the in-game mod
                        menu, HUD drag-and-drop editor, and configuration profiles.
                      </p>
                    </div>

                    <div className="flex items-center justify-between border-t border-white/[0.08] pt-4 text-xs text-[#A0A5B0]">
                      <span>Placeholder Layout · In-Game Overlay</span>
                      <span>16:9 Capture Slot</span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
