import {
  ArrowLeft,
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
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {usePlatform} from '../context/PlatformContext';
import {
  calculateDiscountedUsd,
  formatUsdPrice,
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
  SHARDS_DISCOUNT_SCHEDULE,
} from '../data/platformCatalog';
import {TebexCheckoutSessionStatus} from '../types/platform';

const WAYS_TO_EARN = [
  {
    icon: Trophy,
    title: 'Events & Tournaments',
    body: 'Place in official Maple events and community contests.',
  },
  {
    icon: Gift,
    title: 'Gift Drops & Grants',
    body: 'Redeem creator drops and verified staff grants.',
  },
  {
    icon: Award,
    title: 'Beta Bug Bounties',
    body: 'Earn rewards for confirmed issue reports.',
  },
];

export function ShardsPage() {
  const {
    account,
    isLoadingAuth,
    navigate,
    refreshSession,
    startStoreCheckout,
    getCheckoutSessionStatus,
  } = usePlatform();

  const discountState = getActiveShardsDiscount();
  const [busyBundleId, setBusyBundleId] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState<{
    bundleName: string;
    checkoutUrl: string;
  } | null>(null);
  const [returnBanner, setReturnBanner] = useState<{
    status: 'checking' | 'cancelled' | 'fulfilled' | 'pending' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkoutParam = params.get('checkout');
    const sessionId = params.get('session') ?? params.get('sessionId');
    if (!checkoutParam && !sessionId) return;

    params.delete('checkout');
    params.delete('session');
    params.delete('sessionId');
    const nextUrl =
      window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
    window.history.replaceState(null, '', nextUrl);

    if (checkoutParam === 'cancelled') {
      setReturnBanner({
        status: 'cancelled',
        message: 'Checkout was cancelled. No payment was processed.',
      });
      return;
    }

    if (!sessionId) {
      setReturnBanner({
        status: 'pending',
        message: 'Returning from Tebex. Your balance updates once payment confirms.',
      });
      return;
    }

    let cancelled = false;
    setReturnBanner({
      status: 'checking',
      message: 'Verifying your Shards checkout with Tebex…',
    });

    const poll = async (attemptsLeft: number) => {
      const res = await getCheckoutSessionStatus(sessionId);
      if (cancelled) return;
      if (!res.ok || !res.session) {
        setReturnBanner({
          status: 'error',
          message: res.error ?? 'Could not verify checkout session status.',
        });
        return;
      }

      const session: TebexCheckoutSessionStatus = res.session;
      const productLabel =
        MAPLE_SHARDS_BUNDLES.find((b) => b.id === session.productId)?.name ?? session.productId;
      if (session.status === 'completed' || session.status === 'fulfilled') {
        await refreshSession();
        if (cancelled) return;
        setReturnBanner({
          status: 'fulfilled',
          message: `Payment confirmed. ${productLabel} has been credited to your account.`,
        });
        return;
      }

      if (session.status === 'cancelled' || session.status === 'failed') {
        setReturnBanner({
          status: 'cancelled',
          message: 'Checkout did not complete. No charge was finalized.',
        });
        return;
      }

      if (attemptsLeft > 0) {
        window.setTimeout(() => void poll(attemptsLeft - 1), 2000);
        return;
      }

      setReturnBanner({
        status: 'pending',
        message: `Payment for ${productLabel} is awaiting webhook confirmation. Refresh shortly to see your updated balance.`,
      });
    };

    void poll(4);
    return () => {
      cancelled = true;
    };
  }, [getCheckoutSessionStatus, refreshSession]);

  const handleBundleCheckout = async (bundleId: string) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);

    if (!account) {
      navigate('account', 'overview', '', '?returnTo=/shards');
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

  const hasVerifiedMinecraft = Boolean(
    account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft,
  );

  return (
    <div className="min-h-screen px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        {/* Top Navigation Row */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('store')}
            className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-amber-200"
          >
            <span>Browse Cosmetics Store</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Branded Header */}
        <div className="flex flex-col gap-5 border-b border-slate-900/10 pb-8 md:flex-row md:items-end md:justify-between dark:border-white/10">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#E25303]/25 bg-[#FFF3EC] shadow-xs dark:border-amber-400/30 dark:bg-amber-500/10">
              <MapleShardIcon className="h-9 w-9" />
            </div>
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
                Maple Leaf&apos;s
              </h1>
              <p className="mt-1.5 max-w-xl text-sm text-slate-600 dark:text-[#B8B2AC]">
                Virtual currency for unlocking Maple cosmetics. Delivered directly to your verified
                Minecraft UUID via Tebex.
              </p>
              <p className="mt-2 text-xs font-medium text-[#E25303] dark:text-amber-300">
                Launch Rate: -{discountState.activePercent}% off
                <span className="mx-2 text-slate-400 dark:text-white/25">·</span>
                <span className="text-slate-600 dark:text-[#A5A09B]">
                  {discountState.activePhase.windowLabel}
                </span>
              </p>
            </div>
          </div>

          {/* Dedicated Wallet Card (lives strictly on /shards, never in /store) */}
          <div className="flex shrink-0 flex-wrap items-center gap-4 rounded-xl border border-[#EAD4C6] bg-white/90 px-4 py-3 dark:border-white/10 dark:bg-[#19191D]">
            <div className="flex items-center gap-2.5">
              <Wallet
                className="h-4 w-4 shrink-0 text-[#E25303] dark:text-amber-300"
                aria-hidden="true"
              />
              {account ? (
                hasVerifiedMinecraft ? (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      {account.linkedMinecraft?.currentUsername}
                    </p>
                    <p className="font-mono text-sm font-extrabold tabular-nums text-slate-950 dark:text-white">
                      {account.shardsBalance.toLocaleString()}{' '}
                      <span className="font-sans text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                        Maple Leaf&apos;s
                      </span>
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-700 dark:text-[#D2CCC6]">
                    Link Minecraft to purchase
                  </p>
                )
              ) : (
                <p className="text-xs text-slate-700 dark:text-[#D2CCC6]">
                  Sign in to view balance
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                navigate(
                  'account',
                  account ? (hasVerifiedMinecraft ? 'wallet' : 'minecraft') : 'overview',
                  '',
                  account ? '' : '?returnTo=/shards',
                )
              }
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-bold text-[#E25303] transition-colors hover:text-[#C74602] dark:text-amber-300 dark:hover:text-amber-200"
            >
              <span>
                {!account
                  ? 'Sign In'
                  : hasVerifiedMinecraft
                    ? 'Open Wallet'
                    : 'Connect Minecraft'}
              </span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Status / Verification Banners */}
        {returnBanner && (
          <div
            role="status"
            className={`mt-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
              returnBanner.status === 'fulfilled'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : returnBanner.status === 'cancelled' || returnBanner.status === 'error'
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
            }`}
          >
            <span>{returnBanner.message}</span>
            <button
              type="button"
              onClick={() => setReturnBanner(null)}
              className="rounded-md border border-current/25 px-2 py-0.5 text-[11px] font-semibold opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {checkoutSuccess && (
          <div
            role="status"
            className="mt-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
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
              className="inline-flex items-center gap-1 whitespace-nowrap font-bold underline"
            >
              <span>Open Checkout</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        )}

        {checkoutError && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-300"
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

        {/* Bundles Grid */}
        <section className="mt-8" aria-label="Maple Leaf's packages">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MAPLE_SHARDS_BUNDLES.map((bundle) => {
              const discountedUsd = calculateDiscountedUsd(
                bundle.basePriceUsd,
                discountState.activePercent,
              );
              const isBusy = busyBundleId === bundle.id;

              return (
                <article
                  key={bundle.id}
                  data-product-id={bundle.id}
                  className={`flex h-full flex-col justify-between rounded-2xl border p-5 transition-colors ${
                    bundle.isFeatured
                      ? 'border-[#E25303]/45 bg-[#FFF6F0] dark:border-amber-400/45 dark:bg-[#23160F]'
                      : 'border-slate-900/10 bg-white/90 hover:border-[#E25303]/30 dark:border-white/10 dark:bg-[#19191D] dark:hover:border-white/20'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                        {bundle.name}
                      </h2>
                      <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-bold tabular-nums text-[#E25303] dark:text-amber-300">
                        {bundle.isFeatured
                          ? `Popular · -${discountState.activePercent}%`
                          : `-${discountState.activePercent}%`}
                      </span>
                    </div>

                    <div className="mt-5 flex items-center gap-2.5">
                      <MapleShardIcon className="h-7 w-7 shrink-0" />
                      <p className="font-mono text-3xl font-extrabold tracking-tight tabular-nums text-slate-950 dark:text-white">
                        {bundle.totalShards.toLocaleString()}
                      </p>
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-[#B8B2AC]">
                      {bundle.description}
                    </p>
                  </div>

                  <div className="mt-6 border-t border-slate-900/10 pt-4 dark:border-white/10">
                    <div className="mb-3.5 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                      <div className="flex items-baseline gap-2">
                        <span className="text-xl font-extrabold text-[#E25303] dark:text-amber-300">
                          {formatUsdPrice(discountedUsd)}
                        </span>
                        <span className="text-xs text-slate-400 line-through dark:text-[#8C8680]">
                          {formatUsdPrice(bundle.basePriceUsd)}
                        </span>
                      </div>
                      <span className="font-sans text-[11px] text-slate-500 dark:text-[#8C8680]">
                        USD
                      </span>
                    </div>

                    <button
                      type="button"
                      aria-busy={isBusy}
                      disabled={isLoadingAuth || busyBundleId !== null}
                      onClick={() => void handleBundleCheckout(bundle.id)}
                      className={`inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                        bundle.isFeatured
                          ? 'bg-[#E25303] text-white hover:bg-[#C74602]'
                          : 'bg-slate-900 text-white hover:bg-[#E25303] dark:bg-white dark:text-slate-950 dark:hover:bg-amber-300'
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
                </article>
              );
            })}
          </div>
        </section>

        {/* Launch Discount Timeline */}
        <section className="mt-10 border-t border-slate-900/10 pt-6 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xs font-bold tracking-wide text-slate-900 uppercase dark:text-white">
              Discount Schedule
            </h2>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-[#B8B2AC]">
              {SHARDS_DISCOUNT_SCHEDULE.map((phase, idx) => {
                const isCurrent = phase.id === discountState.activePhase.id;
                return (
                  <span key={phase.id} className="inline-flex items-center gap-2.5">
                    {idx > 0 && (
                      <span className="text-slate-300 dark:text-white/20" aria-hidden="true">
                        ·
                      </span>
                    )}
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
        </section>

        {/* Other Ways to Earn */}
        <section className="mt-8 border-t border-slate-900/10 pt-6 dark:border-white/10">
          <h2 className="text-xs font-bold tracking-wide text-slate-900 uppercase dark:text-white">
            Other Ways to Earn
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-3">
            {WAYS_TO_EARN.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3">
                  <Icon
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#E25303] dark:text-amber-300"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {item.title}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {item.body}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Quiet Footer Help Link */}
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-slate-900/10 pt-6 text-xs text-slate-600 dark:border-white/10 dark:text-[#A5A09B]">
          <button
            type="button"
            onClick={() =>
              !account
                ? navigate('account', 'overview', '', '?returnTo=/support')
                : navigate('support')
            }
            className="inline-flex items-center gap-1.5 font-semibold transition-colors hover:text-[#E25303] dark:hover:text-white"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Need help with a purchase? Contact Support</span>
          </button>
          <span className="text-[11px] text-slate-500 dark:text-[#8C8680]">
            Internal virtual currency · Not a cryptocurrency
          </span>
        </div>
      </div>
    </div>
  );
}
