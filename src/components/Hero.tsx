import {useState} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {ActionLink} from './ActionLink';
import {CirrusLogo} from './CirrusLogo';
import {WindowsIcon, DiscordIcon} from './Icons';

interface HeroProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

type ModTabId = 'performance' | 'hud' | 'mods' | 'configs';

interface MenuToggleItem {
  id: string;
  tab: ModTabId;
  title: string;
  subtitle: string;
  enabled: boolean;
}

const MENU_TABS: {id: ModTabId; label: string}[] = [
  {id: 'performance', label: 'Performance'},
  {id: 'hud', label: 'HUD'},
  {id: 'mods', label: 'Mods'},
  {id: 'configs', label: 'Configs'},
];

const INITIAL_MENU_ITEMS: MenuToggleItem[] = [
  {
    id: 'hud-editor',
    tab: 'hud',
    title: 'HUD editor',
    subtitle: 'Arrange on-screen elements',
    enabled: true,
  },
  {
    id: 'perf-options',
    tab: 'hud',
    title: 'Performance options',
    subtitle: 'Tune the client for your setup',
    enabled: true,
  },
  {
    id: 'config-profiles',
    tab: 'hud',
    title: 'Config profiles',
    subtitle: 'Save and switch setups',
    enabled: false,
  },
  {
    id: 'interface-layout',
    tab: 'hud',
    title: 'Interface',
    subtitle: 'Menus and layout',
    enabled: true,
  },
  {
    id: 'frame-pacing',
    tab: 'performance',
    title: 'Frame pacing',
    subtitle: 'Reduce frame-time spikes',
    enabled: true,
  },
  {
    id: 'entity-culling',
    tab: 'performance',
    title: 'Entity visibility',
    subtitle: 'Skip off-screen rendering',
    enabled: true,
  },
  {
    id: 'chunk-updates',
    tab: 'performance',
    title: 'Chunk scheduling',
    subtitle: 'Balanced background loading',
    enabled: true,
  },
  {
    id: 'low-overhead',
    tab: 'performance',
    title: 'Minimal overlay pass',
    subtitle: 'Lightweight UI draw calls',
    enabled: false,
  },
  {
    id: 'fps-counter',
    tab: 'mods',
    title: 'Frame counter',
    subtitle: 'Compact display module',
    enabled: true,
  },
  {
    id: 'keystrokes',
    tab: 'mods',
    title: 'Keystrokes',
    subtitle: 'Live input display',
    enabled: true,
  },
  {
    id: 'coordinates',
    tab: 'mods',
    title: 'Coordinates',
    subtitle: 'Clean world position text',
    enabled: true,
  },
  {
    id: 'optic-zoom',
    tab: 'mods',
    title: 'Optic zoom',
    subtitle: 'Smooth keybind magnification',
    enabled: false,
  },
  {
    id: 'profile-default',
    tab: 'configs',
    title: 'Default profile',
    subtitle: 'Balanced everyday layout',
    enabled: true,
  },
  {
    id: 'profile-minimal',
    tab: 'configs',
    title: 'Minimal HUD preset',
    subtitle: 'Reduced screen elements',
    enabled: false,
  },
  {
    id: 'auto-backup',
    tab: 'configs',
    title: 'Local config sync',
    subtitle: 'Preserve settings across updates',
    enabled: true,
  },
  {
    id: 'per-server',
    tab: 'configs',
    title: 'Server profiles',
    subtitle: 'Auto-switch per server',
    enabled: false,
  },
];

export function Hero({onExternalAction}: HeroProps) {
  const [bgError, setBgError] = useState(false);
  const [activeTab, setActiveTab] = useState<ModTabId>('hud');
  const [menuItems, setMenuItems] = useState<MenuToggleItem[]>(INITIAL_MENU_ITEMS);

  const toggleItem = (id: string) => {
    setMenuItems((prev) =>
      prev.map((item) => (item.id === id ? {...item, enabled: !item.enabled} : item)),
    );
  };

  const scrollToDownload = () => {
    const el = document.getElementById('download');
    if (el) {
      el.scrollIntoView({behavior: 'smooth'});
    }
  };

  const visibleItems = menuItems.filter((item) => item.tab === activeTab);

  return (
    <section
      id="home"
      className="relative overflow-hidden bg-[#111214] pt-16 pb-20 sm:pt-24 sm:pb-28"
    >
      {/* Full-bleed Hero background image (first uploaded Minecraft screenshot) */}
      {!bgError && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
          <img
            src={siteConfig.assets.websiteBackground}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBgError(true)}
            className="h-full w-full object-cover object-center opacity-55"
          />
          {/* Directional dark scrims matching reference composition while preserving center corridor visibility */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#111214]/95 via-[#111214]/45 to-[#111214]/85" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#111214]/65 via-transparent to-[#111214]" />
        </div>
      )}

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Left column: Brand lockup, headline, CTAs */}
          <div className="lg:col-span-6">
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
          </div>

          {/* Right column: Floating Cirrus Mod Menu interface preview */}
          <div className="lg:col-span-6 lg:pl-4">
            <div className="overflow-hidden rounded-lg border border-white/12 bg-[#191B20]/95 shadow-2xl">
              {/* Menu Titlebar */}
              <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
                <span className="font-display text-sm font-semibold text-white">
                  Cirrus Mod Menu
                </span>
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-[2px] bg-[#246BFD]"
                />
              </div>

              {/* Menu Body: Sidebar + Settings Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-12">
                {/* Category sidebar */}
                <div
                  role="tablist"
                  aria-label="Cirrus Mod Menu categories"
                  className="flex flex-row gap-1 border-b border-white/[0.08] p-3 sm:col-span-4 sm:flex-col sm:border-r sm:border-b-0"
                >
                  {MENU_TABS.map((tab) => {
                    const isActive = tab.id === activeTab;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveTab(tab.id)}
                        className={`w-full rounded-md px-3 py-2 text-left text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                          isActive
                            ? 'bg-[#246BFD] text-white'
                            : 'text-[#A0A5B0] hover:bg-[#202329] hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* Toggle rows */}
                <div className="divide-y divide-white/[0.06] sm:col-span-8">
                  {visibleItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-4 px-5 py-4"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white">
                          {item.title}
                        </div>
                        <div className="mt-0.5 text-xs text-[#A0A5B0]">
                          {item.subtitle}
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.enabled}
                        aria-label={`Toggle ${item.title}`}
                        onClick={() => toggleItem(item.id)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-md border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF] ${
                          item.enabled
                            ? 'border-[#3B7DFF] bg-[#246BFD]'
                            : 'border-white/15 bg-[#202329]'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-sm bg-white transition-transform duration-150 ${
                            item.enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <p className="mt-3 text-xs text-[#A0A5B0]">
              Interface preview. The final design may differ.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
