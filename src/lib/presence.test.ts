import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizePresencePreference,
  resolveEffectivePresence,
} from './presence.ts';

test('normalizePresencePreference accepts known values and falls back to auto', () => {
  assert.equal(normalizePresencePreference('online'), 'online');
  assert.equal(normalizePresencePreference('AWAY'), 'away');
  assert.equal(normalizePresencePreference('offline'), 'offline');
  assert.equal(normalizePresencePreference('auto'), 'auto');
  assert.equal(normalizePresencePreference('invisible'), 'auto');
  assert.equal(normalizePresencePreference(null), 'auto');
});

test('resolveEffectivePresence respects signed-out state, explicit override, and auto idle/visibility', () => {
  assert.equal(
    resolveEffectivePresence('online', {isSignedIn: false, isPageVisible: true, isIdle: false}),
    'offline',
  );
  assert.equal(
    resolveEffectivePresence('away', {isSignedIn: true, isPageVisible: true, isIdle: false}),
    'away',
  );
  assert.equal(
    resolveEffectivePresence('offline', {isSignedIn: true, isPageVisible: true, isIdle: false}),
    'offline',
  );
  assert.equal(
    resolveEffectivePresence('auto', {isSignedIn: true, isPageVisible: true, isIdle: false}),
    'online',
  );
  assert.equal(
    resolveEffectivePresence('auto', {isSignedIn: true, isPageVisible: false, isIdle: false}),
    'away',
  );
  assert.equal(
    resolveEffectivePresence('auto', {isSignedIn: true, isPageVisible: true, isIdle: true}),
    'away',
  );
});
