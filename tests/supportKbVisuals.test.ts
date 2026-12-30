import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeKbIconName,
  sanitizeKbImageUrl,
  sortKbArticlesByViews,
  SUPPORT_KB_ICON_OPTIONS,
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
