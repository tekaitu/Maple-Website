import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  addCartItem,
  type AddStoreCartItemInput,
  computeCartTotals,
  normalizeStoredCart,
  removeCartItem,
  STORE_CART_STORAGE_KEY,
  type StoreCartItem,
  updateCartItemQuantity,
} from '../lib/storeCart';

export type StoreCartDrawerMode = 'cart' | 'checkout';

interface StoreCartContextValue {
  items: StoreCartItem[];
  isOpen: boolean;
  mode: StoreCartDrawerMode;
  totalCount: number;
  totalUsdCents: number;
  totalShards: number;
  hasUsdItems: boolean;
  hasShardItems: boolean;
  openCart: (mode?: StoreCartDrawerMode) => void;
  closeCart: () => void;
  addItem: (item: AddStoreCartItemInput, openAfter?: boolean) => void;
  removeItem: (id: string) => void;
  setQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
  isInCart: (id: string) => boolean;
}

const StoreCartContext = createContext<StoreCartContextValue | null>(null);

function loadInitialCart(): StoreCartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORE_CART_STORAGE_KEY);
    if (!raw) return [];
    return normalizeStoredCart(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function StoreCartProvider({children}: {children: ReactNode}) {
  const [items, setItems] = useState<StoreCartItem[]>(loadInitialCart);
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<StoreCartDrawerMode>('cart');

  useEffect(() => {
    try {
      window.localStorage.setItem(STORE_CART_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota or restricted mode errors.
    }
  }, [items]);

  const openCart = useCallback((nextMode: StoreCartDrawerMode = 'cart') => {
    setMode(nextMode);
    setIsOpen(true);
  }, []);

  const closeCart = useCallback(() => {
    setIsOpen(false);
  }, []);

  const addItem = useCallback((item: AddStoreCartItemInput, openAfter = false) => {
    setItems((prev) => addCartItem(prev, item));
    if (openAfter) {
      setMode('cart');
      setIsOpen(true);
    }
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems((prev) => removeCartItem(prev, id));
  }, []);

  const setQuantity = useCallback((id: string, quantity: number) => {
    setItems((prev) => updateCartItemQuantity(prev, id, quantity));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const isInCart = useCallback(
    (id: string) => items.some((item) => item.id === id),
    [items],
  );

  const totals = useMemo(() => computeCartTotals(items), [items]);

  const value = useMemo<StoreCartContextValue>(
    () => ({
      items,
      isOpen,
      mode,
      totalCount: totals.totalCount,
      totalUsdCents: totals.totalUsdCents,
      totalShards: totals.totalShards,
      hasUsdItems: totals.hasUsdItems,
      hasShardItems: totals.hasShardItems,
      openCart,
      closeCart,
      addItem,
      removeItem,
      setQuantity,
      clearCart,
      isInCart,
    }),
    [
      items,
      isOpen,
      mode,
      totals,
      openCart,
      closeCart,
      addItem,
      removeItem,
      setQuantity,
      clearCart,
      isInCart,
    ],
  );

  return <StoreCartContext.Provider value={value}>{children}</StoreCartContext.Provider>;
}

export function useStoreCart(): StoreCartContextValue {
  const ctx = useContext(StoreCartContext);
  if (!ctx) {
    throw new Error('useStoreCart must be used within a StoreCartProvider');
  }
  return ctx;
}
