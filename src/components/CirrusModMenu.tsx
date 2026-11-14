import {useState} from 'react';
import {
  Search,
  X,
  RotateCcw,
  Gauge,
  LayoutGrid,
  Sliders,
  Layers,
  ChevronDown,
} from 'lucide-react';
import {ComponentType} from 'react';
import {CirrusLogo} from './CirrusLogo';

type ModTabId = 'performance' | 'hud' | 'mods' | 'configs';

interface ModuleOption {
  label: string;
  choices: string[];
  value: string;
}

interface MenuToggleItem {
  id: string;
  tab: ModTabId;
  title: string;
  subtitle: string;
  enabled: boolean;
  option?: ModuleOption;
}

const MENU_TABS: {
  id: ModTabId;
  label: string;
  icon: ComponentType<{className?: string}>;
}[] = [
  {id: 'performance', label: 'Performance', icon: Gauge},
  {id: 'hud', label: 'HUD', icon: LayoutGrid},
  {id: 'mods', label: 'Mods', icon: Sliders},
  {id: 'configs', label: 'Configs', icon: Layers},
];

const INITIAL_MENU_ITEMS: MenuToggleItem[] = [
  {
    id: 'hud-editor',
    tab: 'hud',
    title: 'HUD editor',
    subtitle: 'Arrange on-screen elements',
    enabled: true,
    option: {
      label: 'Grid snap',
      choices: ['4px', '8px', 'Off'],
      value: '8px',
    },
  },
  {
    id: 'perf-options',
    tab: 'hud',
    title: 'Performance options',
    subtitle: 'Tune the client for your setup',
    enabled: true,
    option: {
      label: 'HUD scale',
      choices: ['90%', '100%', '110%'],
      value: '100%',
    },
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
    option: {
      label: 'Background',
      choices: ['Solid', 'Dimmed'],
      value: 'Solid',
    },
  },
  {
    id: 'frame-pacing',
    tab: 'performance',
    title: 'Frame pacing',
    subtitle: 'Reduce frame-time spikes',
    enabled: true,
    option: {
      label: 'Mode',
      choices: ['Balanced', 'Low Latency'],
      value: 'Balanced',
    },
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
    option: {
      label: 'Style',
      choices: ['Text', 'Boxed'],
      value: 'Boxed',
    },
  },
  {
    id: 'keystrokes',
    tab: 'mods',
    title: 'Keystrokes',
    subtitle: 'Live input display',
    enabled: true,
    option: {
      label: 'Clicks',
      choices: ['Show', 'Hide'],
      value: 'Show',
    },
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

export function CirrusModMenu() {
  const [activeTab, setActiveTab] = useState<ModTabId>('hud');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>('hud-editor');
  const [menuItems, setMenuItems] = useState<MenuToggleItem[]>(INITIAL_MENU_ITEMS);
  const [activeProfile, setActiveProfile] = useState('Default');

  const toggleItem = (id: string) => {
    setMenuItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextEnabled = !item.enabled;
        if (id === 'profile-default' && nextEnabled) {
          setActiveProfile('Default');
        } else if (id === 'profile-minimal' && nextEnabled) {
          setActiveProfile('Minimal');
        }
        return {...item, enabled: nextEnabled};
      }),
    );
  };

  const updateOptionChoice = (id: string, choice: string) => {
    setMenuItems((prev) =>
      prev.map((item) =>
        item.id === id && item.option
          ? {...item, option: {...item.option, value: choice}}
          : item,
      ),
    );
  };

  const resetMenu = () => {
    setMenuItems(INITIAL_MENU_ITEMS);
    setSearchQuery('');
    setActiveTab('hud');
    setExpandedId('hud-editor');
    setActiveProfile('Default');
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleItems = normalizedQuery
    ? menuItems.filter(
        (item) =>
          item.title.toLowerCase().includes(normalizedQuery) ||
          item.subtitle.toLowerCase().includes(normalizedQuery),
      )
    : menuItems.filter((item) => item.tab === activeTab);

  const totalEnabled = menuItems.filter((item) => item.enabled).length;

  return (
    <div>
      <div className="overflow-hidden rounded-lg border border-white/12 bg-[#191B20]/95 shadow-2xl">
        {/* Menu Titlebar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <CirrusLogo size="sm" className="h-5 w-5" />
            <span className="font-display text-sm font-semibold text-white">
              Cirrus Mod Menu
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs tabular-nums text-[#B9DEFF]">
              {totalEnabled}/{menuItems.length} active
            </span>
            <button
              type="button"
              onClick={resetMenu}
              title="Reset preview settings"
              className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#202329] px-2 py-1 text-[11px] font-medium text-[#A0A5B0] transition-colors duration-150 hover:border-white/25 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BFD]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Search Input Row */}
        <div className="border-b border-white/[0.08] bg-[#14161A] px-4 py-2.5 sm:px-5">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#A0A5B0]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search modules..."
              aria-label="Search Cirrus Mod Menu modules"
              className="w-full rounded-md border border-white/10 bg-[#191B20] py-1.5 pr-8 pl-8 text-xs text-white placeholder-[#A0A5B0]/70 transition-colors duration-150 focus:border-[#246BFD] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 rounded p-0.5 text-[#A0A5B0] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Menu Body: Sidebar + Settings Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-12">
          {/* Category sidebar */}
          <div
            role="tablist"
            aria-label="Cirrus Mod Menu categories"
            className="grid grid-cols-2 gap-1 border-b border-white/[0.08] p-2.5 sm:col-span-4 sm:flex sm:flex-col sm:border-r sm:border-b-0 sm:p-3"
          >
            {MENU_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = !normalizedQuery && tab.id === activeTab;
              const tabItems = menuItems.filter((item) => item.tab === tab.id);
              const tabEnabled = tabItems.filter((item) => item.enabled).length;

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setSearchQuery('');
                    setActiveTab(tab.id);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    isActive
                      ? 'bg-[#246BFD] text-white'
                      : 'text-[#A0A5B0] hover:bg-[#202329] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isActive ? 'text-[#B9DEFF]' : 'text-[#A0A5B0]/70'
                    }`}
                  >
                    {tabEnabled}/{tabItems.length}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Module rows */}
          <div className="min-h-[264px] divide-y divide-white/[0.06] sm:col-span-8">
            {visibleItems.length === 0 ? (
              <div className="flex h-full min-h-[264px] flex-col items-center justify-center p-6 text-center">
                <p className="text-sm font-medium text-white">No modules found</p>
                <p className="mt-1 text-xs text-[#A0A5B0]">
                  No modules match &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-3 rounded-md border border-white/10 bg-[#202329] px-3 py-1.5 text-xs font-medium text-[#B9DEFF] transition-colors hover:border-white/25 hover:text-white"
                >
                  Clear search
                </button>
              </div>
            ) : (
              visibleItems.map((item) => {
                const isExpanded = expandedId === item.id && Boolean(item.option);
                return (
                  <div key={item.id} className="px-4 py-3.5 sm:px-5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-white">
                            {item.title}
                          </span>
                          {normalizedQuery && (
                            <span className="text-[11px] font-medium capitalize text-[#B9DEFF]">
                              · {item.tab}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[#A0A5B0]">
                          {item.subtitle}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {item.option && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedId((curr) => (curr === item.id ? null : item.id))
                            }
                            aria-expanded={isExpanded}
                            aria-label={`Configure ${item.title}`}
                            className={`flex h-6 w-6 items-center justify-center rounded border transition-colors duration-150 ${
                              isExpanded
                                ? 'border-[#246BFD]/60 bg-[#246BFD]/15 text-[#B9DEFF]'
                                : 'border-white/10 bg-[#202329] text-[#A0A5B0] hover:border-white/20 hover:text-white'
                            }`}
                          >
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        )}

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
                    </div>

                    {/* Inline Quick Option Row */}
                    {isExpanded && item.option && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-[#14161A] px-3 py-2">
                        <span className="text-[11px] font-medium text-[#A0A5B0]">
                          {item.option.label}
                        </span>
                        <div className="flex items-center gap-1">
                          {item.option.choices.map((choice) => {
                            const selected = item.option?.value === choice;
                            return (
                              <button
                                key={choice}
                                type="button"
                                onClick={() => updateOptionChoice(item.id, choice)}
                                className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 ${
                                  selected
                                    ? 'bg-[#246BFD] text-white'
                                    : 'bg-[#202329] text-[#A0A5B0] hover:text-white'
                                }`}
                              >
                                {choice}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Mod Menu Status Footer */}
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#14161A] px-4 py-2 text-[11px] text-[#A0A5B0] sm:px-5">
          <span>Profile: {activeProfile}</span>
          <span>Click any switch or chevron to preview settings</span>
        </div>
      </div>

      <p className="mt-3 text-xs text-[#A0A5B0]">
        Interface preview. The final design may differ.
      </p>
    </div>
  );
}
