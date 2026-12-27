import {createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import {
  DEFAULT_STORE_CURRENCY,
  STORE_CURRENCY_STORAGE_KEY,
  formatCurrencyFromUsdCents,
  getStoreCurrencyInfo,
  normalizeStoreCurrency,
  type StoreCurrencyCode,
  type StoreCurrencyInfo,
} from '../../shared/currencies';

interface StoreCurrencyContextValue {
  currency: StoreCurrencyCode;
  currencyInfo: StoreCurrencyInfo;
  setCurrency: (next: StoreCurrencyCode) => void;
  formatUsdCents: (usdCents: number) => string;
}

const StoreCurrencyContext = createContext<StoreCurrencyContextValue | null>(null);

function readInitialCurrency(): StoreCurrencyCode {
  if (typeof window === 'undefined') return DEFAULT_STORE_CURRENCY;
  try {
    return normalizeStoreCurrency(window.localStorage.getItem(STORE_CURRENCY_STORAGE_KEY));
  } catch {
    return DEFAULT_STORE_CURRENCY;
  }
}

export function StoreCurrencyProvider({children}: {children: ReactNode}) {
  const [currency, setCurrencyState] = useState<StoreCurrencyCode>(readInitialCurrency);

  const setCurrency = useCallback((next: StoreCurrencyCode) => {
    const normalized = normalizeStoreCurrency(next);
    setCurrencyState(normalized);
    try {
      window.localStorage.setItem(STORE_CURRENCY_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota or private-mode restrictions.
    }
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORE_CURRENCY_STORAGE_KEY) return;
      setCurrencyState(normalizeStoreCurrency(event.newValue));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const value = useMemo<StoreCurrencyContextValue>(() => {
    const currencyInfo = getStoreCurrencyInfo(currency);
    return {
      currency,
      currencyInfo,
      setCurrency,
      formatUsdCents: (usdCents: number) => formatCurrencyFromUsdCents(usdCents, currency),
    };
  }, [currency, setCurrency]);

  return (
    <StoreCurrencyContext.Provider value={value}>
      {children}
    </StoreCurrencyContext.Provider>
  );
}

export function useStoreCurrency(): StoreCurrencyContextValue {
  const ctx = useContext(StoreCurrencyContext);
  if (ctx) return ctx;
  return {
    currency: DEFAULT_STORE_CURRENCY,
    currencyInfo: getStoreCurrencyInfo(DEFAULT_STORE_CURRENCY),
    setCurrency: () => {},
    formatUsdCents: (usdCents: number) =>
      formatCurrencyFromUsdCents(usdCents, DEFAULT_STORE_CURRENCY),
  };
}
