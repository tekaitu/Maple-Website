import {
  AlertTriangle,
  ArrowLeft,
  Box,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {COSMETIC_CATEGORY_LABELS, type CosmeticCategory} from '../../shared/bbmodel';
import {computeCapeFps} from '../../shared/cape';
import {Cape3DViewer} from '../components/Cape3DViewer';
import {EquippedBadgeEmblem} from '../components/MaplePlusBadge';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {ExternalLinkType} from '../config/site';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import type {
  StoreBadgeCatalogItem,
  StoreCatalogResponse,
  StoreCosmeticBundleItem,
  StoreCosmeticItem,
  TebexCheckoutSessionStatus,
} from '../types/platform';

interface StorePageProps {
  onExternalAction?: (type: ExternalLinkType) => void;
}

type StoreFilterCategory = 'all' | CosmeticCategory | 'bundles' | 'badges';

const CATEGORY_ORDER: CosmeticCategory[] = [
  'cloaks',
  'wings',
  'hats',
  'back_items',
  'nametags',
  'pets',
  'other',
];

function getStaticCardImage(item: StoreCosmeticItem): string {
  // Always prefer lightweight static Frame-0 thumbnail so animated sprite sheets never load until 3D preview opens.
  if (item.thumbnailUrl) return item.thumbnailUrl;
  if (item.previewImageUrl) return item.previewImageUrl;
  if (!item.isAnimated && item.textureUrl) return item.textureUrl;
  return '';
}

function getFullCapeAssetUrl(item: StoreCosmeticItem): string {
  if (item.isAnimated && item.animationSpriteUrl) return item.animationSpriteUrl;
  return item.textureUrl ?? item.previewImageUrl ?? item.thumbnailUrl ?? '';
}

export function StorePage(_props: StorePageProps) {
  const {
    account,
    capabilities,
    navigate,
    startStoreCheckout,
    getCheckoutSessionStatus,
    refreshSession,
  } = usePlatform();

  const [activeCategory, setActiveCategory] = useState<StoreFilterCategory>('all');
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [busyCheckoutId, setBusyCheckoutId] = useState<string | null>(null);
  const [busyUnlockId, setBusyUnlockId] = useState<string | null>(null);
  const [unlockNotice, setUnlockNotice] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState<{
    itemId: string;
    itemName: string;
    checkoutUrl: string;
  } | null>(null);
  const [catalogOverride, setCatalogOverride] = useState<{
    tebexCheckoutConfigured: boolean;
    productAvailability: Record<string, boolean>;
    cosmeticBundles: StoreCosmeticBundleItem[];
    purchasableBadges: StoreBadgeCatalogItem[];
  } | null>(null);
  const [liveCosmetics, setLiveCosmetics] = useState<StoreCosmeticItem[]>([]);
  const [cosmeticsEnabled, setCosmeticsEnabled] = useState(true);
  const [returnBanner, setReturnBanner] = useState<{
    mode: 'returned' | 'cancelled';
    sessionId: string | null;
    session: TebexCheckoutSessionStatus | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [inspectedCape, setInspectedCape] = useState<StoreCosmeticItem | null>(null);
  const [inspectFrame, setInspectFrame] = useState<{idx: number; count: number}>({idx: 0, count: 1});

  const loadStoreData = useCallback(async () => {
    try {
      const [catalogRes, cosmeticsRes] = await Promise.all([
        fetch('/api/v1/store/catalog', {credentials: 'include'})
          .then((res) => (res.ok ? (res.json() as Promise<StoreCatalogResponse>) : null))
          .catch(() => null),
        fetch('/api/v1/store/cosmetics?summary=true', {credentials: 'include'})
          .then((res) =>
            res.ok
              ? (res.json() as Promise<{
                  cosmetics?: StoreCosmeticItem[];
                  enabled?: boolean;
                }>)
              : null,
          )
          .catch(() => null),
      ]);

      if (catalogRes && typeof catalogRes.tebexCheckoutConfigured === 'boolean') {
        setCatalogOverride({
          tebexCheckoutConfigured: catalogRes.tebexCheckoutConfigured,
          productAvailability: catalogRes.productAvailability ?? {},
          cosmeticBundles: Array.isArray(catalogRes.cosmeticBundles)
            ? catalogRes.cosmeticBundles
            : [],
          purchasableBadges: Array.isArray(catalogRes.purchasableBadges)
            ? catalogRes.purchasableBadges
            : [],
        });
      }
      if (cosmeticsRes) {
        setCosmeticsEnabled(cosmeticsRes.enabled !== false);
        setLiveCosmetics(Array.isArray(cosmeticsRes.cosmetics) ? cosmeticsRes.cosmetics : []);
      }
    } finally {
      setIsLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void loadStoreData();
  }, [loadStoreData]);

  useEffect(() => {
    if (!inspectedCape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setInspectedCape(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedCape]);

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

  const handleProductCheckout = async (productId: string, label: string) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);
    setUnlockNotice(null);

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

    setBusyCheckoutId(productId);
    const res = await startStoreCheckout(productId);
    setBusyCheckoutId(null);

    if (!res.ok || !res.checkoutUrl) {
      setCheckoutError(res.error ?? 'Unable to create Tebex checkout basket.');
      return;
    }

    setCheckoutSuccess({
      itemId: productId,
      itemName: label,
      checkoutUrl: res.checkoutUrl,
    });
    window.location.assign(res.checkoutUrl);
  };

  const handleBalanceUnlock = async (kind: 'cosmetic' | 'bundle', id: string) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);
    setUnlockNotice(null);

    if (!account) {
      navigate('account', 'overview', '', '?returnTo=/store');
      return;
    }
    if (!account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
      setCheckoutError(
        'Connect and verify your Minecraft: Java Edition account via Microsoft before unlocking store items.',
      );
      return;
    }

    setBusyUnlockId(id);
    const endpoint =
      kind === 'bundle'
        ? `/api/v1/store/cosmetics/bundles/${encodeURIComponent(id)}/purchase`
        : `/api/v1/store/cosmetics/${encodeURIComponent(id)}/purchase`;
    const res = await mapleApiRequest<{ok?: boolean; message?: string}>(endpoint, {
      method: 'POST',
    });
    setBusyUnlockId(null);

    if (!res.ok) {
      setCheckoutError(res.data.error ?? 'Unable to unlock item with account balance.');
      return;
    }

    setUnlockNotice(res.data.message ?? 'Item unlocked and synced to your verified Minecraft UUID.');
    await Promise.all([refreshSession(), loadStoreData()]);
  };

  const tebexConfigured =
    catalogOverride?.tebexCheckoutConfigured ?? capabilities.tebexCheckoutConfigured;
  const effectiveAvailability =
    catalogOverride?.productAvailability ?? capabilities.tebexProductAvailability;

  const publishedCosmetics = cosmeticsEnabled ? liveCosmetics : [];
  const cosmeticBundles = cosmeticsEnabled ? catalogOverride?.cosmeticBundles ?? [] : [];
  const purchasableBadges = catalogOverride?.purchasableBadges ?? [];

  const totalLiveCount =
    publishedCosmetics.length + cosmeticBundles.length + purchasableBadges.length;

  // Build dynamic category tabs strictly from real backend items — zero empty tabs
  const categoryTabs = useMemo(() => {
    const tabs: {id: StoreFilterCategory; label: string}[] = [{id: 'all', label: 'All'}];
    for (const cat of CATEGORY_ORDER) {
      if (publishedCosmetics.some((item) => item.category === cat)) {
        tabs.push({id: cat, label: COSMETIC_CATEGORY_LABELS[cat] ?? cat});
      }
    }
    if (cosmeticBundles.length > 0) {
      tabs.push({id: 'bundles', label: 'Bundles'});
    }
    if (purchasableBadges.length > 0) {
      tabs.push({id: 'badges', label: 'Badges'});
    }
    return tabs;
  }, [publishedCosmetics, cosmeticBundles.length, purchasableBadges.length]);

  useEffect(() => {
    if (!categoryTabs.some((t) => t.id === activeCategory)) {
      setActiveCategory('all');
    }
  }, [categoryTabs, activeCategory]);

  const filteredCosmetics =
    activeCategory === 'bundles' || activeCategory === 'badges'
      ? []
      : activeCategory === 'all'
        ? publishedCosmetics
        : publishedCosmetics.filter((item) => item.category === activeCategory);

  const visibleBundles =
    activeCategory === 'all' || activeCategory === 'bundles' ? cosmeticBundles : [];
  const visibleBadges =
    activeCategory === 'all' || activeCategory === 'badges' ? purchasableBadges : [];

  const ownedCosmeticSet = useMemo(
    () =>
      new Set((account?.ownedCosmetics ?? []).flatMap((c) => [c.cosmeticId, c.cosmeticName])),
    [account?.ownedCosmetics],
  );

  const openCape3D = (item: StoreCosmeticItem) => {
    setInspectFrame({
      idx: 0,
      count: item.isAnimated && item.animationMetadata ? item.animationMetadata.frameCount : 1,
    });
    setInspectedCape(item);
  };

  return (
    <section className="min-h-[calc(100vh-8rem)] py-10 sm:py-14">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Clean Minimal Header */}
        <div className="border-b border-slate-900/10 pb-7 dark:border-white/10">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </button>

          <div className="mt-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
                Store
              </h1>
              <p className="mt-1.5 max-w-xl text-sm text-slate-600 dark:text-[#A5A09B]">
                Cosmetics, capes, and bundles synced directly to your verified Minecraft UUID.
              </p>
            </div>

            {totalLiveCount > 0 && categoryTabs.length > 2 && (
              <div
                role="tablist"
                aria-label="Store categories"
                className="flex flex-wrap items-center gap-1 overflow-x-auto"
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
                      className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#E25303] text-white'
                          : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Checkout Return Verification Banner */}
        {returnBanner && (
          <div
            className={`mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs ${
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
                    ? 'Checkout was cancelled — no purchase completed.'
                    : returnBanner.session?.status === 'completed'
                      ? 'Payment verified and item delivered!'
                      : returnBanner.session?.status === 'refunded' ||
                          returnBanner.session?.status === 'disputed'
                        ? `Checkout session status: ${returnBanner.session.status}`
                        : returnBanner.loading
                          ? 'Verifying payment status…'
                          : 'Awaiting payment confirmation.'}
                </p>
                {returnBanner.error && <p className="mt-0.5 opacity-85">{returnBanner.error}</p>}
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
                  <span>Refresh</span>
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
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-950/45 dark:text-emerald-200"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
              <span>
                Checkout created for <strong>{checkoutSuccess.itemName}</strong>. Redirecting to
                Tebex…
              </span>
            </div>
            <a
              href={checkoutSuccess.checkoutUrl}
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              <span>Continue to Checkout</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {unlockNotice && (
          <div
            role="status"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-950/45 dark:text-emerald-200"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
              <span>{unlockNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setUnlockNotice(null)}
              className="rounded-md border border-current/25 px-2.5 py-1 text-[11px] font-semibold opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {checkoutError && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-500/35 dark:bg-rose-950/45 dark:text-rose-300"
          >
            <span>{checkoutError}</span>
            <button
              type="button"
              onClick={() => setCheckoutError(null)}
              className="rounded-md border border-current/25 px-2.5 py-1 text-[11px] font-semibold opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Loading State */}
        {isLoadingCatalog && (
          <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-80 rounded-2xl border border-slate-900/10 bg-white/70 p-5 dark:border-white/10 dark:bg-[#19191D]/70"
              >
                <div className="h-44 w-full rounded-xl bg-slate-900/5 dark:bg-white/5" />
                <div className="mt-4 h-4 w-1/3 rounded bg-slate-900/5 dark:bg-white/5" />
                <div className="mt-2 h-5 w-2/3 rounded bg-slate-900/5 dark:bg-white/5" />
                <div className="mt-6 h-9 w-full rounded-xl bg-slate-900/5 dark:bg-white/5" />
              </div>
            ))}
          </div>
        )}

        {/* Empty Catalog State */}
        {!isLoadingCatalog && totalLiveCount === 0 && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-900/10 bg-white text-slate-400 dark:border-white/10 dark:bg-[#19191D] dark:text-[#8C8680]">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
              No items are available right now.
            </h2>
            <p className="mt-1.5 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
              Published cosmetics and bundles will appear here as soon as they are released.
            </p>
          </div>
        )}

        {/* Published Cosmetics Grid */}
        {!isLoadingCatalog && filteredCosmetics.length > 0 && (
          <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredCosmetics.map((item) => {
              const isCape = item.category === 'cloaks';
              const owned = ownedCosmeticSet.has(item.id) || ownedCosmeticSet.has(item.slug);
              const tebexReady = Boolean(tebexConfigured && effectiveAvailability?.[item.id]);
              const isBusyUnlock = busyUnlockId === item.id;
              const isBusyCheckout = busyCheckoutId === item.id;
              const staticImg = getStaticCardImage(item);
              const metaParts = [
                COSMETIC_CATEGORY_LABELS[item.category] ?? item.category,
                isCape ? (item.isAnimated ? 'Animated Cape' : 'Cape') : null,
              ].filter(Boolean);

              return (
                <article
                  key={item.id}
                  className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-900/10 bg-white/95 transition-colors hover:border-[#E25303]/45 dark:border-white/10 dark:bg-[#19191D] dark:hover:border-[#E25303]/50"
                >
                  {/* Visual Preview Stage (Static Frame-0 only on card — loads 3D on click) */}
                  {isCape ? (
                    <button
                      type="button"
                      onClick={() => openCape3D(item)}
                      aria-label={`Preview ${item.name} in 3D`}
                      className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden border-b border-slate-900/10 bg-[radial-gradient(ellipse_at_center,#2B2320_0%,#16161B_68%,#101014_100%)] p-6 text-left transition-opacity dark:border-white/10"
                    >
                      {staticImg ? (
                        <img
                          src={staticImg}
                          alt={item.name}
                          loading="lazy"
                          decoding="async"
                          className="h-full max-h-40 w-auto object-contain [image-rendering:pixelated] drop-shadow-[0_12px_24px_rgba(0,0,0,0.5)] transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <Box className="h-8 w-8 text-[#8C8C94]" aria-hidden="true" />
                      )}
                      <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-lg border border-white/15 bg-[#101014]/90 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors group-hover:border-[#E25303]/60 group-hover:bg-[#E25303]">
                        <Box className="h-3 w-3" aria-hidden="true" />
                        <span>Preview 3D</span>
                      </span>
                    </button>
                  ) : (
                    <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden border-b border-slate-900/10 bg-slate-100/80 p-6 dark:border-white/10 dark:bg-[#141418]">
                      {staticImg ? (
                        <img
                          src={staticImg}
                          alt={item.name}
                          loading="lazy"
                          decoding="async"
                          className="h-full max-h-40 w-auto object-contain transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <Sparkles className="h-8 w-8 text-[#E25303]/70" aria-hidden="true" />
                      )}
                    </div>
                  )}

                  {/* Details */}
                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <p className="text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
                        {metaParts.join(' · ')}
                      </p>
                      <h2 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-white">
                        {item.name}
                      </h2>
                      {item.description && (
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                          {item.description}
                        </p>
                      )}
                    </div>

                    <div className="mt-5 space-y-3 border-t border-slate-900/[0.06] pt-4 dark:border-white/[0.08]">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="truncate text-[11px] text-slate-500 dark:text-[#8C8680]">
                          {item.compatibility}
                        </span>
                        <span className="shrink-0 whitespace-nowrap font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                          {item.priceShards > 0
                            ? `${item.priceShards.toLocaleString()} Leaf's`
                            : item.priceUsdCents
                              ? `$${(item.priceUsdCents / 100).toFixed(2)}`
                              : 'Available'}
                        </span>
                      </div>

                      {owned ? (
                        <div className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-950/35 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Owned</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          {item.priceShards > 0 && (
                            <button
                              type="button"
                              disabled={busyUnlockId !== null || busyCheckoutId !== null}
                              onClick={() => void handleBalanceUnlock('cosmetic', item.id)}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                            >
                              {isBusyUnlock ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <MapleShardIcon className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {isBusyUnlock
                                  ? 'Unlocking…'
                                  : `Unlock (${item.priceShards.toLocaleString()})`}
                              </span>
                            </button>
                          )}
                          {tebexReady && (
                            <button
                              type="button"
                              disabled={busyUnlockId !== null || busyCheckoutId !== null}
                              onClick={() => void handleProductCheckout(item.id, item.name)}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-white/15 dark:bg-[#141418] dark:text-white dark:hover:bg-[#202024]"
                            >
                              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {isBusyCheckout
                                  ? 'Opening…'
                                  : item.priceUsdCents
                                    ? `Buy $${(item.priceUsdCents / 100).toFixed(2)}`
                                    : 'Buy'}
                              </span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Real Cosmetic Bundles */}
        {!isLoadingCatalog && visibleBundles.length > 0 && (
          <div className="mt-12">
            <h2 className="border-b border-slate-900/10 pb-3 font-display text-lg font-bold text-slate-950 dark:border-white/10 dark:text-white">
              Bundles
            </h2>
            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleBundles.map((bundle) => {
                const isBusyCheckout = busyCheckoutId === bundle.id;
                const isBusyUnlock = busyUnlockId === bundle.id;
                const tebexReady = Boolean(
                  tebexConfigured && (bundle.checkoutEnabled || effectiveAvailability?.[bundle.id]),
                );
                return (
                  <article
                    key={bundle.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/10 dark:bg-[#19191D]"
                  >
                    <div>
                      <p className="text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
                        Bundle · {bundle.cosmeticIds.length} items
                      </p>
                      <h3 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-white">
                        {bundle.name}
                      </h3>
                      {bundle.description && (
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                          {bundle.description}
                        </p>
                      )}
                    </div>

                    <div className="mt-5 flex items-center gap-2 border-t border-slate-900/[0.06] pt-4 dark:border-white/[0.08]">
                      {bundle.priceShards > 0 && (
                        <button
                          type="button"
                          disabled={busyUnlockId !== null || busyCheckoutId !== null}
                          onClick={() => void handleBalanceUnlock('bundle', bundle.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                        >
                          {isBusyUnlock ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <MapleShardIcon className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isBusyUnlock
                              ? 'Unlocking…'
                              : `${bundle.priceShards.toLocaleString()} Leaf's`}
                          </span>
                        </button>
                      )}
                      {tebexReady && (
                        <button
                          type="button"
                          disabled={busyUnlockId !== null || busyCheckoutId !== null}
                          onClick={() => void handleProductCheckout(bundle.id, bundle.name)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-white/15 dark:bg-[#141418] dark:text-white"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {isBusyCheckout
                              ? 'Opening…'
                              : bundle.priceUsdCents
                                ? `Buy $${(bundle.priceUsdCents / 100).toFixed(2)}`
                                : 'Buy'}
                          </span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* Real Purchasable Badges */}
        {!isLoadingCatalog && visibleBadges.length > 0 && (
          <div className="mt-12">
            <h2 className="border-b border-slate-900/10 pb-3 font-display text-lg font-bold text-slate-950 dark:border-white/10 dark:text-white">
              Badges
            </h2>
            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleBadges.map((badge) => {
                const isBusyCheckout = busyCheckoutId === badge.id;
                const tebexReady = Boolean(
                  tebexConfigured && (badge.checkoutEnabled || effectiveAvailability?.[badge.id]),
                );
                return (
                  <article
                    key={badge.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/10 dark:bg-[#19191D]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-950 dark:text-white">
                          <EquippedBadgeEmblem
                            badge={{
                              id: badge.id,
                              name: badge.name,
                              iconAssetUrl: badge.iconAssetUrl,
                              previewImageUrl: badge.previewImageUrl,
                              eventName: badge.eventName,
                              associatedPartnerName: badge.associatedPartnerName,
                            }}
                            sizeClassName="h-6 w-6"
                          />
                          <span>{badge.name}</span>
                        </span>
                        {badge.priceUsdCents > 0 && (
                          <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                            ${(badge.priceUsdCents / 100).toFixed(2)}
                          </span>
                        )}
                      </div>
                      {badge.description && (
                        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                          {badge.description}
                        </p>
                      )}
                      {(badge.associatedPartnerName || badge.eventName) && (
                        <p className="mt-2 text-[11px] text-slate-500 dark:text-[#8C8680]">
                          {badge.associatedPartnerName
                            ? `Partner: ${badge.associatedPartnerName}`
                            : `Event: ${badge.eventName}`}
                          {badge.campaignDeadlineIso
                            ? ` · Ends ${new Date(badge.campaignDeadlineIso).toLocaleDateString()}`
                            : ''}
                        </p>
                      )}
                    </div>

                    {tebexReady && (
                      <div className="mt-5 border-t border-slate-900/[0.06] pt-4 dark:border-white/[0.08]">
                        <button
                          type="button"
                          disabled={busyCheckoutId !== null}
                          onClick={() => void handleProductCheckout(badge.id, `${badge.name} Badge`)}
                          className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isBusyCheckout ? 'Opening…' : 'Buy Badge'}</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Interactive 3D Cape Preview Modal */}
      {inspectedCape && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`3D preview of ${inspectedCape.name}`}
          onClick={() => setInspectedCape(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#16161B] text-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#F09A5A]">
                  {COSMETIC_CATEGORY_LABELS[inspectedCape.category] ?? inspectedCape.category}
                  {inspectedCape.isAnimated ? ' · Animated' : ' · Static'}
                </p>
                <h2 className="truncate font-display text-base font-bold text-white">
                  {inspectedCape.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInspectedCape(null)}
                aria-label="Close 3D preview"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/12 text-[#A5A09B] transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4">
              <Cape3DViewer
                src={getFullCapeAssetUrl(inspectedCape)}
                title={inspectedCape.name}
                animationMetadata={inspectedCape.animationMetadata ?? null}
                skinUsername={account?.linkedMinecraft?.currentUsername ?? null}
                initialAngle="back"
                autoPlay={true}
                showFlatSheetToggle={true}
                onFrameChange={(idx, count) => setInspectFrame({idx, count})}
              />

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1">
                <div className="text-xs text-[#A5A09B]">
                  <span className="font-mono text-[#D2CCC6]">
                    {inspectedCape.isAnimated && inspectedCape.animationMetadata
                      ? `${inspectedCape.animationMetadata.frameWidth}×${inspectedCape.animationMetadata.frameHeight} · Frame ${inspectFrame.idx + 1}/${inspectFrame.count} · ${computeCapeFps(inspectedCape.animationMetadata.frameTimeMs)} FPS`
                      : 'PNG Cape · Drag to orbit · Scroll or pinch to zoom'}
                  </span>
                </div>

                {ownedCosmeticSet.has(inspectedCape.id) ||
                ownedCosmeticSet.has(inspectedCape.slug) ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Owned</span>
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    {inspectedCape.priceShards > 0 && (
                      <button
                        type="button"
                        disabled={busyUnlockId !== null || busyCheckoutId !== null}
                        onClick={() => void handleBalanceUnlock('cosmetic', inspectedCape.id)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                      >
                        <MapleShardIcon className="h-3.5 w-3.5" />
                        <span>Unlock ({inspectedCape.priceShards.toLocaleString()})</span>
                      </button>
                    )}
                    {Boolean(tebexConfigured && effectiveAvailability?.[inspectedCape.id]) && (
                      <button
                        type="button"
                        disabled={busyUnlockId !== null || busyCheckoutId !== null}
                        onClick={() =>
                          void handleProductCheckout(inspectedCape.id, inspectedCape.name)
                        }
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-white/20 disabled:opacity-60"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {inspectedCape.priceUsdCents
                            ? `Buy $${(inspectedCape.priceUsdCents / 100).toFixed(2)}`
                            : 'Buy'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
