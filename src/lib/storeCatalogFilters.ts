import type {StoreCategorySlug} from '../../shared/storeSurface';

export type StoreSortOption = 'featured' | 'newest' | 'price_asc' | 'price_desc';

export type StoreColourFilter =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'white'
  | 'black'
  | 'custom';

export interface StoreColourOption {
  id: StoreColourFilter;
  label: string;
  swatchClass: string;
}

export const STORE_COLOUR_OPTIONS: readonly StoreColourOption[] = [
  {id: 'red', label: 'Red', swatchClass: 'bg-[#EF4444]'},
  {id: 'orange', label: 'Orange', swatchClass: 'bg-[#F97316]'},
  {id: 'yellow', label: 'Yellow', swatchClass: 'bg-[#FACC15]'},
  {id: 'green', label: 'Green', swatchClass: 'bg-[#22C55E]'},
  {id: 'blue', label: 'Blue', swatchClass: 'bg-[#3B82F6]'},
  {id: 'purple', label: 'Purple', swatchClass: 'bg-[#A855F7]'},
  {
    id: 'white',
    label: 'White',
    swatchClass: 'bg-white ring-1 ring-inset ring-black/20 dark:ring-white/30',
  },
  {
    id: 'black',
    label: 'Black',
    swatchClass: 'bg-[#09090B] ring-1 ring-inset ring-black/20 dark:ring-white/35',
  },
  {
    id: 'custom',
    label: 'Custom',
    swatchClass:
      'bg-[conic-gradient(#EF4444,#FACC15,#22C55E,#3B82F6,#A855F7,#EF4444)] ring-1 ring-inset ring-white/25',
  },
];

export interface StoreSeasonOption {
  id: 'spring' | 'summer' | 'autumn' | 'winter';
  label: string;
  triggerClass: string;
  optionClass: string;
  optionActiveClass: string;
  accentTextClass: string;
}

export const STORE_SEASON_OPTIONS: readonly StoreSeasonOption[] = [
  {
    id: 'spring',
    label: 'Spring',
    triggerClass:
      'border-pink-400/50 bg-gradient-to-r from-pink-100 via-rose-50 to-emerald-50 text-rose-900 dark:border-pink-300/40 dark:bg-gradient-to-r dark:from-pink-950/80 dark:via-rose-950/70 dark:to-emerald-950/65 dark:text-pink-100',
    optionClass:
      'bg-gradient-to-r from-pink-100/80 via-rose-50/75 to-emerald-50/75 text-rose-900 border border-pink-300/35 hover:border-pink-400/60 hover:from-pink-100 hover:to-emerald-100/80 dark:from-pink-950/60 dark:via-rose-950/50 dark:to-emerald-950/50 dark:text-pink-100 dark:border-pink-400/20 dark:hover:border-pink-300/45',
    optionActiveClass:
      'ring-1 ring-pink-500/60 border-pink-400/80 dark:ring-pink-300/60 dark:border-pink-300/60',
    accentTextClass: 'text-pink-600 dark:text-pink-300',
  },
  {
    id: 'summer',
    label: 'Summer',
    triggerClass:
      'border-amber-400/55 bg-gradient-to-r from-amber-100 via-yellow-50 to-sky-100 text-amber-950 dark:border-amber-300/45 dark:bg-gradient-to-r dark:from-amber-950/80 dark:via-yellow-950/60 dark:to-sky-950/70 dark:text-amber-100',
    optionClass:
      'bg-gradient-to-r from-amber-100/85 via-yellow-50/80 to-sky-100/70 text-amber-950 border border-amber-300/40 hover:border-amber-400/65 hover:from-amber-100 hover:to-sky-100/90 dark:from-amber-950/60 dark:via-yellow-950/45 dark:to-sky-950/55 dark:text-amber-100 dark:border-amber-400/20 dark:hover:border-amber-300/45',
    optionActiveClass:
      'ring-1 ring-amber-500/60 border-amber-400/80 dark:ring-amber-300/60 dark:border-amber-300/60',
    accentTextClass: 'text-amber-600 dark:text-amber-300',
  },
  {
    id: 'autumn',
    label: 'Autumn',
    triggerClass:
      'border-orange-500/50 bg-gradient-to-r from-orange-100 via-amber-100/90 to-red-100/85 text-orange-950 dark:border-orange-400/45 dark:bg-gradient-to-r dark:from-orange-950/85 dark:via-amber-950/75 dark:to-red-950/70 dark:text-orange-100',
    optionClass:
      'bg-gradient-to-r from-orange-100/85 via-amber-100/70 to-red-100/70 text-orange-950 border border-orange-300/40 hover:border-orange-400/65 hover:from-orange-100 hover:to-red-100/85 dark:from-orange-950/65 dark:via-amber-950/55 dark:to-red-950/50 dark:text-orange-100 dark:border-orange-400/22 dark:hover:border-orange-300/48',
    optionActiveClass:
      'ring-1 ring-orange-500/60 border-orange-400/80 dark:ring-orange-300/60 dark:border-orange-300/60',
    accentTextClass: 'text-orange-600 dark:text-orange-300',
  },
  {
    id: 'winter',
    label: 'Winter',
    triggerClass:
      'border-sky-400/50 bg-gradient-to-r from-sky-100 via-blue-50 to-indigo-100/85 text-sky-950 dark:border-sky-300/45 dark:bg-gradient-to-r dark:from-sky-950/85 dark:via-blue-950/75 dark:to-indigo-950/70 dark:text-sky-100',
    optionClass:
      'bg-gradient-to-r from-sky-100/85 via-blue-50/80 to-indigo-100/70 text-sky-950 border border-sky-300/40 hover:border-sky-400/65 hover:from-sky-100 hover:to-indigo-100/85 dark:from-sky-950/65 dark:via-blue-950/55 dark:to-indigo-950/50 dark:text-sky-100 dark:border-sky-400/22 dark:hover:border-sky-300/48',
    optionActiveClass:
      'ring-1 ring-sky-500/60 border-sky-400/80 dark:ring-sky-300/60 dark:border-sky-300/60',
    accentTextClass: 'text-sky-600 dark:text-sky-300',
  },
];

export interface StoreEventOption {
  id: string;
  label: string;
  /** Recurring calendar window (1-based month and day, inclusive). Supports year wrap-around (e.g., Dec 29 – Jan 10). */
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
  windowLabel: string;
}

export const STORE_EVENT_OPTIONS: readonly StoreEventOption[] = [
  {
    id: 'halloween',
    label: 'Halloween',
    startMonth: 10,
    startDay: 1,
    endMonth: 11,
    endDay: 2,
    windowLabel: 'Oct 1 – Nov 2',
  },
  {
    id: 'winterfest',
    label: 'Winterfest',
    startMonth: 12,
    startDay: 1,
    endMonth: 12,
    endDay: 28,
    windowLabel: 'Dec 1 – Dec 28',
  },
  {
    id: 'new_year',
    label: 'New Year',
    startMonth: 12,
    startDay: 29,
    endMonth: 1,
    endDay: 10,
    windowLabel: 'Dec 29 – Jan 10',
  },
  {
    id: 'valentines',
    label: 'Valentines',
    startMonth: 2,
    startDay: 1,
    endMonth: 2,
    endDay: 20,
    windowLabel: 'Feb 1 – Feb 20',
  },
  {
    id: 'summer_event',
    label: 'Summer Event',
    startMonth: 6,
    startDay: 15,
    endMonth: 8,
    endDay: 31,
    windowLabel: 'Jun 15 – Aug 31',
  },
  {
    id: 'anniversary',
    label: 'Anniversary',
    startMonth: 9,
    startDay: 1,
    endMonth: 9,
    endDay: 20,
    windowLabel: 'Sep 1 – Sep 20',
  },
];

export function isStoreEventActive(
  event: Pick<StoreEventOption, 'startMonth' | 'startDay' | 'endMonth' | 'endDay'>,
  now: Date = new Date(),
): boolean {
  const current = (now.getMonth() + 1) * 100 + now.getDate();
  const start = event.startMonth * 100 + event.startDay;
  const end = event.endMonth * 100 + event.endDay;
  if (start <= end) {
    return current >= start && current <= end;
  }
  // Wrap-around window spanning New Year's (e.g., Dec 29 – Jan 10).
  return current >= start || current <= end;
}

export interface StoreCatalogFilterState {
  query: string;
  season: string | null;
  event: string | null;
  colour: StoreColourFilter | null;
  animatedOnly: boolean;
  customisableOnly: boolean;
  freeOnly: boolean;
  onSaleOnly: boolean;
  availableOnly: boolean;
  sort: StoreSortOption;
}

export const DEFAULT_STORE_FILTERS: StoreCatalogFilterState = {
  query: '',
  season: null,
  event: null,
  colour: null,
  animatedOnly: false,
  customisableOnly: false,
  freeOnly: false,
  onSaleOnly: false,
  availableOnly: false,
  sort: 'featured',
};

export interface FilterableStoreItem {
  id: string;
  name: string;
  description?: string | null;
  category: StoreCategorySlug;
  isAnimated?: boolean;
  isCustomizable?: boolean;
  isCustomisable?: boolean;
  season?: string | null;
  event?: string | null;
  color?: string | null;
  colour?: string | null;
  tags?: string[] | null;
  discountPercent?: number | null;
  priceShards: number;
  priceUsdCents: number | null;
  sortOrder?: number;
  createdAtIso?: string;
}

export interface FilterItemMeta {
  owned: boolean;
  isFreeOrClaimable: boolean;
  canPurchase: boolean;
  categoryLabel: string;
}

export function countActiveStoreFilters(filters: StoreCatalogFilterState): number {
  let count = 0;
  if (filters.animatedOnly) count += 1;
  if (filters.customisableOnly) count += 1;
  if (filters.freeOnly) count += 1;
  if (filters.onSaleOnly) count += 1;
  if (filters.availableOnly) count += 1;
  return count;
}

export function hasAnyActiveStoreFilter(filters: StoreCatalogFilterState): boolean {
  return (
    filters.query.trim().length > 0 ||
    filters.season !== null ||
    filters.event !== null ||
    filters.colour !== null ||
    countActiveStoreFilters(filters) > 0 ||
    filters.sort !== 'featured'
  );
}

export function matchesStoreSearchQuery(
  query: string,
  fields: Array<string | null | undefined>,
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return fields.some((field) => field && field.toLowerCase().includes(normalized));
}

function matchesKeywordFilter(
  selected: string | null,
  explicitValue: string | null | undefined,
  item: FilterableStoreItem,
): boolean {
  if (!selected) return true;
  const target = selected.toLowerCase().replace(/_/g, ' ');
  if (explicitValue && explicitValue.toLowerCase().replace(/_/g, ' ').includes(target)) {
    return true;
  }
  const haystackParts = [
    item.name,
    item.description ?? '',
    ...(Array.isArray(item.tags) ? item.tags : []),
  ];
  const haystack = haystackParts.join(' ').toLowerCase();
  return haystack.includes(target);
}

function getEffectiveSortPrice(item: FilterableStoreItem): number | null {
  if (item.priceUsdCents && item.priceUsdCents > 0) return item.priceUsdCents;
  if (item.priceShards > 0) return item.priceShards;
  return null;
}

export function filterAndSortStoreCosmetics<T extends FilterableStoreItem>(
  items: readonly T[],
  filters: StoreCatalogFilterState,
  getMeta: (item: T) => FilterItemMeta,
): T[] {
  const filtered = items.filter((item) => {
    const meta = getMeta(item);
    if (!matchesStoreSearchQuery(filters.query, [item.name, item.description, meta.categoryLabel])) {
      return false;
    }
    if (!matchesKeywordFilter(filters.season, item.season, item)) return false;
    if (!matchesKeywordFilter(filters.event, item.event, item)) return false;
    if (!matchesKeywordFilter(filters.colour, item.colour ?? item.color, item)) return false;
    if (filters.animatedOnly && !item.isAnimated) return false;
    if (filters.customisableOnly) {
      const customisable = Boolean(
        item.isCustomisable ||
          item.isCustomizable ||
          matchesKeywordFilter('custom', item.colour ?? item.color, item),
      );
      if (!customisable) return false;
    }
    if (filters.freeOnly && !meta.isFreeOrClaimable) return false;
    if (filters.onSaleOnly && !(item.discountPercent && item.discountPercent > 0)) return false;
    if (filters.availableOnly && (meta.owned || (!meta.canPurchase && !meta.isFreeOrClaimable))) {
      return false;
    }
    return true;
  });

  if (filters.sort === 'featured') {
    return filtered;
  }

  return [...filtered].sort((a, b) => {
    if (filters.sort === 'newest') {
      const timeA = a.createdAtIso ? Date.parse(a.createdAtIso) : 0;
      const timeB = b.createdAtIso ? Date.parse(b.createdAtIso) : 0;
      return (Number.isFinite(timeB) ? timeB : 0) - (Number.isFinite(timeA) ? timeA : 0);
    }

    const priceA = getEffectiveSortPrice(a);
    const priceB = getEffectiveSortPrice(b);
    if (priceA === null && priceB === null) return 0;
    if (priceA === null) return 1;
    if (priceB === null) return -1;
    return filters.sort === 'price_asc' ? priceA - priceB : priceB - priceA;
  });
}
