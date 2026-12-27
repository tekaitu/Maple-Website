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
import {fetchPublicStoreCatalog} from '../lib/publicStoreCatalog';
import type {ShardsBundle} from '../types/platform';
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
  const [liveBundles, setLiveBundles] = useState<(ShardsBundle & {imageUrl?: string | null})[]>(MAPLE_SHARDS_BUNDLES);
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
    let active = true;
    void fetchPublicStoreCatalog({forceRefresh: true}).then((data) => {
      if (!active || !data?.products) return;
      const shardsProducts = data.products
        .filter((p) => p.productType === 'shards_bundle' && p.shardsAmount > 0)
        .sort((a, b) => (a.sortOrder ?? 100) - (b.sortOrder ?? 100) || a.shardsAmount - b.shardsAmount);
      if (shardsProducts.length > 0) {
        setLiveBundles(
          shardsProducts.map((p) => ({
            id: p.id,
            name: p.name,
            baseShards: p.baseShardsAmount ?? p.shardsAmount,
            bonusShards: p.bonusShards ?? 0,
            totalShards: p.shardsAmount,
            basePriceUsd: p.priceCents / 100,
            description: p.description ?? '',
            imageUrl: p.imageUrl ?? null,
            pricingStatus: 'configurable_pending_provider' as const,
            isFeatured: Boolean(p.isFeatured),
          })),
        );
      }
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeShardsModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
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

    const bundle = liveBundles.find((b) => b.id === bundleId);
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
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs dark:bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shards-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeShardsModal();
        }
      }}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/75 bg-white/58 text-slate-900 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:text-[#F5F3F1] dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-900/[0.08] px-6 py-4 dark:border-white/[0.1]">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#E25303]/22 bg-[#FFF3EC] shadow-xs dark:border-[#C65A24]/35 dark:bg-[#E25303]/16">
              <MapleShardIcon className="h-8 w-8" />
            </div>
            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <h2
                  id="shards-modal-title"
                  className="font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-[#F5F3F1]"
                >
                  Shards
                </h2>
                <span className="text-xs font-semibold text-[#E25303] dark:text-[#F09A5A]">
                  · {discountState.activePercent}% OFF Launch Rate
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                Cosmetic store currency · Delivered automatically to your verified Minecraft UUID
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeShardsModal}
            aria-label="Close Shards window"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E25303]/16 bg-white/85 text-slate-600 transition-colors hover:bg-[#FFF3EC] hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-[#F5F3F1]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-6">
          {/* Wallet Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/[0.08] bg-white/45 px-4 py-3 dark:border-white/[0.1] dark:bg-white/[0.05]">
            <div className="flex items-center gap-2.5">
              <Wallet
                className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#F09A5A]"
                aria-hidden="true"
              />
              {account ? (
                account.linkedMinecraft?.ownershipVerifiedViaMicrosoft ? (
                  <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                    <span className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
                      {account.linkedMinecraft.currentUsername}
                    </span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono font-extrabold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                      {account.shardsBalance.toLocaleString()} Shards
                    </span>
                  </p>
                ) : (
                  <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                    Connect Minecraft via Microsoft before purchasing.
                  </p>
                )
              ) : (
                <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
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
              className="inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-white"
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
            {liveBundles.map((bundle) => {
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
                      ? 'border-[#E25303]/45 bg-[#E25303]/[0.1] shadow-xs dark:border-[#E47735]/50 dark:bg-[#E25303]/[0.14]'
                      : 'border-slate-900/[0.08] bg-white/45 hover:border-[#E25303]/40 dark:border-white/[0.1] dark:bg-white/[0.05] dark:hover:border-[#C65A24]/50'
                  }`}
                >
                  <div>
                    <ShardsBundleArtwork
                      bundleId={bundle.id}
                      bundleName={bundle.name}
                      imageUrl={bundle.imageUrl}
                      aspectClassName="aspect-[16/10]"
                      className="mb-3"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-[#F5F3F1]">
                        {bundle.name}
                      </span>
                      <span className="font-mono text-[11px] font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                        {bundle.isFeatured
                          ? `Popular · -${discountState.activePercent}%`
                          : `-${discountState.activePercent}%`}
                      </span>
                    </div>

                    <div className="mt-2 flex items-baseline gap-1.5">
                      <p className="font-mono text-2xl font-extrabold tracking-tight tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                        {bundle.totalShards.toLocaleString()}
                      </p>
                      <span className="text-xs font-semibold text-slate-500 dark:text-[#A5A09B]">
                        Shards
                      </span>
                    </div>

                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {bundle.description}
                    </p>
                  </div>

                  <div className="mt-4 border-t border-[#E25303]/12 pt-3.5 dark:border-[#302A27]">
                    <div className="mb-3 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-extrabold text-[#E25303] dark:text-[#F09A5A]">
                          {formatUsdPrice(discountedUsd)}
                        </span>
                        <span className="text-xs text-slate-400 line-through dark:text-[#8E8882]">
                          {formatUsdPrice(bundle.basePriceUsd)}
                        </span>
                      </div>
                      <span className="font-sans text-[11px] text-slate-500 dark:text-[#8E8882]">
                        USD
                      </span>
                    </div>

                    <button
                      type="button"
                      aria-busy={isBusy}
                      disabled={isLoadingAuth || busyBundleId !== null}
                      onClick={() => void handleBundleCheckout(bundle.id)}
                      className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                        bundle.isFeatured
                          ? 'bg-[#E25303] text-white shadow-xs hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]'
                          : 'bg-slate-900 text-white hover:bg-[#E25303] dark:bg-[#F5F3F1] dark:text-[#141416] dark:hover:bg-[#F09A5A]'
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
          <div className="mt-5 border-t border-[#E25303]/14 pt-4 dark:border-[#302A27]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900 dark:text-[#F5F3F1]">
                Launch Discount Schedule
              </span>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600 dark:text-[#A5A09B]">
                {SHARDS_DISCOUNT_SCHEDULE.map((phase, idx) => {
                  const isCurrent = phase.id === discountState.activePhase.id;
                  return (
                    <span key={phase.id} className="inline-flex items-center gap-2">
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span
                        className={
                          isCurrent
                            ? 'font-bold text-[#E25303] dark:text-[#F09A5A]'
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
          <div className="mt-4 border-t border-[#E25303]/14 pt-4 dark:border-[#302A27]">
            <p className="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
              Other Ways to Earn Shards
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {WAYS_TO_EARN.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex items-start gap-2.5">
                    <Icon
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-[#F5F3F1]">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-[#A5A09B]">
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/[0.08] bg-white/30 px-6 py-3.5 text-xs dark:border-white/[0.1] dark:bg-white/[0.03]">
          <button
            type="button"
            onClick={() => {
              closeShardsModal();
              window.location.assign(getSupportAbsoluteUrl('/'));
            }}
            className="inline-flex items-center gap-1.5 font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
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
            className="inline-flex items-center gap-1 font-bold whitespace-nowrap text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-white"
          >
            <span>View Full Store</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
