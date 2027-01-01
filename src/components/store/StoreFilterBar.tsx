import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Flower2,
  Leaf,
  Snowflake,
  Sun,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  type ComponentType,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {
  DEFAULT_STORE_FILTERS,
  STORE_COLOUR_OPTIONS,
  STORE_EVENT_OPTIONS,
  STORE_SEASON_OPTIONS,
  countActiveStoreFilters,
  hasAnyActiveStoreFilter,
  isStoreEventActive,
  type StoreCatalogFilterState,
  type StoreSeasonOption,
  type StoreSortOption,
} from '../../lib/storeCatalogFilters';

const SEASON_ICON_MAP: Record<
  StoreSeasonOption['id'],
  ComponentType<{className?: string; 'aria-hidden'?: boolean | 'true' | 'false'}>
> = {
  spring: Flower2,
  summer: Sun,
  autumn: Leaf,
  winter: Snowflake,
};

interface StoreFilterBarProps {
  filters: StoreCatalogFilterState;
  onChange: (next: StoreCatalogFilterState) => void;
  resultCount: number;
  isLoading: boolean;
}

const SORT_LABELS: Record<StoreSortOption, string> = {
  featured: 'Featured',
  newest: 'Newest',
  price_asc: 'Price: Low to High',
  price_desc: 'Price: High to Low',
};

const SORT_OPTIONS: readonly StoreSortOption[] = [
  'featured',
  'newest',
  'price_asc',
  'price_desc',
];

const POPOVER_MARGIN = 12;
type PopoverKey = 'season' | 'event' | 'filter' | 'colour' | 'sort' | null;

const POPOVER_SURFACE_CLASS =
  'maple-popover-in z-[85] rounded-2xl border border-slate-900/[0.1] bg-white/[0.97] p-1.5 text-slate-900 shadow-[0_20px_48px_rgba(15,23,42,0.16)] backdrop-blur-xl dark:border-white/[0.14] dark:bg-[#17171B]/[0.98] dark:text-[#F5F3F1] dark:shadow-[0_22px_54px_rgba(0,0,0,0.72)]';

const POPOVER_WIDTHS: Record<Exclude<PopoverKey, null>, number> = {
  season: 192,
  event: 236,
  filter: 224,
  colour: 168,
  sort: 192,
};

export function StoreFilterBar({
  filters,
  onChange,
  resultCount,
  isLoading,
}: StoreFilterBarProps) {
  const [openMenu, setOpenMenu] = useState<PopoverKey>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties | null>(null);

  const seasonBtnRef = useRef<HTMLButtonElement | null>(null);
  const eventBtnRef = useRef<HTMLButtonElement | null>(null);
  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const colourBtnRef = useRef<HTMLButtonElement | null>(null);
  const sortBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const activeFilterCount = countActiveStoreFilters(filters);
  const anyActive = hasAnyActiveStoreFilter(filters);
  const selectedSeason = STORE_SEASON_OPTIONS.find((s) => s.id === filters.season) ?? null;
  const selectedEvent = STORE_EVENT_OPTIONS.find((e) => e.id === filters.event) ?? null;
  const selectedColour = STORE_COLOUR_OPTIONS.find((c) => c.id === filters.colour) ?? null;
  const eventAvailabilityMap = useMemo(() => {
    const now = new Date();
    const map = new Map<string, boolean>();
    for (const evt of STORE_EVENT_OPTIONS) {
      map.set(evt.id, isStoreEventActive(evt, now));
    }
    return map;
  }, []);

  useLayoutEffect(() => {
    if (!openMenu) return;
    const refMap = {
      season: seasonBtnRef,
      event: eventBtnRef,
      filter: filterBtnRef,
      colour: colourBtnRef,
      sort: sortBtnRef,
    };
    const triggerEl = refMap[openMenu].current;
    if (!triggerEl) return;
    const width = POPOVER_WIDTHS[openMenu];

    const update = () => {
      const rect = triggerEl.getBoundingClientRect();
      const left = Math.max(
        POPOVER_MARGIN,
        Math.min(rect.left, window.innerWidth - width - POPOVER_MARGIN),
      );
      setMenuStyle({position: 'fixed', top: rect.bottom + 8, left, width});
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [openMenu]);

  useEffect(() => {
    if (!openMenu) return;
    const onOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        seasonBtnRef.current?.contains(target) ||
        eventBtnRef.current?.contains(target) ||
        filterBtnRef.current?.contains(target) ||
        colourBtnRef.current?.contains(target) ||
        sortBtnRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  const toggleMenu = (key: Exclude<PopoverKey, null>) => {
    setOpenMenu((prev) => (prev === key ? null : key));
  };

  const toggleItems: Array<{
    key: 'animatedOnly' | 'customisableOnly' | 'freeOnly' | 'onSaleOnly' | 'availableOnly';
    label: string;
  }> = [
    {key: 'animatedOnly', label: 'Animated'},
    {key: 'customisableOnly', label: 'Customisable'},
    {key: 'freeOnly', label: 'Free & Claimable'},
    {key: 'onSaleOnly', label: 'On Sale'},
    {key: 'availableOnly', label: 'Available to Unlock'},
  ];

  const chipClass = (active: boolean) =>
    `inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
      active
        ? 'border-[#E25303]/45 bg-[#E25303]/10 text-[#B83E04] dark:border-[#F09A5A]/45 dark:bg-[#E25303]/18 dark:text-[#FFD2B0]'
        : 'border-slate-900/[0.11] bg-white/[0.94] text-slate-700 hover:border-slate-900/22 hover:text-slate-950 dark:border-white/[0.12] dark:bg-[#141418]/[0.95] dark:text-[#D7D1CB] dark:hover:border-white/22 dark:hover:text-white'
    }`;

  const renderPopover = () => {
    if (!openMenu || typeof document === 'undefined') return null;
    const style = menuStyle ?? {visibility: 'hidden' as const, position: 'fixed' as const, top: 0, left: 0};

    let body = null;
    let role: 'dialog' | 'listbox' = 'listbox';
    let ariaLabel = 'Store filter menu';

    if (openMenu === 'season') {
      ariaLabel = 'Filter by season';
      body = (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            role="option"
            aria-selected={filters.season === null}
            onClick={() => {
              onChange({...filters, season: null});
              setOpenMenu(null);
            }}
            className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors ${
              filters.season === null
                ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                : 'text-slate-700 hover:bg-slate-900/[0.06] dark:text-[#DDD6CE] dark:hover:bg-white/[0.08]'
            }`}
          >
            <span>All Seasons</span>
            {filters.season === null && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
          {STORE_SEASON_OPTIONS.map((season) => {
            const active = filters.season === season.id;
            const SeasonIcon = SEASON_ICON_MAP[season.id];
            return (
              <button
                key={season.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange({...filters, season: active ? null : season.id});
                  setOpenMenu(null);
                }}
                className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition-all ${season.optionClass} ${
                  active ? season.optionActiveClass : ''
                }`}
              >
                <span className="flex items-center gap-2">
                  <SeasonIcon
                    className={`h-3.5 w-3.5 shrink-0 ${season.accentTextClass}`}
                    aria-hidden="true"
                  />
                  <span>{season.label}</span>
                </span>
                {active && (
                  <Check
                    className={`h-3.5 w-3.5 shrink-0 ${season.accentTextClass}`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      );
    } else if (openMenu === 'event') {
      ariaLabel = 'Filter by event';
      body = (
        <div className="flex flex-col gap-0.5">
          <button
            type="button"
            role="option"
            aria-selected={filters.event === null}
            onClick={() => {
              onChange({...filters, event: null});
              setOpenMenu(null);
            }}
            className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors ${
              filters.event === null
                ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                : 'text-slate-700 hover:bg-slate-900/[0.06] dark:text-[#DDD6CE] dark:hover:bg-white/[0.08]'
            }`}
          >
            <span>All Events</span>
            {filters.event === null && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
          {STORE_EVENT_OPTIONS.map((evt) => {
            const active = filters.event === evt.id;
            const isEventLive = eventAvailabilityMap.get(evt.id) ?? false;
            const disabled = !isEventLive && !active;
            return (
              <button
                key={evt.id}
                type="button"
                role="option"
                aria-selected={active}
                aria-disabled={disabled}
                disabled={disabled}
                title={
                  disabled
                    ? `${evt.label} is not active right now (${evt.windowLabel})`
                    : `${evt.label} (${evt.windowLabel})`
                }
                onClick={() => {
                  if (disabled) return;
                  onChange({...filters, event: active ? null : evt.id});
                  setOpenMenu(null);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                  disabled
                    ? 'cursor-not-allowed text-slate-400 opacity-60 dark:text-[#6E6862]'
                    : active
                      ? 'cursor-pointer bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                      : 'cursor-pointer text-slate-700 hover:bg-slate-900/[0.06] dark:text-[#DDD6CE] dark:hover:bg-white/[0.08]'
                }`}
              >
                <span className="truncate">{evt.label}</span>
                {active ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : disabled ? (
                  <span className="shrink-0 whitespace-nowrap text-[10px] font-medium text-slate-400 dark:text-[#6E6862]">
                    {evt.windowLabel}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      );
    } else if (openMenu === 'filter') {
      role = 'dialog';
      ariaLabel = 'Filter cosmetics';
      body = (
        <div className="flex flex-col gap-0.5 p-0.5">
          {toggleItems.map((item) => {
            const enabled = filters[item.key];
            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() =>
                  onChange({
                    ...filters,
                    [item.key]: !enabled,
                  })
                }
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium text-slate-800 transition-colors hover:bg-slate-900/[0.06] dark:text-[#E7E2DC] dark:hover:bg-white/[0.08]"
              >
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors ${
                    enabled ? 'bg-[#E25303]' : 'bg-slate-300 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                      enabled ? 'translate-x-[15px]' : 'translate-x-[2px]'
                    }`}
                  />
                </span>
              </button>
            );
          })}
        </div>
      );
    } else if (openMenu === 'colour') {
      ariaLabel = 'Filter by colour';
      body = (
        <div className="flex flex-col gap-0.5">
          {STORE_COLOUR_OPTIONS.map((colour) => {
            const active = filters.colour === colour.id;
            return (
              <button
                key={colour.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange({...filters, colour: active ? null : colour.id});
                  setOpenMenu(null);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                    : 'text-slate-800 hover:bg-slate-900/[0.06] dark:text-[#E7E2DC] dark:hover:bg-white/[0.08]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full ${colour.swatchClass}`}
                  />
                  <span>{colour.label}</span>
                </span>
                {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      );
    } else if (openMenu === 'sort') {
      ariaLabel = 'Sort store items';
      body = (
        <div className="flex flex-col gap-0.5">
          {SORT_OPTIONS.map((option) => {
            const active = filters.sort === option;
            return (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange({...filters, sort: option});
                  setOpenMenu(null);
                }}
                className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                    : 'text-slate-700 hover:bg-slate-900/[0.06] dark:text-[#DDD6CE] dark:hover:bg-white/[0.08]'
                }`}
              >
                <span>{SORT_LABELS[option]}</span>
                {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      );
    }

    return createPortal(
      <div
        ref={menuRef}
        role={role}
        aria-label={ariaLabel}
        data-maple-popover="true"
        style={style}
        className={POPOVER_SURFACE_CLASS}
      >
        {body}
      </div>,
      document.body,
    );
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          ref={seasonBtnRef}
          type="button"
          aria-expanded={openMenu === 'season'}
          aria-haspopup="listbox"
          onClick={() => toggleMenu('season')}
          className={
            selectedSeason
              ? `inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-all ${selectedSeason.triggerClass}`
              : chipClass(openMenu === 'season')
          }
        >
          {selectedSeason && (() => {
            const SelectedSeasonIcon = SEASON_ICON_MAP[selectedSeason.id];
            return (
              <SelectedSeasonIcon
                className={`h-3.5 w-3.5 shrink-0 ${selectedSeason.accentTextClass}`}
                aria-hidden="true"
              />
            );
          })()}
          <span>{selectedSeason ? selectedSeason.label : 'Season'}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 opacity-70 transition-transform ${
              openMenu === 'season' ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <button
          ref={eventBtnRef}
          type="button"
          aria-expanded={openMenu === 'event'}
          aria-haspopup="listbox"
          onClick={() => toggleMenu('event')}
          className={chipClass(openMenu === 'event' || selectedEvent !== null)}
        >
          <span>{selectedEvent ? selectedEvent.label : 'Event'}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 opacity-70 transition-transform ${
              openMenu === 'event' ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <button
          ref={filterBtnRef}
          type="button"
          aria-expanded={openMenu === 'filter'}
          aria-haspopup="dialog"
          onClick={() => toggleMenu('filter')}
          className={chipClass(openMenu === 'filter' || activeFilterCount > 0)}
        >
          <span>Filter</span>
          {activeFilterCount > 0 && (
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E25303] px-1 text-[10px] font-bold leading-none text-white">
              {activeFilterCount}
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 opacity-70 transition-transform ${
              openMenu === 'filter' ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <button
          ref={colourBtnRef}
          type="button"
          aria-expanded={openMenu === 'colour'}
          aria-haspopup="listbox"
          onClick={() => toggleMenu('colour')}
          className={chipClass(openMenu === 'colour' || selectedColour !== null)}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full ${
              selectedColour
                ? selectedColour.swatchClass
                : 'bg-[conic-gradient(#EF4444,#FACC15,#22C55E,#3B82F6,#A855F7,#EF4444)] ring-1 ring-inset ring-black/15 dark:ring-white/25'
            }`}
          />
          <span>{selectedColour ? selectedColour.label : 'Colour'}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 opacity-70 transition-transform ${
              openMenu === 'colour' ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <button
          ref={sortBtnRef}
          type="button"
          aria-expanded={openMenu === 'sort'}
          aria-haspopup="listbox"
          onClick={() => toggleMenu('sort')}
          className={chipClass(openMenu === 'sort' || filters.sort !== 'featured')}
        >
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{filters.sort === 'featured' ? 'Sort' : SORT_LABELS[filters.sort]}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 opacity-70 transition-transform ${
              openMenu === 'sort' ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {anyActive && (
          <button
            type="button"
            onClick={() => onChange(DEFAULT_STORE_FILTERS)}
            className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#AFA8A1] dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {!isLoading && (
        <p className="text-xs font-medium tabular-nums text-slate-500 dark:text-[#9A948E]">
          {resultCount} {resultCount === 1 ? 'item' : 'items'}
        </p>
      )}

      {renderPopover()}
    </div>
  );
}
