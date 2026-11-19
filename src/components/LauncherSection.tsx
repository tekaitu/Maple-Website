import {Bell, Check, Download, Play, Settings, SlidersHorizontal, Sparkles} from 'lucide-react';
import {useState} from 'react';
import {siteConfig} from '../config/site';
import {CirrusLogo} from './CirrusLogo';
import {Reveal} from './Reveal';

type LauncherTab = 'Home' | 'Versions' | 'Browse' | 'Stats';

const LAUNCHER_VERSIONS = [
  {version: '1.21.4 Fabric', tag: 'Latest Modern Release', mods: 18, status: 'Ready'},
  {version: '1.20.4 Fabric', tag: 'SMP & Modpacks', mods: 16, status: 'Installed'},
  {version: '1.12.2 Legacy', tag: 'Classic Modded', mods: 14, status: 'Ready'},
  {version: '1.8.9 PvP', tag: 'Competitive Legacy PvP', mods: 15, status: 'Installed'},
];

const LAUNCHER_MOD_TILES = [
  {name: 'Cirrus Performance Pack', meta: 'Sodium + Lithium + C2ME'},
  {name: 'Competitive PvP Suite', meta: 'HUD, DamageTint & Hitboxes'},
  {name: 'All-Version Compatibility', meta: 'One profile synced 1.8.9 – 1.21.4+'},
];

export function LauncherSection() {
  const [activeTab, setActiveTab] = useState<LauncherTab>('Home');
  const [launched, setLaunched] = useState(false);

  const handleLaunchClick = () => {
    setLaunched(true);
    window.setTimeout(() => setLaunched(false), 2200);
  };

  return (
    <section id="launcher" className="relative overflow-hidden py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-4xl font-light tracking-tight text-slate-900 sm:text-5xl text-balance dark:text-white">
              The Perfect{' '}
              <span className="font-extrabold text-slate-950 dark:text-white">Launcher</span>
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#A0A5B0]">
              With zero unnecessary bloat, the Cirrus Launcher supports{' '}
              <span className="font-semibold text-slate-900 dark:text-white">
                all Minecraft versions
              </span>{' '}
              from 1.8.9 to 1.21.4+ so managing profiles and launches stays instant.
            </p>
          </div>
        </Reveal>
      </div>

      {/* Flanked Launcher Mockups matching reference screenshot 4 */}
      <Reveal delay={0.1} className="relative mx-auto mt-12 max-w-[1380px] px-4">
        <div className="relative flex items-center justify-center gap-6">
          {/* Left Flank Preview */}
          <div
            aria-hidden="true"
            className="cirrus-float-soft cirrus-float-delay-1 hidden w-64 shrink-0 overflow-hidden rounded-2xl border border-slate-900/10 bg-white/85 p-3 text-slate-900 opacity-90 shadow-xl backdrop-blur-md select-none lg:block dark:border-white/10 dark:bg-[#12151E] dark:text-white dark:shadow-2xl"
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Compact Layout</span>
              <span>0.3.1</span>
            </div>
            <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-900/10 dark:border-white/10">
              <img
                src={siteConfig.assets.clientUiLightCompact}
                alt=""
                className="block aspect-video w-full object-cover dark:hidden"
                draggable={false}
              />
              <img
                src={siteConfig.assets.clientUiDarkCompact}
                alt=""
                className="hidden aspect-video w-full object-cover dark:block"
                draggable={false}
              />
            </div>
            <p className="mt-2.5 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
              Clean icon navigation built for smaller screens and fast switching.
            </p>
          </div>

          {/* Main Centered Dark Launcher Window */}
          <div className="cirrus-float cirrus-float-delay-2 w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-900/15 bg-[#12151E] text-white shadow-[0_32px_90px_rgba(15,23,42,0.35)] dark:border-white/[0.12] dark:shadow-[0_32px_90px_rgba(0,0,0,0.75)]">
            {/* Launcher Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] bg-[#161924] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <CirrusLogo size="sm" tone="white" />
                <span className="font-display text-sm font-extrabold tracking-wider text-white uppercase">
                  CIRRUS CLIENT
                </span>
              </div>

              <div className="flex items-center gap-5 text-xs font-semibold">
                {(['Home', 'Versions', 'Browse', 'Stats'] as LauncherTab[]).map((tab) => {
                  const isActive = activeTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className={`relative py-1 transition-colors ${
                        isActive ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab}
                      {isActive && (
                        <span className="absolute right-0 bottom-0 left-0 h-0.5 rounded-full bg-[#246BFD]" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="hidden items-center gap-3 text-slate-400 sm:flex">
                <Bell className="h-4 w-4" aria-hidden="true" />
                <Settings className="h-4 w-4" aria-hidden="true" />
                <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#246BFD] text-[10px] font-bold text-white">
                  MC
                </span>
              </div>
            </div>

            {/* Launcher Body Content */}
            {activeTab === 'Home' ? (
              <div className="relative overflow-hidden">
                {/* Key Art Banner using crisp Minecraft screenshot */}
                <div className="relative h-72 sm:h-80">
                  <img
                    src={siteConfig.assets.heroBackdrop}
                    alt="Cirrus Client launcher active Minecraft profile"
                    className="h-full w-full object-cover object-center"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#12151E] via-[#12151E]/45 to-[#12151E]/25" />

                  <div className="absolute inset-x-0 bottom-6 px-6 sm:px-8">
                    <div className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                      1.21.4 Fabric
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-300">
                      Cirrus Performance Profile · Ready for Launch
                    </p>
                    <div className="mt-4 flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleLaunchClick}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#246BFD] px-6 py-2.5 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(36,107,253,0.45)] transition-all hover:bg-[#1455FF] active:translate-y-px"
                      >
                        {launched ? (
                          <>
                            <Check className="h-4 w-4" aria-hidden="true" />
                            <span>Preparing Instance...</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            <span>Launch</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('Versions')}
                        aria-label="Configure launcher versions"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20"
                      >
                        <SlidersHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bottom Quick Profile Strip matching screenshot 4 */}
                <div className="grid grid-cols-1 gap-3 bg-[#12151E] px-6 pb-6 sm:grid-cols-3 sm:px-8">
                  {LAUNCHER_MOD_TILES.map((tile) => (
                    <div
                      key={tile.name}
                      className="rounded-xl border border-white/[0.08] bg-[#191E2B] p-3.5 transition-colors hover:border-[#246BFD]/50"
                    >
                      <div className="flex items-center gap-2 text-xs font-bold text-white">
                        <Sparkles className="h-3.5 w-3.5 text-[#689BFF]" aria-hidden="true" />
                        <span>{tile.name}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">{tile.meta}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : activeTab === 'Versions' ? (
              <div className="space-y-3 p-6 sm:p-8">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-bold text-white">
                    Installed Fabric Profiles
                  </h3>
                  <span className="text-xs text-[#689BFF]">Auto-updates via GitHub</span>
                </div>
                {LAUNCHER_VERSIONS.map((item) => (
                  <div
                    key={item.version}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#191E2B] px-4 py-3.5"
                  >
                    <div>
                      <div className="font-display text-sm font-bold text-white">
                        {item.version}
                      </div>
                      <div className="text-xs text-slate-400">
                        {item.tag} · {item.mods} bundled performance mods
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('Home')}
                      className="rounded-lg bg-[#246BFD] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1455FF]"
                    >
                      {item.status}
                    </button>
                  </div>
                ))}
              </div>
            ) : activeTab === 'Browse' ? (
              <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-3 sm:p-8">
                {LAUNCHER_MOD_TILES.map((pack) => (
                  <div
                    key={pack.name}
                    className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#191E2B] p-4"
                  >
                    <div>
                      <div className="font-display text-sm font-bold text-white">{pack.name}</div>
                      <p className="mt-1.5 text-xs text-slate-400">{pack.meta}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('Home')}
                      className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#246BFD] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1455FF]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Use Profile</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-3 sm:p-8">
                <div className="rounded-xl border border-white/[0.08] bg-[#191E2B] p-4">
                  <div className="text-xs text-slate-400">Average Launch Time</div>
                  <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-white">
                    3.2s
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#191E2B] p-4">
                  <div className="text-xs text-slate-400">Peak Benchmark</div>
                  <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-[#689BFF]">
                    910 FPS
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#191E2B] p-4">
                  <div className="text-xs text-slate-400">Memory Footprint</div>
                  <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-white">
                    1.1 GB RAM
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Flank Preview */}
          <div
            aria-hidden="true"
            className="cirrus-float-soft cirrus-float-delay-3 hidden w-64 shrink-0 overflow-hidden rounded-2xl border border-slate-900/10 bg-white/85 p-3 text-slate-900 opacity-90 shadow-xl backdrop-blur-md select-none lg:block dark:border-white/10 dark:bg-[#12151E] dark:text-white dark:shadow-2xl"
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Light &amp; Dark Themes</span>
              <span>0.3.1</span>
            </div>
            <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-900/10 dark:border-white/10">
              <img
                src={siteConfig.assets.clientUiDarkWide}
                alt=""
                className="block aspect-video w-full object-cover dark:hidden"
                draggable={false}
              />
              <img
                src={siteConfig.assets.clientUiLightWide}
                alt=""
                className="hidden aspect-video w-full object-cover dark:block"
                draggable={false}
              />
            </div>
            <p className="mt-2.5 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
              Instant light and dark launcher themes with unified profile cards.
            </p>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
