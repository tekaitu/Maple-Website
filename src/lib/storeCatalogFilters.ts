import type {StoreCategorySlug} from '../../shared/storeSurface';

export type StoreSortOption = 'featured' | 'newest' | 'price_asc' | 'price_desc';

export interface StoreCatalogFilterState {
  query: string;
  animatedOnly: boolean;
  freeOnly: boolean;
  onSaleOnly: boolean;
  availableOnly: boolean;
  sort: StoreSortOption;
}

export const DEFAULT_STORE_FILTERS: StoreCatalogFilterState = {
  query: '',
  animatedOnly: false,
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
  if (filters.freeOnly) count += 1;
  if (filters.onSaleOnly) count += 1;
  if (filters.availableOnly) count += 1;
  return count;
}

export function matchesStoreSearchQuery(
  query: string,
  fields: Array<string | null | undefined>,
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return fields.some((field) => field && field.toLowerCase().includes(normalized));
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
    if (filters.animatedOnly && !item.isAnimated) return false;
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
