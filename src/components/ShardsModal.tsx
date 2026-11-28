import {
  Award,
  CheckCircle2,
  ExternalLink,
  Gift,
  HelpCircle,
  Loader2,
  ShoppingBag,
  Sparkles,
  Tag,
  Trophy,
  Wallet,
  X,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {MapleShardIcon} from './MapleShardIcon';
import {usePlatform} from '../context/PlatformContext';
import {
  calculateDiscountedUsd,
  formatUsdPrice,
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
  SHARDS_DISCOUNT_SCHEDULE,
} from '../data/platformCatalog';

const HOW_TO_GET_SHARDS = [
  {
    icon: Trophy,
    title: 'Community Events & Tournaments',
    body: 'Win official Maple Client tournaments, seasonal events, and Discord community contests.',
  },
  {
    icon: Gift,
    title: 'Official Bundles & Gift Codes',
    body: "Receive Maple Leaf's via verified staff-issued grants, supporter bundles, or creator gift drops.",
  },
  {
    icon: Award,
    title: 'Beta Testing & Bug Bounties',
    body: "Approved Beta Testers who submit verified bug reports earn bonus Maple Leaf's rewards.",
  },
];

export function ShardsModal() {
  const {
    shardsModalOpen,
    closeShardsModal,
    account,
    isLoadingAuth,
    navigate,
    startStoreCheckout,
  } = usePlatform();
  const discountState = getActiveShardsDiscount();
  const [busyBundleId, setBusyBundleId] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState<{
    bundleName: string;
    checkoutUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!shardsModalOpen) return;
    setBusyBundleId(null);
    setCheckoutError(null);
    setCheckoutSuccess(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeShardsModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shardsModalOpen, closeShardsModal]);

  if (!shardsModalOpen) return null;

  const handleBundleCheckout = async (bundleId: string) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);
    if (!account) {
      closeShardsModal();
      navigate('account', 'overview', '', '?returnTo=/store');
      return;
    }

    const bundle = MAPLE_SHARDS_BUNDLES.find((b) => b.id === bundleId);
    setBusyBundleId(bundleId);
    const res = await startStoreCheckout(bundleId);
    setBusyBundleId(null);

    if (!res.ok || !res.checkoutUrl) {
      setCheckoutError(res.error ?? 'Unable to create Tebex checkout basket.');
      return;
    }

    setCheckoutSuccess({
      bundleName: bundle?.name ?? bundleId,
      checkoutUrl: res.checkoutUrl,
    });
    window.location.assign(res.checkoutUrl);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shards-modal-title"
      onClick={closeShardsModal}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#E25303]/25 bg-white p-6 text-slate-900 shadow-2xl dark:border-amber-400/20 dark:bg-gradient-to-br dark:from-[#261004] dark:to-[#180A03] dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-900/10 pb-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <MapleShardIcon className="h-9 w-9 shrink-0" />
            <div>
              <h2
                id="shards-modal-title"
                className="font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-white"
              >
                Maple Leaf&apos;s
              </h2>
              <p className="text-xs text-slate-600 dark:text-[#E8C5B3]">
                Internal platform virtual currency · Not a cryptocurrency
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeShardsModal}
            aria-label="Close Maple Leaf's window"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/10 hover:text-slate-900 dark:text-[#C99B83] dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Account Balance Card */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E25303]/25 bg-[#FFF3EC] p-4 dark:border-amber-400/25 dark:bg-gradient-to-r dark:from-[#3B1704] dark:to-[#291103]">
          <div>
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#E25303] dark:text-amber-300">
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {account
                  ? `${account.linkedMinecraft?.currentUsername ?? `@${account.handle}`} Balance`
                  : "Maple Leaf's Wallet"}
              </span>
            </span>
            {account ? (
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {account.shardsBalance.toLocaleString()} Maple Leaf&apos;s
              </p>
            ) : (
              <p className="mt-1 text-xs font-medium text-slate-700 dark:text-[#F4D9CA]">
                Sign in with Email or Microsoft to track your live Maple Leaf&apos;s balance.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              closeShardsModal();
              navigate('account', account ? 'wallet' : 'overview');
            }}
            className="rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-amber-300 dark:text-[#1D0902] dark:hover:bg-amber-200"
          >
            {account ? 'Open Wallet' : 'Sign In'}
          </button>
        </div>

        {/* How to Get Maple Leaf's */}
        <div className="mt-5">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#C99B83]">
            <Sparkles className="h-3.5 w-3.5 text-[#E25303] dark:text-amber-300" aria-hidden="true" />
            <span>How to Get Maple Leaf&apos;s</span>
          </h3>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5">
            {HOW_TO_GET_SHARDS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3 rounded-xl border border-slate-900/10 bg-slate-50/80 p-3 dark:border-orange-300/15 dark:bg-[#190801]/80"
                >
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E25303]/12 text-[#E25303] dark:bg-amber-500/15 dark:text-amber-300">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-950 dark:text-white">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                      {item.body}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Staged Launch Discount Schedule + Bundle Prices */}
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#C99B83]">
              <Tag className="h-3.5 w-3.5 text-[#E25303] dark:text-amber-300" aria-hidden="true" />
              <span>Bundle Pricing · Launch Discount</span>
            </h3>
            <span className="rounded-md bg-[#E25303]/12 px-2 py-0.5 text-[11px] font-bold text-[#E25303] dark:bg-amber-400/20 dark:text-amber-200">
              {discountState.activePercent}% OFF Active Now
            </span>
          </div>

          <div className="mt-2 grid grid-cols-3 gap-2">
            {SHARDS_DISCOUNT_SCHEDULE.map((phase) => {
              const isCurrent = phase.id === discountState.activePhase.id;
              return (
                <div
                  key={phase.id}
                  className={`rounded-xl border px-2.5 py-2 text-center text-[11px] ${
                    isCurrent
                      ? 'border-[#E25303]/45 bg-[#FFF3EC] text-slate-950 dark:border-amber-400/45 dark:bg-amber-500/15 dark:text-white'
                      : 'border-slate-900/10 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-[#190801]/70 dark:text-[#C99B83]'
                  }`}
                >
                  <p className="font-bold text-[#E25303] dark:text-amber-300">
                    {phase.percent}% OFF
                  </p>
                  <p className="mt-0.5 font-medium">{phase.windowLabel}</p>
                </div>
              );
            })}
          </div>

          {checkoutSuccess && (
            <div
              role="status"
              className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-950/45 dark:text-emerald-200"
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>Redirecting to Tebex for {checkoutSuccess.bundleName}…</span>
              </span>
              <a
                href={checkoutSuccess.checkoutUrl}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold underline"
              >
                <span>Open Checkout</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          {checkoutError && (
            <div
              role="alert"
              className="mt-2.5 rounded-xl border border-red-500/30 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300"
            >
              {checkoutError}
            </div>
          )}

          <div className="mt-2.5 divide-y divide-slate-900/10 rounded-xl border border-slate-900/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#190801]">
            {MAPLE_SHARDS_BUNDLES.map((bundle) => {
              const discountedUsd = calculateDiscountedUsd(
                bundle.basePriceUsd,
                discountState.activePercent,
              );
              const isBusy = busyBundleId === bundle.id;
              return (
                <div
                  key={bundle.id}
                  data-product-id={bundle.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-950 dark:text-white">
                      {bundle.totalShards.toLocaleString()} Maple Leaf&apos;s
                    </span>
                    {bundle.isFeatured && (
                      <span className="ml-2 text-[11px] font-semibold text-[#E25303] dark:text-amber-300">
                        · Popular
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span className="text-[11px] text-slate-400 line-through dark:text-[#C99B83]/70">
                        {formatUsdPrice(bundle.basePriceUsd)}
                      </span>
                      <span className="font-extrabold text-[#E25303] dark:text-amber-300">
                        {formatUsdPrice(discountedUsd)}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-busy={isBusy}
                      disabled={isLoadingAuth || busyBundleId !== null}
                      onClick={() => void handleBundleCheckout(bundle.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-2.5 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#C74602] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-amber-400 dark:text-[#1D0902] dark:hover:bg-amber-300"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <ShoppingBag className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{isBusy ? 'Opening…' : 'Buy Now'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/10 pt-4 text-xs dark:border-white/10">
          <button
            type="button"
            onClick={() => {
              closeShardsModal();
              if (!account) {
                navigate('account', 'overview', '', '?returnTo=/support');
              } else {
                navigate('support');
              }
            }}
            className="inline-flex items-center gap-1.5 font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#E8C5B3] dark:hover:text-white"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Need help with a Maple Leaf&apos;s bundle? Contact Support</span>
          </button>

          <button
            type="button"
            onClick={closeShardsModal}
            className="rounded-lg border border-slate-900/12 bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA] dark:hover:bg-[#491B03]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
