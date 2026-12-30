import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_STORE_FILTERS,
  countActiveStoreFilters,
  filterAndSortStoreCosmetics,
  matchesStoreSearchQuery,
  type FilterableStoreItem,
} from './storeCatalogFilters';

const SAMPLE_ITEMS: FilterableStoreItem[] = [
  {
    id: 'cape-1',
    name: 'Lunar Ghost Cape',
    description: 'Animated halloween cape',
    category: 'cloaks',
    isAnimated: true,
    discountPercent: 20,
    priceShards: 1000,
    priceUsdCents: 499,
    createdAtIso: '2026-01-10T00:00:00Z',
  },
  {
    id: 'wings-1',
    name: 'Ember Wings',
    description: 'Fiery back wings',
    category: 'wings',
    isAnimated: false,
    discountPercent: null,
    priceShards: 1500,
    priceUsdCents: 799,
    createdAtIso: '2026-02-15T00:00:00Z',
  },
  {
    id: 'hat-1',
    name: 'Winter Crown',
    description: 'Free seasonal gift',
    category: 'hats',
    isAnimated: false,
    discountPercent: null,
    priceShards: 0,
    priceUsdCents: null,
    createdAtIso: '2026-03-01T00:00:00Z',
  },
];

const metaFor = (item: FilterableStoreItem) => ({
  owned: item.id === 'wings-1',
  isFreeOrClaimable: item.id === 'hat-1',
  canPurchase: item.priceShards > 0 || Boolean(item.priceUsdCents),
  categoryLabel: item.category,
});

test('matchesStoreSearchQuery matches case-insensitively and handles empty queries', () => {
  assert.equal(matchesStoreSearchQuery('', ['Lunar']), true);
  assert.equal(matchesStoreSearchQuery('  ghost ', ['Lunar Ghost Cape']), true);
  assert.equal(matchesStoreSearchQuery('dragon', ['Lunar Ghost Cape', 'Animated']), false);
});

test('filterAndSortStoreCosmetics filters by search, toggles, and sorts accurately', () => {
  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, animatedOnly: true},
      metaFor,
    ).map((i) => i.id),
    ['cape-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, freeOnly: true},
      metaFor,
    ).map((i) => i.id),
    ['hat-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, onSaleOnly: true},
      metaFor,
    ).map((i) => i.id),
    ['cape-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, availableOnly: true},
      metaFor,
    ).map((i) => i.id),
    ['cape-1', 'hat-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, sort: 'newest'},
      metaFor,
    ).map((i) => i.id),
    ['hat-1', 'wings-1', 'cape-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, sort: 'price_desc'},
      metaFor,
    ).map((i) => i.id),
    ['wings-1', 'cape-1', 'hat-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, sort: 'price_asc'},
      metaFor,
    ).map((i) => i.id),
    ['cape-1', 'wings-1', 'hat-1'],
  );
});

test('countActiveStoreFilters counts enabled toggles only', () => {
  assert.equal(countActiveStoreFilters(DEFAULT_STORE_FILTERS), 0);
  assert.equal(
    countActiveStoreFilters({
      ...DEFAULT_STORE_FILTERS,
      query: 'cape',
      animatedOnly: true,
      onSaleOnly: true,
    }),
    2,
  );
});
