import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  Feather,
  HelpCircle,
  Loader2,
  Lock,
  RefreshCw,
  Shield,
  ShoppingBag,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {ComponentType, useCallback, useEffect, useState} from 'react';
import {ActionLink} from '../components/ActionLink';
import {DiscordIcon} from '../components/Icons';
import {MapleAccountIcon, MaplePlusBadge} from '../components/MaplePlusBadge';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {ExternalLinkType} from '../config/site';
import {usePlatform} from '../context/PlatformContext';
import {
  calculateDiscountedUsd,
  formatUsdPrice,
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
  SHARDS_DISCOUNT_SCHEDULE,
} from '../data/platformCatalog';
import type {TebexCheckoutSessionStatus} from '../types/platform';

interface StorePageProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

type StoreCategory = 'all' | 'cloaks' | 'wings' | 'nametags' | 'shards';

interface CosmeticPreviewItem {
  id: string;
  name: string;
  category: Exclude<StoreCategory, 'all' | 'shards'>;
  categoryLabel: string;
  description: string;
  compatibility: string;
  icon: ComponentType<{className?: string}>;
}

const COSMETIC_PREVIEWS: CosmeticPreviewItem[] = [
  {
    id: 'autumn-cloak',
    name: 'Maple Autumn Cloak',
    category: 'cloaks',
    categoryLabel: 'Cloaks & Capes',
    description:
      'Signature woven maple orange gradient cape with smooth elytra support and low-draw particle rendering.',
    compatibility: 'All Java Versions 1.8.9 – 1.21.4+',
    icon: Shield,
  },
  {
    id: 'obsidian-cloak',
    name: 'Espresso Shadow Cloak',
    category: 'cloaks',
    categoryLabel: 'Cloaks & Capes',
    description:
      'Deep roasted slate fabric with subtle warm edge trim tuned for clean competitive PvP visibility.',
    compatibility: 'All Java Versions 1.8.9 – 1.21.4+',
    icon: Shield,
  },
  {
    id: 'emberlight-wings',
    name: 'Emberlight Wings',
    category: 'wings',
    categoryLabel: 'Wings & Auras',
    description:
      'Articulated 3D maple-leaf wings with responsive sprint fold animations and zero FPS overhead.',
    compatibility: 'Maple Client Renderer v2',
    icon: Feather,
  },
  {
    id: 'aurora-halo',
    name: 'Solaris Ring Aura',
    category: 'wings',
    categoryLabel: 'Wings & Auras',
    description:
      'Minimal warm orbit ring visible to all Maple Client players in lobbies and multiplayer worlds.',
    compatibility: 'Maple Client Renderer v2',
    icon: Sparkles,
  },
  {
    id: 'founder-crest',
    name: 'Maple Crown Nametag',
    category: 'nametags',
    categoryLabel: 'Nametags & Emotes',
    description:
      'Custom golden-amber nametag badge rendered cleanly beside your IGN for linked Maple Accounts.',
    compatibility: 'Synced to Maple Account',
    icon: Sparkles,
  },
  {
    id: 'wave-emote',
    name: 'Maple Leaf Wave Emote',
    category: 'nametags',
    categoryLabel: 'Nametags & Emotes',
    description:
      'In-game keybound emote wheel animation visible to nearby players running Maple Client.',
    compatibility: 'Synced to Maple Account',
    icon: Sparkles,
  },
];

const CATEGORY_TABS: {id: StoreCategory; label: string}[] = [
  {id: 'all', label: 'All Previews'},
  {id: 'cloaks', label: 'Cloaks & Capes'},
  {id: 'wings', label: 'Wings & Auras'},
  {id: 'nametags', label: 'Nametags & Emotes'},
  {id: 'shards', label: "Maple Leaf's Bundles"},
];

export function StorePage({onExternalAction}: StorePageProps) {
  const {
    account,
    isLoadingAuth,
    capabilities,
    navigate,
    openShardsModal,
    openMaplePlusModal,
    startStoreCheckout,
    getCheckoutSessionStatus,
    refreshSession,
  } = usePlatform();
  const [activeCategory, setActiveCategory] = useState<StoreCategory>('all');
  const [busyBundleId, setBusyBundleId] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState<{
    bundleId: string;
    bundleName: string;
    checkoutUrl: string;
  } | null>(null);
  const [catalogOverride, setCatalogOverride] = useState<{
    tebexCheckoutConfigured: boolean;
    productAvailability: Record<string, boolean>;
  } | null>(null);
  const [returnBanner, setReturnBanner] = useState<{
    mode: 'returned' | 'cancelled';
    sessionId: string | null;
    session: TebexCheckoutSessionStatus | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const discountState = getActiveShardsDiscount();

  useEffect(() => {
    let active = true;
    fetch('/api/v1/store/catalog', {credentials: 'include'})
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            tebexCheckoutConfigured?: boolean;
            productAvailability?: Record<string, boolean>;
          } | null,
        ) => {
          if (!active || !data) return;
          if (typeof data.tebexCheckoutConfigured === 'boolean') {
            setCatalogOverride({
              tebexCheckoutConfigured: data.tebexCheckoutConfigured,
              productAvailability: data.productAvailability ?? {},
            });
          }
        },
      )
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  const checkSessionStatus = useCallback(
    async (sessionId: string, mode: 'returned' | 'cancelled') => {
      const res = await getCheckoutSessionStatus(sessionId);
      if (!res.ok || !res.session) {
        setReturnBanner((prev) => ({
          mode,
          sessionId,
          session: prev?.session ?? null,
          loading: false,
          error: res.error ?? 'Could not verify checkout session status.',
        }));
        return null;
      }
      setReturnBanner({
        mode,
        sessionId,
        session: res.session,
        loading: false,
        error: null,
      });
      if (res.session.status === 'completed') {
        await refreshSession();
      }
      return res.session;
    },
    [getCheckoutSessionStatus, refreshSession],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkoutParam = params.get('checkout');
    const sessionParam = params.get('session');
    if (checkoutParam !== 'returned' && checkoutParam !== 'cancelled') return;

    const mode: 'returned' | 'cancelled' = checkoutParam === 'cancelled' ? 'cancelled' : 'returned';
    if (!sessionParam) {
      setReturnBanner({
        mode,
        sessionId: null,
        session: null,
        loading: false,
        error: null,
      });
      return;
    }

    setReturnBanner({
      mode,
      sessionId: sessionParam,
      session: null,
      loading: true,
      error: null,
    });

    let cancelled = false;
    let pollCount = 0;
    let timerId: number | null = null;

    const pollOnce = async () => {
      const session = await checkSessionStatus(sessionParam, mode);
      if (cancelled) return;
      if (
        mode === 'returned' &&
        session &&
        session.status === 'created' &&
        pollCount < 10
      ) {
        pollCount += 1;
        timerId = window.setTimeout(() => {
          void pollOnce();
        }, 3000);
      }
    };

    void pollOnce();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [checkSessionStatus]);

  const handleBundleCheckout = async (bundleId: string) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);

    if (!account) {
      navigate('account', 'overview', '', '?returnTo=/store');
      return;
    }

    if (!account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
      setCheckoutError(
        'Connect and verify your Minecraft: Java Edition account via Microsoft first so purchases anchor directly to your Minecraft UUID.',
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
      bundleId,
      bundleName: bundle?.name ?? bundleId,
      checkoutUrl: res.checkoutUrl,
    });
    window.location.assign(res.checkoutUrl);
  };

  const tebexConfigured =
    catalogOverride?.tebexCheckoutConfigured ?? capabilities.tebexCheckoutConfigured;
  const effectiveAvailability =
    catalogOverride?.productAvailability ?? capabilities.tebexProductAvailability;

  const anyBundleCheckoutReady = Boolean(
    tebexConfigured && MAPLE_SHARDS_BUNDLES.some((b) => effectiveAvailability?.[b.id]),
  );
  const anyMaplePlusCheckoutReady = Boolean(
    tebexConfigured &&
      ['maple-plus-3m', 'maple-plus-6m', 'maple-plus-12m'].some(
        (id) => effectiveAvailability?.[id],
      ),
  );
  const storeCheckoutLive = anyBundleCheckoutReady || anyMaplePlusCheckoutReady;

  const visibleCosmetics =
    activeCategory === 'shards'
      ? []
      : activeCategory === 'all'
        ? COSMETIC_PREVIEWS
        : COSMETIC_PREVIEWS.filter((item) => item.category === activeCategory);

  const showBundles = activeCategory === 'all' || activeCategory === 'shards';

  return (
    <section className="py-12 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Header / Store Status Banner */}
        <div className="border-b border-slate-900/10 pb-8 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Home</span>
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-[#A5A09B]">
              <span>
                Store Status:{' '}
                {storeCheckoutLive ? 'Live via Tebex' : 'Pending Tebex Configuration'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Cosmetics: Preview-Only</span>
            </div>
          </div>

          <div className="mt-6 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:text-[#F09A5A]">
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Maple Store · {storeCheckoutLive ? 'Powered by Tebex' : 'Coming Soon'}
                </span>
              </p>
              <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 text-balance sm:text-4xl dark:text-white">
                {storeCheckoutLive
                  ? 'Maple Client Store'
                  : 'Maple Client Store is launching soon.'}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-[#D2CCC6]">
                {storeCheckoutLive
                  ? "Purchase Maple Leaf's bundles and Maple+ subscriptions directly through verified Tebex checkout. Deliveries are credited automatically after Tebex webhook confirmation; cosmetics remain preview-only until full launch."
                  : "Preview upcoming Maple Client cosmetics, animated cloaks, wings, and Maple Leaf's bundles. Configured Tebex packages unlock checkout automatically once store credentials and package IDs are linked."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={openMaplePlusModal}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-white px-4 py-2.5 text-xs font-bold text-[#B44100] shadow-xs transition-colors hover:bg-[#FFF3EC] dark:border-amber-400/40 dark:bg-[#202024] dark:text-amber-200 dark:hover:bg-[#491B03]"
              >
                <MaplePlusBadge sizeClassName="h-6 w-6" />
                <span>{(account?.maplePlus || account?.maplePlusActive) ? 'Maple+ Active' : 'Subscribe to Maple+'}</span>
              </button>

              <button
                type="button"
                onClick={openShardsModal}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-xs transition-colors hover:border-[#E25303]/45 hover:bg-[#FFF3EC] dark:border-white/15 dark:bg-[#202024] dark:text-white dark:hover:bg-[#491B03]"
              >
                <MapleShardIcon className="h-4 w-4" />
                <span>How Maple Leaf&apos;s Work</span>
              </button>

              <ActionLink
                linkType="discord"
                onMissingLink={onExternalAction}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
              >
                <DiscordIcon className="h-4 w-4" />
                <span>Get Launch Alerts in Discord</span>
              </ActionLink>
            </div>
          </div>
        </div>

        {/* Checkout Return Verification Banner (never trusts URL alone) */}
        {returnBanner && (
          <div
            className={`mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-xs ${
              returnBanner.session?.status === 'completed'
                ? 'border-emerald-500/30 bg-emerald-50 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-950/45 dark:text-emerald-200'
                : returnBanner.mode === 'cancelled'
                  ? 'border-amber-500/30 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-[#E25303]/30 bg-[#FFF3EC] text-slate-900 dark:border-[#F09A5A]/30 dark:bg-[#202024]/90 dark:text-[#D2CCC6]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {returnBanner.session?.status === 'completed' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
              )}
              <div>
                <p className="font-bold">
                  {returnBanner.mode === 'cancelled'
                    ? 'Tebex checkout was cancelled — no purchase completed.'
                    : returnBanner.session?.status === 'completed'
                      ? 'Tebex payment verified and delivered!'
                      : returnBanner.session?.status === 'refunded' ||
                          returnBanner.session?.status === 'disputed'
                        ? `Checkout session status: ${returnBanner.session.status}`
                        : returnBanner.loading
                          ? 'Verifying Tebex payment status…'
                          : 'Returned from Tebex — awaiting signed webhook confirmation.'}
                </p>
                <p className="mt-0.5 opacity-85">
                  {returnBanner.error
                    ? returnBanner.error
                    : returnBanner.session
                      ? `Session ${returnBanner.session.id} (${returnBanner.session.productId}) · Status: ${returnBanner.session.status}${
                          returnBanner.session.tebexTransactionId
                            ? ` · Tx: ${returnBanner.session.tebexTransactionId}`
                            : ''
                        }`
                      : 'Entitlements are delivered automatically once Tebex confirms your payment.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {returnBanner.sessionId && returnBanner.session?.status !== 'completed' && (
                <button
                  type="button"
                  onClick={() =>
                    void checkSessionStatus(returnBanner.sessionId!, returnBanner.mode)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-current/25 bg-white/80 px-3 py-1.5 text-xs font-semibold dark:bg-[#0D0D0F]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Refresh Status</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setReturnBanner(null)}
                className="rounded-lg border border-current/20 px-2.5 py-1.5 text-xs font-semibold opacity-80 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {checkoutSuccess && (
          <div
            role="status"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-950/45 dark:text-emerald-200"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
              <span>
                Checkout created for <strong>{checkoutSuccess.bundleName}</strong>. Redirecting to
                Tebex checkout…
              </span>
            </div>
            <a
              href={checkoutSuccess.checkoutUrl}
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/30 bg-white px-3 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-400/30 dark:bg-[#141416] dark:text-emerald-200"
            >
              <span>Continue to Tebex</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {checkoutError && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300"
          >
            <span>{checkoutError}</span>
            <button
              type="button"
              onClick={() => setCheckoutError(null)}
              className="rounded-lg border border-current/25 px-2.5 py-1 text-[11px] font-semibold opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Account Balance Bar */}
        <div className="mt-8 flex flex-col justify-between gap-4 rounded-2xl border border-[#E25303]/22 bg-white/90 p-5 shadow-xs sm:flex-row sm:items-center dark:border-white/[0.12] dark:bg-[#19191D]/88">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E25303]/20 bg-[#FFF3EC] dark:border-white/12 dark:bg-[#19191D]">
              <MapleShardIcon className="h-7 w-7" />
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#E25303] dark:text-[#F09A5A]">
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {account
                    ? `${account.linkedMinecraft?.currentUsername ?? `@${account.handle}`} Wallet`
                    : "Maple Leaf's Wallet"}
                </span>
                {account && (
                  <MapleAccountIcon
                    isMaplePlus={Boolean(account.maplePlus || account.maplePlusActive)}
                    sizeClassName="h-5 w-5"
                  />
                )}
              </p>
              {account ? (
                <p className="mt-0.5 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                  {account.shardsBalance.toLocaleString()} Maple Leaf&apos;s
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                  Sign in to your Maple Account to view your Maple Leaf&apos;s balance and purchase
                  packages via Tebex.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('account', account ? 'wallet' : 'overview')}
              className="rounded-xl border border-slate-900/12 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-900 transition-colors hover:border-[#E25303]/45 hover:bg-[#FFF3EC] dark:border-white/15 dark:bg-[#141416] dark:text-white dark:hover:bg-[#202024]"
            >
              {account ? 'Open Account Wallet' : 'Sign In to Account'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!account) {
                  navigate('account', 'overview', '', '?returnTo=/support');
                } else {
                  navigate('support');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:text-[#E25303] dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6] dark:hover:text-white"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Store Questions</span>
            </button>
          </div>
        </div>

        {/* Interactive Category Tabs */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Store preview categories"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-900/10 bg-white/80 p-1 dark:border-white/12 dark:bg-[#141416]"
          >
            {CATEGORY_TABS.map((tab) => {
              const active = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setActiveCategory(tab.id)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#E25303] text-white shadow-xs dark:bg-white dark:text-black'
                      : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
            Preview catalog · Final pricing &amp; gifting unlock at launch
          </p>
        </div>

        {/* Cosmetics Preview Grid */}
        {visibleCosmetics.length > 0 && (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCosmetics.map((item) => {
              const Icon = item.icon;
              const darkAccent =
                item.category === 'wings'
                  ? {
                      card: 'dark:border-rose-400/22 dark:bg-gradient-to-br dark:from-[#2B1012]/95 dark:to-[#180A05]/95 dark:hover:border-rose-400/42',
                      icon: 'dark:border-rose-400/28 dark:bg-rose-500/15 dark:text-rose-200',
                      cat: 'dark:text-rose-300',
                    }
                  : item.category === 'nametags'
                    ? {
                        card: 'dark:border-amber-400/22 dark:bg-gradient-to-br dark:from-[#2A1906]/95 dark:to-[#180A05]/95 dark:hover:border-amber-400/42',
                        icon: 'dark:border-amber-400/28 dark:bg-amber-500/15 dark:text-amber-300',
                        cat: 'dark:text-amber-300',
                      }
                    : {
                        card: 'dark:border-[#E47735]/22 dark:bg-gradient-to-br dark:from-[#2C1306]/95 dark:to-[#180A05]/95 dark:hover:border-[#E47735]/42',
                        icon: 'dark:border-[#E47735]/28 dark:bg-[#E25303]/20 dark:text-[#F09A5A]',
                        cat: 'dark:text-[#F09A5A]',
                      };
              return (
                <article
                  key={item.id}
                  className={`flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/92 p-6 shadow-xs transition-colors hover:border-[#E25303]/40 ${darkAccent.card}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <div className={`flex h-10 w-10 items-center justify-center rounded-xl border border-[#E25303]/20 bg-[#FFF3EC] text-[#E25303] ${darkAccent.icon}`}>
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-[#A5A09B]">
                        <Clock className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                        <span>Coming Soon</span>
                      </span>
                    </div>

                    <p className={`mt-4 text-xs font-medium text-[#E25303] ${darkAccent.cat}`}>
                      {item.categoryLabel}
                    </p>
                    <h2 className="mt-1 font-display text-lg font-bold text-slate-950 dark:text-white">
                      {item.name}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {item.description}
                    </p>
                  </div>

                  <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-900/[0.06] pt-4 dark:border-white/[0.08]">
                    <span className="text-xs text-slate-500 dark:text-[#A5A09B]">
                      {item.compatibility}
                    </span>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-slate-900/10 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400 dark:border-white/10 dark:bg-white/[0.05] dark:text-[#A5A09B]/70"
                    >
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      <span>Coming Soon</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Maple Leaf's Bundles Preview */}
        {showBundles && (
          <div className="mt-10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                  Maple Leaf&apos;s Tiers
                </h2>
                <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                  Launch discount schedule: starts at {discountState.activePercent}% OFF · Drops to
                  30% after 3 days and 20% after 6 days
                </p>
              </div>
              <button
                type="button"
                onClick={openShardsModal}
                className="text-xs font-semibold text-[#E25303] hover:text-[#C74602] dark:text-amber-300 dark:hover:text-white"
              >
                How to earn Maple Leaf&apos;s now →
              </button>
            </div>

            {/* Staged Launch Discount Timeline */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {SHARDS_DISCOUNT_SCHEDULE.map((phase) => {
                const isCurrent = phase.id === discountState.activePhase.id;
                return (
                  <div
                    key={phase.id}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs ${
                      isCurrent
                        ? 'border-[#E25303]/45 bg-[#FFF3EC] text-slate-950 shadow-xs dark:border-amber-400/45 dark:bg-gradient-to-r dark:from-[#381805] dark:to-[#281104] dark:text-white'
                        : 'border-slate-900/10 bg-white/80 text-slate-600 dark:border-white/10 dark:bg-[#1E0C04]/80 dark:text-[#A5A09B]'
                    }`}
                  >
                    <div>
                      <p className="font-bold text-slate-950 dark:text-white">{phase.label}</p>
                      <p className="mt-0.5 text-[11px]">{phase.windowLabel}</p>
                    </div>
                    <span
                      className={`rounded-md px-2.5 py-1 font-mono text-xs font-extrabold ${
                        isCurrent
                          ? 'bg-[#E25303] text-white dark:bg-amber-300 dark:text-[#202024]'
                          : 'bg-slate-900/6 text-slate-700 dark:bg-white/10 dark:text-[#D2CCC6]'
                      }`}
                    >
                      -{phase.percent}% OFF
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {MAPLE_SHARDS_BUNDLES.map((bundle) => {
                const discountedUsd = calculateDiscountedUsd(
                  bundle.basePriceUsd,
                  discountState.activePercent,
                );
                const checkoutEnabled = Boolean(
                  tebexConfigured && effectiveAvailability?.[bundle.id],
                );
                const isBusy = busyBundleId === bundle.id;
                return (
                  <div
                    key={bundle.id}
                    data-product-id={bundle.id}
                    className={`flex flex-col justify-between rounded-2xl border bg-white/92 p-5 shadow-xs ${
                      bundle.isFeatured
                        ? 'border-[#E25303]/35 dark:border-amber-400/40 dark:bg-gradient-to-br dark:from-[#351A06]/95 dark:to-[#1C0B04]/95'
                        : 'border-slate-900/10 dark:border-orange-400/22 dark:bg-gradient-to-br dark:from-[#261208]/95 dark:to-[#170A04]/95'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <MapleShardIcon className="h-6 w-6 shrink-0" />
                          <span className="font-display text-sm font-bold text-slate-950 dark:text-white">
                            {bundle.name}
                          </span>
                        </div>
                        <span className="rounded bg-[#E25303]/12 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#E25303] dark:bg-amber-400/20 dark:text-amber-300">
                          -{discountState.activePercent}%
                        </span>
                      </div>

                      <p className="mt-3 font-mono text-2xl font-extrabold tabular-nums text-[#E25303] dark:text-amber-300">
                        {bundle.totalShards.toLocaleString()} Maple Leaf&apos;s
                      </p>

                      <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
                        <span className="text-lg font-extrabold text-slate-950 dark:text-white">
                          {formatUsdPrice(discountedUsd)}
                        </span>
                        <span className="text-xs text-slate-400 line-through dark:text-[#A5A09B]/75">
                          {formatUsdPrice(bundle.basePriceUsd)}
                        </span>
                      </div>

                      <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                        {bundle.description}
                      </p>
                    </div>

                    <div className="mt-5 border-t border-slate-900/[0.06] pt-3.5 dark:border-white/[0.08]">
                      <button
                        type="button"
                        aria-busy={isBusy}
                        disabled={isLoadingAuth || busyBundleId !== null}
                        onClick={() => void handleBundleCheckout(bundle.id)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-3 py-2.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#C74602] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-amber-400 dark:text-[#202024] dark:hover:bg-amber-300"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isBusy ? 'Creating Checkout…' : 'Buy Now'}</span>
                      </button>
                      <p className="mt-2 text-center text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        {!account
                          ? 'Sign in required at checkout'
                          : checkoutEnabled
                            ? 'Delivered after Tebex confirmation'
                            : 'Pending Tebex configuration on server'}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
