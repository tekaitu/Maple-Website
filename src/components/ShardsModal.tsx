import {
  Award,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Gift,
  HelpCircle,
  Loader2,
  ShoppingBag,
  Trophy,
  Wallet,
  X,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {usePlatform} from '../context/PlatformContext';
import {getStoreAbsoluteUrl, getSupportAbsoluteUrl} from '../lib/surface';
import {announceOverlayOpen} from '../lib/overlayCoordination';
import {
  calculateDiscountedUsd,
  formatUsdPrice,
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
  SHARDS_DISCOUNT_SCHEDULE,
} from '../data/platformCatalog';
import {MapleShardIcon} from './MapleShardIcon';
import {ShardsBundleArtwork} from './store/ShardsBundleArtwork';

const WAYS_TO_EARN = [
  {
    icon: Trophy,
    title: 'Events & Tournaments',
    body: 'Place in official Maple events and Discord contests.',
  },
  {
    icon: Gift,
    title: 'Gift Drops & Grants',
    body: 'Redeem creator drops and verified staff grants.',
  },
  {
    icon: Award,
    title: 'Beta Bug Bounties',
    body: 'Earn rewards for confirmed Beta issue reports.',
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
    announceOverlayOpen('modal');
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

    if (!account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
      setCheckoutError(
        'Connect your verified Minecraft: Java Edition account via Microsoft first so Shards credit directly to your Minecraft UUID.',
      );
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
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#111114]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shards-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeShardsModal();
        }
      }}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#F5DDD0] bg-[#FFF8F4] text-slate-900 shadow-2xl dark:border-[#4A1C08] dark:bg-[#202024] dark:text-white">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#F5DDD0] bg-gradient-to-r from-[#FFF0E5] via-[#FFF8F4] to-[#FEF3C7]/60 px-6 py-4 dark:border-[#4A1C08] dark:from-[#2C1005] dark:via-[#202024] dark:to-[#3A1905]">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#E25303]/25 bg-[#FFF3EC] shadow-xs dark:border-amber-400/30 dark:bg-amber-500/15">
              <MapleShardIcon className="h-8 w-8" />
            </div>
            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <h2
                  id="shards-modal-title"
                  className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white"
                >
                  Shards
                </h2>
                <span className="text-xs font-semibold text-[#E25303] dark:text-amber-300">
                  · {discountState.activePercent}% OFF Launch Rate
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#6B3E26] dark:text-[#D9B8A6]">
                Cosmetic store currency · Delivered automatically to your verified Minecraft UUID
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeShardsModal}
            aria-label="Close Shards window"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#EAD4C6] bg-white/80 text-[#6B3E26] transition-colors hover:bg-[#FFF0E5] dark:border-[#4A1C08] dark:bg-[#2C1005] dark:text-[#D9B8A6] dark:hover:bg-[#3B1708]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-6">
          {/* Wallet Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EAD4C6] bg-white/85 px-4 py-3 dark:border-[#4A1C08] dark:bg-[#260E04]/90">
            <div className="flex items-center gap-2.5">
              <Wallet
                className="h-4 w-4 shrink-0 text-[#E25303] dark:text-amber-300"
                aria-hidden="true"
              />
              {account ? (
                account.linkedMinecraft?.ownershipVerifiedViaMicrosoft ? (
                  <p className="text-xs text-[#6B3E26] dark:text-[#D9B8A6]">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {account.linkedMinecraft.currentUsername}
                    </span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono font-extrabold tabular-nums text-[#E25303] dark:text-amber-300">
                      {account.shardsBalance.toLocaleString()} Shards
                    </span>
                  </p>
                ) : (
                  <p className="text-xs text-[#6B3E26] dark:text-[#D9B8A6]">
                    Connect Minecraft via Microsoft before purchasing.
                  </p>
                )
              ) : (
                <p className="text-xs text-[#6B3E26] dark:text-[#D9B8A6]">
                  Sign in to your Maple Account before purchasing a bundle.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                closeShardsModal();
                navigate(
                  'account',
                  account
                    ? account.linkedMinecraft?.ownershipVerifiedViaMicrosoft
                      ? 'wallet'
                      : 'minecraft'
                    : 'overview',
                  '',
                  account ? '' : '?returnTo=/store',
                );
              }}
              className="inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap text-[#E25303] transition-colors hover:text-[#C74602] dark:text-amber-300 dark:hover:text-amber-200"
            >
              <span>
                {!account
                  ? 'Sign In'
                  : account.linkedMinecraft?.ownershipVerifiedViaMicrosoft
                    ? 'Open Wallet'
                    : 'Connect Minecraft'}
              </span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Feedback Banners */}
          {checkoutSuccess && (
            <div
              role="status"
              className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
            >
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Checkout ready for <strong>{checkoutSuccess.bundleName}</strong>. Redirecting to
                  Tebex…
                </span>
              </span>
              <a
                href={checkoutSuccess.checkoutUrl}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold underline whitespace-nowrap"
              >
                <span>Open Checkout</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          )}

          {checkoutError && (
            <div
              role="alert"
              className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-300"
            >
              <span>{checkoutError}</span>
              <button
                type="button"
                onClick={() => setCheckoutError(null)}
                className="rounded-md border border-current/25 px-2 py-0.5 text-[11px] font-semibold opacity-80 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Primary 2x2 Package Purchase Grid */}
          <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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
                  className={`group flex h-full flex-col justify-between rounded-xl border p-4 transition-all ${
                    bundle.isFeatured
                      ? 'border-amber-500/50 bg-gradient-to-br from-[#FFF4EB] via-[#FFF9F4] to-[#FEF3C7]/55 shadow-xs dark:border-amber-400/45 dark:from-[#361706] dark:via-[#260E04] dark:to-[#2D1505]'
                      : 'border-[#EAD4C6] bg-white/90 hover:border-[#D99B72] dark:border-[#4A1C08] dark:bg-[#260E04]/85 dark:hover:border-[#7B3516]'
                  }`}
                >
                  <div>
                    <ShardsBundleArtwork
                      bundleId={bundle.id}
                      bundleName={bundle.name}
                      aspectClassName="aspect-[16/10]"
                      className="mb-3"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {bundle.name}
                      </span>
                      <span className="font-mono text-[11px] font-bold tabular-nums text-[#E25303] dark:text-amber-300">
                        {bundle.isFeatured
                          ? `Popular · -${discountState.activePercent}%`
                          : `-${discountState.activePercent}%`}
                      </span>
                    </div>

                    <div className="mt-2 flex items-baseline gap-1.5">
                      <p className="font-mono text-2xl font-extrabold tracking-tight tabular-nums text-slate-950 dark:text-white">
                        {bundle.totalShards.toLocaleString()}
                      </p>
                      <span className="text-xs font-semibold text-[#6B3E26] dark:text-[#CFA38C]">
                        Shards
                      </span>
                    </div>

                    <p className="mt-1.5 text-xs leading-relaxed text-[#6B3E26] dark:text-[#CFA38C]">
                      {bundle.description}
                    </p>
                  </div>

                  <div className="mt-4 border-t border-[#EAD4C6]/70 pt-3.5 dark:border-white/[0.08]">
                    <div className="mb-3 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-extrabold text-[#E25303] dark:text-amber-300">
                          {formatUsdPrice(discountedUsd)}
                        </span>
                        <span className="text-xs text-[#8C5A3E] line-through opacity-75 dark:text-[#B9876E]">
                          {formatUsdPrice(bundle.basePriceUsd)}
                        </span>
                      </div>
                      <span className="font-sans text-[11px] text-[#8C5A3E] dark:text-[#B9876E]">
                        USD
                      </span>
                    </div>

                    <button
                      type="button"
                      aria-busy={isBusy}
                      disabled={isLoadingAuth || busyBundleId !== null}
                      onClick={() => void handleBundleCheckout(bundle.id)}
                      className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
                        bundle.isFeatured
                          ? 'bg-gradient-to-r from-[#E25303] to-amber-500 text-white shadow-sm shadow-[#E25303]/25 hover:brightness-110'
                          : 'bg-[#E25303] text-white hover:bg-[#C74602] dark:bg-amber-400 dark:text-[#202024] dark:hover:bg-amber-300'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{isBusy ? 'Opening Checkout…' : 'Buy Now'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Launch Discount Schedule (Hairline Strip) */}
          <div className="mt-5 border-t border-[#EAD4C6] pt-4 dark:border-[#4A1C08]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900 dark:text-white">
                Launch Discount Schedule
              </span>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#6B3E26] dark:text-[#CFA38C]">
                {SHARDS_DISCOUNT_SCHEDULE.map((phase, idx) => {
                  const isCurrent = phase.id === discountState.activePhase.id;
                  return (
                    <span key={phase.id} className="inline-flex items-center gap-2">
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span
                        className={
                          isCurrent
                            ? 'font-bold text-[#E25303] dark:text-amber-300'
                            : undefined
                        }
                      >
                        -{phase.percent}% ({phase.windowLabel})
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Also Earn In-Community */}
          <div className="mt-4 border-t border-[#EAD4C6] pt-4 dark:border-[#4A1C08]">
            <p className="text-[11px] font-bold tracking-wider text-[#8C5A3E] uppercase dark:text-[#B9876E]">
              Other Ways to Earn Shards
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {WAYS_TO_EARN.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex items-start gap-2.5">
                    <Icon
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-amber-300"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B3E26] dark:text-[#CFA38C]">
                        {item.body}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F5DDD0] bg-[#FFF3EC]/70 px-6 py-3.5 text-xs dark:border-[#4A1C08] dark:bg-[#180802]">
          <button
            type="button"
            onClick={() => {
              closeShardsModal();
              window.location.assign(getSupportAbsoluteUrl('/'));
            }}
            className="inline-flex items-center gap-1.5 font-semibold text-[#6B3E26] transition-colors hover:text-[#E25303] dark:text-[#D9B8A6] dark:hover:text-white"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Need help with a purchase? Contact Support</span>
          </button>

          <button
            type="button"
            onClick={() => {
              closeShardsModal();
              window.location.assign(getStoreAbsoluteUrl('/'));
            }}
            className="inline-flex items-center gap-1 font-bold whitespace-nowrap text-[#E25303] transition-colors hover:text-[#C74602] dark:text-amber-300 dark:hover:text-amber-200"
          >
            <span>View Full Store</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
