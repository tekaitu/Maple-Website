import {
  ArrowLeft,
  Box,
  CheckCircle2,
  Clock,
  HelpCircle,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  SunMoon,
  Wallet,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  COSMETIC_CATEGORY_LABELS,
  type CosmeticCategory,
  type StoreCosmeticDto,
} from '../../shared/bbmodel';
import {ActionLink} from '../components/ActionLink';
import {BbmodelViewer, type BbmodelCameraPreset} from '../components/BbmodelViewer';
import {DiscordIcon} from '../components/Icons';
import {MaplePlusBadge} from '../components/MaplePlusBadge';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {SectionBetaTag, useSectionFlag} from '../components/SectionBetaTag';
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

type StoreCategory = 'all' | CosmeticCategory | 'shards';

const INSPECT_ANGLE_PRESETS: Array<{id: BbmodelCameraPreset; label: string}> = [
  {id: 'threeQuarter', label: '3/4 View'},
  {id: 'front', label: 'Front'},
  {id: 'side', label: 'Side'},
  {id: 'back', label: 'Back'},
  {id: 'top', label: 'Top'},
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
  const [cosmetics, setCosmetics] = useState<StoreCosmeticDto[]>([]);
  const [cosmeticsEnabledFromApi, setCosmeticsEnabledFromApi] = useState<boolean | null>(null);
  const [loadingCosmetics, setLoadingCosmetics] = useState(true);

  const [inspectCosmetic, setInspectCosmetic] = useState<StoreCosmeticDto | null>(null);
  const [inspectPreset, setInspectPreset] = useState<BbmodelCameraPreset>('threeQuarter');
  const [inspectPresetTrigger, setInspectPresetTrigger] = useState(0);
  const [inspectAutoRotate, setInspectAutoRotate] = useState(true);
  const [inspectStage, setInspectStage] = useState<'dark' | 'light'>('dark');

  const [unlockingId, setUnlockingId] = useState<string | null>(null);
  const [checkingOutId, setCheckingOutId] = useState<string | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<{
    ok: boolean;
    text: string;
    checkoutUrl?: string;
  } | null>(null);
  const discountState = getActiveShardsDiscount();

  const tebexEnabled = Boolean(capabilities.tebexCheckoutConfigured);
  const cosmeticsFlag = useSectionFlag('beta_cosmetics_showcase');
  const bundlesFlag = useSectionFlag('section_store_bundles');
  const maplePlusFlag = useSectionFlag('feature_maple_plus');

  const cosmeticsEnabled =
    capabilities.featureFlags && capabilities.featureFlags.beta_cosmetics_showcase !== undefined
      ? cosmeticsFlag.isVisible
      : cosmeticsEnabledFromApi !== false;

  const loadCosmetics = useCallback(async () => {
    setLoadingCosmetics(true);
    try {
      const res = await mapleApiRequest<{
        cosmetics?: StoreCosmeticDto[];
        enabled?: boolean;
        betaEnabled?: boolean;
      }>('/api/v1/store/cosmetics');
      if (res.ok) {
        const apiEnabled =
          typeof res.data.enabled === 'boolean'
            ? res.data.enabled
            : typeof res.data.betaEnabled === 'boolean'
              ? res.data.betaEnabled
              : true;
        setCosmeticsEnabledFromApi(apiEnabled);
        setCosmetics(Array.isArray(res.data.cosmetics) ? res.data.cosmetics : []);
      }
    } finally {
      setLoadingCosmetics(false);
    }
  }, []);

  useEffect(() => {
    void loadCosmetics();
  }, [loadCosmetics, cosmeticsFlag.isVisible]);

  useEffect(() => {
    if (!inspectCosmetic) return;
    setInspectPreset('threeQuarter');
    setInspectPresetTrigger(0);
    setInspectAutoRotate(true);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setInspectCosmetic(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspectCosmetic]);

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

  const ownedCosmeticIds = useMemo(
    () => new Set((account?.ownedCosmetics ?? []).map((c) => c.cosmeticId)),
    [account?.ownedCosmetics],
  );

  const categoryTabs = useMemo<{id: StoreCategory; label: string}[]>(() => {
    const present = new Set<CosmeticCategory>(cosmetics.map((c) => c.category));
    const ordered: CosmeticCategory[] = ['cloaks', 'wings', 'hats', 'nametags', 'pets', 'other'];
    const dynamicTabs = ordered
      .filter((cat) => present.has(cat))
      .map((cat) => ({id: cat as StoreCategory, label: COSMETIC_CATEGORY_LABELS[cat]}));
    return [
      {id: 'all', label: 'All Store'},
      ...dynamicTabs,
      {id: 'shards', label: "Maple Leaf's Bundles"},
    ];
  }, [cosmetics]);

  const handleUnlockCosmetic = async (cosmetic: StoreCosmeticDto) => {
    setCheckoutBanner(null);
    if (!account) {
      navigate('account', 'overview', '', '?returnTo=/store');
      return;
    }
    setUnlockingId(cosmetic.id);
    try {
      const res = await mapleApiRequest<{
        ok?: boolean;
        newBalance?: number;
        message?: string;
      }>(`/api/v1/store/cosmetics/${encodeURIComponent(cosmetic.id)}/purchase`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setCheckoutBanner({
          ok: false,
          text: res.data.error ?? `Unable to unlock ${cosmetic.name}.`,
        });
        return;
      }
      await refreshSession();
      setCheckoutBanner({
        ok: true,
        text: res.data.message ?? `${cosmetic.name} unlocked on your Maple Account!`,
      });
    } finally {
      setUnlockingId(null);
    }
  };

  const visibleCosmetics =
    !cosmeticsEnabled || activeCategory === 'shards'
      ? []
      : activeCategory === 'all'
        ? cosmetics
        : cosmetics.filter((item) => item.category === activeCategory);

  const showBundles =
    bundlesFlag.isVisible &&
    (!cosmeticsEnabled || activeCategory === 'all' || activeCategory === 'shards');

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
              <span>{tebexEnabled ? 'Tebex Checkout Active' : 'Store Catalog Live'}</span>
            </div>
          </div>

          <div className="mt-6 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <p className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:text-[#FFB58A]">
                  <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Maple Store</span>
                </p>
                {cosmeticsFlag.isBeta && <SectionBetaTag flagKey="beta_cosmetics_showcase" />}
              </div>
              <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 text-balance sm:text-4xl dark:text-white">
                {cosmeticsEnabled
                  ? 'Maple Client Store & Cosmetics.'
                  : "Maple Client Store & Maple Leaf's."}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-[#F4D9CA]">
                {cosmeticsEnabled
                  ? "Browse custom cosmetics, unlock designs using Maple Leaf's, or top up bundles securely through Tebex checkout."
                  : "Top up Maple Leaf's bundles or subscribe to Maple+ securely through Tebex checkout."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {maplePlusFlag.isVisible && (
                <button
                  type="button"
                  onClick={openMaplePlusModal}
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/12 px-4 py-2.5 text-xs font-bold text-amber-800 shadow-xs transition-colors hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-500/18 dark:text-amber-200 dark:hover:bg-amber-500/28"
                >
                  <MaplePlusBadge sizeClassName="h-6 w-6" />
                  <span>{account?.maplePlusActive ? 'Maple+ Active' : 'Subscribe to Maple+'}</span>
                  <SectionBetaTag flagKey="feature_maple_plus" />
                </button>
              )}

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

        {/* Store Category Tabs */}
        {cosmeticsEnabled && (
          <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
            <div
              role="tablist"
              aria-label="Store categories"
              className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-900/10 bg-white/80 p-1 dark:border-white/12 dark:bg-[#190801]"
            >
              {categoryTabs.map((tab) => {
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

            {cosmetics.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                Drag any preview to rotate or click Inspect for studio angles
              </p>
            )}
          </div>
        )}

        {/* Store Cosmetics Showcase */}
        {cosmeticsEnabled && activeCategory !== 'shards' && (
          <div className="mt-6" data-testid="store-cosmetics-section">
            {loadingCosmetics ? (
              <div className="rounded-2xl border border-slate-900/10 bg-white/80 p-8 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#1E0C04]/80 dark:text-[#C99B83]">
                Loading store cosmetics…
              </div>
            ) : visibleCosmetics.length === 0 ? (
              <div className="rounded-2xl border border-slate-900/10 bg-white/80 p-8 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#1E0C04]/80 dark:text-[#C99B83]">
                No cosmetics have been published yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {visibleCosmetics.map((item) => {
                  const isOwned =
                    ownedCosmeticIds.has(item.id) || ownedCosmeticIds.has(item.slug);
                  const categoryLabel = COSMETIC_CATEGORY_LABELS[item.category] ?? 'Cosmetic';
                  const darkAccent =
                    item.category === 'wings'
                      ? 'dark:border-rose-400/22 dark:from-[#2B1012]/95 dark:to-[#180A05]/95 dark:hover:border-rose-400/42'
                      : item.category === 'hats' || item.category === 'nametags'
                        ? 'dark:border-amber-400/22 dark:from-[#2A1906]/95 dark:to-[#180A05]/95 dark:hover:border-amber-400/42'
                        : 'dark:border-[#FF8A47]/22 dark:from-[#2C1306]/95 dark:to-[#180A05]/95 dark:hover:border-[#FF8A47]/42';

                  return (
                    <article
                      key={item.id}
                      data-testid={`cosmetic-card-${item.slug}`}
                      className={`flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-900/10 bg-white/95 shadow-xs transition-colors hover:border-[#E25303]/45 dark:bg-gradient-to-br ${darkAccent}`}
                    >
                      <div>
                        {/* Cosmetic Preview Viewport */}
                        <div className="relative border-b border-slate-900/10 bg-gradient-to-b from-slate-100 to-slate-200 dark:border-white/10 dark:from-[#1f1f24] dark:to-[#131317]">
                          <BbmodelViewer
                            model={item.bbmodel}
                            title={item.name}
                            interactive={true}
                            autoRotate={true}
                            className="h-56 w-full"
                          />
                          <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-1.5">
                            <span className="rounded-md bg-slate-950/75 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                              {categoryLabel}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setInspectCosmetic(item)}
                            aria-label={`Inspect ${item.name}`}
                            className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-md border border-white/15 bg-slate-950/75 px-2.5 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-[#E25303]"
                          >
                            <Maximize2 className="h-3 w-3" aria-hidden="true" />
                            <span>Inspect</span>
                          </button>
                        </div>

                        {/* Title, Description & Price */}
                        <div className="p-5 pb-0">
                          <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                            {item.name}
                          </h2>

                          <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-[#E8C5B3]">
                            {item.description}
                          </p>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E25303]/15 bg-[#FFF7F2] px-3.5 py-2.5 dark:border-white/10 dark:bg-[#190903]">
                            <div className="flex items-center gap-2">
                              <MapleShardIcon className="h-5 w-5 shrink-0" />
                              <span className="font-mono text-base font-extrabold tabular-nums text-[#E25303] dark:text-amber-300">
                                {item.priceShards === 0
                                  ? 'FREE'
                                  : `${item.priceShards.toLocaleString()} Maple Leaf's`}
                              </span>
                            </div>
                            {item.priceUsdCents !== null && item.priceUsdCents > 0 && (
                              <span className="font-mono text-xs font-semibold text-slate-500 dark:text-[#C99B83]">
                                ${(item.priceUsdCents / 100).toFixed(2)} USD
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-900/[0.06] px-5 py-3.5 dark:border-white/[0.08]">
                        <span className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                          {item.compatibility}
                        </span>

                        {isOwned ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Owned</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={unlockingId === item.id}
                            onClick={() => void handleUnlockCosmetic(item)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                          >
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {unlockingId === item.id
                                ? 'Unlocking…'
                                : !account
                                  ? 'Sign In to Unlock'
                                  : 'Unlock Cosmetic'}
                            </span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Maple Leaf's Bundles */}
        {showBundles && (
          <div className="mt-10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                    Maple Leaf&apos;s Tiers
                  </h2>
                  <SectionBetaTag flagKey="section_store_bundles" />
                </div>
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

      {/* Studio Cosmetic Inspector Modal */}
      {inspectCosmetic && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectCosmetic(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="inspect-cosmetic-title"
            className="w-full max-w-4xl overflow-hidden rounded-2xl border border-[#E25303]/30 bg-white shadow-2xl dark:border-white/15 dark:bg-[#220B03]"
          >
            <div className="flex items-center justify-between border-b border-slate-900/10 px-5 py-3.5 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <Box className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
                <div>
                  <h2
                    id="inspect-cosmetic-title"
                    className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                  >
                    {inspectCosmetic.name}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                    {COSMETIC_CATEGORY_LABELS[inspectCosmetic.category] ?? 'Cosmetic'} · Drag to
                    orbit · Scroll to zoom
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close cosmetic inspector"
                onClick={() => setInspectCosmetic(null)}
                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-[#C99B83] dark:hover:bg-[#381402] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="flex flex-col md:col-span-7">
                <div
                  className={
                    inspectStage === 'light'
                      ? 'bg-gradient-to-b from-slate-50 to-slate-200'
                      : 'bg-gradient-to-b from-[#1f1f24] to-[#131317]'
                  }
                >
                  <BbmodelViewer
                    model={inspectCosmetic.bbmodel}
                    title={inspectCosmetic.name}
                    interactive={true}
                    autoRotate={inspectAutoRotate}
                    viewPreset={inspectPreset}
                    presetTrigger={inspectPresetTrigger}
                    className="h-80 w-full md:h-96"
                  />
                </div>

                {/* Studio Viewer Controls: Angles, Auto-Spin, Stage Contrast, Reset */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/10 bg-slate-50 px-4 py-2.5 dark:border-white/10 dark:bg-[#170802]">
                  <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Camera angles">
                    {INSPECT_ANGLE_PRESETS.map((preset) => {
                      const active = inspectPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setInspectPreset(preset.id);
                            setInspectPresetTrigger((n) => n + 1);
                          }}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                              : 'bg-white text-slate-700 hover:bg-slate-200 dark:bg-[#2A1004] dark:text-[#E8C5B3] dark:hover:bg-[#381402]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setInspectAutoRotate((prev) => !prev)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303]/45 dark:border-white/15 dark:bg-[#2A1004] dark:text-white"
                    >
                      {inspectAutoRotate ? (
                        <Pause className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Play className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{inspectAutoRotate ? 'Pause Spin' : 'Auto-Spin'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setInspectStage((prev) => (prev === 'dark' ? 'light' : 'dark'))
                      }
                      title="Toggle studio lighting backdrop"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303]/45 dark:border-white/15 dark:bg-[#2A1004] dark:text-white"
                    >
                      <SunMoon className="h-3 w-3" aria-hidden="true" />
                      <span>{inspectStage === 'dark' ? 'Dark Stage' : 'Light Stage'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setInspectPreset('threeQuarter');
                        setInspectPresetTrigger((n) => n + 1);
                      }}
                      aria-label="Reset camera view"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-900/12 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303]/45 dark:border-white/15 dark:bg-[#2A1004] dark:text-white"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col justify-between p-5 md:col-span-5">
                <div>
                  <span className="inline-block rounded-md bg-[#E25303]/12 px-2 py-0.5 text-[11px] font-bold uppercase text-[#E25303] dark:bg-[#E25303]/25 dark:text-[#FFB58A]">
                    {COSMETIC_CATEGORY_LABELS[inspectCosmetic.category] ?? 'Cosmetic'}
                  </span>
                  <h3 className="mt-3 font-display text-xl font-extrabold text-slate-950 dark:text-white">
                    {inspectCosmetic.name}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-[#E8C5B3]">
                    {inspectCosmetic.description}
                  </p>

                  <dl className="mt-4 space-y-2 rounded-xl border border-slate-900/10 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#160701]">
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500 dark:text-[#C99B83]">Price</dt>
                      <dd className="flex items-center gap-1.5 font-mono font-extrabold text-[#E25303] dark:text-amber-300">
                        <MapleShardIcon className="h-4 w-4" />
                        <span>
                          {inspectCosmetic.priceShards === 0
                            ? 'FREE'
                            : `${inspectCosmetic.priceShards.toLocaleString()} Maple Leaf's`}
                        </span>
                      </dd>
                    </div>
                    {inspectCosmetic.priceUsdCents !== null && inspectCosmetic.priceUsdCents > 0 && (
                      <div className="flex items-center justify-between">
                        <dt className="text-slate-500 dark:text-[#C99B83]">USD Reference</dt>
                        <dd className="font-mono font-bold text-slate-900 dark:text-white">
                          ${(inspectCosmetic.priceUsdCents / 100).toFixed(2)} USD
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500 dark:text-[#C99B83]">Compatibility</dt>
                      <dd className="font-medium text-slate-900 dark:text-white">
                        {inspectCosmetic.compatibility}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500 dark:text-[#C99B83]">Delivery</dt>
                      <dd className="font-medium text-slate-900 dark:text-white">
                        Synced to Maple Account
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-5 flex flex-col gap-2">
                  {ownedCosmeticIds.has(inspectCosmetic.id) ||
                  ownedCosmeticIds.has(inspectCosmetic.slug) ? (
                    <div className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Owned on Your Maple Account</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={unlockingId === inspectCosmetic.id}
                      onClick={() => void handleUnlockCosmetic(inspectCosmetic)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {unlockingId === inspectCosmetic.id
                          ? 'Unlocking…'
                          : !account
                            ? 'Sign In to Unlock Cosmetic'
                            : `Unlock for ${inspectCosmetic.priceShards.toLocaleString()} Maple Leaf's`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
