import {
  ArrowLeft,
  Clock,
  Feather,
  HelpCircle,
  Lock,
  Shield,
  ShoppingBag,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {ComponentType, useEffect, useState} from 'react';
import {ActionLink} from '../components/ActionLink';
import {DiscordIcon} from '../components/Icons';
import {MaplePlusBadge} from '../components/MaplePlusBadge';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {ExternalLinkType} from '../config/site';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import {
  calculateDiscountedUsd,
  formatUsdPrice,
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
  SHARDS_DISCOUNT_SCHEDULE,
} from '../data/platformCatalog';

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
    capabilities,
    navigate,
    openShardsModal,
    openMaplePlusModal,
    refreshSession,
    startStoreCheckout,
  } = usePlatform();
  const [activeCategory, setActiveCategory] = useState<StoreCategory>('all');
  const [checkingOutId, setCheckingOutId] = useState<string | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<{
    ok: boolean;
    text: string;
    checkoutUrl?: string;
  } | null>(null);
  const discountState = getActiveShardsDiscount();

  const tebexEnabled = Boolean(capabilities.tebexCheckoutConfigured);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkoutParam = params.get('checkout');
    const sessionId = params.get('session');
    if (checkoutParam !== 'returned' || !sessionId || !account) return;

    let cancelled = false;
    const pollStatus = async () => {
      const res = await mapleApiRequest<{
        session?: {
          status: string;
          productId: string;
          tebexTransactionId: string | null;
          deliveredAtIso: string | null;
        };
      }>(`/api/v1/store/checkout/${encodeURIComponent(sessionId)}`);
      if (cancelled) return;
      if (!res.ok || !res.data.session) {
        setCheckoutBanner({
          ok: false,
          text: res.data.error ?? 'Could not verify your Tebex checkout session yet.',
        });
        return;
      }
      const sess = res.data.session;
      if (sess.status === 'delivered') {
        await refreshSession();
        if (!cancelled) {
          setCheckoutBanner({
            ok: true,
            text: `Payment confirmed by Tebex (${sess.tebexTransactionId ?? sessionId}). Your delivery is now active on your Maple Account.`,
          });
        }
      } else if (sess.status === 'refunded' || sess.status === 'disputed' || sess.status === 'failed') {
        setCheckoutBanner({
          ok: false,
          text: `Checkout status: ${sess.status}. No items were delivered.`,
        });
      } else {
        setCheckoutBanner({
          ok: true,
          text: 'Returned from Tebex. Waiting for Tebex webhook payment confirmation before delivering items...',
        });
      }
    };

    void pollStatus();
    return () => {
      cancelled = true;
    };
  }, [account?.id, refreshSession]);

  const handleBundleCheckout = async (bundleId: string) => {
    setCheckoutBanner(null);
    if (!account) {
      navigate('account', 'overview', '', '?returnTo=/store');
      return;
    }
    setCheckingOutId(bundleId);
    const res = await startStoreCheckout(bundleId);
    setCheckingOutId(null);
    if (!res.ok || !res.checkoutUrl) {
      setCheckoutBanner({
        ok: false,
        text: res.error ?? 'Tebex checkout is not available for this package right now.',
      });
      return;
    }
    setCheckoutBanner({
      ok: true,
      text: 'Tebex checkout ready. Complete payment on Tebex to receive your Maple Leaf’s automatically.',
      checkoutUrl: res.checkoutUrl,
    });
    try {
      if (window.self === window.top) {
        window.location.assign(res.checkoutUrl);
      }
    } catch {
      // Embedded preview: link displayed in checkoutBanner
    }
  };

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
        {/* Header / Store Status */}
        <div className="border-b border-slate-900/10 pb-8 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#E8C5B3] dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Home</span>
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-[#C99B83]">
              <span>{tebexEnabled ? 'Tebex Checkout Active' : 'Store Status: Preview'}</span>
              <span aria-hidden="true">·</span>
              <span>{tebexEnabled ? 'Automatic Delivery Enabled' : 'Awaiting Package Config'}</span>
            </div>
          </div>

          <div className="mt-6 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:text-[#FFB58A]">
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Maple Store</span>
              </p>
              <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 text-balance sm:text-4xl dark:text-white">
                Maple Client Store &amp; Maple Leaf&apos;s.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-[#F4D9CA]">
                Subscribe to Maple+ or top up Maple Leaf&apos;s securely through Tebex checkout
                with automatic delivery once payment is confirmed. Upcoming cosmetic drops are shown
                below.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={openMaplePlusModal}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/12 px-4 py-2.5 text-xs font-bold text-amber-800 shadow-xs transition-colors hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-500/18 dark:text-amber-200 dark:hover:bg-amber-500/28"
              >
                <MaplePlusBadge sizeClassName="h-6 w-6" />
                <span>{account?.maplePlusActive ? 'Maple+ Active' : 'Subscribe to Maple+'}</span>
              </button>

              <button
                type="button"
                onClick={openShardsModal}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-xs transition-colors hover:border-[#E25303]/45 hover:bg-[#FFF3EC] dark:border-white/15 dark:bg-[#381402] dark:text-white dark:hover:bg-[#491B03]"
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

        {/* Account Balance Bar */}
        <div className="mt-8 flex flex-col justify-between gap-4 rounded-2xl border border-[#E25303]/22 bg-white/90 p-5 shadow-xs sm:flex-row sm:items-center dark:border-white/[0.12] dark:bg-[#2E1001]/88">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E25303]/20 bg-[#FFF3EC] dark:border-white/12 dark:bg-[#3E1603]">
              <MapleShardIcon className="h-7 w-7" />
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#E25303] dark:text-[#FFB58A]">
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {account
                    ? `${account.linkedMinecraft?.currentUsername ?? `@${account.handle}`} Wallet`
                    : "Maple Leaf's Wallet"}
                </span>
                {account?.maplePlusActive && <MaplePlusBadge sizeClassName="h-5 w-5" />}
              </p>
              {account ? (
                <p className="mt-0.5 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                  {account.shardsBalance.toLocaleString()} Maple Leaf&apos;s
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-600 dark:text-[#E8C5B3]">
                  Sign in to your Maple Account to view your Maple Leaf&apos;s balance and prepare
                  for store launch.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('account', account ? 'wallet' : 'overview')}
              className="rounded-xl border border-slate-900/12 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-900 transition-colors hover:border-[#E25303]/45 hover:bg-[#FFF3EC] dark:border-white/15 dark:bg-[#190801] dark:text-white dark:hover:bg-[#381402]"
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:text-[#E25303] dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA] dark:hover:text-white"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Store Questions</span>
            </button>
          </div>
        </div>

        {/* Checkout Status Banner */}
        {checkoutBanner && (
          <div
            role="status"
            className={`mt-6 rounded-2xl border p-4 text-xs font-semibold ${
              checkoutBanner.ok
                ? 'border-emerald-500/30 bg-emerald-50/90 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/35 dark:text-emerald-200'
                : 'border-red-500/30 bg-red-50/90 text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300'
            }`}
          >
            <p>{checkoutBanner.text}</p>
            {checkoutBanner.checkoutUrl && (
              <a
                href={checkoutBanner.checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#C74602]"
              >
                Continue to Tebex Checkout →
              </a>
            )}
          </div>
        )}

        {/* Interactive Category Tabs */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Store preview categories"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-900/10 bg-white/80 p-1 dark:border-white/12 dark:bg-[#190801]"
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
                      : 'text-slate-600 hover:text-slate-950 dark:text-[#E8C5B3] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-500 dark:text-[#C99B83]">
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
                        card: 'dark:border-[#FF8A47]/22 dark:bg-gradient-to-br dark:from-[#2C1306]/95 dark:to-[#180A05]/95 dark:hover:border-[#FF8A47]/42',
                        icon: 'dark:border-[#FF8A47]/28 dark:bg-[#E25303]/20 dark:text-[#FFB58A]',
                        cat: 'dark:text-[#FFB58A]',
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
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-[#C99B83]">
                        <Clock className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
                        <span>Coming Soon</span>
                      </span>
                    </div>

                    <p className={`mt-4 text-xs font-medium text-[#E25303] ${darkAccent.cat}`}>
                      {item.categoryLabel}
                    </p>
                    <h2 className="mt-1 font-display text-lg font-bold text-slate-950 dark:text-white">
                      {item.name}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                      {item.description}
                    </p>
                  </div>

                  <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-900/[0.06] pt-4 dark:border-white/[0.08]">
                    <span className="text-xs text-slate-500 dark:text-[#C99B83]">
                      {item.compatibility}
                    </span>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-slate-900/10 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400 dark:border-white/10 dark:bg-white/[0.05] dark:text-[#C99B83]/70"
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
                <p className="text-xs text-slate-600 dark:text-[#E8C5B3]">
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
                        : 'border-slate-900/10 bg-white/80 text-slate-600 dark:border-white/10 dark:bg-[#1E0C04]/80 dark:text-[#C99B83]'
                    }`}
                  >
                    <div>
                      <p className="font-bold text-slate-950 dark:text-white">{phase.label}</p>
                      <p className="mt-0.5 text-[11px]">{phase.windowLabel}</p>
                    </div>
                    <span
                      className={`rounded-md px-2.5 py-1 font-mono text-xs font-extrabold ${
                        isCurrent
                          ? 'bg-[#E25303] text-white dark:bg-amber-300 dark:text-[#1D0902]'
                          : 'bg-slate-900/6 text-slate-700 dark:bg-white/10 dark:text-[#F4D9CA]'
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
                return (
                  <div
                    key={bundle.id}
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
                        <span className="text-xs text-slate-400 line-through dark:text-[#C99B83]/75">
                          {formatUsdPrice(bundle.basePriceUsd)}
                        </span>
                      </div>

                      <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                        {bundle.description}
                      </p>
                    </div>

                    <div className="mt-5 border-t border-slate-900/[0.06] pt-3.5 dark:border-white/[0.08]">
                      {capabilities.tebexProductAvailability?.[bundle.id] ? (
                        <button
                          type="button"
                          disabled={checkingOutId === bundle.id}
                          onClick={() => void handleBundleCheckout(bundle.id)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {checkingOutId === bundle.id
                              ? 'Creating Checkout…'
                              : !account
                                ? 'Sign In to Purchase'
                                : 'Buy with Tebex'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          aria-disabled="true"
                          className="inline-flex w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-xl border border-slate-900/10 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-400 dark:border-white/10 dark:bg-white/[0.05] dark:text-[#C99B83]/70"
                        >
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{tebexEnabled ? 'Package Pending' : 'Coming Soon'}</span>
                        </button>
                      )}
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
