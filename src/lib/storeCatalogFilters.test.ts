import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_STORE_FILTERS,
  STORE_COLOUR_OPTIONS,
  STORE_EVENT_OPTIONS,
  STORE_SEASON_OPTIONS,
  countActiveStoreFilters,
  filterAndSortStoreCosmetics,
  hasAnyActiveStoreFilter,
  isStoreEventActive,
  matchesStoreSearchQuery,
  type FilterableStoreItem,
} from './storeCatalogFilters';

const SAMPLE_ITEMS: FilterableStoreItem[] = [
  {
    id: 'cape-1',
    name: 'Lunar Ghost Cape',
    description: 'Animated halloween purple cape',
    category: 'cloaks',
    isAnimated: true,
    isCustomisable: true,
    discountPercent: 20,
    priceShards: 1000,
    priceUsdCents: 499,
    createdAtIso: '2026-01-10T00:00:00Z',
  },
  {
    id: 'wings-1',
    name: 'Ember Wings',
    description: 'Fiery red back wings',
    category: 'wings',
    isAnimated: false,
    color: 'red',
    discountPercent: null,
    priceShards: 1500,
    priceUsdCents: 799,
    createdAtIso: '2026-02-15T00:00:00Z',
  },
  {
    id: 'hat-1',
    name: 'Winter Crown',
    description: 'Free seasonal winter gift',
    category: 'hats',
    isAnimated: false,
    colour: 'white',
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

test('STORE_COLOUR_OPTIONS contains all 9 mockup colours in order', () => {
  assert.deepEqual(
    STORE_COLOUR_OPTIONS.map((c) => c.id),
    ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'white', 'black', 'custom'],
  );
});

test('filterAndSortStoreCosmetics filters by colour, season, event, customisable, toggles, and sorts', () => {
  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, colour: 'red'},
      metaFor,
    ).map((i) => i.id),
    ['wings-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, colour: 'purple'},
      metaFor,
    ).map((i) => i.id),
    ['cape-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, season: 'winter'},
      metaFor,
    ).map((i) => i.id),
    ['hat-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, event: 'halloween'},
      metaFor,
    ).map((i) => i.id),
    ['cape-1'],
  );

  assert.deepEqual(
    filterAndSortStoreCosmetics(
      SAMPLE_ITEMS,
      {...DEFAULT_STORE_FILTERS, customisableOnly: true},
      metaFor,
    ).map((i) => i.id),
    ['cape-1'],
  );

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

test('countActiveStoreFilters and hasAnyActiveStoreFilter behave accurately', () => {
  assert.equal(countActiveStoreFilters(DEFAULT_STORE_FILTERS), 0);
  assert.equal(hasAnyActiveStoreFilter(DEFAULT_STORE_FILTERS), false);
  assert.equal(
    countActiveStoreFilters({
      ...DEFAULT_STORE_FILTERS,
      query: 'cape',
      animatedOnly: true,
      customisableOnly: true,
      onSaleOnly: true,
    }),
    3,
  );
  assert.equal(
    hasAnyActiveStoreFilter({
      ...DEFAULT_STORE_FILTERS,
      colour: 'red',
    }),
    true,
  );
});

test('isStoreEventActive respects regular windows, wrap-around windows, and boundaries', () => {
  const halloween = STORE_EVENT_OPTIONS.find((e) => e.id === 'halloween')!;
  const newYear = STORE_EVENT_OPTIONS.find((e) => e.id === 'new_year')!;
  const valentines = STORE_EVENT_OPTIONS.find((e) => e.id === 'valentines')!;

  assert.equal(isStoreEventActive(halloween, new Date(2027, 9, 1)), true);
  assert.equal(isStoreEventActive(halloween, new Date(2027, 10, 2)), true);
  assert.equal(isStoreEventActive(halloween, new Date(2027, 8, 30)), false);
  assert.equal(isStoreEventActive(halloween, new Date(2027, 10, 3)), false);

  assert.equal(isStoreEventActive(newYear, new Date(2026, 11, 29)), true);
  assert.equal(isStoreEventActive(newYear, new Date(2027, 0, 1)), true);
  assert.equal(isStoreEventActive(newYear, new Date(2027, 0, 10)), true);
  assert.equal(isStoreEventActive(newYear, new Date(2027, 0, 11)), false);
  assert.equal(isStoreEventActive(newYear, new Date(2026, 11, 28)), false);

  assert.equal(isStoreEventActive(valentines, new Date(2027, 0, 1)), false);
  assert.equal(isStoreEventActive(valentines, new Date(2027, 1, 14)), true);
});

test('STORE_SEASON_OPTIONS includes themed styles for all four seasons', () => {
  assert.deepEqual(
    STORE_SEASON_OPTIONS.map((s) => s.id),
    ['spring', 'summer', 'autumn', 'winter'],
  );
  for (const season of STORE_SEASON_OPTIONS) {
    assert.ok(season.triggerClass.length > 0);
    assert.ok(season.optionClass.length > 0);
    assert.ok(season.optionActiveClass.length > 0);
  }
});

