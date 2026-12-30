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

export const STORE_SEASON_OPTIONS = [
  {id: 'spring', label: 'Spring'},
  {id: 'summer', label: 'Summer'},
  {id: 'autumn', label: 'Autumn'},
  {id: 'winter', label: 'Winter'},
] as const;

export const STORE_EVENT_OPTIONS = [
  {id: 'halloween', label: 'Halloween'},
  {id: 'winterfest', label: 'Winterfest'},
  {id: 'new_year', label: 'New Year'},
  {id: 'valentines', label: 'Valentines'},
  {id: 'summer_event', label: 'Summer Event'},
  {id: 'anniversary', label: 'Anniversary'},
] as const;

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
