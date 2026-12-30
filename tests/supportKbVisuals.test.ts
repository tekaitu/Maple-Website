import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeKbIconName,
  normalizeKbSortOrder,
  sanitizeKbImageUrl,
  sortKbArticles,
  sortKbArticlesByViews,
  SUPPORT_KB_ICON_OPTIONS,
  SUPPORT_KB_SORT_OPTIONS,
} from '../shared/supportKbVisuals.ts';

test('normalizeKbIconName accepts allowlisted names case-insensitively and rejects unknowns', () => {
  assert.ok(SUPPORT_KB_ICON_OPTIONS.length >= 16);
  assert.equal(normalizeKbIconName('Rocket'), 'Rocket');
  assert.equal(normalizeKbIconName('  bug  '), 'Bug');
  assert.equal(normalizeKbIconName('sparkles'), 'Sparkles');
  assert.equal(normalizeKbIconName(''), null);
  assert.equal(normalizeKbIconName('not-an-icon'), null);
  assert.equal(normalizeKbIconName(null), null);
});

test('sanitizeKbImageUrl allows safe relative and http/https URLs and rejects unsafe schemes', () => {
  assert.equal(
    sanitizeKbImageUrl('/api/v1/support/attachments/att_abc123'),
    '/api/v1/support/attachments/att_abc123',
  );
  assert.equal(
    sanitizeKbImageUrl('/assets/images/kb-getting-started.png'),
    '/assets/images/kb-getting-started.png',
  );
  assert.equal(
    sanitizeKbImageUrl('https://cdn.mapleclient.net/kb/banner.webp'),
    'https://cdn.mapleclient.net/kb/banner.webp',
  );
  assert.equal(
    sanitizeKbImageUrl('http://localhost:3000/assets/sample.png'),
    'http://localhost:3000/assets/sample.png',
  );
  assert.equal(sanitizeKbImageUrl('//evil.example/a.png'), null);
  assert.equal(sanitizeKbImageUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeKbImageUrl('data:image/svg+xml;base64,abc'), null);
  assert.equal(sanitizeKbImageUrl('https://example.com/"onerror="alert(1)'), null);
  assert.equal(sanitizeKbImageUrl('   '), null);
});

test('sortKbArticlesByViews sorts highest views to lowest with helpfulness and recency tie-breakers', () => {
  const input = [
    {id: 'a', title: 'Low Views New', viewsCount: 5, helpfulYes: 1, updatedAtIso: '2026-12-20T00:00:00Z'},
    {id: 'b', title: 'Top Views', viewsCount: 420, helpfulYes: 3, updatedAtIso: '2026-10-01T00:00:00Z'},
    {id: 'c', title: 'Mid Views Older', viewsCount: 80, helpfulYes: 2, updatedAtIso: '2026-09-01T00:00:00Z'},
    {id: 'd', title: 'Mid Views More Helpful', viewsCount: 80, helpfulYes: 12, updatedAtIso: '2026-08-01T00:00:00Z'},
    {id: 'e', title: 'Zero Views Newer', viewsCount: 0, helpfulYes: 0, updatedAtIso: '2026-12-25T00:00:00Z'},
    {id: 'f', title: 'Zero Views Older', viewsCount: 0, helpfulYes: 0, updatedAtIso: '2026-11-01T00:00:00Z'},
  ];

  const sorted = sortKbArticlesByViews(input);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ['b', 'd', 'c', 'a', 'e', 'f'],
  );
  // Does not mutate input array
  assert.deepEqual(
    input.map((item) => item.id),
    ['a', 'b', 'c', 'd', 'e', 'f'],
  );
});

test('normalizeKbSortOrder validates allowed values and defaults to best_match', () => {
  assert.deepEqual(
    SUPPORT_KB_SORT_OPTIONS.map((o) => o.label),
    ['Best Match', 'Most Views', 'Newest First', 'Oldest First'],
  );
  assert.equal(normalizeKbSortOrder('best_match'), 'best_match');
  assert.equal(normalizeKbSortOrder('most_views'), 'most_views');
  assert.equal(normalizeKbSortOrder('NEWEST'), 'newest');
  assert.equal(normalizeKbSortOrder(' oldest '), 'oldest');
  assert.equal(normalizeKbSortOrder('unknown'), 'best_match');
  assert.equal(normalizeKbSortOrder(undefined), 'best_match');
});

test('sortKbArticles handles best_match, most_views, newest, and oldest accurately without mutation', () => {
  const input = [
    {id: 'rel1', title: 'Top Match', viewsCount: 10, helpfulYes: 1, updatedAtIso: '2026-10-01T00:00:00Z'},
    {id: 'popular', title: 'Most Viewed', viewsCount: 500, helpfulYes: 2, updatedAtIso: '2026-08-01T00:00:00Z'},
    {id: 'fresh', title: 'Newest Guide', viewsCount: 40, helpfulYes: 5, updatedAtIso: '2026-12-28T00:00:00Z'},
    {id: 'old', title: 'Oldest Guide', viewsCount: 100, helpfulYes: 1, updatedAtIso: '2025-05-01T00:00:00Z'},
    {id: 'nodate', title: 'No Date Guide', viewsCount: 25, helpfulYes: 0, updatedAtIso: null},
  ];

  // With search query, best_match preserves server relevance order
  assert.deepEqual(
    sortKbArticles(input, 'best_match', true).map((a) => a.id),
    ['rel1', 'popular', 'fresh', 'old', 'nodate'],
  );
  // Without search query, best_match uses views/helpfulness order
  assert.deepEqual(
    sortKbArticles(input, 'best_match', false).map((a) => a.id),
    ['popular', 'old', 'fresh', 'nodate', 'rel1'],
  );
  assert.deepEqual(
    sortKbArticles(input, 'most_views', true).map((a) => a.id),
    ['popular', 'old', 'fresh', 'nodate', 'rel1'],
  );
  assert.deepEqual(
    sortKbArticles(input, 'newest', false).map((a) => a.id),
    ['fresh', 'rel1', 'popular', 'old', 'nodate'],
  );
  assert.deepEqual(
    sortKbArticles(input, 'oldest', false).map((a) => a.id),
    ['old', 'popular', 'rel1', 'fresh', 'nodate'],
  );
  // Original array unchanged
  assert.deepEqual(
    input.map((a) => a.id),
    ['rel1', 'popular', 'fresh', 'old', 'nodate'],
  );
});
