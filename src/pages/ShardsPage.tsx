import {
  AlertCircle,
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Gift,
  HelpCircle,
  Loader2,
  RefreshCw,
  ShoppingBag,
  Trophy,
  Wallet,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {ShardsBundleArtwork} from '../components/store/ShardsBundleArtwork';
import {
  DEFAULT_STORE_BAR_CATEGORIES,
  StoreCategoryBar,
} from '../components/store/StoreCategoryBar';
import {DashboardSnowLayer} from '../components/dashboard/DashboardSnowLayer';
import {usePlatform} from '../context/PlatformContext';
import {useStoreCurrency} from '../context/StoreCurrencyContext';
import {fetchPublicStoreCatalog} from '../lib/publicStoreCatalog';
import {
  getMainSiteAbsoluteUrl,
  getStoreAccountSignInUrl,
  getSupportAbsoluteUrl,
} from '../lib/surface';
import type {
  StoreCatalogProductDto,
  TebexCheckoutSessionStatus,
} from '../types/platform';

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

// Presentation copy keyed strictly by real backend product IDs (never defines prices or products).
const BUNDLE_PRESENTATION: Record<string, {description: string; featured?: boolean}> = {
  'bundle-1200': {
    description: 'Entry Shards pack for cloaks, badges, and starter cosmetics.',
  },
  'bundle-3000': {
    description: 'Balanced pack for animated capes, wings, and custom nametags.',
  },
  'bundle-6000': {
    description: 'Popular tier built for full cosmetic sets and seasonal drops.',
    featured: true,
  },
  'bundle-12000': {
    description: 'Largest pack for collectors and future store drops.',
  },
};

export function ShardsPage() {
  const {currency, formatUsdCents} = useStoreCurrency();
  const {
    account,
    isLoadingAuth,
    isStoreSurface,
    navigate,
    navigateStore,
    refreshSession,
    startStoreCheckout,
    getCheckoutSessionStatus,
  } = usePlatform();

  const [packages, setPackages] = useState<StoreCatalogProductDto[]>([]);
  const [tebexConfigured, setTebexConfigured] = useState<boolean | null>(null);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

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

  const loadCatalog = useCallback(async (forceRefresh = false) => {
    setIsLoadingCatalog(true);
    setCatalogError(null);
    const data = await fetchPublicStoreCatalog({forceRefresh});
    if (!data) {
      setCatalogError('Could not load Shards packages right now. Please try again.');
      setIsLoadingCatalog(false);
      return;
    }

    const shardsPackages = (data.products ?? [])
      .filter((p) => p.productType === 'shards_bundle' && p.shardsAmount > 0)
      .sort((a, b) => a.shardsAmount - b.shardsAmount);

    setTebexConfigured(data.tebexCheckoutConfigured);
    setPackages(shardsPackages);
    setIsLoadingCatalog(false);
  }, []);

  useEffect(() => {
    void loadCatalog(false);
  }, [loadCatalog]);

  const packageById = useMemo(() => {
    const map = new Map<string, StoreCatalogProductDto>();
    for (const pkg of packages) {
      map.set(pkg.id, pkg);
    }
    return map;
  }, [packages]);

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
      const productLabel = packageById.get(session.productId)?.name ?? session.productId;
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
  }, [getCheckoutSessionStatus, packageById, refreshSession]);

  const goToSignIn = () => {
    if (isStoreSurface) {
      window.location.assign(getStoreAccountSignInUrl('/shards'));
      return;
    }
    navigate('account', 'overview', '', '?returnTo=/shards');
  };

  const goToAccountTab = (tab: 'wallet' | 'minecraft' | 'overview') => {
    if (isStoreSurface) {
      const path = tab === 'overview' ? '/account' : `/account/${tab}`;
      window.location.assign(getMainSiteAbsoluteUrl(path));
      return;
    }
    navigate('account', tab);
  };

  const goToSupport = () => {
    window.location.assign(getSupportAbsoluteUrl('/'));
  };

  const handleBundleCheckout = async (bundle: StoreCatalogProductDto) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);

    if (!account) {
      goToSignIn();
      return;
    }

    if (!account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
      setCheckoutError(
        'Connect your verified Minecraft: Java Edition account via Microsoft first so Shards credit directly to your Minecraft UUID.',
      );
      return;
    }

    if (!tebexConfigured || !bundle.checkoutEnabled) {
      setCheckoutError('This Shards package is currently unavailable for checkout.');
      return;
    }

    setBusyBundleId(bundle.id);
    const res = await startStoreCheckout(bundle.id);
    setBusyBundleId(null);

    if (!res.ok || !res.checkoutUrl) {
      setCheckoutError(res.error ?? 'Unable to create Tebex checkout basket.');
      return;
    }

    setCheckoutSuccess({
      bundleName: bundle.name,
      checkoutUrl: res.checkoutUrl,
    });
    window.location.assign(res.checkoutUrl);
  };

  const hasVerifiedMinecraft = Boolean(
    account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft,
  );

  return (
    <section
      aria-label="Shards"
      className={
        isStoreSurface
          ? 'min-h-[calc(100vh-4rem)] w-full pb-24'
          : 'relative isolate min-h-[75vh] overflow-x-clip bg-gradient-to-b from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/60 px-4 py-10 dark:bg-gradient-to-b dark:from-[#0D0D0F] dark:via-[#111114] dark:to-[#0D0D0F] sm:px-6 lg:px-8'
      }
    >
      {!isStoreSurface && <DashboardSnowLayer />}
      {isStoreSurface && (
        <div className="border-b border-slate-900/[0.08] bg-gradient-to-br from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/80 dark:border-white/[0.08] dark:bg-gradient-to-br dark:from-[#161210] dark:via-[#141416] dark:to-[#0D0D0F]">
          <div className="w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
            <StoreCategoryBar
              activeCategory="all"
              isShardsActive
              categories={DEFAULT_STORE_BAR_CATEGORIES}
              onSelectCategory={(category) => navigateStore(category)}
              onOpenMaplePlus={() => navigate('maple_plus')}
              onOpenShards={() => navigate('shards')}
            />
          </div>
        </div>
      )}
      <div
        className={
          isStoreSurface
            ? 'relative z-10 w-full px-4 pt-8 sm:px-6 lg:px-8'
            : 'relative z-10 w-full'
        }
      >
        {/* Top Navigation Row (standalone page only; Store uses inline category bar above) */}
        {!isStoreSurface && (
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Home</span>
            </button>

            <a
              href="https://store.mapleclient.net/"
              className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-amber-200"
            >
              <span>Browse Cosmetics Store</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        )}

        {/* Branded Header */}
        <div className="flex flex-col gap-5 border-b border-slate-900/10 pb-8 md:flex-row md:items-end md:justify-between dark:border-white/10">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#E25303]/25 bg-[#FFF3EC] shadow-xs dark:border-amber-400/30 dark:bg-amber-500/10">
              <MapleShardIcon className="h-9 w-9" />
            </div>
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
                Shards
              </h1>
              <p className="mt-1.5 max-w-xl text-sm text-slate-600 dark:text-[#B8B2AC]">
                Virtual currency for unlocking cosmetics across Maple Store.
                Delivered directly to your verified Minecraft UUID via Tebex.
              </p>
            </div>
          </div>

          {/* Authenticated Wallet Balance Bar */}
          <div className="maple-dash-surface maple-widget-snow-cap flex shrink-0 flex-wrap items-center gap-4 rounded-2xl border border-white/80 bg-white/[0.97] px-4 py-3 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
            <div className="flex items-center gap-2.5">
              <Wallet
                className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#F09A5A]"
                aria-hidden="true"
              />
              {isLoadingAuth ? (
                <p className="text-xs text-slate-500 dark:text-[#A5A09B]">Loading balance…</p>
              ) : account ? (
                hasVerifiedMinecraft ? (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      {account.linkedMinecraft?.currentUsername}
                    </p>
                    <p className="font-mono text-sm font-extrabold tabular-nums text-slate-950 dark:text-white">
                      {account.shardsBalance.toLocaleString()}{' '}
                      <span className="font-sans text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                        Shards
                      </span>
                    </p>
                    {account.pendingShardsBalance > 0 && (
                      <p className="font-mono text-[10px] font-medium tabular-nums text-amber-700 dark:text-amber-300">
                        +{account.pendingShardsBalance.toLocaleString()} pending
                      </p>
                    )}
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
                !account
                  ? goToSignIn()
                  : goToAccountTab(hasVerifiedMinecraft ? 'wallet' : 'minecraft')
              }
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-bold text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-white"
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

        {/* Checkout Return / Status Banners */}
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
            <span className="inline-flex items-center gap-2">
              {returnBanner.status === 'checking' && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              )}
              {returnBanner.status === 'fulfilled' && (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{returnBanner.message}</span>
            </span>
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

        {/* Real Backend Packages Grid */}
        <section className="mt-8" aria-label="Maple Shards packages">
          {isLoadingCatalog ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
              {[0, 1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className="maple-dash-surface maple-widget-snow-cap flex h-64 flex-col justify-between rounded-2xl border border-white/80 bg-white/[0.97] p-5 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]"
                >
                  <div className="space-y-4 animate-pulse">
                    <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-white/10" />
                    <div className="h-9 w-1/2 rounded bg-slate-200 dark:bg-white/10" />
                    <div className="h-3 w-full rounded bg-slate-200 dark:bg-white/10" />
                    <div className="h-3 w-4/5 rounded bg-slate-200 dark:bg-white/10" />
                  </div>
                  <div className="h-10 w-full animate-pulse rounded-xl bg-slate-200 dark:bg-white/10" />
                </div>
              ))}
            </div>
          ) : catalogError ? (
            <div
              role="alert"
              className="maple-dash-surface maple-widget-snow-cap flex flex-col items-center justify-center rounded-2xl border border-rose-500/25 bg-white/[0.97] px-6 py-14 text-center ring-1 ring-rose-500/10 dark:border-rose-400/25 dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]"
            >
              <AlertCircle
                className="h-8 w-8 text-rose-600 dark:text-rose-400"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                Unable to load Shards packages
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-600 dark:text-[#A5A09B]">
                {catalogError}
              </p>
              <button
                type="button"
                onClick={() => void loadCatalog(true)}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_rgba(226,83,3,0.32)] transition-colors hover:bg-[#C74602]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Try again</span>
              </button>
            </div>
          ) : packages.length === 0 ? (
            <div className="maple-dash-surface maple-widget-snow-cap flex flex-col items-center justify-center rounded-2xl border border-white/80 bg-white/[0.97] px-6 py-14 text-center ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
              <MapleShardIcon className="h-10 w-10 opacity-75" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                No Shards packages available
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-600 dark:text-[#A5A09B]">
                Check back later or browse published cosmetics in the Store.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {packages.map((bundle) => {
                const presentation = BUNDLE_PRESENTATION[bundle.id];
                const isFeatured =
                  typeof bundle.isFeatured === 'boolean'
                    ? bundle.isFeatured
                    : Boolean(presentation?.featured);
                const isBusy = busyBundleId === bundle.id;
                const canBuy = Boolean(tebexConfigured && bundle.checkoutEnabled);

                return (
                  <article
                    key={bundle.id}
                    data-product-id={bundle.id}
                    className={`maple-dash-surface maple-widget-snow-cap group flex h-full flex-col justify-between rounded-2xl border p-4 ring-1 transition-all duration-200 hover:-translate-y-0.5 ${
                      isFeatured
                        ? 'border-[#E25303]/45 bg-gradient-to-b from-[#FFF8F2] to-white ring-[#E25303]/20 dark:border-[#FF8A45]/45 dark:bg-gradient-to-b dark:from-[#1E1714] dark:to-[#141418] dark:ring-[#FF8A45]/20'
                        : 'border-white/80 bg-white/[0.97] ring-slate-900/[0.08] hover:border-[#E25303]/40 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:hover:border-white/[0.22]'
                    }`}
                  >
                    <div>
                      <ShardsBundleArtwork
                        bundleId={bundle.id}
                        bundleName={bundle.name}
                        imageUrl={bundle.imageUrl}
                        aspectClassName="aspect-square"
                        className="mb-4"
                      />

                      <div className="flex items-baseline justify-between gap-2">
                        <h2 className="text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                          {bundle.name}
                        </h2>
                        {isFeatured && (
                          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-bold text-[#E25303] dark:text-[#F09A5A]">
                            Popular
                          </span>
                        )}
                      </div>

                      <div className="mt-2 flex items-baseline gap-1.5">
                        <p className="font-mono text-2xl font-extrabold tracking-tight tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                          {bundle.shardsAmount.toLocaleString()}
                        </p>
                        <span className="text-xs font-semibold text-slate-500 dark:text-[#A5A09B]">
                          Shards
                        </span>
                      </div>
                      {bundle.bonusShards && bundle.bonusShards > 0 ? (
                        <p className="mt-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Includes +{bundle.bonusShards.toLocaleString()} bonus shards
                        </p>
                      ) : null}

                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                        {(bundle.description && bundle.description.trim()) ||
                          presentation?.description ||
                          `Adds ${bundle.shardsAmount.toLocaleString()} Shards directly to your verified Minecraft UUID.`}
                      </p>
                    </div>

                    <div className="mt-6 border-t border-[#E25303]/12 pt-4 dark:border-[#302A27]">
                      <div className="mb-3.5 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                        <span className="text-xl font-extrabold text-[#E25303] dark:text-[#F09A5A]">
                          {formatUsdCents(bundle.priceCents)}
                        </span>
                        <span className="font-sans text-[11px] text-slate-500 dark:text-[#8E8882]">
                          {currency}
                        </span>
                      </div>

                      <button
                        type="button"
                        aria-busy={isBusy}
                        disabled={isLoadingAuth || busyBundleId !== null || !canBuy}
                        onClick={() => void handleBundleCheckout(bundle)}
                        className={`inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                          isFeatured
                            ? 'bg-[#E25303] text-white shadow-[0_6px_18px_rgba(226,83,3,0.32),inset_0_1px_0_rgba(255,255,255,0.26)] hover:bg-[#C74602]'
                            : 'bg-slate-900 text-white hover:bg-[#E25303] dark:bg-[#F5F3F1] dark:text-[#141416] dark:hover:bg-[#E25303] dark:hover:text-white'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isBusy
                            ? 'Opening Checkout…'
                            : !canBuy
                              ? 'Unavailable'
                              : 'Buy Now'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {!isLoadingCatalog && !catalogError && tebexConfigured === false && (
            <p className="mt-4 text-xs text-slate-600 dark:text-[#A5A09B]">
              Tebex checkout is currently unavailable. Packages cannot be purchased right now.
            </p>
          )}
        </section>

        {/* Other Ways to Earn */}
        <section className="maple-dash-surface maple-widget-snow-cap mt-10 rounded-2xl border border-white/80 bg-white/[0.97] p-6 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
          <h2 className="font-mono text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
            Other Ways to Earn
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-3">
            {WAYS_TO_EARN.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E25303]/20 bg-[#E25303]/10 text-[#E25303] dark:border-[#FF8A45]/25 dark:bg-[#E25303]/15 dark:text-[#FF9E66]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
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
            onClick={goToSupport}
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
    </section>
  );
}
