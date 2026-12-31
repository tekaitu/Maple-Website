import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  ExternalLink,
  Gift,
  Loader2,
  RefreshCw,
  Search,
  Share2,
  ShoppingBag,
  ShoppingCart,
  Tag,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {COSMETIC_CATEGORY_LABELS, type CosmeticCategory} from '../../shared/bbmodel';
import {
  evaluateCosmeticDistributionState,
  type CosmeticDistributionStateDto,
} from '../../shared/cosmeticManagement';
import type {StoreCategorySlug} from '../../shared/storeSurface';
import {Cape3DViewer} from '../components/Cape3DViewer';
import {EquippedBadgeEmblem} from '../components/MaplePlusBadge';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {AnimatedCapeCardPreview} from '../components/store/AnimatedCapeCardPreview';
import {CosmeticHoverSkinPreview} from '../components/store/CosmeticHoverSkinPreview';
import {CurrencySwitcherPopover} from '../components/store/CurrencySwitcherPopover';
import {GiftCosmeticModal} from '../components/store/GiftCosmeticModal';
import {
  DEFAULT_STORE_BAR_CATEGORIES,
  STORE_CATEGORY_BAR_LABELS,
  StoreCategoryBar,
  type StoreCategoryBarItem,
} from '../components/store/StoreCategoryBar';
import {StoreFilterBar} from '../components/store/StoreFilterBar';
import type {StoreHeaderNavItem} from '../components/store/StoreHeader';
import {StoreProductImage} from '../components/store/StoreProductImage';
import {ExternalLinkType} from '../config/site';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import {useStoreCart} from '../context/StoreCartContext';
import {useStoreCurrency} from '../context/StoreCurrencyContext';
import {
  DEFAULT_STORE_FILTERS,
  filterAndSortStoreCosmetics,
  hasAnyActiveStoreFilter,
  matchesStoreSearchQuery,
  type StoreCatalogFilterState,
} from '../lib/storeCatalogFilters';
import {
  resolveStoreCapePreviewSources,
  sanitizeCustomerCosmeticDescription,
} from '../lib/capeLoader';
import {
  clearPublicStoreCosmeticsCache,
  fetchPublicStoreCatalog,
  fetchPublicStoreCosmeticDetail,
  fetchPublicStoreCosmeticsSummary,
} from '../lib/publicStoreCatalog';
import {buildStorePath} from '../lib/router';
import {getStoreAccountSignInUrl, isCurrentSurfaceStore} from '../lib/surface';
import type {
  StoreBadgeCatalogItem,
  StoreCosmeticBundleItem,
  StoreCosmeticItem,
  TebexCheckoutSessionStatus,
} from '../types/platform';

interface StorePageProps {
  onExternalAction?: (type: ExternalLinkType) => void;
  onNavItemsChange?: (items: StoreHeaderNavItem[]) => void;
  onActiveCategoryChange?: (category: StoreCategorySlug) => void;
}

const CATEGORY_ORDER: CosmeticCategory[] = [
  'cloaks',
  'wings',
  'hats',
  'back_items',
  'nametags',
  'pets',
  'other',
];

const SAVED_ITEMS_STORAGE_KEY = 'maple.store.savedCosmetics';
const SHORT_DESC_CHAR_LIMIT = 160;

function loadSavedCosmeticIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_ITEMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
  } catch {
    return [];
  }
}

function persistSavedCosmeticIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SAVED_ITEMS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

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
  // only real full cape texture / animation URLs (plus same-origin published proxy)
  // belong on the 3D character.
  const resolved = resolveStoreCapePreviewSources({
    id: item.id,
    slug: item.slug,
    isPublished: true,
    isAnimated: item.isAnimated,
    animationSpriteUrl: item.animationSpriteUrl,
    textureUrl: item.textureUrl,
    thumbnailUrl: item.thumbnailUrl,
    previewImageUrl: item.previewImageUrl,
  });
  return {
    primary: resolved.src,
    fallbacks: resolved.fallbackSrcs,
  };
}

function formatPriceLabel(
  priceShards: number,
  priceUsdCents: number | null,
  formatUsd: (cents: number) => string,
): string | null {
  if (priceShards > 0) return `${priceShards.toLocaleString()} Shards`;
  if (priceUsdCents && priceUsdCents > 0) return formatUsd(priceUsdCents);
  return null;
}

function formatReleaseDate(iso?: string): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function StorePage({onNavItemsChange, onActiveCategoryChange}: StorePageProps) {
  const {
    route,
    isStoreSurface,
    account,
    capabilities,
    navigate,
    navigateStore,
    startStoreCheckout,
    getCheckoutSessionStatus,
    refreshSession,
    equipCosmetic,
  } = usePlatform();
  const {addItem: addCartItem, isInCart, openCart, totalCount} = useStoreCart();

  const onDedicatedDomain = isStoreSurface || isCurrentSurfaceStore();
  const activeCategory: StoreCategorySlug = route.storeCategory ?? 'all';
  const activeItemSlug = route.storeItemSlug ?? null;

  const {formatUsdCents} = useStoreCurrency();
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [catalogLoadError, setCatalogLoadError] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<StoreCosmeticItem | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<'not_found' | 'network' | null>(null);
  const [detailPreviewMode, setDetailPreviewMode] = useState<'3d' | 'image'>('3d');
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const [modelLoadError, setModelLoadError] = useState<string | null>(null);
  const [modelRetryCount, setModelRetryCount] = useState(0);
  const [descExpanded, setDescExpanded] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>(() => loadSavedCosmeticIds());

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
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [giftTarget, setGiftTarget] = useState<StoreCosmeticItem | null>(null);
  const [catalogFilters, setCatalogFilters] = useState<StoreCatalogFilterState>(
    DEFAULT_STORE_FILTERS,
  );

  const toggleSavedItem = useCallback((id: string) => {
    setSavedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      persistSavedCosmeticIds(next);
      return next;
    });
  }, []);

  const handleCopyProductLink = useCallback(async (slug: string) => {
    const sharePath = buildStorePath('all', slug, onDedicatedDomain);
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${sharePath}` : sharePath;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  }, [onDedicatedDomain]);

  const loadStoreData = useCallback(async (options: {forceRefresh?: boolean} = {}) => {
    setCatalogLoadError(null);
    if (options.forceRefresh) {
      clearPublicStoreCosmeticsCache();
    }
    try {
      const [catalogRes, cosmeticsRes] = await Promise.all([
        fetchPublicStoreCatalog({forceRefresh: options.forceRefresh}),
        fetchPublicStoreCosmeticsSummary({forceRefresh: options.forceRefresh}),
      ]);

      if (!catalogRes && !cosmeticsRes) {
        setCatalogLoadError('Unable to load the store catalog right now. Please try again.');
        return;
      }

      if (catalogRes) {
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
    } catch {
      setCatalogLoadError('Unable to load the store catalog right now. Please try again.');
    } finally {
      setIsLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void loadStoreData();
  }, [loadStoreData]);

  // Reset per-product transient UI when navigating between products
  useEffect(() => {
    setDescExpanded(false);
    setCopiedLink(false);
    setDetailPreviewMode('3d');
    setCheckoutError(null);
    setUnlockNotice(null);
    setCheckoutSuccess(null);
  }, [activeItemSlug]);

  // Load single product detail when viewing /item/:slug directly or on navigation.
  useEffect(() => {
    if (!activeItemSlug) {
      setDetailItem(null);
      setDetailError(null);
      setIsLoadingDetail(false);
      setIsLoadingModel(false);
      setModelLoadError(null);
      return;
    }

    const fromList = liveCosmetics.find(
      (item) => item.slug === activeItemSlug || item.id === activeItemSlug,
    );
    if (fromList) {
      setDetailItem(fromList);
      setDetailError(null);
      setIsLoadingDetail(false);
      // For non-cape cosmetics, hydrate the real .bbmodel on demand for interactive 3D character preview
      if (fromList.category !== 'cloaks' && !fromList.bbmodel) {
        let cancelledModel = false;
        setIsLoadingModel(true);
        setModelLoadError(null);
        void fetchPublicStoreCosmeticDetail(fromList.slug, {includeModel: true}).then((res) => {
          if (cancelledModel) return;
          setIsLoadingModel(false);
          if (res.ok && res.cosmetic.bbmodel) {
            setModelLoadError(null);
            setDetailItem((prev) =>
              prev && prev.id === res.cosmetic.id ? res.cosmetic : prev,
            );
          } else {
            setModelLoadError(
              res.ok ? 'No 3D model file is available for this item.' : 'Could not load the 3D model.',
            );
          }
        });
        return () => {
          cancelledModel = true;
        };
      }
      setIsLoadingModel(false);
      setModelLoadError(null);
      return;
    }

    let cancelled = false;
    setIsLoadingDetail(true);
    setDetailError(null);
    setIsLoadingModel(false);
    setModelLoadError(null);
    void fetchPublicStoreCosmeticDetail(activeItemSlug).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setDetailItem(res.cosmetic);
        setDetailError(null);
        setIsLoadingDetail(false);
        if (res.cosmetic.category !== 'cloaks' && !res.cosmetic.bbmodel) {
          setIsLoadingModel(true);
          void fetchPublicStoreCosmeticDetail(res.cosmetic.slug, {includeModel: true}).then(
            (modelRes) => {
              if (cancelled) return;
              setIsLoadingModel(false);
              if (modelRes.ok && modelRes.cosmetic.bbmodel) {
                setModelLoadError(null);
                setDetailItem((prev) =>
                  prev && prev.id === modelRes.cosmetic.id ? modelRes.cosmetic : prev,
                );
              } else {
                setModelLoadError(
                  modelRes.ok
                    ? 'No 3D model file is available for this item.'
                    : 'Could not load the 3D model.',
                );
              }
            },
          );
        }
      } else {
        setDetailItem(null);
        setDetailError(res.status === 404 ? 'not_found' : 'network');
        setIsLoadingDetail(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeItemSlug, liveCosmetics, modelRetryCount]);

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
        await Promise.all([refreshSession(), loadStoreData({forceRefresh: true})]);
      }
      return res.session;
    },
    [getCheckoutSessionStatus, refreshSession, loadStoreData],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkoutParam = params.get('checkout');
    const sessionParam = params.get('session');
    const pathMode = route.storeCheckoutState ?? null;
    const mode: 'returned' | 'cancelled' | null =
      pathMode ??
      (checkoutParam === 'cancelled'
        ? 'cancelled'
        : checkoutParam === 'returned'
          ? 'returned'
          : null);
    if (!mode) return;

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
  }, [checkSessionStatus, route.storeCheckoutState]);

  const redirectToSignIn = useCallback(() => {
    const returnPath = activeItemSlug
      ? buildStorePath('all', activeItemSlug, onDedicatedDomain)
      : buildStorePath(activeCategory, undefined, onDedicatedDomain);
    if (onDedicatedDomain) {
      window.location.assign(getStoreAccountSignInUrl(returnPath));
      return;
    }
    navigate('account', 'overview', '', `?returnTo=${encodeURIComponent(returnPath)}`);
  }, [activeCategory, activeItemSlug, navigate, onDedicatedDomain]);

  const handleProductCheckout = async (productId: string, label: string) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);
    setUnlockNotice(null);

    if (!account) {
      redirectToSignIn();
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
      redirectToSignIn();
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
    await Promise.all([refreshSession(), loadStoreData({forceRefresh: true})]);
  };

  const getDistributionState = useCallback(
    (item: StoreCosmeticItem, owned: boolean): CosmeticDistributionStateDto => {
      if (item.distributionState && item.distributionState.mode === 'owned' && owned) {
        return item.distributionState as CosmeticDistributionStateDto;
      }
      return evaluateCosmeticDistributionState(
        {
          ...item,
          createdAtIso: undefined,
        } as Parameters<typeof evaluateCosmeticDistributionState>[0],
        {
          authenticated: Boolean(account),
          role: account?.role ?? null,
          minecraftVerified: Boolean(account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft),
          minecraftUuid: account?.linkedMinecraft?.minecraftUuid ?? null,
          maplePlusActive: Boolean(account?.maplePlusActive),
          owned,
        },
      );
    },
    [account],
  );

  const handleFreeClaim = async (item: StoreCosmeticItem) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);
    setUnlockNotice(null);

    if (!account) {
      redirectToSignIn();
      return;
    }
    const requireMc = item.activeClaimCampaign
      ? item.activeClaimCampaign.requireVerifiedMinecraft
      : item.claimRequireVerifiedMc !== false;
    if (requireMc && !account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
      setCheckoutError('Link and verify your Minecraft account via Microsoft first to claim this item.');
      return;
    }

    setBusyUnlockId(item.id);
    const res = await mapleApiRequest<{ok?: boolean; message?: string; error?: string}>(
      `/api/v1/store/cosmetics/${encodeURIComponent(item.id)}/claim`,
      {
        method: 'POST',
        body: JSON.stringify(
          item.activeClaimCampaign?.id ? {campaignId: item.activeClaimCampaign.id} : {},
        ),
      },
    );
    setBusyUnlockId(null);

    if (!res.ok) {
      setCheckoutError(res.data.error ?? 'Unable to claim this cosmetic right now.');
      return;
    }

    setUnlockNotice(res.data.message ?? `${item.name} claimed for free and ready to equip!`);
    await Promise.all([refreshSession(), loadStoreData({forceRefresh: true})]);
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
  const categoryTabs = useMemo<StoreHeaderNavItem[]>(() => {
    const tabs: StoreHeaderNavItem[] = [{id: 'all', label: 'All'}];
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

  const storeBarCategories = useMemo<StoreCategoryBarItem[]>(() => {
    const items = [...DEFAULT_STORE_BAR_CATEGORIES];
    if (publishedCosmetics.some((item) => item.category === 'other')) {
      const insertIdx = items.findIndex((i) => i.id === 'badges');
      const customItem: StoreCategoryBarItem = {
        id: 'other',
        label: STORE_CATEGORY_BAR_LABELS.other,
        title: COSMETIC_CATEGORY_LABELS.other,
      };
      if (insertIdx >= 0) items.splice(insertIdx, 0, customItem);
      else items.push(customItem);
    }
    return items;
  }, [publishedCosmetics]);

  useEffect(() => {
    onNavItemsChange?.(categoryTabs);
  }, [categoryTabs, onNavItemsChange]);

  useEffect(() => {
    onActiveCategoryChange?.(activeCategory);
  }, [activeCategory, onActiveCategoryChange]);

  // Keep explicit category slug so landing directly on an empty category shows a proper empty state
  const effectiveCategory: StoreCategorySlug = activeCategory;
  const isCategoryEmpty =
    !isLoadingCatalog &&
    !catalogLoadError &&
    effectiveCategory !== 'all' &&
    (totalLiveCount === 0 || !categoryTabs.some((t) => t.id === effectiveCategory));

  // Key ownership strictly by canonical cosmetic ID (never display name, which can collide).
  const ownedCosmeticMap = useMemo(() => {
    const map = new Map<string, {equipped: boolean}>();
    for (const entry of account?.ownedCosmetics ?? []) {
      map.set(entry.cosmeticId, {equipped: Boolean(entry.equipped)});
    }
    return map;
  }, [account?.ownedCosmetics]);

  const ownedBadgeIds = useMemo(() => {
    const set = new Set<string>();
    for (const badge of account?.badges ?? []) {
      set.add(badge.id);
    }
    return set;
  }, [account?.badges]);

  const getOwnedRecord = useCallback(
    (item: StoreCosmeticItem): {equipped: boolean} | null =>
      ownedCosmeticMap.get(item.id) ?? ownedCosmeticMap.get(item.slug) ?? null,
    [ownedCosmeticMap],
  );

  const categoryCosmetics =
    effectiveCategory === 'bundles' || effectiveCategory === 'badges'
      ? []
      : effectiveCategory === 'all'
        ? publishedCosmetics
        : publishedCosmetics.filter(
            (item) => (item.category as StoreCategorySlug) === effectiveCategory,
          );

  const filteredCosmetics = useMemo(
    () =>
      filterAndSortStoreCosmetics(categoryCosmetics, catalogFilters, (item) => {
        const owned = getOwnedRecord(item) !== null;
        const dist = getDistributionState(item, owned);
        const tebexReady = Boolean(tebexConfigured && effectiveAvailability?.[item.id]);
        return {
          owned,
          isFreeOrClaimable: dist.isFreeDisplay || dist.mode === 'free_claim',
          canPurchase: item.priceShards > 0 || tebexReady,
          categoryLabel: COSMETIC_CATEGORY_LABELS[item.category] ?? item.category,
        };
      }),
    [
      categoryCosmetics,
      catalogFilters,
      effectiveAvailability,
      getDistributionState,
      getOwnedRecord,
      tebexConfigured,
    ],
  );

  const rawVisibleBundles =
    effectiveCategory === 'all' || effectiveCategory === 'bundles' ? cosmeticBundles : [];
  const rawVisibleBadges =
    effectiveCategory === 'all' || effectiveCategory === 'badges' ? purchasableBadges : [];

  const visibleBundles = useMemo(
    () =>
      rawVisibleBundles.filter((bundle) => {
        if (!matchesStoreSearchQuery(catalogFilters.query, [bundle.name, bundle.description, 'bundle'])) {
          return false;
        }
        if (
          catalogFilters.animatedOnly ||
          catalogFilters.customisableOnly ||
          catalogFilters.freeOnly ||
          catalogFilters.onSaleOnly ||
          catalogFilters.colour !== null
        ) {
          return false;
        }
        if (
          catalogFilters.season &&
          !matchesStoreSearchQuery(catalogFilters.season, [bundle.name, bundle.description])
        ) {
          return false;
        }
        if (
          catalogFilters.event &&
          !matchesStoreSearchQuery(catalogFilters.event.replace(/_/g, ' '), [
            bundle.name,
            bundle.description,
          ])
        ) {
          return false;
        }
        if (catalogFilters.availableOnly) {
          const allOwned =
            bundle.cosmeticIds.length > 0 &&
            bundle.cosmeticIds.every((cid) => ownedCosmeticMap.has(cid));
          if (allOwned) return false;
        }
        return true;
      }),
    [rawVisibleBundles, catalogFilters, ownedCosmeticMap],
  );

  const visibleBadges = useMemo(
    () =>
      rawVisibleBadges.filter((badge) => {
        if (
          !matchesStoreSearchQuery(catalogFilters.query, [
            badge.name,
            badge.description,
            badge.eventName,
            badge.associatedPartnerName,
            'badge',
          ])
        ) {
          return false;
        }
        if (
          catalogFilters.animatedOnly ||
          catalogFilters.customisableOnly ||
          catalogFilters.freeOnly ||
          catalogFilters.onSaleOnly ||
          catalogFilters.colour !== null
        ) {
          return false;
        }
        if (
          catalogFilters.season &&
          !matchesStoreSearchQuery(catalogFilters.season, [
            badge.name,
            badge.description,
            badge.eventName,
          ])
        ) {
          return false;
        }
        if (
          catalogFilters.event &&
          !matchesStoreSearchQuery(catalogFilters.event.replace(/_/g, ' '), [
            badge.name,
            badge.description,
            badge.eventName,
          ])
        ) {
          return false;
        }
        if (catalogFilters.availableOnly && ownedBadgeIds.has(badge.id)) {
          return false;
        }
        return true;
      }),
    [rawVisibleBadges, catalogFilters, ownedBadgeIds],
  );

  const visibleResultCount =
    filteredCosmetics.length + visibleBundles.length + visibleBadges.length;
  const hasActiveSearchOrFilters = hasAnyActiveStoreFilter(catalogFilters);

  // Clean 404 for blocked routes on store.mapleclient.net (e.g., /staff, /admin)
  if (route.storeBlocked === 'not_found') {
    return (
      <section className="flex min-h-[65vh] flex-col items-center justify-center px-4 py-20 text-center">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          Page not found
        </h1>
        <p className="mt-2 max-w-sm text-sm text-slate-600 dark:text-[#A5A09B]">
          This page does not exist on the Maple Store.
        </p>
        <button
          type="button"
          onClick={() => navigateStore('all')}
          className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Store</span>
        </button>
      </section>
    );
  }

  const renderInlineFeedback = (compact = false) => (
    <div className={compact ? 'space-y-2' : 'mt-6 space-y-3'}>
      {checkoutSuccess && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-400/35 dark:bg-[#13221C] dark:text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
            <span>
              Checkout ready for <strong>{checkoutSuccess.itemName}</strong>. Redirecting…
            </span>
          </div>
          <a
            href={checkoutSuccess.checkoutUrl}
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold underline"
          >
            <span>Continue</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {unlockNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-400/35 dark:bg-[#13221C] dark:text-emerald-200"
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-500/35 dark:bg-[#241418] dark:text-rose-300"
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
    </div>
  );

  // Dedicated Product Detail View (/item/:slug)
  if (activeItemSlug) {
    const relatedItems = detailItem
      ? publishedCosmetics
          .filter((c) => c.id !== detailItem.id)
          .sort((a, b) => {
            const sameCatA = a.category === detailItem.category ? 0 : 1;
            const sameCatB = b.category === detailItem.category ? 0 : 1;
            return sameCatA - sameCatB;
          })
          .slice(0, 3)
      : [];

    return (
      <section className="min-h-[calc(100vh-8rem)] pb-24 pt-8 sm:pb-16 sm:pt-10">
        <div className="w-full px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigateStore(detailItem?.category ?? 'all')}
              className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {detailItem
                  ? `Back to ${COSMETIC_CATEGORY_LABELS[detailItem.category] ?? 'Store'}`
                  : 'Back to Store'}
              </span>
            </button>
          </div>

          {isLoadingDetail && (
            <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_420px] xl:grid-cols-[minmax(0,1fr)_440px]">
              <div className="h-[460px] w-full rounded-2xl border border-slate-900/[0.08] bg-[#151419] dark:border-white/[0.11]" />
              <div className="maple-dash-surface maple-widget-snow-cap h-[420px] rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]" />
            </div>
          )}

          {!isLoadingDetail && !detailItem && (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <div className="maple-dash-surface flex h-12 w-12 items-center justify-center rounded-2xl border border-white/80 bg-white/[0.97] text-slate-400 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:text-[#8C8680]">
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
                {detailError === 'network'
                  ? 'Unable to load this item right now.'
                  : 'Item not found.'}
              </h1>
              <p className="mt-1.5 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
                {detailError === 'network'
                  ? 'Check your connection and try again.'
                  : 'This cosmetic may have been removed or is not currently published.'}
              </p>
              <div className="mt-6 flex items-center gap-3">
                {detailError === 'network' && (
                  <button
                    type="button"
                    onClick={() => void loadStoreData({forceRefresh: true})}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#16161A] dark:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigateStore('all')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602]"
                >
                  <span>Browse Store</span>
                </button>
              </div>
            </div>
          )}

          {!isLoadingDetail && detailItem && (() => {
            const isCape = detailItem.category === 'cloaks';
            const assets = isCape ? getCapeAssetCandidates(detailItem) : null;
            const staticImg = getStaticCardImage(detailItem);
            const cleanDesc = sanitizeCustomerCosmeticDescription(detailItem.description);
            const isLongDesc = cleanDesc.length > SHORT_DESC_CHAR_LIMIT;
            const displayDesc =
              isLongDesc && !descExpanded
                ? `${cleanDesc.slice(0, SHORT_DESC_CHAR_LIMIT).trimEnd()}…`
                : cleanDesc;
            const ownedRecord = getOwnedRecord(detailItem);
            const owned = ownedRecord !== null;
            const equipped = Boolean(ownedRecord?.equipped);
            const saved = savedIds.includes(detailItem.id);
            const tebexReady = Boolean(tebexConfigured && effectiveAvailability?.[detailItem.id]);
            const dist = getDistributionState(detailItem, owned);
            const priceLabel = dist.isFreeDisplay
              ? 'Free'
              : formatPriceLabel(detailItem.priceShards, detailItem.priceUsdCents, formatUsdCents);
            const releaseDate = formatReleaseDate(detailItem.createdAtIso);
            const isBusyEquip = busyEquipId === detailItem.id;
            const isBusyUnlock = busyUnlockId === detailItem.id;
            const isBusyCheckout = busyCheckoutId === detailItem.id;
            const categoryText =
              COSMETIC_CATEGORY_LABELS[detailItem.category] ?? detailItem.category;

            const preferredAngle =
              isCape || detailItem.category === 'wings' || detailItem.category === 'back_items'
                ? 'back'
                : 'front';
            const modeToggleSlot =
              !isCape && staticImg ? (
                <div
                  role="group"
                  aria-label="Preview mode"
                  className="flex items-center gap-0.5 rounded-lg border border-white/12 bg-[#141418] p-0.5 shadow-[0_8px_24px_rgba(0,0,0,0.42)]"
                >
                  <button
                    type="button"
                    onClick={() => setDetailPreviewMode('3d')}
                    className={`min-h-[30px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      detailPreviewMode === '3d'
                        ? 'bg-[#E25303] text-white'
                        : 'text-[#B5AFA9] hover:text-white'
                    }`}
                  >
                    3D
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailPreviewMode('image')}
                    className={`min-h-[30px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      detailPreviewMode === 'image'
                        ? 'bg-[#E25303] text-white'
                        : 'text-[#B5AFA9] hover:text-white'
                    }`}
                  >
                    Image
                  </button>
                </div>
              ) : undefined;
            const showStaticImageView = !isCape && detailPreviewMode === 'image' && Boolean(staticImg);

            return (
              <>
                <div className="mt-5 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_440px]">
                  {/* LEFT — Prominent Interactive 3D Character Preview Stage */}
                  <div className="overflow-hidden rounded-2xl border border-slate-900/12 bg-[#131217] dark:border-white/12">
                    {showStaticImageView ? (
                      <div className="relative flex h-[420px] w-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_42%,#2E2019_0%,#17161C_56%,#0E0E12_100%)] p-8 sm:h-[510px] lg:h-[580px]">
                        {modeToggleSlot && (
                          <div className="absolute right-3 top-3 z-20">{modeToggleSlot}</div>
                        )}
                        <StoreProductImage
                          src={staticImg}
                          alt={detailItem.name}
                          fallbackIcon="box"
                          fallbackLabel={detailItem.name}
                          className="h-full max-h-80 w-auto object-contain"
                        />
                      </div>
                    ) : (
                      <Cape3DViewer
                        mode={isCape ? 'cape' : 'bbmodel'}
                        src={isCape && assets ? assets.primary : ''}
                        fallbackSrcs={isCape && assets ? assets.fallbacks : undefined}
                        fallbackPreviewUrl={staticImg || null}
                        title={detailItem.name}
                        animationMetadata={isCape ? (detailItem.animationMetadata ?? null) : null}
                        bbmodel={isCape ? null : (detailItem.bbmodel ?? null)}
                        cosmeticCategory={detailItem.category}
                        isLoadingCosmetic={!isCape && isLoadingModel}
                        cosmeticLoadError={!isCape ? modelLoadError : null}
                        onRetryCosmetic={() => setModelRetryCount((n) => n + 1)}
                        topRightSlot={modeToggleSlot}
                        linkedMinecraft={
                          account?.linkedMinecraft
                            ? {
                                uuid: account.linkedMinecraft.minecraftUuid,
                                username: account.linkedMinecraft.currentUsername,
                              }
                            : null
                        }
                        initialAngle={preferredAngle}
                        autoPlay={true}
                        variant="showcase"
                        enableSkinSelector={true}
                        showFlatSheetToggle={false}
                        showDiagnostics={false}
                        className="rounded-none border-0"
                      />
                    )}
                  </div>

                  {/* RIGHT — Dashboard/Partnerships-style Maple Product Information & Purchase Panel */}
                  <aside className="maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] p-6 ring-1 ring-slate-900/[0.08] lg:sticky lg:top-24 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
                    {/* Unboxed Metadata Kicker */}
                    <p className="text-xs font-medium text-[#E25303] dark:text-[#F09A5A]">
                      {categoryText}
                      {isCape && detailItem.isAnimated ? ' · Animated' : ''}
                    </p>

                    <h1 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-slate-950 text-balance sm:text-[28px] dark:text-white">
                      {detailItem.name}
                    </h1>

                    {/* Price Block */}
                    <div className="mt-5 rounded-xl border border-slate-900/[0.08] bg-[#FFF8F4]/90 p-4 dark:border-white/[0.09] dark:bg-[#1B1B20]">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-slate-500 dark:text-[#9A948E]">
                            {owned
                              ? equipped
                                ? 'Currently equipped'
                                : 'In your locker'
                              : priceLabel
                                ? 'Price'
                                : 'Availability'}
                          </span>
                          {detailItem.discountPercent ? (
                            <span className="rounded bg-[#E25303] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-white">
                              -{detailItem.discountPercent}%
                            </span>
                          ) : null}
                        </div>
                        <div className="text-right">
                          {detailItem.priceUsdCents && detailItem.priceUsdCents > 0 ? (
                            <div className="flex items-baseline justify-end gap-2 font-mono tabular-nums">
                              {detailItem.originalPriceUsdCents &&
                              detailItem.originalPriceUsdCents > detailItem.priceUsdCents ? (
                                <span className="text-sm text-slate-400 line-through dark:text-[#7D7771]">
                                  {formatUsdCents(detailItem.originalPriceUsdCents)}
                                </span>
                              ) : null}
                              <span className="text-xl font-bold text-slate-950 dark:text-white">
                                {formatUsdCents(detailItem.priceUsdCents)}
                              </span>
                            </div>
                          ) : null}
                          {detailItem.priceShards > 0 ? (
                            <div
                              className={`flex items-center justify-end gap-1.5 font-mono tabular-nums ${
                                detailItem.priceUsdCents && detailItem.priceUsdCents > 0
                                  ? 'mt-1 text-sm font-semibold text-slate-700 dark:text-[#D9D3CD]'
                                  : 'text-xl font-bold text-slate-950 dark:text-white'
                              }`}
                            >
                              {detailItem.originalPriceShards &&
                              detailItem.originalPriceShards > detailItem.priceShards ? (
                                <span className="text-xs font-normal text-slate-400 line-through dark:text-[#7D7771]">
                                  {detailItem.originalPriceShards.toLocaleString()}
                                </span>
                              ) : null}
                              <MapleShardIcon className="h-4 w-4 shrink-0" />
                              <span>{detailItem.priceShards.toLocaleString()} Shards</span>
                            </div>
                          ) : !detailItem.priceUsdCents ? (
                            <span
                              className={`font-mono text-xl font-bold ${
                                dist.isFreeDisplay
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-950 dark:text-white'
                              }`}
                            >
                              {owned ? 'Owned' : dist.isFreeDisplay ? 'Free' : dist.statusBadge}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Short Description with Expandable Toggle */}
                    {cleanDesc && (
                      <div className="mt-5">
                        <p className="text-sm leading-relaxed text-slate-600 dark:text-[#C7C2BC]">
                          {displayDesc}
                        </p>
                        {isLongDesc && (
                          <button
                            type="button"
                            onClick={() => setDescExpanded((prev) => !prev)}
                            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-white"
                          >
                            <span>{descExpanded ? 'Show less' : 'Read more'}</span>
                            {descExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    {renderInlineFeedback(true)}

                    {/* Primary Purchase / Equip Actions */}
                    <div className="mt-6 space-y-2.5">
                      {owned ? (
                        <button
                          type="button"
                          disabled={isBusyEquip}
                          onClick={() => void handleToggleEquip(detailItem, !equipped)}
                          className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors disabled:opacity-60 ${
                            equipped
                              ? 'border-emerald-600 bg-emerald-600 text-white shadow-[0_6px_18px_rgba(5,150,105,0.28)] hover:border-emerald-700 hover:bg-emerald-700 dark:border-emerald-500 dark:bg-emerald-600 dark:text-white dark:hover:border-emerald-400 dark:hover:bg-emerald-500'
                              : 'border-transparent bg-[#E25303] text-white hover:bg-[#C74602]'
                          }`}
                        >
                          {isBusyEquip ? (
                            <Loader2 className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                          ) : equipped ? (
                            <CheckCircle2 className="h-4 w-4 text-white" aria-hidden="true" />
                          ) : null}
                          <span>
                            {isBusyEquip
                              ? 'Updating…'
                              : equipped
                                ? 'Equipped · Unequip'
                                : isCape
                                  ? 'Equip Cape'
                                  : 'Equip Item'}
                          </span>
                        </button>
                      ) : (
                        <>
                          {detailItem.priceShards > 0 && (
                            <button
                              type="button"
                              disabled={busyUnlockId !== null || busyCheckoutId !== null}
                              onClick={() => void handleBalanceUnlock('cosmetic', detailItem.id)}
                              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#E25303] px-4 py-3 text-sm font-bold text-white shadow-[0_6px_18px_rgba(226,83,3,0.32),inset_0_1px_0_rgba(255,255,255,0.26)] transition-colors hover:bg-[#C74602] disabled:opacity-60"
                            >
                              {isBusyUnlock ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <MapleShardIcon className="h-4 w-4" />
                              )}
                              <span>
                                {isBusyUnlock
                                  ? 'Unlocking…'
                                  : `Unlock with ${detailItem.priceShards.toLocaleString()} Shards`}
                              </span>
                            </button>
                          )}
                          {tebexReady && (
                            <button
                              type="button"
                              disabled={busyUnlockId !== null || busyCheckoutId !== null}
                              onClick={() =>
                                void handleProductCheckout(detailItem.id, detailItem.name)
                              }
                              className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-3 text-sm font-bold transition-colors disabled:opacity-60 ${
                                detailItem.priceShards > 0
                                  ? 'border border-slate-900/15 bg-slate-50 text-slate-900 hover:bg-slate-100 dark:border-white/15 dark:bg-[#202026] dark:text-white dark:hover:bg-[#2A2A32]'
                                  : 'bg-[#E25303] text-white hover:bg-[#C74602]'
                              }`}
                            >
                              {isBusyCheckout ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                              )}
                              <span>
                                {isBusyCheckout
                                  ? 'Opening checkout…'
                                  : detailItem.priceUsdCents
                                    ? `Buy for ${formatUsdCents(detailItem.priceUsdCents)}`
                                    : 'Buy Now'}
                              </span>
                            </button>
                          )}
                          {detailItem.priceShards === 0 && !tebexReady && (
                            dist.mode === 'free_claim' ? (
                              <button
                                type="button"
                                disabled={busyUnlockId !== null || busyCheckoutId !== null}
                                onClick={() => void handleFreeClaim(detailItem)}
                                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                              >
                                {isBusyUnlock ? (
                                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Gift className="h-4 w-4" aria-hidden="true" />
                                )}
                                <span>
                                  {isBusyUnlock ? 'Claiming…' : dist.actionLabel}
                                </span>
                              </button>
                            ) : (
                              <p className="rounded-xl border border-slate-900/10 bg-slate-50 px-3.5 py-3 text-center text-xs text-slate-600 dark:border-white/10 dark:bg-[#111115] dark:text-[#A5A09B]">
                                {dist.message ?? 'This item is not available for purchase right now.'}
                              </p>
                            )
                          )}
                          {dist.source === 'campaign' && dist.remainingClaims !== null && !owned && (
                            <p className="text-center text-xs font-medium text-emerald-700 dark:text-emerald-300">
                              {dist.remainingClaims > 0
                                ? `${dist.remainingClaims.toLocaleString()} free claim${dist.remainingClaims === 1 ? '' : 's'} remaining`
                                : 'All free claims have been claimed'}
                            </p>
                          )}
                        </>
                      )}
                    </div>

                    {/* Secondary Real Actions: Wishlist (full width), Gift & Share */}
                    <div className="mt-3 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSavedItem(detailItem.id)}
                        aria-pressed={saved}
                        title="Saved to your wishlist on this device"
                        className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
                          saved
                            ? 'border-yellow-500/40 bg-yellow-500/10 text-yellow-700 dark:border-yellow-400/35 dark:bg-yellow-400/10 dark:text-yellow-300'
                            : 'border-slate-900/12 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/12 dark:bg-[#1C1C22] dark:text-[#D2CCC6] dark:hover:bg-[#24242C]'
                        }`}
                      >
                        <Bookmark
                          className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                            saved ? 'text-yellow-500 dark:text-yellow-400' : ''
                          }`}
                          fill={saved ? 'currentColor' : 'none'}
                          aria-hidden="true"
                        />
                        <span>{saved ? 'In Wishlist' : 'Add to Wishlist'}</span>
                      </button>

                      <div
                        className={`grid gap-2.5 ${
                          detailItem.priceShards > 0 ? 'grid-cols-2' : 'grid-cols-1'
                        }`}
                      >
                        {detailItem.priceShards > 0 && (
                          <button
                            type="button"
                            onClick={() => setGiftTarget(detailItem)}
                            className="group/gift inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-all duration-200 hover:-translate-y-0.5 hover:scale-[1.02] hover:border-rose-500/70 hover:bg-gradient-to-br hover:from-amber-400 hover:via-amber-500 hover:to-rose-500 hover:text-white hover:shadow-[0_8px_22px_rgba(245,158,11,0.45),0_2px_10px_rgba(244,63,94,0.38)] dark:border-white/12 dark:bg-[#1C1C22] dark:text-[#D2CCC6] dark:hover:border-amber-300/70 dark:hover:text-white"
                          >
                            <Gift className="h-3.5 w-3.5 transition-transform duration-200 group-hover/gift:scale-115 group-hover/gift:-rotate-6" aria-hidden="true" />
                            <span>Gift</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyProductLink(detailItem.slug)}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/12 dark:bg-[#1C1C22] dark:text-[#D2CCC6] dark:hover:bg-[#24242C]"
                        >
                          {copiedLink ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                          ) : (
                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{copiedLink ? 'Copied' : 'Share'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Details Table (Real Backend Fields Only) */}
                    <dl className="mt-6 divide-y divide-slate-900/[0.08] border-t border-slate-900/[0.08] text-xs dark:divide-white/[0.08] dark:border-white/[0.08]">
                      <div className="flex items-center justify-between gap-3 py-3">
                        <dt className="text-slate-500 dark:text-[#9A948E]">Category</dt>
                        <dd className="font-semibold text-slate-900 dark:text-white">
                          {categoryText}
                        </dd>
                      </div>
                      {releaseDate && (
                        <div className="flex items-center justify-between gap-3 py-3">
                          <dt className="text-slate-500 dark:text-[#9A948E]">Released</dt>
                          <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                            {releaseDate}
                          </dd>
                        </div>
                      )}
                      {isCape && (
                        <div className="flex items-center justify-between gap-3 py-3">
                          <dt className="text-slate-500 dark:text-[#9A948E]">Style</dt>
                          <dd className="font-semibold text-slate-900 dark:text-white">
                            {detailItem.isAnimated ? 'Animated Cape' : 'Static Cape'}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </aside>
                </div>

                {/* Related Items from Real Published Catalog */}
                {relatedItems.length > 0 && (
                  <div className="mt-14 border-t border-slate-900/10 pt-10 dark:border-white/10">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                        More from the Store
                      </h2>
                      <button
                        type="button"
                        onClick={() => navigateStore('all')}
                        className="text-xs font-semibold text-[#E25303] hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-white"
                      >
                        View all
                      </button>
                    </div>
                    <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                      {relatedItems.map((rel) => {
                        const relIsCape = rel.category === 'cloaks';
                        const relImg = getStaticCardImage(rel);
                        const relHref = buildStorePath(rel.category, rel.slug, onDedicatedDomain);
                        return (
                          <a
                            key={rel.id}
                            href={relHref}
                            onClick={(e) => {
                              e.preventDefault();
                              navigateStore(rel.category, rel.slug);
                            }}
                            className="maple-dash-surface maple-widget-snow-cap group flex flex-col rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-900/20 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:hover:border-white/[0.22]"
                          >
                            <div
                              className={`relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden p-3 ${
                                relIsCape
                                  ? 'rounded-t-2xl bg-transparent'
                                  : 'rounded-t-2xl border-b border-slate-900/[0.08] bg-[radial-gradient(ellipse_at_center,#2B211D_0%,#151519_72%,#101014_100%)] dark:border-white/[0.08]'
                              }`}
                            >
                              {relIsCape ? (
                                <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#F4F4F5] via-[#E8E8EB] to-[#DCDCE0]">
                                  {rel.discountPercent ? (
                                    <span className="absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-[#EF4444] px-2 py-0.5 text-[10px] font-bold leading-none text-white shadow-sm">
                                      <Tag className="h-2.5 w-2.5" aria-hidden="true" />
                                      <span>{rel.discountPercent}% off</span>
                                    </span>
                                  ) : null}
                                  <AnimatedCapeCardPreview
                                    id={rel.id}
                                    slug={rel.slug}
                                    name={rel.name}
                                    isAnimated={rel.isAnimated}
                                    textureUrl={rel.textureUrl}
                                    animationSpriteUrl={rel.animationSpriteUrl}
                                    thumbnailUrl={rel.thumbnailUrl}
                                    previewImageUrl={rel.previewImageUrl}
                                    animationMetadata={rel.animationMetadata}
                                  />
                                </div>
                              ) : (
                                <>
                                  {rel.discountPercent ? (
                                    <span className="absolute left-3 top-3 z-10 rounded bg-[#E25303] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-white">
                                      -{rel.discountPercent}%
                                    </span>
                                  ) : null}
                                  <StoreProductImage
                                    src={relImg}
                                    alt={rel.name}
                                    pixelated={false}
                                    fallbackIcon="sparkles"
                                    fallbackLabel={rel.name}
                                    className="h-full max-h-48 w-auto object-contain transition-transform duration-200 group-hover:scale-105"
                                  />
                                </>
                              )}
                            </div>
                            <div className="flex flex-1 items-center justify-between gap-3 p-4">
                              <div className="min-w-0">
                                <p className="text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
                                  {COSMETIC_CATEGORY_LABELS[rel.category] ?? rel.category}
                                  {relIsCape && rel.isAnimated ? ' · Animated' : ''}
                                </p>
                                <h3 className="mt-0.5 truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                                  {rel.name}
                                </h3>
                              </div>
                              <div className="shrink-0 text-right font-mono tabular-nums">
                                {rel.priceUsdCents && rel.priceUsdCents > 0 ? (
                                  <div className="flex items-baseline justify-end gap-1.5 text-xs">
                                      {rel.originalPriceUsdCents &&
                                      rel.originalPriceUsdCents > rel.priceUsdCents ? (
                                        <span className="text-[10px] text-slate-400 line-through dark:text-[#7D7771]">
                                          {formatUsdCents(rel.originalPriceUsdCents)}
                                        </span>
                                      ) : null}
                                      <span className="font-bold text-slate-900 dark:text-white">
                                        {formatUsdCents(rel.priceUsdCents)}
                                      </span>
                                  </div>
                                ) : null}
                                {rel.priceShards > 0 ? (
                                  <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] font-semibold text-slate-600 dark:text-[#C7C2BC]">
                                    <MapleShardIcon className="h-3 w-3 shrink-0" />
                                    <span>{rel.priceShards.toLocaleString()}</span>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Compact Sticky Mobile Purchase Bar (<= 15% viewport height) */}
                <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-900/12 bg-white px-4 py-3 lg:hidden dark:border-white/12 dark:bg-[#141418]">
                  <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-950 dark:text-white">
                        {detailItem.name}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#A5A09B]">
                        {owned
                          ? equipped
                            ? 'Equipped'
                            : 'Owned'
                          : dist.isFreeDisplay
                            ? 'Free'
                            : priceLabel ?? dist.statusBadge}
                      </p>
                    </div>
                    {owned ? (
                      <button
                        type="button"
                        disabled={isBusyEquip}
                        onClick={() => void handleToggleEquip(detailItem, !equipped)}
                        className={`shrink-0 whitespace-nowrap rounded-xl border px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          equipped
                            ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-500 dark:bg-emerald-600 dark:text-white dark:hover:bg-emerald-500'
                            : 'border-transparent bg-[#E25303] text-white'
                        }`}
                      >
                        {isBusyEquip ? 'Updating…' : equipped ? 'Unequip' : 'Equip'}
                      </button>
                    ) : dist.mode === 'free_claim' ? (
                      <button
                        type="button"
                        disabled={busyUnlockId !== null || busyCheckoutId !== null}
                        onClick={() => void handleFreeClaim(detailItem)}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"
                      >
                        <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isBusyUnlock ? 'Claiming…' : dist.actionLabel}</span>
                      </button>
                    ) : detailItem.priceShards > 0 ? (
                      <>
                        <button
                          type="button"
                          disabled={busyUnlockId !== null || busyCheckoutId !== null}
                          onClick={() => void handleBalanceUnlock('cosmetic', detailItem.id)}
                          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"
                        >
                          <MapleShardIcon className="h-3.5 w-3.5" />
                          <span>
                            {isBusyUnlock ? 'Unlocking…' : detailItem.priceShards.toLocaleString()}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={isInCart(detailItem.id) ? 'View in cart' : `Add ${detailItem.name} to cart`}
                          onClick={() => {
                            if (isInCart(detailItem.id)) {
                              openCart('cart');
                              return;
                            }
                            addCartItem({
                              id: detailItem.id,
                              slug: detailItem.slug,
                              name: detailItem.name,
                              kind: 'cosmetic',
                              categoryLabel: COSMETIC_CATEGORY_LABELS[detailItem.category],
                              priceUsdCents: detailItem.priceUsdCents ?? null,
                              priceShards: detailItem.priceShards,
                              thumbnailUrl: getStaticCardImage(detailItem),
                              tebexReady,
                            });
                          }}
                          className="inline-flex h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-900/15 bg-white text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/15 dark:bg-[#202026] dark:text-white dark:hover:bg-[#2A2A32]"
                        >
                          {isInCart(detailItem.id) ? (
                            <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          ) : (
                            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </>
                    ) : tebexReady ? (
                      <>
                        <button
                          type="button"
                          disabled={busyUnlockId !== null || busyCheckoutId !== null}
                          onClick={() => void handleProductCheckout(detailItem.id, detailItem.name)}
                          className="shrink-0 whitespace-nowrap rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"
                        >
                          {isBusyCheckout
                            ? 'Opening…'
                            : detailItem.priceUsdCents
                              ? `Buy ${formatUsdCents(detailItem.priceUsdCents)}`
                              : 'Buy'}
                        </button>
                        <button
                          type="button"
                          aria-label={isInCart(detailItem.id) ? 'View in cart' : `Add ${detailItem.name} to cart`}
                          onClick={() => {
                            if (isInCart(detailItem.id)) {
                              openCart('cart');
                              return;
                            }
                            addCartItem({
                              id: detailItem.id,
                              slug: detailItem.slug,
                              name: detailItem.name,
                              kind: 'cosmetic',
                              categoryLabel: COSMETIC_CATEGORY_LABELS[detailItem.category],
                              priceUsdCents: detailItem.priceUsdCents ?? null,
                              priceShards: detailItem.priceShards,
                              thumbnailUrl: getStaticCardImage(detailItem),
                              tebexReady,
                            });
                          }}
                          className="inline-flex h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-900/15 bg-white text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/15 dark:bg-[#202026] dark:text-white dark:hover:bg-[#2A2A32]"
                        >
                          {isInCart(detailItem.id) ? (
                            <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          ) : (
                            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-[calc(100vh-8rem)] pb-14">
      {/* Warm Dashboard & Partnerships-aligned Hero Band */}
      <div className="relative overflow-hidden border-b border-slate-900/[0.08] bg-gradient-to-br from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/80 dark:border-white/[0.08] dark:bg-gradient-to-br dark:from-[#161210] dark:via-[#141416] dark:to-[#0D0D0F]">
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <div className="maple-plane-drift absolute -top-24 right-[12%] h-[160%] w-[240px] bg-gradient-to-b from-[#E25303]/10 via-[#F09A5A]/5 to-transparent dark:from-[#C65A24]/10 dark:via-white/[0.02] dark:to-transparent" />
          <div className="maple-plane-drift absolute -bottom-16 left-[6%] h-[140%] w-[260px] bg-gradient-to-t from-[#E25303]/8 to-transparent [animation-delay:-4s] dark:from-white/[0.02] dark:to-transparent" />
        </div>
        <div className="relative z-10 w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {!onDedicatedDomain && (
            <button
              type="button"
              onClick={() => navigate('home')}
              className="mb-4 inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Home</span>
            </button>
          )}

          {/* Top Toolbar Row matching Store layout: Heading · Search · Shards & Flag Currency Switcher */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
            <div className="shrink-0">
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
                {effectiveCategory === 'all'
                  ? 'Store'
                  : STORE_CATEGORY_BAR_LABELS[effectiveCategory] ??
                    categoryTabs.find((t) => t.id === effectiveCategory)?.label ??
                    'Store'}
              </h1>
              <p className="mt-1 max-w-md text-xs text-slate-600 sm:text-sm dark:text-[#A5A09B]">
                Capes, cosmetics, and bundles for your Maple Client character.
              </p>
            </div>

            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center lg:justify-end">
              {/* Search Bar */}
              <div className="relative w-full sm:max-w-md lg:max-w-sm xl:max-w-md">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-[#8E8882]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={catalogFilters.query}
                  onChange={(e) =>
                    setCatalogFilters((prev) => ({...prev, query: e.target.value}))
                  }
                  placeholder="Search cosmetics, capes, bundles..."
                  aria-label="Search store cosmetics, capes, and bundles"
                  className="h-10 w-full rounded-xl border border-slate-900/[0.12] bg-white/[0.95] pl-10 pr-16 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#E25303]/60 focus:outline-none focus:ring-2 focus:ring-[#E25303]/20 dark:border-white/[0.12] dark:bg-[#17171B]/[0.95] dark:text-[#F5F3F1] dark:placeholder:text-[#7E7872] dark:hover:border-white/22 dark:focus:border-[#F09A5A]/60"
                />
                {catalogFilters.query ? (
                  <button
                    type="button"
                    onClick={() => setCatalogFilters((prev) => ({...prev, query: ''}))}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-700 dark:text-[#9A948E] dark:hover:bg-white/[0.08] dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-slate-900/[0.1] bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 dark:border-white/[0.12] dark:bg-[#222228] dark:text-[#9A948E]"
                  >
                    Enter
                  </span>
                )}
              </div>

              {/* Right Utilities: Total Shards (signed-in) + Currency Flag Switcher + Cart + Checkout */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:justify-end">
                {account && (
                  <div className="flex items-center gap-2 rounded-xl border border-slate-900/[0.08] bg-white/[0.7] px-3 py-1.5 dark:border-white/[0.09] dark:bg-[#17171B]/[0.75]">
                    <MapleShardIcon className="h-5 w-5 shrink-0" />
                    <div className="leading-tight">
                      <p className="text-[10px] font-medium text-slate-500 dark:text-[#9A948E]">
                        Total Shards:
                      </p>
                      <p className="font-mono text-xs font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                        {(account.shardsBalance ?? 0).toLocaleString()}
                      </p>
                    </div>
                  </div>
                )}

                <CurrencySwitcherPopover variant="toolbar" />

                <button
                  type="button"
                  onClick={() => openCart('cart')}
                  aria-label={totalCount > 0 ? `Open cart (${totalCount} items)` : 'Open cart'}
                  className="relative inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-900/[0.12] bg-white/[0.95] px-3 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-900/20 hover:bg-slate-50 dark:border-white/[0.12] dark:bg-[#17171B]/[0.95] dark:text-[#F0ECE7] dark:hover:border-white/22 dark:hover:bg-[#1F1F25] dark:hover:text-white"
                >
                  <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Cart</span>
                  {totalCount > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md bg-[#E25303] px-1 font-mono text-[10px] font-bold leading-none tabular-nums text-white">
                      {totalCount > 99 ? '99+' : totalCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => openCart('checkout')}
                  aria-label="Open checkout"
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-900/[0.12] bg-slate-900/[0.04] px-3.5 text-xs font-semibold text-slate-900 transition-colors hover:border-slate-900/22 hover:bg-slate-900/[0.08] dark:border-white/[0.14] dark:bg-white/[0.07] dark:text-[#F5F3F1] dark:hover:border-white/24 dark:hover:bg-white/[0.13] dark:hover:text-white"
                >
                  <CreditCard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Checkout</span>
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5">
            <StoreCategoryBar
              activeCategory={effectiveCategory}
              categories={storeBarCategories}
              onSelectCategory={(category) => navigateStore(category)}
              onOpenMaplePlus={() => navigate('maple_plus')}
              onOpenShards={() => navigate('shards')}
            />
          </div>

          {!isCategoryEmpty && (
            <div className="mt-3">
              <StoreFilterBar
                filters={catalogFilters}
                onChange={setCatalogFilters}
                resultCount={visibleResultCount}
                isLoading={isLoadingCatalog}
              />
            </div>
          )}
        </div>
      </div>

      <div className="w-full px-4 pt-2 sm:px-6 lg:px-8">

        {/* Checkout Return Verification Banner */}
        {returnBanner && (
          <div
            className={`mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs ${
              returnBanner.session?.status === 'completed'
                ? 'border-emerald-500/30 bg-emerald-50 text-emerald-900 dark:border-emerald-400/35 dark:bg-[#13221C] dark:text-emerald-200'
                : returnBanner.mode === 'cancelled'
                  ? 'border-amber-500/30 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-[#221A10] dark:text-amber-200'
                  : 'border-[#E25303]/30 bg-[#FFF3EC] text-slate-900 dark:border-[#F09A5A]/30 dark:bg-[#201A17] dark:text-[#D2CCC6]'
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-current/25 bg-white px-3 py-1.5 text-xs font-semibold dark:bg-[#0D0D0F]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Refresh</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setReturnBanner(null);
                  if (route.storeCheckoutState) navigateStore('all');
                }}
                className="rounded-lg border border-current/20 px-2.5 py-1.5 text-xs font-semibold opacity-80 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {!inspectedCape && renderInlineFeedback(false)}

        {/* Loading State (exact card heights to prevent layout shifts) */}
        {isLoadingCatalog && (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]"
              >
                <div className="aspect-[4/3] w-full rounded-t-2xl bg-[#1C1B21]" />
                <div className="p-5">
                  <div className="h-3.5 w-1/3 rounded bg-slate-900/10 dark:bg-white/10" />
                  <div className="mt-2 h-5 w-2/3 rounded bg-slate-900/10 dark:bg-white/10" />
                  <div className="mt-6 h-10 w-full rounded-xl bg-slate-900/10 dark:bg-white/10" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error State with Retry */}
        {!isLoadingCatalog && catalogLoadError && totalLiveCount === 0 && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/20 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-[#241418] dark:text-rose-300">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
              {catalogLoadError}
            </h2>
            <button
              type="button"
              onClick={() => {
                setIsLoadingCatalog(true);
                void loadStoreData({forceRefresh: true});
              }}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Try again</span>
            </button>
          </div>
        )}

        {/* Empty Catalog State */}
        {!isLoadingCatalog && !catalogLoadError && totalLiveCount === 0 && !isCategoryEmpty && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="maple-dash-surface flex h-12 w-12 items-center justify-center rounded-2xl border border-white/80 bg-white/[0.97] text-slate-400 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:text-[#8C8680]">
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

        {/* Empty Category State */}
        {isCategoryEmpty && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="maple-dash-surface flex h-12 w-12 items-center justify-center rounded-2xl border border-white/80 bg-white/[0.97] text-slate-400 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:text-[#8C8680]">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
              No items in this category yet.
            </h2>
            <p className="mt-1.5 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
              Browse the full catalog to explore published capes, cosmetics, and bundles.
            </p>
            <button
              type="button"
              onClick={() => navigateStore('all')}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
            >
              <span>Browse all items</span>
            </button>
          </div>
        )}

        {/* No Matches for Active Search / Filters */}
        {!isLoadingCatalog &&
          !isCategoryEmpty &&
          totalLiveCount > 0 &&
          visibleResultCount === 0 &&
          hasActiveSearchOrFilters && (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="maple-dash-surface flex h-12 w-12 items-center justify-center rounded-2xl border border-white/80 bg-white/[0.97] text-slate-400 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:text-[#8C8680]">
                <Search className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
                No matching items found.
              </h2>
              <p className="mt-1.5 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
                Try a different search term or clear your active filters.
              </p>
              <button
                type="button"
                onClick={() => setCatalogFilters(DEFAULT_STORE_FILTERS)}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
              >
                <span>Clear filters</span>
              </button>
            </div>
          )}

        {/* Published Cosmetics Grid */}
        {!isLoadingCatalog && filteredCosmetics.length > 0 && (
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {filteredCosmetics.map((item) => {
              const isCape = item.category === 'cloaks';
              const ownedRecord = getOwnedRecord(item);
              const owned = ownedRecord !== null;
              const equipped = Boolean(ownedRecord?.equipped);
              const tebexReady = Boolean(tebexConfigured && effectiveAvailability?.[item.id]);
              const isBusyUnlock = busyUnlockId === item.id;
              const isBusyCheckout = busyCheckoutId === item.id;
              const isBusyEquip = busyEquipId === item.id;
              const staticImg = getStaticCardImage(item);
              const dist = getDistributionState(item, owned);
              const priceLabel = dist.isFreeDisplay
                ? 'Free'
                : formatPriceLabel(item.priceShards, item.priceUsdCents, formatUsdCents);
              const hasUsd = Boolean(!dist.isFreeDisplay && item.priceUsdCents && item.priceUsdCents > 0);
              const hasUsdDiscount = Boolean(
                hasUsd &&
                  item.originalPriceUsdCents &&
                  item.originalPriceUsdCents > (item.priceUsdCents ?? 0),
              );
              const hasShards = item.priceShards > 0;
              const hasShardsDiscount = Boolean(
                hasShards &&
                  item.originalPriceShards &&
                  item.originalPriceShards > item.priceShards,
              );
              const metaParts = [
                COSMETIC_CATEGORY_LABELS[item.category] ?? item.category,
                isCape && item.isAnimated ? 'Animated' : null,
              ].filter(Boolean);
              const detailHref = buildStorePath(effectiveCategory, item.slug, onDedicatedDomain);

              return (
                <article
                  key={item.id}
                  onMouseEnter={() => {
                    if (!isCape) setHoveredCardId(item.id);
                  }}
                  onMouseLeave={() => setHoveredCardId((cur) => (cur === item.id ? null : cur))}
                  onFocus={() => {
                    if (!isCape) setHoveredCardId(item.id);
                  }}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setHoveredCardId((cur) => (cur === item.id ? null : cur));
                    }
                  }}
                  className="maple-dash-surface maple-widget-snow-cap group flex flex-col rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-900/20 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:hover:border-white/[0.22]"
                >
                  {/* Visual Stage — clean light-gray studio frame for capes (no hover skin swap) */}
                  <a
                    href={detailHref}
                    onClick={(e) => {
                      e.preventDefault();
                      navigateStore(effectiveCategory, item.slug);
                    }}
                    aria-label={`View ${item.name}`}
                    className={`relative flex aspect-[5/4] w-full items-center justify-center overflow-hidden rounded-t-2xl ${
                      isCape
                        ? 'p-2.5 pb-0'
                        : 'border-b border-slate-900/[0.08] bg-[radial-gradient(ellipse_at_center,#2B211D_0%,#151519_72%,#101014_100%)] p-3 dark:border-white/[0.08]'
                    }`}
                  >
                    {isCape ? (
                      <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#F4F4F5] via-[#E8E8EB] to-[#DCDCE0]">
                        {item.discountPercent ? (
                          <span className="absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-[#EF4444] px-2.5 py-1 text-[11px] font-bold leading-none text-white shadow-sm">
                            <Tag className="h-3 w-3" aria-hidden="true" />
                            <span>{item.discountPercent}% off</span>
                          </span>
                        ) : null}
                        <AnimatedCapeCardPreview
                          id={item.id}
                          slug={item.slug}
                          name={item.name}
                          isAnimated={item.isAnimated}
                          textureUrl={item.textureUrl}
                          animationSpriteUrl={item.animationSpriteUrl}
                          thumbnailUrl={item.thumbnailUrl}
                          previewImageUrl={item.previewImageUrl}
                          animationMetadata={item.animationMetadata}
                        />
                      </div>
                    ) : (
                      <>
                        {item.discountPercent ? (
                          <span className="absolute left-3 top-3 z-10 rounded bg-[#E25303] px-2 py-0.5 font-mono text-[11px] font-bold leading-tight text-white shadow-sm">
                            -{item.discountPercent}%
                          </span>
                        ) : null}
                        <StoreProductImage
                          src={staticImg}
                          alt={item.name}
                          pixelated={false}
                          fallbackIcon="sparkles"
                          fallbackLabel={item.name}
                          className="h-[84%] max-h-52 w-auto object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.45)] transition-transform duration-300 group-hover:scale-105"
                        />
                        {hoveredCardId === item.id && (
                          <CosmeticHoverSkinPreview
                            item={item}
                            linkedMinecraft={
                              account?.linkedMinecraft
                                ? {
                                    uuid: account.linkedMinecraft.minecraftUuid,
                                    username: account.linkedMinecraft.currentUsername,
                                  }
                                : null
                            }
                          />
                        )}
                      </>
                    )}
                  </a>

                  {/* Compact, Scan-Friendly Product Info */}
                  <div className="flex flex-1 flex-col justify-between p-3.5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
                          {metaParts.join(' · ')}
                        </p>
                      </div>
                      <h2 className="mt-0.5 truncate font-display text-base font-bold leading-snug text-slate-950 dark:text-white">
                        <a
                          href={detailHref}
                          onClick={(e) => {
                            e.preventDefault();
                            navigateStore(effectiveCategory, item.slug);
                          }}
                          className="hover:text-[#E25303] dark:hover:text-[#F09A5A]"
                        >
                          {item.name}
                        </a>
                      </h2>

                      {/* Dual Price + Ownership Status */}
                      <div className="mt-2.5 flex items-end justify-between gap-3">
                        <span
                          className={`truncate text-[11px] font-semibold ${
                            owned
                              ? equipped
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-700 dark:text-[#D9D3CD]'
                              : dist.isFreeDisplay && dist.mode === 'free_claim'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : priceLabel
                                  ? 'text-slate-500 dark:text-[#9A948E]'
                                  : 'text-slate-400 dark:text-[#7D7771]'
                          }`}
                        >
                          {owned
                            ? equipped
                              ? 'Equipped'
                              : 'Owned'
                            : dist.isFreeDisplay
                              ? dist.mode === 'free_claim'
                                ? 'Free Claim'
                                : dist.statusBadge
                              : priceLabel
                                ? 'Available'
                                : dist.statusBadge}
                        </span>

                        <div className="shrink-0 text-right font-mono tabular-nums leading-tight">
                          {hasUsd ? (
                            <div className="flex items-baseline justify-end gap-1.5">
                              {hasUsdDiscount ? (
                                <span className="text-[11px] text-slate-400 line-through dark:text-[#7D7771]">
                                  {formatUsdCents(item.originalPriceUsdCents ?? 0)}
                                </span>
                              ) : null}
                              <span className="text-sm font-bold text-slate-950 dark:text-white">
                                {formatUsdCents(item.priceUsdCents ?? 0)}
                              </span>
                            </div>
                          ) : null}
                          {hasShards ? (
                            <div
                              className={`flex items-center justify-end gap-1 ${
                                hasUsd
                                  ? 'mt-0.5 text-xs font-semibold text-slate-600 dark:text-[#C7C2BC]'
                                  : 'text-sm font-bold text-slate-950 dark:text-white'
                              }`}
                            >
                              {hasShardsDiscount ? (
                                <span className="text-[10px] font-normal text-slate-400 line-through dark:text-[#7D7771]">
                                  {(item.originalPriceShards ?? 0).toLocaleString()}
                                </span>
                              ) : null}
                              <MapleShardIcon className="h-3.5 w-3.5 shrink-0" />
                              <span>{item.priceShards.toLocaleString()}</span>
                            </div>
                          ) : dist.isFreeDisplay ? (
                            <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                              Free
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Action Row */}
                    <div className="mt-3.5 flex items-center gap-2 border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]">
                      {owned ? (
                        <button
                          type="button"
                          disabled={isBusyEquip}
                          onClick={() => void handleToggleEquip(item, !equipped)}
                          className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-60 ${
                            equipped
                              ? 'border-emerald-600 bg-emerald-600 text-white hover:border-emerald-700 hover:bg-emerald-700 dark:border-emerald-500 dark:bg-emerald-600 dark:text-white dark:hover:border-emerald-400 dark:hover:bg-emerald-500'
                              : 'border-[#E25303]/35 bg-[#E25303] text-white hover:bg-[#C74602]'
                          }`}
                        >
                          {isBusyEquip ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-white" aria-hidden="true" />
                          ) : equipped ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                          ) : null}
                          <span>
                            {isBusyEquip ? 'Updating…' : equipped ? 'Equipped' : 'Equip'}
                          </span>
                        </button>
                      ) : dist.mode === 'free_claim' ? (
                        <button
                          type="button"
                          disabled={busyUnlockId !== null || busyCheckoutId !== null}
                          onClick={() => void handleFreeClaim(item)}
                          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {isBusyUnlock ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{isBusyUnlock ? 'Claiming…' : dist.actionLabel}</span>
                        </button>
                      ) : hasShards || tebexReady ? (
                        <>
                          {hasShards && (
                            <button
                              type="button"
                              disabled={busyUnlockId !== null || busyCheckoutId !== null}
                              onClick={() => void handleBalanceUnlock('cosmetic', item.id)}
                              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white shadow-[0_6px_18px_rgba(226,83,3,0.32),inset_0_1px_0_rgba(255,255,255,0.26)] transition-colors hover:bg-[#C74602] disabled:opacity-60"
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
                              className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
                                hasShards
                                  ? 'border border-slate-900/15 bg-slate-50 text-slate-900 hover:bg-slate-100 dark:border-white/15 dark:bg-[#202026] dark:text-white dark:hover:bg-[#2A2A32]'
                                  : 'bg-[#E25303] text-white hover:bg-[#C74602]'
                              }`}
                            >
                              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {isBusyCheckout
                                  ? 'Opening…'
                                  : hasUsd
                                    ? `Buy ${formatUsdCents(item.priceUsdCents ?? 0)}`
                                    : 'Buy'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            title={isInCart(item.id) ? 'In cart' : 'Add to cart'}
                            aria-label={isInCart(item.id) ? `View ${item.name} in cart` : `Add ${item.name} to cart`}
                            onClick={() => {
                              if (isInCart(item.id)) {
                                openCart('cart');
                                return;
                              }
                              addCartItem({
                                id: item.id,
                                slug: item.slug,
                                name: item.name,
                                kind: 'cosmetic',
                                categoryLabel: COSMETIC_CATEGORY_LABELS[item.category],
                                priceUsdCents: item.priceUsdCents ?? null,
                                priceShards: item.priceShards,
                                thumbnailUrl: getStaticCardImage(item),
                                tebexReady,
                              });
                            }}
                            className="inline-flex min-h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-900/15 bg-slate-50 text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/15 dark:bg-[#202026] dark:text-white dark:hover:bg-[#2A2A32]"
                          >
                            {isInCart(item.id) ? (
                              <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            ) : (
                              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </>
                      ) : (
                        <a
                          href={detailHref}
                          onClick={(e) => {
                            e.preventDefault();
                            navigateStore(effectiveCategory, item.slug);
                          }}
                          className="inline-flex min-h-[38px] flex-1 items-center justify-center rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-white/12 dark:bg-[#202026] dark:text-[#D2CCC6] dark:hover:bg-[#2A2A32]"
                        >
                          View Details
                        </a>
                      )}

                      {hasShards && (
                        <button
                          type="button"
                          onClick={() => setGiftTarget(item)}
                          aria-label={`Gift ${item.name}`}
                          title={`Gift ${item.name}`}
                          className="group/gift inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-slate-900/12 bg-white text-slate-600 transition-all duration-200 hover:-translate-y-0.5 hover:scale-[1.08] hover:border-rose-500/70 hover:bg-gradient-to-br hover:from-amber-400 hover:via-amber-500 hover:to-rose-500 hover:text-white hover:shadow-[0_8px_22px_rgba(245,158,11,0.48),0_2px_10px_rgba(244,63,94,0.38)] dark:border-white/12 dark:bg-[#202026] dark:text-[#C7C2BC] dark:hover:border-amber-300/70 dark:hover:text-white"
                        >
                          <Gift className="h-4 w-4 transition-transform duration-200 group-hover/gift:scale-115 group-hover/gift:-rotate-6" aria-hidden="true" />
                        </button>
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
            <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {visibleBundles.map((bundle) => {
                const isBusyCheckout = busyCheckoutId === bundle.id;
                const isBusyUnlock = busyUnlockId === bundle.id;
                const allOwned =
                  bundle.cosmeticIds.length > 0 &&
                  bundle.cosmeticIds.every((cid) => ownedCosmeticMap.has(cid));
                const tebexReady = Boolean(
                  tebexConfigured && (bundle.checkoutEnabled || effectiveAvailability?.[bundle.id]),
                );
                return (
                  <article
                    key={bundle.id}
                    className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between rounded-2xl border border-white/80 bg-white/[0.97] p-5 ring-1 ring-slate-900/[0.08] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-900/20 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:hover:border-white/[0.22]"
                  >
                    <div>
                      <p className="font-mono text-[10.5px] font-bold tracking-wider text-[#E25303] uppercase dark:text-[#FF9E66]">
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

                    <div className="mt-5 flex items-center gap-2 border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.08]">
                      {allOwned ? (
                        <span className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:border-emerald-400/35 dark:bg-[#13221C] dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Owned</span>
                        </span>
                      ) : (
                        <>
                          {bundle.priceShards > 0 && (
                            <button
                              type="button"
                              disabled={busyUnlockId !== null || busyCheckoutId !== null}
                              onClick={() => void handleBalanceUnlock('bundle', bundle.id)}
                              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                            >
                              {isBusyUnlock ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <MapleShardIcon className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {isBusyUnlock
                                  ? 'Unlocking…'
                                  : `${bundle.priceShards.toLocaleString()} Shards`}
                              </span>
                            </button>
                          )}
                          {tebexReady && (
                            <button
                              type="button"
                              disabled={busyUnlockId !== null || busyCheckoutId !== null}
                              onClick={() => void handleProductCheckout(bundle.id, bundle.name)}
                              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-100 dark:hover:bg-[#2A2A31] disabled:opacity-60 dark:border-white/15 dark:bg-[#202026] dark:text-white"
                            >
                              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {isBusyCheckout
                                  ? 'Opening…'
                                  : bundle.priceUsdCents
                                    ? `Buy ${formatUsdCents(bundle.priceUsdCents)}`
                                    : 'Buy'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            title={isInCart(bundle.id) ? 'In cart' : 'Add to cart'}
                            aria-label={isInCart(bundle.id) ? `View ${bundle.name} in cart` : `Add ${bundle.name} to cart`}
                            onClick={() => {
                              if (isInCart(bundle.id)) {
                                openCart('cart');
                                return;
                              }
                              addCartItem({
                                id: bundle.id,
                                name: bundle.name,
                                kind: 'bundle',
                                categoryLabel: 'Bundle',
                                priceUsdCents: bundle.priceUsdCents ?? null,
                                priceShards: bundle.priceShards,
                                thumbnailUrl: null,
                                tebexReady,
                              });
                            }}
                            className="inline-flex min-h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-900/15 bg-slate-50 text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/15 dark:bg-[#202026] dark:text-white dark:hover:bg-[#2A2A32]"
                          >
                            {isInCart(bundle.id) ? (
                              <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            ) : (
                              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </>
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
            <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {visibleBadges.map((badge) => {
                const isBusyCheckout = busyCheckoutId === badge.id;
                const badgeOwned = ownedBadgeIds.has(badge.id);
                const tebexReady = Boolean(
                  tebexConfigured && (badge.checkoutEnabled || effectiveAvailability?.[badge.id]),
                );
                return (
                  <article
                    key={badge.id}
                    className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between rounded-2xl border border-white/80 bg-white/[0.97] p-5 ring-1 ring-slate-900/[0.08] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-900/20 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04] dark:hover:border-white/[0.22]"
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
                            sizeClassName="h-7 w-7"
                          />
                          <span>{badge.name}</span>
                        </span>
                        {badge.priceUsdCents > 0 && (
                          <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                            {formatUsdCents(badge.priceUsdCents)}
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

                    {(badgeOwned || tebexReady) && (
                      <div className="mt-5 border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.08]">
                        {badgeOwned ? (
                          <span className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:border-emerald-400/35 dark:bg-[#13221C] dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Owned</span>
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyCheckoutId !== null}
                              onClick={() => void handleProductCheckout(badge.id, `${badge.name} Badge`)}
                              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                            >
                              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{isBusyCheckout ? 'Opening…' : 'Buy Badge'}</span>
                            </button>
                            <button
                              type="button"
                              title={isInCart(badge.id) ? 'In cart' : 'Add to cart'}
                              aria-label={isInCart(badge.id) ? `View ${badge.name} Badge in cart` : `Add ${badge.name} Badge to cart`}
                              onClick={() => {
                                if (isInCart(badge.id)) {
                                  openCart('cart');
                                  return;
                                }
                                addCartItem({
                                  id: badge.id,
                                  name: `${badge.name} Badge`,
                                  kind: 'badge',
                                  categoryLabel: 'Badge',
                                  priceUsdCents: badge.priceUsdCents > 0 ? badge.priceUsdCents : null,
                                  priceShards: badge.priceShards,
                                  thumbnailUrl: badge.previewImageUrl ?? badge.iconAssetUrl ?? null,
                                  tebexReady,
                                });
                              }}
                              className="inline-flex min-h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-900/15 bg-slate-50 text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/15 dark:bg-[#202026] dark:text-white dark:hover:bg-[#2A2A32]"
                            >
                              {isInCart(badge.id) ? (
                                <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                              ) : (
                                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Quick Interactive 3D Cape Modal */}
      {inspectedCape && (() => {
        const assets = getCapeAssetCandidates(inspectedCape);
        const staticImg = getStaticCardImage(inspectedCape);
        const cleanDesc = sanitizeCustomerCosmeticDescription(inspectedCape.description);
        const ownedRecord = getOwnedRecord(inspectedCape);
        const owned = ownedRecord !== null;
        const equipped = Boolean(ownedRecord?.equipped);
        const isBusyEquip = busyEquipId === inspectedCape.id;
        const isBusyUnlock = busyUnlockId === inspectedCape.id;
        const isBusyCheckout = busyCheckoutId === inspectedCape.id;
        const tebexReady = Boolean(tebexConfigured && effectiveAvailability?.[inspectedCape.id]);
        const dist = getDistributionState(inspectedCape, owned);
        const priceLabel = dist.isFreeDisplay
          ? 'Free'
          : formatPriceLabel(inspectedCape.priceShards, inspectedCape.priceUsdCents, formatUsdCents);
        const categoryText =
          COSMETIC_CATEGORY_LABELS[inspectedCape.category] ?? inspectedCape.category;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${inspectedCape.name} preview`}
            onClick={() => setInspectedCape(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-3 backdrop-blur-xs sm:p-5 dark:bg-black/45"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/75 bg-white/58 text-slate-900 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:text-white dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
            >
              <div className="flex items-center justify-between gap-3 border-b border-slate-900/[0.08] px-5 py-3.5 dark:border-white/[0.1]">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
                    {categoryText}
                    {inspectedCape.isAnimated ? ' · Animated' : ''}
                  </p>
                  <h2 className="truncate font-display text-base font-bold text-slate-950 dark:text-white">
                    {inspectedCape.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedCape(null)}
                  aria-label="Close preview"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/12 text-slate-600 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 dark:border-white/12 dark:text-[#B5AFA9] dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_310px]">
                <div className="p-3 sm:p-4">
                  <Cape3DViewer
                    src={assets.primary}
                    fallbackSrcs={assets.fallbacks}
                    fallbackPreviewUrl={staticImg || null}
                    title={inspectedCape.name}
                    animationMetadata={inspectedCape.animationMetadata ?? null}
                    linkedMinecraft={
                      account?.linkedMinecraft
                        ? {
                            uuid: account.linkedMinecraft.minecraftUuid,
                            username: account.linkedMinecraft.currentUsername,
                          }
                        : null
                    }
                    initialAngle="back"
                    autoPlay={true}
                    enableSkinSelector={true}
                    showFlatSheetToggle={false}
                    showDiagnostics={false}
                  />
                </div>

                <aside className="flex flex-col justify-between gap-5 border-t border-slate-900/[0.08] bg-white/35 p-5 lg:border-t-0 lg:border-l dark:border-white/[0.1] dark:bg-white/[0.03]">
                  <div className="space-y-4">
                    <div>
                      <p className="text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
                        {owned
                          ? equipped
                            ? 'Equipped'
                            : 'Owned'
                          : dist.isFreeDisplay
                            ? dist.mode === 'free_claim'
                              ? 'Free Claim'
                              : dist.statusBadge
                            : priceLabel
                              ? 'Available'
                              : dist.statusBadge}
                      </p>
                      <h3 className="mt-1 font-display text-xl font-bold text-slate-950 dark:text-white">
                        {inspectedCape.name}
                      </h3>
                      {cleanDesc && (
                        <p className="mt-2 line-clamp-4 text-sm leading-relaxed text-slate-600 dark:text-[#C7C2BC]">
                          {cleanDesc}
                        </p>
                      )}
                    </div>

                    {priceLabel && (
                      <div className="border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.1]">
                        <p className="text-[11px] text-slate-500 dark:text-[#9A948E]">Price</p>
                        <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-950 dark:text-white">
                          {priceLabel}
                        </p>
                        {inspectedCape.priceShards > 0 && inspectedCape.priceUsdCents && tebexReady ? (
                          <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-[#9A948E]">
                            or {formatUsdCents(inspectedCape.priceUsdCents)}
                          </p>
                        ) : null}
                      </div>
                    )}

                    {renderInlineFeedback(true)}
                  </div>

                  <div className="space-y-2.5">
                    {owned ? (
                      <button
                        type="button"
                        disabled={isBusyEquip}
                        onClick={() => void handleToggleEquip(inspectedCape, !equipped)}
                        className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60 ${
                          equipped
                            ? 'border-emerald-600 bg-emerald-600 text-white hover:border-emerald-700 hover:bg-emerald-700 dark:border-emerald-500 dark:bg-emerald-600 dark:text-white dark:hover:border-emerald-400 dark:hover:bg-emerald-500'
                            : 'border-transparent bg-[#E25303] text-white hover:bg-[#C74602]'
                        }`}
                      >
                        {isBusyEquip ? (
                          <Loader2 className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                        ) : equipped ? (
                          <CheckCircle2 className="h-4 w-4 text-white" aria-hidden="true" />
                        ) : null}
                        <span>
                          {isBusyEquip ? 'Updating…' : equipped ? 'Equipped' : 'Equip Cape'}
                        </span>
                      </button>
                    ) : dist.mode === 'free_claim' ? (
                      <button
                        type="button"
                        disabled={busyUnlockId !== null || busyCheckoutId !== null}
                        onClick={() => void handleFreeClaim(inspectedCape)}
                        className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {isBusyUnlock ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Gift className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{isBusyUnlock ? 'Claiming…' : dist.actionLabel}</span>
                      </button>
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
                            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-[#202026] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#2A2A32] disabled:opacity-60"
                          >
                            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {isBusyCheckout
                                ? 'Opening…'
                                : inspectedCape.priceUsdCents
                                  ? `Buy ${formatUsdCents(inspectedCape.priceUsdCents)}`
                                  : 'Buy Now'}
                            </span>
                          </button>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const slug = inspectedCape.slug;
                        setInspectedCape(null);
                        navigateStore(effectiveCategory, slug);
                      }}
                      className="inline-flex w-full items-center justify-center rounded-xl border border-slate-900/12 bg-white/45 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-white/75 hover:text-slate-950 dark:border-white/12 dark:bg-white/[0.05] dark:text-[#D2CCC6] dark:hover:bg-white/10 dark:hover:text-white"
                    >
                      Open Product Page
                    </button>
                  </div>
                </aside>
              </div>
            </div>
          </div>
        );
      })()}

      {giftTarget && (
        <GiftCosmeticModal
          cosmetic={giftTarget}
          currentBalance={account?.shardsBalance ?? 0}
          signedIn={Boolean(account)}
          onClose={() => setGiftTarget(null)}
          onSignIn={() => {
            setGiftTarget(null);
            redirectToSignIn();
          }}
          onGiftSuccess={(message) => {
            setCheckoutError(null);
            setUnlockNotice(message);
            void Promise.all([refreshSession(), loadStoreData({forceRefresh: true})]);
          }}
        />
      )}
    </section>
  );
}
