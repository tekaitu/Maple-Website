import {
  AlertCircle,
  ArrowRight,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {usePlatform} from '../../context/PlatformContext';
import {useStoreCart} from '../../context/StoreCartContext';
import {useStoreCurrency} from '../../context/StoreCurrencyContext';
import type {StoreCartItem} from '../../lib/storeCart';
import {getStoreAccountSignInUrl, isCurrentSurfaceStore} from '../../lib/surface';
import {MapleShardIcon} from '../MapleShardIcon';

export function StoreCartDrawer() {
  const {
    items,
    isOpen,
    mode,
    totalCount,
    totalUsdCents,
    totalShards,
    hasUsdItems,
    hasShardItems,
    closeCart,
    removeItem,
    setQuantity,
    clearCart,
  } = useStoreCart();
  const {formatUsdCents} = useStoreCurrency();
  const {account, isStoreSurface, navigate, navigateStore, startStoreCheckout} = usePlatform();

  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setError(null);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeCart();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, closeCart]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const onDedicatedDomain = isStoreSurface || isCurrentSurfaceStore();

  const redirectToSignIn = () => {
    const returnPath = window.location.pathname + window.location.search;
    if (onDedicatedDomain) {
      window.location.assign(getStoreAccountSignInUrl(returnPath));
      return;
    }
    closeCart();
    navigate('account', 'overview', '', `?returnTo=${encodeURIComponent(returnPath)}`);
  };

  const handleCheckoutItem = async (item: StoreCartItem) => {
    setError(null);
    if (!account) {
      redirectToSignIn();
      return;
    }
    if (!account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
      setError('Link your Minecraft account first to complete checkout.');
      return;
    }
    if (!item.tebexReady) {
      setError('Direct checkout is not currently available for this item.');
      return;
    }

    setBusyItemId(item.id);
    const res = await startStoreCheckout(item.id);
    setBusyItemId(null);

    if (!res.ok || !res.checkoutUrl) {
      setError(res.error ?? 'Unable to start checkout right now. Please try again.');
      return;
    }

    window.location.assign(res.checkoutUrl);
  };

  const tebexItems = items.filter((item) => item.tebexReady);
  const primaryCheckoutItem = tebexItems[0] ?? null;

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'checkout' ? 'Store checkout' : 'Shopping cart'}
    >
      <div
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity dark:bg-black/65"
        onClick={closeCart}
        aria-hidden="true"
      />

      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-900/[0.1] bg-[#FFF8F4] text-slate-900 shadow-2xl dark:border-white/[0.1] dark:bg-[#121216] dark:text-[#F5F3F1]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-900/[0.08] px-5 py-4 dark:border-white/[0.09]">
          <div className="flex items-center gap-2.5">
            {mode === 'checkout' ? (
              <CreditCard className="h-5 w-5 text-[#E25303]" aria-hidden="true" />
            ) : (
              <ShoppingCart className="h-5 w-5 text-[#E25303]" aria-hidden="true" />
            )}
            <h2 className="font-display text-base font-bold tracking-tight text-slate-950 dark:text-white">
              {mode === 'checkout' ? 'Checkout' : 'Cart'}
            </h2>
            {totalCount > 0 && (
              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-md bg-[#E25303]/15 px-1.5 font-mono text-[11px] font-bold tabular-nums text-[#E25303] dark:bg-[#E25303]/25 dark:text-[#F09A5A]">
                {totalCount}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={closeCart}
            aria-label="Close cart"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-900 dark:text-[#9A948E] dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {items.length === 0 ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-900/[0.08] bg-white text-slate-400 dark:border-white/[0.1] dark:bg-[#19191F] dark:text-[#7D7872]">
                <ShoppingCart className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
                Your cart is empty
              </p>
              <p className="mt-1 max-w-[260px] text-xs text-slate-500 dark:text-[#9A948E]">
                Add items from the store to review them here and proceed to checkout.
              </p>
              <button
                type="button"
                onClick={() => {
                  closeCart();
                  navigateStore('all');
                }}
                className="mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602]"
              >
                <span>Browse Store</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {items.length > 1 && tebexItems.length > 1 && (
                <p className="rounded-xl border border-slate-900/[0.08] bg-white/80 px-3 py-2 text-xs text-slate-600 dark:border-white/[0.08] dark:bg-[#18181D] dark:text-[#B5AEA7]">
                  Checkout opens one item at a time. Choose an item below or continue with the first ready item.
                </p>
              )}

              {items.map((item) => {
                const isBusy = busyItemId === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex gap-3 rounded-2xl border border-slate-900/[0.08] bg-white p-3 dark:border-white/[0.09] dark:bg-[#18181E]"
                  >
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-900/[0.06] bg-slate-100 dark:border-white/[0.06] dark:bg-[#111115]">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.name}
                          className="h-full w-full object-contain p-1"
                        />
                      ) : item.kind === 'shards_bundle' ? (
                        <MapleShardIcon className="h-7 w-7" />
                      ) : (
                        <ShoppingCart
                          className="h-5 w-5 text-slate-400 dark:text-[#6E6964]"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                            {item.name}
                          </p>
                          {item.categoryLabel && (
                            <p className="text-[11px] font-medium text-slate-500 dark:text-[#9A948E]">
                              {item.categoryLabel}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-600 dark:text-[#7E7973] dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          {item.priceUsdCents !== null && item.priceUsdCents > 0 && (
                            <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                              {formatUsdCents(item.priceUsdCents * item.quantity)}
                            </span>
                          )}
                          {item.priceShards > 0 && (
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                              <MapleShardIcon className="h-3.5 w-3.5" />
                              {(item.priceShards * item.quantity).toLocaleString()}
                            </span>
                          )}
                        </div>

                        {item.kind === 'shards_bundle' && (
                          <div className="inline-flex items-center rounded-lg border border-slate-900/[0.1] bg-slate-50 dark:border-white/[0.1] dark:bg-[#121216]">
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${item.name}`}
                              onClick={() => setQuantity(item.id, item.quantity - 1)}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center text-slate-600 hover:text-slate-950 dark:text-[#BEB7B0] dark:hover:text-white"
                            >
                              <Minus className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <span className="min-w-[20px] text-center font-mono text-[11px] font-bold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${item.name}`}
                              onClick={() => setQuantity(item.id, item.quantity + 1)}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center text-slate-600 hover:text-slate-950 dark:text-[#BEB7B0] dark:hover:text-white"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>

                      {tebexItems.length > 1 && item.tebexReady && (
                        <button
                          type="button"
                          disabled={busyItemId !== null}
                          onClick={() => void handleCheckoutItem(item)}
                          className="mt-2.5 inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-900/[0.12] bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-white/[0.12] dark:bg-[#222229] dark:text-white dark:hover:bg-[#2B2B33]"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <CreditCard className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{isBusy ? 'Opening…' : 'Checkout this item'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="border-t border-slate-900/[0.08] bg-white/80 px-5 py-4 backdrop-blur-md dark:border-white/[0.09] dark:bg-[#16161B]/90">
            <div className="space-y-1.5 text-sm">
              {hasUsdItems && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-[#9A948E]">Subtotal</span>
                  <span className="font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                    {formatUsdCents(totalUsdCents)}
                  </span>
                </div>
              )}
              {hasShardItems && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-[#9A948E]">Shards value</span>
                  <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                    <MapleShardIcon className="h-3.5 w-3.5" />
                    {totalShards.toLocaleString()}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={clearCart}
                disabled={busyItemId !== null}
                className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-slate-900/[0.12] px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-900/[0.05] disabled:opacity-60 dark:border-white/[0.12] dark:text-[#C4BDB6] dark:hover:bg-white/[0.06] dark:hover:text-white"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={busyItemId !== null || !primaryCheckoutItem}
                onClick={() => {
                  if (primaryCheckoutItem) void handleCheckoutItem(primaryCheckoutItem);
                }}
                className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 text-xs font-bold text-white shadow-[0_6px_18px_rgba(226,83,3,0.3)] transition-colors hover:bg-[#C74602] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {busyItemId !== null ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {!primaryCheckoutItem
                    ? 'Checkout unavailable'
                    : busyItemId !== null
                      ? 'Opening checkout…'
                      : tebexItems.length > 1
                        ? `Checkout ${primaryCheckoutItem.name}`
                        : 'Proceed to Checkout'}
                </span>
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}
