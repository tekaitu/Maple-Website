import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_STORE_CURRENCIES,
  STORE_CURRENCY_LEFT_COLUMN,
  STORE_CURRENCY_RIGHT_COLUMN,
  convertUsdCentsToCurrency,
  formatCurrencyFromUsdCents,
  normalizeStoreCurrency,
} from './currencies';

test('includes all 17 shop currencies in expected two-column order', () => {
  assert.equal(ALL_STORE_CURRENCIES.length, 17);
  assert.deepEqual(
    STORE_CURRENCY_LEFT_COLUMN.map((c) => c.code),
    ['NOK', 'NZD', 'TRY', 'AED', 'AUD', 'EUR', 'GBP', 'HKD', 'USD'],
  );
  assert.deepEqual(
    STORE_CURRENCY_RIGHT_COLUMN.map((c) => c.code),
    ['BRL', 'CAD', 'CHF', 'CNY', 'DKK', 'JPY', 'PLN', 'SEK'],
  );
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
