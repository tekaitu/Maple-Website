import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveFallbackMapleShortId,
  generateMapleShortId,
  isValidMapleShortId,
  MAPLE_SHORT_ID_LENGTH,
  MAPLE_SHORT_ID_PREFIX,
  normalizeMapleShortId,
} from './mapleShortId';

test('generateMapleShortId produces valid short M-XXXXXX IDs', () => {
  const id = generateMapleShortId();
  assert.equal(id.startsWith(MAPLE_SHORT_ID_PREFIX), true);
  assert.equal(id.length, MAPLE_SHORT_ID_PREFIX.length + MAPLE_SHORT_ID_LENGTH);
  assert.equal(isValidMapleShortId(id), true);
  assert.doesNotMatch(id.slice(MAPLE_SHORT_ID_PREFIX.length), /[01ILO]/);
});

test('generateMapleShortId supports deterministic byte source', () => {
  const id = generateMapleShortId(() => new Uint8Array([0, 1, 2, 3, 4, 5]));
  assert.equal(id, 'M-234567');
});

test('normalizeMapleShortId handles lowercase and missing hyphen', () => {
  assert.equal(normalizeMapleShortId('m-7k4p9x'), 'M-7K4P9X');
  assert.equal(normalizeMapleShortId('m7k4p9x'), 'M-7K4P9X');
  assert.equal(normalizeMapleShortId('  7k4p9x  '), 'M-7K4P9X');
  assert.equal(normalizeMapleShortId(''), '');
});

test('deriveFallbackMapleShortId is deterministic and varies with attempt', () => {
  const a1 = deriveFallbackMapleShortId('usr_legacy_123456', 0);
  const a2 = deriveFallbackMapleShortId('usr_legacy_123456', 0);
  const b1 = deriveFallbackMapleShortId('usr_legacy_123456', 1);
  assert.equal(a1, a2);
  assert.notEqual(a1, b1);
  assert.equal(isValidMapleShortId(a1), true);
  assert.equal(isValidMapleShortId(b1), true);
});
