import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  Feather,
  HelpCircle,
  Loader2,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Shield,
  ShoppingBag,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import {ComponentType, useCallback, useEffect, useState} from 'react';
import {COSMETIC_CATEGORY_LABELS, type CosmeticCategory} from '../../shared/bbmodel';
import {computeCapeFps} from '../../shared/cape';
import {ActionLink} from '../components/ActionLink';
import {CapePreview, type CapePreviewFace} from '../components/CapePreview';
import {DiscordIcon} from '../components/Icons';
import {
  EquippedBadgeEmblem,
  MapleAccountIcon,
  MaplePlusBadge,
  MaplePlusGoldTag,
} from '../components/MaplePlusBadge';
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
import type {
  StoreBadgeCatalogItem,
  StoreCatalogResponse,
  StoreCosmeticBundleItem,
  StoreCosmeticItem,
  TebexCheckoutSessionStatus,
} from '../types/platform';

interface StorePageProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

type StoreCategory = 'all' | CosmeticCategory | 'shards';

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
      'Custom golden-amber nametag styling synced beside your verified Maple Account IGN.',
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

const PREVIEW_CATEGORY_TABS: {id: StoreCategory; label: string}[] = [
  {id: 'all', label: 'All Previews'},
  {id: 'cloaks', label: 'Cloaks & Capes'},
  {id: 'wings', label: 'Wings & Auras'},
  {id: 'nametags', label: 'Nametags & Emotes'},
  {id: 'shards', label: "Maple Leaf's Bundles"},
];

const LIVE_CATEGORY_TABS: {id: StoreCategory; label: string}[] = [
  {id: 'all', label: 'All Store Items'},
  {id: 'cloaks', label: 'Cloaks & Capes'},
  {id: 'wings', label: 'Wings & Auras'},
  {id: 'hats', label: 'Hats & Crowns'},
  {id: 'back_items', label: 'Back Items'},
  {id: 'nametags', label: 'Nametags & Emblems'},
  {id: 'pets', label: 'Companions & Pets'},
  {id: 'other', label: 'Custom'},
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
  const [busyShardsUnlockId, setBusyShardsUnlockId] = useState<string | null>(null);
  const [shardsNotice, setShardsNotice] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState<{
    bundleId: string;
    bundleName: string;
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
  const [activeAnimatedPreviewId, setActiveAnimatedPreviewId] = useState<string | null>(null);
  const [inspectedCape, setInspectedCape] = useState<StoreCosmeticItem | null>(null);
  const [inspectFace, setInspectFace] = useState<CapePreviewFace>('back');
  const [inspectPlaying, setInspectPlaying] = useState(true);
  const [inspectGrid, setInspectGrid] = useState(true);
  const [inspectFrame, setInspectFrame] = useState<{idx: number; count: number}>({idx: 0, count: 1});
  const discountState = getActiveShardsDiscount();

  const loadStoreData = useCallback(async () => {
    const [catalogRes, cosmeticsRes] = await Promise.all([
      fetch('/api/v1/store/catalog', {credentials: 'include'})
        .then((res) => (res.ok ? (res.json() as Promise<StoreCatalogResponse>) : null))
        .catch(() => null),
      fetch('/api/v1/store/cosmetics?summary=true', {credentials: 'include'})
        .then((res) =>
          res.ok
            ? (res.json() as Promise<{
                cosmetics?: StoreCosmeticItem[];
                bundles?: StoreCosmeticBundleItem[];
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
        cosmeticBundles: Array.isArray(catalogRes.cosmeticBundles) ? catalogRes.cosmeticBundles : [],
        purchasableBadges: Array.isArray(catalogRes.purchasableBadges)
          ? catalogRes.purchasableBadges
          : [],
      });
    }
    if (cosmeticsRes) {
      setCosmeticsEnabled(cosmeticsRes.enabled !== false);
      setLiveCosmetics(Array.isArray(cosmeticsRes.cosmetics) ? cosmeticsRes.cosmetics : []);
    }
  }, []);

  useEffect(() => {
    void loadStoreData();
  }, [loadStoreData]);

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

  const handleProductCheckout = async (productId: string, label?: string) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);
    setShardsNotice(null);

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

    const bundle = MAPLE_SHARDS_BUNDLES.find((b) => b.id === productId);
    setBusyBundleId(productId);
    const res = await startStoreCheckout(productId);
    setBusyBundleId(null);

    if (!res.ok || !res.checkoutUrl) {
      setCheckoutError(res.error ?? 'Unable to create Tebex checkout basket.');
      return;
    }

    setCheckoutSuccess({
      bundleId: productId,
      bundleName: label ?? bundle?.name ?? productId,
      checkoutUrl: res.checkoutUrl,
    });
    window.location.assign(res.checkoutUrl);
  };

  const handleShardsUnlock = async (kind: 'cosmetic' | 'bundle', id: string) => {
    setCheckoutError(null);
    setCheckoutSuccess(null);
    setShardsNotice(null);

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

    setBusyShardsUnlockId(id);
    const endpoint =
      kind === 'bundle'
        ? `/api/v1/store/cosmetics/bundles/${encodeURIComponent(id)}/purchase`
        : `/api/v1/store/cosmetics/${encodeURIComponent(id)}/purchase`;
    const res = await mapleApiRequest<{ok?: boolean; message?: string}>(endpoint, {
      method: 'POST',
    });
    setBusyShardsUnlockId(null);

    if (!res.ok) {
      setCheckoutError(res.data.error ?? 'Unable to unlock item with Maple Leaf balance.');
      return;
    }

    setShardsNotice(res.data.message ?? 'Item unlocked and synced to your verified Minecraft UUID!');
    await Promise.all([refreshSession(), loadStoreData()]);
  };

  const tebexConfigured =
    catalogOverride?.tebexCheckoutConfigured ?? capabilities.tebexCheckoutConfigured;
  const effectiveAvailability =
    catalogOverride?.productAvailability ?? capabilities.tebexProductAvailability;

  const cosmeticBundles = catalogOverride?.cosmeticBundles ?? [];
  const purchasableBadges = catalogOverride?.purchasableBadges ?? [];
  const hasLiveCosmetics = cosmeticsEnabled && liveCosmetics.length > 0;
  const liveCatalogCount =
    (cosmeticsEnabled ? liveCosmetics.length + cosmeticBundles.length : 0) +
    purchasableBadges.length;

  const anyBundleCheckoutReady = Boolean(
    tebexConfigured && MAPLE_SHARDS_BUNDLES.some((b) => effectiveAvailability?.[b.id]),
  );
  const anyMaplePlusCheckoutReady = Boolean(
    tebexConfigured &&
      ['maple-plus-3m', 'maple-plus-6m', 'maple-plus-12m'].some(
        (id) => effectiveAvailability?.[id],
      ),
  );
  const anyCatalogCheckoutReady = Boolean(
    tebexConfigured &&
      (liveCosmetics.some((c) => effectiveAvailability?.[c.id]) ||
        cosmeticBundles.some((b) => effectiveAvailability?.[b.id]) ||
        purchasableBadges.some((b) => effectiveAvailability?.[b.id])),
  );
  const storeCheckoutLive =
    anyBundleCheckoutReady || anyMaplePlusCheckoutReady || anyCatalogCheckoutReady;

  const categoryTabs = hasLiveCosmetics
    ? LIVE_CATEGORY_TABS.filter(
        (tab) =>
          tab.id === 'all' ||
          tab.id === 'shards' ||
          liveCosmetics.some((item) => item.category === tab.id),
      )
    : PREVIEW_CATEGORY_TABS;

  const filteredLiveCosmetics =
    activeCategory === 'shards'
      ? []
      : activeCategory === 'all'
        ? liveCosmetics
        : liveCosmetics.filter((item) => item.category === activeCategory);

  const visiblePreviewCosmetics =
    hasLiveCosmetics || activeCategory === 'shards'
      ? []
      : activeCategory === 'all'
        ? COSMETIC_PREVIEWS
        : COSMETIC_PREVIEWS.filter((item) => item.category === activeCategory);

  const showBundles = activeCategory === 'all' || activeCategory === 'shards';
  const ownedCosmeticSet = new Set(
    (account?.ownedCosmetics ?? []).flatMap((c) => [c.cosmeticId, c.cosmeticName]),
  );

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

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-[#A5A09B]">
              <span>
                Store Status:{' '}
                {storeCheckoutLive ? 'Live via Tebex' : 'Pending Tebex Configuration'}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span>
                {liveCatalogCount > 0
                  ? `Catalog: ${liveCatalogCount} Live Item${liveCatalogCount === 1 ? '' : 's'}`
                  : 'Cosmetics: Preview-Only'}
              </span>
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
                {storeCheckoutLive || liveCatalogCount > 0
                  ? 'Maple Client Store'
                  : 'Maple Client Store is launching soon.'}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-[#D2CCC6]">
                {storeCheckoutLive || liveCatalogCount > 0
                  ? "Purchase Maple Leaf's bundles, Maple+ subscriptions, cosmetics, bundles, and badges via verified Tebex checkout or Maple Leaf's balance. Deliveries anchor directly to your verified Minecraft UUID."
                  : "Preview upcoming Maple Client cosmetics, animated cloaks, wings, and Maple Leaf's bundles. Configured Tebex packages and released Maple Client cosmetics appear here automatically."}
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
              <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#E25303] dark:text-[#F09A5A]">
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                {account ? (
                  <>
                    <MapleAccountIcon
                      isMaplePlus={Boolean(account.maplePlus || account.maplePlusActive)}
                      primaryRoleId={account.primaryRole?.id}
                      iconColorHex={account.mapleIcon?.colorHex}
                      iconAssetPath={account.mapleIcon?.iconAssetPath}
                      source={account.mapleIcon?.source}
                      sizeClassName="h-4 w-4"
                    />
                    <span>
                      {account.linkedMinecraft?.currentUsername ?? `@${account.handle}`}
                    </span>
                    {(account.maplePlus || account.maplePlusActive) && <MaplePlusGoldTag />}
                    {account.equippedBadge && (
                      <EquippedBadgeEmblem
                        badge={account.equippedBadge}
                        sizeClassName="h-4 w-4"
                      />
                    )}
                    <span>Wallet</span>
                  </>
                ) : (
                  <span>Maple Leaf&apos;s Wallet</span>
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

        {shardsNotice && (
          <div
            role="status"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-950/45 dark:text-emerald-200"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
              <span>{shardsNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setShardsNotice(null)}
              className="rounded-lg border border-current/25 px-2.5 py-1 text-[11px] font-semibold opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Interactive Category Tabs */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Store categories"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-900/10 bg-white/80 p-1 dark:border-white/12 dark:bg-[#141416]"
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
                      : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
            {hasLiveCosmetics
              ? 'Published .bbmodel cosmetics synced directly to Maple Launcher'
              : 'Preview catalog · Final pricing & gifting unlock at launch'}
          </p>
        </div>

        {/* Live Published Cosmetics Grid */}
        {hasLiveCosmetics && filteredLiveCosmetics.length > 0 && (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredLiveCosmetics.map((item) => {
              const owned = ownedCosmeticSet.has(item.id) || ownedCosmeticSet.has(item.slug);
              const tebexReady = Boolean(tebexConfigured && effectiveAvailability?.[item.id]);
              const isBusyShards = busyShardsUnlockId === item.id;
              const isBusyCheckout = busyBundleId === item.id;
              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/92 p-6 shadow-xs transition-colors hover:border-[#E25303]/40 dark:border-white/12 dark:bg-[#19191D]/90"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      {(() => {
                        const isCape = item.category === 'cloaks';
                        const isShowingAnimated =
                          Boolean(item.isAnimated && item.animationSpriteUrl) &&
                          activeAnimatedPreviewId === item.id;
                        const staticThumb =
                          item.thumbnailUrl ?? item.previewImageUrl ?? item.textureUrl ?? '';

                        if (isCape) {
                          if (isShowingAnimated && item.animationSpriteUrl) {
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectedCape(item);
                                  setInspectFace('back');
                                  setInspectPlaying(true);
                                }}
                                aria-label={`Inspect ${item.name}`}
                                className="overflow-hidden rounded-xl border border-slate-900/10 bg-[#1a1a1e] transition-transform hover:scale-[1.03] dark:border-white/15"
                              >
                                <CapePreview
                                  src={item.animationSpriteUrl}
                                  alt={item.name}
                                  animationMetadata={item.animationMetadata ?? null}
                                  face="back"
                                  playing={true}
                                  showTransparencyGrid={true}
                                  className="h-24 w-16 p-1.5"
                                />
                              </button>
                            );
                          }
                          if (item.isAnimated && (item.thumbnailUrl || item.previewImageUrl)) {
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectedCape(item);
                                  setInspectFace('back');
                                  setInspectPlaying(true);
                                }}
                                aria-label={`Inspect ${item.name}`}
                                className="flex h-24 w-16 items-center justify-center overflow-hidden rounded-xl border border-slate-900/10 bg-[#1a1a1e] bg-[conic-gradient(#242429_90deg,transparent_90deg_180deg,#242429_180deg_270deg,transparent_270deg)] bg-[length:12px_12px] p-1.5 transition-transform hover:scale-[1.03] dark:border-white/15"
                              >
                                <img
                                  src={item.thumbnailUrl ?? item.previewImageUrl ?? ''}
                                  alt={item.name}
                                  loading="lazy"
                                  decoding="async"
                                  className="h-full w-full object-contain [image-rendering:pixelated]"
                                />
                              </button>
                            );
                          }
                          if (staticThumb) {
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectedCape(item);
                                  setInspectFace('back');
                                  setInspectPlaying(true);
                                }}
                                aria-label={`Inspect ${item.name}`}
                                className="overflow-hidden rounded-xl border border-slate-900/10 bg-[#1a1a1e] transition-transform hover:scale-[1.03] dark:border-white/15"
                              >
                                <CapePreview
                                  src={staticThumb}
                                  alt={item.name}
                                  animationMetadata={item.isAnimated ? item.animationMetadata ?? null : null}
                                  face="back"
                                  playing={false}
                                  showTransparencyGrid={true}
                                  className="h-24 w-16 p-1.5"
                                />
                              </button>
                            );
                          }
                        }

                        const imageSrc = isShowingAnimated
                          ? item.animationSpriteUrl ?? ''
                          : staticThumb;
                        if (imageSrc) {
                          return (
                            <img
                              src={imageSrc}
                              alt={item.name}
                              loading="lazy"
                              decoding="async"
                              className="h-11 w-11 rounded-xl border border-slate-900/10 bg-slate-100 object-contain p-1 dark:border-white/15 dark:bg-[#141416]"
                            />
                          );
                        }
                        return (
                          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E25303]/20 bg-[#FFF3EC] text-[#E25303] dark:border-white/12 dark:bg-[#202024] dark:text-[#F09A5A]">
                            <Sparkles className="h-5 w-5" aria-hidden="true" />
                          </div>
                        );
                      })()}
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {item.category === 'cloaks' && (
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedCape(item);
                              setInspectFace('back');
                              setInspectPlaying(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-900/12 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 transition-colors hover:border-[#E25303]/40 hover:text-[#E25303] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:text-[#F09A5A]"
                          >
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            <span>Inspect</span>
                          </button>
                        )}
                        {item.isAnimated && (
                          <button
                            type="button"
                            onClick={() =>
                              setActiveAnimatedPreviewId((prev) =>
                                prev === item.id ? null : item.id,
                              )
                            }
                            className="rounded-md border border-[#E25303]/25 bg-[#FFF3EC] px-2 py-0.5 text-[10px] font-semibold text-[#E25303] transition-colors hover:bg-[#FFE6D8] dark:border-[#F09A5A]/30 dark:bg-[#202024] dark:text-[#F09A5A]"
                            title={
                              activeAnimatedPreviewId === item.id
                                ? 'Switch back to static thumbnail'
                                : 'Load animated sprite preview'
                            }
                          >
                            {activeAnimatedPreviewId === item.id ? 'Static' : 'Animated'}
                          </button>
                        )}
                        <span className="rounded-md border border-slate-900/10 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6]">
                          {item.category === 'cloaks'
                            ? item.isAnimated
                              ? 'PNG · Anim'
                              : 'PNG'
                            : `.${item.modelFormat ?? 'bbmodel'}`}
                        </span>
                      </div>
                    </div>

                    <p className="mt-4 text-xs font-medium text-[#E25303] dark:text-[#F09A5A]">
                      {COSMETIC_CATEGORY_LABELS[item.category] ?? item.category}
                    </p>
                    <h2 className="mt-1 font-display text-lg font-bold text-slate-950 dark:text-white">
                      {item.name}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {item.description}
                    </p>
                    {item.compatibilityWarnings && item.compatibilityWarnings.length > 0 && (
                      <p
                        title={item.compatibilityWarnings.map((w) => w.message).join(' | ')}
                        className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300"
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{item.compatibilityWarnings[0].message}</span>
                      </p>
                    )}
                  </div>

                  <div className="mt-6 space-y-3 border-t border-slate-900/[0.06] pt-4 dark:border-white/[0.08]">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-[#A5A09B]">
                      <span>{item.compatibility}</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {item.priceShards > 0
                          ? `${item.priceShards.toLocaleString()} Maple Leaf's`
                          : item.priceUsdCents
                            ? `$${(item.priceUsdCents / 100).toFixed(2)}`
                            : 'Special'}
                      </span>
                    </div>

                    {owned ? (
                      <div className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-950/35 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Owned in Maple Wardrobe</span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {item.priceShards > 0 && (
                          <button
                            type="button"
                            disabled={busyShardsUnlockId !== null || busyBundleId !== null}
                            onClick={() => void handleShardsUnlock('cosmetic', item.id)}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                          >
                            {isBusyShards ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <MapleShardIcon className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {isBusyShards ? 'Unlocking…' : `Unlock (${item.priceShards.toLocaleString()})`}
                            </span>
                          </button>
                        )}
                        {tebexReady && (
                          <button
                            type="button"
                            disabled={busyShardsUnlockId !== null || busyBundleId !== null}
                            onClick={() => void handleProductCheckout(item.id, item.name)}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:hover:bg-[#202024]"
                          >
                            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {isBusyCheckout
                                ? 'Creating…'
                                : item.priceUsdCents
                                  ? `Buy $${(item.priceUsdCents / 100).toFixed(2)}`
                                  : 'Buy via Tebex'}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Active Cosmetic Bundles */}
        {cosmeticsEnabled && cosmeticBundles.length > 0 && activeCategory !== 'shards' && (
          <div className="mt-10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                Cosmetic Bundles
              </h2>
              <span className="text-xs text-slate-500 dark:text-[#A5A09B]">
                Unlock curated cosmetic sets together
              </span>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {cosmeticBundles.map((bundle) => {
                const isBusyCheckout = busyBundleId === bundle.id;
                const isBusyShards = busyShardsUnlockId === bundle.id;
                const tebexReady = Boolean(
                  tebexConfigured && (bundle.checkoutEnabled || effectiveAvailability?.[bundle.id]),
                );
                return (
                  <article
                    key={bundle.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/92 p-5 shadow-xs dark:border-white/12 dark:bg-[#19191D]/90"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#E25303] dark:text-[#F09A5A]">
                          Bundle ({bundle.cosmeticIds.length} items)
                        </span>
                        {bundle.priceUsdCents !== null && bundle.priceUsdCents > 0 && (
                          <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                            ${(bundle.priceUsdCents / 100).toFixed(2)}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-white">
                        {bundle.name}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                        {bundle.description}
                      </p>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-900/[0.06] pt-3.5 dark:border-white/[0.08]">
                      {bundle.priceShards > 0 && (
                        <button
                          type="button"
                          disabled={busyShardsUnlockId !== null || busyBundleId !== null}
                          onClick={() => void handleShardsUnlock('bundle', bundle.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black"
                        >
                          {isBusyShards ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <MapleShardIcon className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isBusyShards
                              ? 'Unlocking…'
                              : `${bundle.priceShards.toLocaleString()} Leaf's`}
                          </span>
                        </button>
                      )}
                      {tebexReady && (
                        <button
                          type="button"
                          disabled={busyShardsUnlockId !== null || busyBundleId !== null}
                          onClick={() => void handleProductCheckout(bundle.id, bundle.name)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isBusyCheckout ? 'Creating…' : 'Buy via Tebex'}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* Purchasable Partner & Event Player Badges */}
        {purchasableBadges.length > 0 && activeCategory !== 'shards' && (
          <div className="mt-10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                Player Badges
              </h2>
              <span className="text-xs text-slate-500 dark:text-[#A5A09B]">
                Optional Partner Server &amp; Event emblems displayed after your IGN when equipped
              </span>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {purchasableBadges.map((badge) => {
                const isBusyCheckout = busyBundleId === badge.id;
                const tebexReady = Boolean(
                  tebexConfigured && (badge.checkoutEnabled || effectiveAvailability?.[badge.id]),
                );
                return (
                  <article
                    key={badge.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/92 p-5 shadow-xs dark:border-white/12 dark:bg-[#19191D]/90"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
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
                          <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                            ${(badge.priceUsdCents / 100).toFixed(2)}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                        {badge.description}
                      </p>
                      {(badge.associatedPartnerName || badge.eventName || badge.campaignDeadlineIso) && (
                        <p className="mt-2 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          {badge.associatedPartnerName
                            ? `Partner: ${badge.associatedPartnerName}`
                            : badge.eventName
                              ? `Event: ${badge.eventName}`
                              : ''}
                          {badge.campaignDeadlineIso
                            ? ` · Ends ${new Date(badge.campaignDeadlineIso).toLocaleDateString()}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <div className="mt-4 border-t border-slate-900/[0.06] pt-3.5 dark:border-white/[0.08]">
                      {tebexReady ? (
                        <button
                          type="button"
                          disabled={busyBundleId !== null}
                          onClick={() => void handleProductCheckout(badge.id, `${badge.name} Badge`)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isBusyCheckout ? 'Creating Checkout…' : 'Buy Badge via Tebex'}</span>
                        </button>
                      ) : (
                        <span className="block text-center text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          Pending Tebex package configuration
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* Cosmetics Preview Grid (shown only when no published cosmetics exist) */}
        {visiblePreviewCosmetics.length > 0 && (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {visiblePreviewCosmetics.map((item) => {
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
                        onClick={() => void handleProductCheckout(bundle.id, bundle.name)}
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

      {inspectedCape && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect ${inspectedCape.name}`}
          onClick={() => setInspectedCape(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/15 bg-[#19191D] text-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#F09A5A]">
                  {COSMETIC_CATEGORY_LABELS[inspectedCape.category] ?? inspectedCape.category}
                </p>
                <h2 className="font-display text-base font-bold text-white">
                  {inspectedCape.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInspectedCape(null)}
                aria-label="Close cape preview"
                className="rounded-lg border border-white/12 p-1.5 text-[#A5A09B] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <CapePreview
              src={
                inspectedCape.isAnimated && inspectedCape.animationSpriteUrl
                  ? inspectedCape.animationSpriteUrl
                  : inspectedCape.textureUrl ??
                    inspectedCape.previewImageUrl ??
                    inspectedCape.thumbnailUrl ??
                    ''
              }
              alt={inspectedCape.name}
              animationMetadata={inspectedCape.animationMetadata ?? null}
              face={inspectFace}
              playing={Boolean(inspectedCape.isAnimated) && inspectPlaying}
              showTransparencyGrid={inspectGrid}
              onFrameChange={(idx, count) => setInspectFrame({idx, count})}
              className="h-72 w-full p-6"
            />

            <div className="space-y-3 border-t border-white/10 bg-[#141416] px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#19191D] p-0.5">
                  {(['back', 'front', 'sheet'] as CapePreviewFace[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setInspectFace(f)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors ${
                        inspectFace === f
                          ? 'bg-[#E25303] text-white'
                          : 'text-[#A5A09B] hover:text-white'
                      }`}
                    >
                      {f === 'sheet' ? 'Texture Sheet' : f}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInspectGrid((g) => !g)}
                    className="rounded-lg border border-white/12 px-2.5 py-1 text-[11px] font-semibold text-[#D2CCC6] hover:bg-white/10"
                  >
                    {inspectGrid ? 'Hide Grid' : 'Show Grid'}
                  </button>
                  {inspectedCape.isAnimated && (
                    <button
                      type="button"
                      onClick={() => setInspectPlaying((p) => !p)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#F09A5A]/35 bg-[#E25303]/15 px-2.5 py-1 text-[11px] font-semibold text-[#F09A5A] hover:bg-[#E25303]/25"
                    >
                      {inspectPlaying ? (
                        <>
                          <Pause className="h-3 w-3" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" />
                          <span>Play</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A5A09B]">
                <span className="font-mono">
                  {inspectedCape.isAnimated && inspectedCape.animationMetadata
                    ? `${inspectedCape.animationMetadata.frameWidth}×${inspectedCape.animationMetadata.frameHeight} · Frame ${inspectFrame.idx + 1}/${inspectFrame.count} · ${computeCapeFps(inspectedCape.animationMetadata.frameTimeMs)} FPS`
                    : 'Static PNG cape · Transparency preserved'}
                </span>
                <span>{inspectedCape.compatibility}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
