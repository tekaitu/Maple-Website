import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatAnnouncementExpiry,
  getUnreadAnnouncementIds,
  isAnnouncementActiveAt,
  isExternalAnnouncementUrl,
  isSafeAnnouncementUrl,
  validateAnnouncementInput,
} from './announcements.ts';

test('validateAnnouncementInput accepts valid payload with https CTA', () => {
  const result = validateAnnouncementInput({
    title: 'Summer Drop is Live',
    body: 'Check out the new capes and wings in the Maple Store.',
    severity: 'event',
    linkLabel: 'Open Store',
    linkUrl: 'https://store.mapleclient.net/',
    isActive: true,
    expiresAt: '2030-01-15T12:00:00.000Z',
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, {
    title: 'Summer Drop is Live',
    body: 'Check out the new capes and wings in the Maple Store.',
    severity: 'event',
    linkLabel: 'Open Store',
    linkUrl: 'https://store.mapleclient.net/',
    isActive: true,
    expiresAt: '2030-01-15T12:00:00.000Z',
  });
});

test('validateAnnouncementInput defaults CTA label and allows relative paths', () => {
  const result = validateAnnouncementInput({
    title: 'New Patch',
    body: 'FPS boost shipped.',
    severity: 'update',
    linkUrl: '/changelog',
  });
  assert.equal(result.ok, true);
  assert.equal(result.data?.linkLabel, 'Learn more');
  assert.equal(result.data?.linkUrl, '/changelog');
  assert.equal(result.data?.isActive, true);
  assert.equal(result.data?.expiresAt, null);
});

test('validateAnnouncementInput rejects unsafe URLs and label without URL', () => {
  assert.equal(isSafeAnnouncementUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAnnouncementUrl('data:text/html,hi'), false);
  assert.equal(isSafeAnnouncementUrl('//evil.example/path'), false);
  assert.equal(isSafeAnnouncementUrl('https://mapleclient.net/news'), true);
  assert.equal(isSafeAnnouncementUrl('/dashboard/friends'), true);

  assert.equal(isExternalAnnouncementUrl('https://mapleclient.net'), true);
  assert.equal(isExternalAnnouncementUrl('/dashboard/friends'), false);

  const badUrl = validateAnnouncementInput({
    title: 'Click',
    body: 'Test',
    severity: 'info',
    linkUrl: 'javascript:alert(1)',
  });
  assert.equal(badUrl.ok, false);

  const labelNoUrl = validateAnnouncementInput({
    title: 'Missing url',
    body: 'Test',
    severity: 'info',
    linkLabel: 'Open',
  });
  assert.equal(labelNoUrl.ok, false);
});

test('validateAnnouncementInput enforces required fields and severity', () => {
  assert.equal(validateAnnouncementInput({title: '', body: 'hi'}).ok, false);
  assert.equal(validateAnnouncementInput({title: 'hi', body: '   '}).ok, false);
  assert.equal(
    validateAnnouncementInput({title: 'hi', body: 'ok', severity: 'urgent'}).ok,
    false,
  );
  assert.equal(
    validateAnnouncementInput({title: 'a'.repeat(101), body: 'ok', severity: 'info'}).ok,
    false,
  );
});

test('isAnnouncementActiveAt and unread calculation work cleanly', () => {
  const now = Date.parse('2026-12-26T12:00:00.000Z');
  assert.equal(isAnnouncementActiveAt({isActive: false, expiresAt: null}, now), false);
  assert.equal(isAnnouncementActiveAt({isActive: true, expiresAt: null}, now), true);
  assert.equal(
    isAnnouncementActiveAt({isActive: true, expiresAt: '2026-12-26T11:59:59.000Z'}, now),
    false,
  );
  assert.equal(
    isAnnouncementActiveAt({isActive: true, expiresAt: '2026-12-27T12:00:00.000Z'}, now),
    true,
  );

  assert.equal(formatAnnouncementExpiry('2026-12-26T15:00:00.000Z', now), 'Ends in 3h');
  assert.equal(formatAnnouncementExpiry('2026-12-29T12:00:00.000Z', now), 'Ends in 3 days');
  assert.equal(formatAnnouncementExpiry('2026-12-25T12:00:00.000Z', now), 'Expired');

  const unread = getUnreadAnnouncementIds(
    [{id: 'a1'}, {id: 'a2'}, {id: 'a3'}],
    new Set(['a2']),
  );
  assert.deepEqual(unread, ['a1', 'a3']);
});
