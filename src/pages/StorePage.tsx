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
import {Cape3DViewer} from '../components/Cape3DViewer';
import {EquippedBadgeEmblem} from '../components/MaplePlusBadge';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {ExternalLinkType} from '../config/site';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import {sanitizeCustomerCosmeticDescription} from '../lib/capeLoader';
import {fetchPublicStoreCosmeticsSummary} from '../lib/publicStoreCatalog';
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
  // Always prefer lightweight static thumbnail so animated files only load when 3D preview opens.
  if (item.thumbnailUrl) return item.thumbnailUrl;
  if (item.previewImageUrl) return item.previewImageUrl;
  if (!item.isAnimated && item.textureUrl) return item.textureUrl;
  return '';
}

function getCapeAssetCandidates(item: StoreCosmeticItem): {
  primary: string;
  fallbacks: string[];
} {
  // Never fall back to cropped card thumbnails (10x16) for 3D UV cape rendering;
  // only real full cape texture / animation URLs belong on the 3D character.
  const ordered = [
    item.isAnimated ? item.animationSpriteUrl : null,
    item.textureUrl,
    item.animationSpriteUrl,
  ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
  const unique = Array.from(new Set(ordered));
  return {
    primary: unique[0] ?? '',
    fallbacks: unique.slice(1),
  };
}

export function StorePage(_props: StorePageProps) {
  const {
    account,
    capabilities,
    navigate,
    startStoreCheckout,
    getCheckoutSessionStatus,
    refreshSession,
    equipCosmetic,
  } = usePlatform();

  const [activeCategory, setActiveCategory] = useState<StoreFilterCategory>('all');
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [busyCheckoutId, setBusyCheckoutId] = useState<string | null>(null);
  const [busyUnlockId, setBusyUnlockId] = useState<string | null>(null);
  const [busyEquipId, setBusyEquipId] = useState<string | null>(null);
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

  const loadStoreData = useCallback(async () => {
    try {
      const [catalogRes, cosmeticsRes] = await Promise.all([
        fetch('/api/v1/store/catalog', {credentials: 'include'})
          .then((res) => (res.ok ? (res.json() as Promise<StoreCatalogResponse>) : null))
          .catch(() => null),
        fetchPublicStoreCosmeticsSummary(),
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
        setCosmeticsEnabled(cosmeticsRes.enabled);
        setLiveCosmetics(cosmeticsRes.cosmetics);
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
      setCheckoutError('Link your Minecraft account first to purchase items from the store.');
      return;
    }

    setBusyCheckoutId(productId);
    const res = await startStoreCheckout(productId);
    setBusyCheckoutId(null);

    if (!res.ok || !res.checkoutUrl) {
      setCheckoutError(res.error ?? 'Unable to start checkout. Please try again.');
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
      setCheckoutError('Link your Minecraft account first to unlock store items.');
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
      setCheckoutError(res.data.error ?? 'Unable to unlock this item right now.');
      return;
    }

    setUnlockNotice('Item unlocked and ready to equip.');
    await Promise.all([refreshSession(), loadStoreData()]);
  };

  const handleToggleEquip = async (item: StoreCosmeticItem, nextEquipped: boolean) => {
    setCheckoutError(null);
    setUnlockNotice(null);
    setBusyEquipId(item.id);
    const res = await equipCosmetic(item.id, nextEquipped);
    setBusyEquipId(null);
    if (!res.ok) {
      setCheckoutError(res.error ?? 'Could not update equipped item right now.');
      return;
    }
    setUnlockNotice(nextEquipped ? `${item.name} equipped.` : `${item.name} unequipped.`);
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

  const ownedCosmeticMap = useMemo(() => {
    const map = new Map<string, {equipped: boolean}>();
    for (const entry of account?.ownedCosmetics ?? []) {
      const value = {equipped: Boolean(entry.equipped)};
      map.set(entry.cosmeticId, value);
      if (entry.cosmeticName) map.set(entry.cosmeticName, value);
    }
    return map;
  }, [account?.ownedCosmetics]);

  const openCape3D = (item: StoreCosmeticItem) => {
    setInspectedCape(item);
  };

  useEffect(() => {
    if (!inspectedCape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setInspectedCape(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedCape]);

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
                Capes, cosmetics, and bundles for your Maple Client character.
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
                Checkout ready for <strong>{checkoutSuccess.itemName}</strong>. Redirecting to
                checkout…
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
              const ownedRecord =
                ownedCosmeticMap.get(item.id) ?? ownedCosmeticMap.get(item.slug) ?? null;
              const owned = ownedRecord !== null;
              const equipped = Boolean(ownedRecord?.equipped);
              const tebexReady = Boolean(tebexConfigured && effectiveAvailability?.[item.id]);
              const isBusyUnlock = busyUnlockId === item.id;
              const isBusyCheckout = busyCheckoutId === item.id;
              const isBusyEquip = busyEquipId === item.id;
              const staticImg = getStaticCardImage(item);
              const cleanDescription = sanitizeCustomerCosmeticDescription(item.description);
              const metaParts = [
                COSMETIC_CATEGORY_LABELS[item.category] ?? item.category,
                isCape && item.isAnimated ? 'Animated' : null,
              ].filter(Boolean);

              return (
                <article
                  key={item.id}
                  className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-900/10 bg-white/95 transition-colors hover:border-[#E25303]/45 dark:border-white/10 dark:bg-[#19191D] dark:hover:border-[#E25303]/50"
                >
                  {/* Visual Preview Stage (lightweight static preview — opens full 3D on click) */}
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
                          referrerPolicy="no-referrer"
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
                          referrerPolicy="no-referrer"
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
                      {cleanDescription && (
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                          {cleanDescription}
                        </p>
                      )}
                    </div>

                    <div className="mt-5 space-y-3 border-t border-slate-900/[0.06] pt-4 dark:border-white/[0.08]">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="truncate text-[11px] font-medium text-slate-500 dark:text-[#9A948E]">
                          {owned ? (equipped ? 'Equipped' : 'Owned') : 'Available'}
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
                        <button
                          type="button"
                          disabled={isBusyEquip}
                          onClick={() => void handleToggleEquip(item, !equipped)}
                          className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
                            equipped
                              ? 'border-emerald-500/35 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-400/35 dark:bg-emerald-950/35 dark:text-emerald-300 dark:hover:bg-emerald-950/55'
                              : 'border-[#E25303]/35 bg-[#E25303] text-white hover:bg-[#C74602]'
                          }`}
                        >
                          {isBusyEquip ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : equipped ? (
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : null}
                          <span>
                            {isBusyEquip ? 'Updating…' : equipped ? 'Equipped' : 'Equip'}
                          </span>
                        </button>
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

      {/* Interactive 3D Cape Showcase Modal */}
      {inspectedCape && (() => {
        const assets = getCapeAssetCandidates(inspectedCape);
        const cleanDesc = sanitizeCustomerCosmeticDescription(inspectedCape.description);
        const ownedRecord =
          ownedCosmeticMap.get(inspectedCape.id) ??
          ownedCosmeticMap.get(inspectedCape.slug) ??
          null;
        const owned = ownedRecord !== null;
        const equipped = Boolean(ownedRecord?.equipped);
        const isBusyEquip = busyEquipId === inspectedCape.id;
        const isBusyUnlock = busyUnlockId === inspectedCape.id;
        const isBusyCheckout = busyCheckoutId === inspectedCape.id;
        const tebexReady = Boolean(tebexConfigured && effectiveAvailability?.[inspectedCape.id]);
        const categoryText =
          COSMETIC_CATEGORY_LABELS[inspectedCape.category] ?? inspectedCape.category;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${inspectedCape.name} preview`}
            onClick={() => setInspectedCape(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#151419] text-white shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#F09A5A]">
                    {categoryText}
                    {inspectedCape.isAnimated ? ' · Animated' : ''}
                  </p>
                  <h2 className="truncate font-display text-base font-bold text-white">
                    {inspectedCape.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedCape(null)}
                  aria-label="Close preview"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/12 text-[#B5AFA9] transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_280px]">
                {/* Generous 3D Preview Stage */}
                <div className="p-3 sm:p-4">
                  <Cape3DViewer
                    src={assets.primary}
                    fallbackSrcs={assets.fallbacks}
                    title={inspectedCape.name}
                    animationMetadata={inspectedCape.animationMetadata ?? null}
                    linkedMinecraft={
                      account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft
                        ? {
                            uuid: account.linkedMinecraft.minecraftUuid,
                            username: account.linkedMinecraft.currentUsername,
                          }
                        : null
                    }
                    initialAngle="back"
                    autoPlay={true}
                    showFlatSheetToggle={false}
                    showDiagnostics={false}
                  />
                  <p className="mt-2.5 px-1 text-center text-[11px] text-[#9A948E]">
                    Drag to rotate · Scroll to zoom
                  </p>
                </div>

                {/* Clean Customer Product Panel */}
                <aside className="flex flex-col justify-between gap-5 border-t border-white/10 bg-[#111015] p-5 lg:border-t-0 lg:border-l">
                  <div className="space-y-4">
                    <div>
                      <p className="text-[11px] font-medium text-[#F09A5A]">
                        {owned ? (equipped ? 'Equipped' : 'Owned') : 'Available'}
                      </p>
                      <h3 className="mt-1 font-display text-xl font-bold text-white">
                        {inspectedCape.name}
                      </h3>
                      {cleanDesc && (
                        <p className="mt-2 text-sm leading-relaxed text-[#C7C2BC]">
                          {cleanDesc}
                        </p>
                      )}
                    </div>

                    <div className="border-t border-white/10 pt-4">
                      <p className="text-[11px] text-[#9A948E]">Price</p>
                      <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-white">
                        {inspectedCape.priceShards > 0
                          ? `${inspectedCape.priceShards.toLocaleString()} Leaf's`
                          : inspectedCape.priceUsdCents
                            ? `$${(inspectedCape.priceUsdCents / 100).toFixed(2)}`
                            : 'Available'}
                      </p>
                      {inspectedCape.priceShards > 0 && inspectedCape.priceUsdCents && tebexReady ? (
                        <p className="mt-0.5 text-xs text-[#9A948E] tabular-nums">
                          or ${(inspectedCape.priceUsdCents / 100).toFixed(2)}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {owned ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusyEquip}
                          onClick={() => void handleToggleEquip(inspectedCape, !equipped)}
                          className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors disabled:opacity-60 ${
                            equipped
                              ? 'border border-emerald-400/35 bg-emerald-950/45 text-emerald-200 hover:bg-emerald-950/65'
                              : 'bg-[#E25303] text-white hover:bg-[#C74602]'
                          }`}
                        >
                          {isBusyEquip ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : equipped ? (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          ) : null}
                          <span>
                            {isBusyEquip ? 'Updating…' : equipped ? 'Equipped' : 'Equip Cape'}
                          </span>
                        </button>
                        <p className="text-center text-[11px] text-[#9A948E]">
                          {equipped
                            ? 'Click to remove from your character.'
                            : 'Wear this cape in Maple Client.'}
                        </p>
                      </>
                    ) : (
                      <>
                        {inspectedCape.priceShards > 0 && (
                          <button
                            type="button"
                            disabled={busyUnlockId !== null || busyCheckoutId !== null}
                            onClick={() => void handleBalanceUnlock('cosmetic', inspectedCape.id)}
                            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                          >
                            {isBusyUnlock ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <MapleShardIcon className="h-4 w-4" />
                            )}
                            <span>
                              {isBusyUnlock
                                ? 'Unlocking…'
                                : `Unlock (${inspectedCape.priceShards.toLocaleString()})`}
                            </span>
                          </button>
                        )}
                        {tebexReady && (
                          <button
                            type="button"
                            disabled={busyUnlockId !== null || busyCheckoutId !== null}
                            onClick={() =>
                              void handleProductCheckout(inspectedCape.id, inspectedCape.name)
                            }
                            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white/20 disabled:opacity-60"
                          >
                            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {isBusyCheckout
                                ? 'Opening…'
                                : inspectedCape.priceUsdCents
                                  ? `Buy $${(inspectedCape.priceUsdCents / 100).toFixed(2)}`
                                  : 'Buy Now'}
                            </span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </aside>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
