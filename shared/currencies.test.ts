import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_STORE_CURRENCIES,
  OTHER_STORE_CURRENCIES,
  POPULAR_STORE_CURRENCIES,
  convertUsdCentsToCurrency,
  formatCurrencyFromUsdCents,
  normalizeStoreCurrency,
} from './currencies';

test('groups all 17 shop currencies into POPULAR and alphabetical ALL CURRENCIES', () => {
  assert.equal(ALL_STORE_CURRENCIES.length, 17);
  assert.deepEqual(
    POPULAR_STORE_CURRENCIES.map((c) => c.code),
    ['USD', 'EUR', 'GBP', 'JPY'],
  );
  assert.deepEqual(
    OTHER_STORE_CURRENCIES.map((c) => c.code),
    ['AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'DKK', 'HKD', 'NOK', 'NZD', 'PLN', 'SEK', 'TRY'],
  );
  const allSortedCodes = ALL_STORE_CURRENCIES.map((c) => c.code);
  assert.deepEqual(allSortedCodes, [...allSortedCodes].sort());
});

test('normalizeStoreCurrency handles casing, whitespace, and invalid values', () => {
  assert.equal(normalizeStoreCurrency(' aed '), 'AED');
  assert.equal(normalizeStoreCurrency('eur'), 'EUR');
  assert.equal(normalizeStoreCurrency('XYZ'), 'USD');
  assert.equal(normalizeStoreCurrency(null), 'USD');
});

test('convertUsdCentsToCurrency respects USD identity and zero-decimal JPY', () => {
  assert.equal(convertUsdCentsToCurrency(1000, 'USD'), 10);
  const jpy = convertUsdCentsToCurrency(1000, 'JPY');
  assert.equal(Number.isInteger(jpy), true);
  assert.ok(jpy > 1000);
  assert.equal(convertUsdCentsToCurrency(-500, 'EUR'), 0);
});

test('formatCurrencyFromUsdCents formats USD with dollar sign and other codes clearly', () => {
  assert.equal(formatCurrencyFromUsdCents(700, 'USD'), '$7.00');
  const aed = formatCurrencyFromUsdCents(1000, 'AED');
  assert.ok(aed.includes('AED'));
  const jpy = formatCurrencyFromUsdCents(1000, 'JPY');
  assert.ok(jpy.includes('JPY'));
  assert.equal(jpy.includes('.'), false);
});
