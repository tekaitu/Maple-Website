export type StoreCurrencyCode =
  | 'NOK'
  | 'NZD'
  | 'TRY'
  | 'AED'
  | 'AUD'
  | 'EUR'
  | 'GBP'
  | 'HKD'
  | 'USD'
  | 'BRL'
  | 'CAD'
  | 'CHF'
  | 'CNY'
  | 'DKK'
  | 'JPY'
  | 'PLN'
  | 'SEK';

export interface StoreCurrencyInfo {
  code: StoreCurrencyCode;
  flagCode: string;
  label: string;
  /** Approximate display conversion rate per 1 USD (checkout charges in store base currency). */
  ratePerUsd: number;
  decimals: 0 | 2;
}

export const STORE_CURRENCY_STORAGE_KEY = 'maple.store.currency';
export const DEFAULT_STORE_CURRENCY: StoreCurrencyCode = 'USD';

export const POPULAR_STORE_CURRENCY_CODES: readonly StoreCurrencyCode[] = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
];

/**
 * All supported store currencies sorted alphabetically by ISO code.
 */
export const ALL_STORE_CURRENCIES: readonly StoreCurrencyInfo[] = [
  {code: 'AED', flagCode: 'AE', label: 'UAE Dirham', ratePerUsd: 3.6725, decimals: 2},
  {code: 'AUD', flagCode: 'AU', label: 'Australian Dollar', ratePerUsd: 1.59, decimals: 2},
  {code: 'BRL', flagCode: 'BR', label: 'Brazilian Real', ratePerUsd: 6.08, decimals: 2},
  {code: 'CAD', flagCode: 'CA', label: 'Canadian Dollar', ratePerUsd: 1.43, decimals: 2},
  {code: 'CHF', flagCode: 'CH', label: 'Swiss Franc', ratePerUsd: 0.89, decimals: 2},
  {code: 'CNY', flagCode: 'CN', label: 'Chinese Yuan', ratePerUsd: 7.29, decimals: 2},
  {code: 'DKK', flagCode: 'DK', label: 'Danish Krone', ratePerUsd: 7.09, decimals: 2},
  {code: 'EUR', flagCode: 'EU', label: 'Euro', ratePerUsd: 0.95, decimals: 2},
  {code: 'GBP', flagCode: 'GB', label: 'British Pound', ratePerUsd: 0.79, decimals: 2},
  {code: 'HKD', flagCode: 'HK', label: 'Hong Kong Dollar', ratePerUsd: 7.78, decimals: 2},
  {code: 'JPY', flagCode: 'JP', label: 'Japanese Yen', ratePerUsd: 156.5, decimals: 0},
  {code: 'NOK', flagCode: 'NO', label: 'Norwegian Krone', ratePerUsd: 10.95, decimals: 2},
  {code: 'NZD', flagCode: 'NZ', label: 'New Zealand Dollar', ratePerUsd: 1.72, decimals: 2},
  {code: 'PLN', flagCode: 'PL', label: 'Polish Zloty', ratePerUsd: 4.08, decimals: 2},
  {code: 'SEK', flagCode: 'SE', label: 'Swedish Krona', ratePerUsd: 11.02, decimals: 2},
  {code: 'TRY', flagCode: 'TR', label: 'Turkish Lira', ratePerUsd: 35.15, decimals: 2},
  {code: 'USD', flagCode: 'US', label: 'US Dollar', ratePerUsd: 1, decimals: 2},
];

const CURRENCY_MAP = new Map<StoreCurrencyCode, StoreCurrencyInfo>(
  ALL_STORE_CURRENCIES.map((c) => [c.code, c]),
);

const POPULAR_CURRENCY_SET = new Set<StoreCurrencyCode>(POPULAR_STORE_CURRENCY_CODES);

export const POPULAR_STORE_CURRENCIES: readonly StoreCurrencyInfo[] =
  POPULAR_STORE_CURRENCY_CODES.map((code) => CURRENCY_MAP.get(code)!);

export const OTHER_STORE_CURRENCIES: readonly StoreCurrencyInfo[] = ALL_STORE_CURRENCIES.filter(
  (currency) => !POPULAR_CURRENCY_SET.has(currency.code),
);

export function isValidStoreCurrency(value: unknown): value is StoreCurrencyCode {
  return typeof value === 'string' && CURRENCY_MAP.has(value.toUpperCase() as StoreCurrencyCode);
}

export function normalizeStoreCurrency(value: unknown): StoreCurrencyCode {
  if (typeof value === 'string') {
    const upper = value.trim().toUpperCase() as StoreCurrencyCode;
    if (CURRENCY_MAP.has(upper)) return upper;
  }
  return DEFAULT_STORE_CURRENCY;
}

export function getStoreCurrencyInfo(code: StoreCurrencyCode): StoreCurrencyInfo {
  return CURRENCY_MAP.get(code) ?? CURRENCY_MAP.get('USD')!;
}

export function convertUsdCentsToCurrency(usdCents: number, code: StoreCurrencyCode): number {
  const safeCents = Number.isFinite(usdCents) ? Math.max(0, usdCents) : 0;
  const info = getStoreCurrencyInfo(code);
  const amount = (safeCents / 100) * info.ratePerUsd;
  if (info.decimals === 0) return Math.round(amount);
  return Math.round(amount * 100) / 100;
}

export function formatCurrencyFromUsdCents(
  usdCents: number,
  code: StoreCurrencyCode,
): string {
  const info = getStoreCurrencyInfo(code);
  const converted = convertUsdCentsToCurrency(usdCents, code);
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: info.code,
      currencyDisplay: info.code === 'USD' ? 'narrowSymbol' : 'code',
      minimumFractionDigits: info.decimals,
      maximumFractionDigits: info.decimals,
    }).format(converted);
  } catch {
    const formatted =
      info.decimals === 0 ? String(Math.round(converted)) : converted.toFixed(info.decimals);
    return info.code === 'USD' ? `$${formatted}` : `${info.code} ${formatted}`;
  }
}
