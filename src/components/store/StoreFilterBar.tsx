import {ArrowUpDown, ChevronDown, SlidersHorizontal, X} from 'lucide-react';
import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {
  DEFAULT_STORE_FILTERS,
  countActiveStoreFilters,
  type StoreCatalogFilterState,
  type StoreSortOption,
} from '../../lib/storeCatalogFilters';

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

export function StoreFilterBar({
  filters,
  onChange,
  resultCount,
  isLoading,
}: StoreFilterBarProps) {
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [filterStyle, setFilterStyle] = useState<CSSProperties | null>(null);
  const [sortStyle, setSortStyle] = useState<CSSProperties | null>(null);

  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const sortBtnRef = useRef<HTMLButtonElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  const activeFilterCount = countActiveStoreFilters(filters);
  const hasAnyFilter =
    activeFilterCount > 0 || filters.query.trim().length > 0 || filters.sort !== 'featured';

  useLayoutEffect(() => {
    if (!filterOpen) return;
    const width = 236;
    const update = () => {
      const el = filterBtnRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const left = Math.max(
        POPOVER_MARGIN,
        Math.min(rect.left, window.innerWidth - width - POPOVER_MARGIN),
      );
      setFilterStyle({position: 'fixed', top: rect.bottom + 8, left, width});
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [filterOpen]);

  useLayoutEffect(() => {
    if (!sortOpen) return;
    const width = 196;
    const update = () => {
      const el = sortBtnRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const left = Math.max(
        POPOVER_MARGIN,
        Math.min(rect.left, window.innerWidth - width - POPOVER_MARGIN),
      );
      setSortStyle({position: 'fixed', top: rect.bottom + 8, left, width});
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [sortOpen]);

  useEffect(() => {
    if (!filterOpen && !sortOpen) return;
    const onOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        filterBtnRef.current?.contains(target) ||
        filterMenuRef.current?.contains(target) ||
        sortBtnRef.current?.contains(target) ||
        sortMenuRef.current?.contains(target)
      ) {
        return;
      }
      setFilterOpen(false);
      setSortOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFilterOpen(false);
        setSortOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [filterOpen, sortOpen]);

  const toggleItems: Array<{
    key: 'animatedOnly' | 'freeOnly' | 'onSaleOnly' | 'availableOnly';
    label: string;
  }> = [
    {key: 'animatedOnly', label: 'Animated'},
    {key: 'freeOnly', label: 'Free & Claimable'},
    {key: 'onSaleOnly', label: 'On Sale'},
    {key: 'availableOnly', label: 'Available to Unlock'},
  ];

  const filterPopover =
    filterOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={filterMenuRef}
            role="dialog"
            aria-label="Filter cosmetics"
            data-maple-popover="true"
            style={filterStyle ?? {visibility: 'hidden', position: 'fixed', top: 0, left: 0}}
            className="maple-popover-in z-[85] rounded-2xl border border-slate-900/[0.1] bg-white/[0.97] p-2 text-slate-900 shadow-[0_20px_48px_rgba(15,23,42,0.16)] backdrop-blur-xl dark:border-white/[0.14] dark:bg-[#17171B]/[0.98] dark:text-[#F5F3F1] dark:shadow-[0_22px_54px_rgba(0,0,0,0.72)]"
          >
            <div className="flex flex-col gap-0.5">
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
          </div>,
          document.body,
        )
      : null;

  const sortPopover =
    sortOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={sortMenuRef}
            role="listbox"
            aria-label="Sort store items"
            data-maple-popover="true"
            style={sortStyle ?? {visibility: 'hidden', position: 'fixed', top: 0, left: 0}}
            className="maple-popover-in z-[85] rounded-2xl border border-slate-900/[0.1] bg-white/[0.97] p-1.5 text-slate-900 shadow-[0_20px_48px_rgba(15,23,42,0.16)] backdrop-blur-xl dark:border-white/[0.14] dark:bg-[#17171B]/[0.98] dark:text-[#F5F3F1] dark:shadow-[0_22px_54px_rgba(0,0,0,0.72)]"
          >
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
                      setSortOpen(false);
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                        : 'text-slate-700 hover:bg-slate-900/[0.06] dark:text-[#DDD6CE] dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <span>{SORT_LABELS[option]}</span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )
      : null;

  const chipClass = (active: boolean) =>
    `inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
      active
        ? 'border-[#E25303]/45 bg-[#E25303]/10 text-[#B83E04] dark:border-[#F09A5A]/45 dark:bg-[#E25303]/18 dark:text-[#FFD2B0]'
        : 'border-slate-900/[0.11] bg-white/[0.94] text-slate-700 hover:border-slate-900/22 hover:text-slate-950 dark:border-white/[0.12] dark:bg-[#141418]/[0.95] dark:text-[#D7D1CB] dark:hover:border-white/22 dark:hover:text-white'
    }`;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          ref={filterBtnRef}
          type="button"
          aria-expanded={filterOpen}
          aria-haspopup="dialog"
          onClick={() => {
            setSortOpen(false);
            setFilterOpen((prev) => !prev);
          }}
          className={chipClass(filterOpen || activeFilterCount > 0)}
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Filter</span>
          {activeFilterCount > 0 && (
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E25303] px-1 text-[10px] font-bold leading-none text-white">
              {activeFilterCount}
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 opacity-70 transition-transform ${filterOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        <button
          ref={sortBtnRef}
          type="button"
          aria-expanded={sortOpen}
          aria-haspopup="listbox"
          onClick={() => {
            setFilterOpen(false);
            setSortOpen((prev) => !prev);
          }}
          className={chipClass(sortOpen || filters.sort !== 'featured')}
        >
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{filters.sort === 'featured' ? 'Sort' : SORT_LABELS[filters.sort]}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 opacity-70 transition-transform ${sortOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {hasAnyFilter && (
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

      {filterPopover}
      {sortPopover}
    </div>
  );
}
