import {
  ArrowRight,
  Check,
  Flame,
  Layers,
  LifeBuoy,
  Link2,
  Plus,
  ReceiptText,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {type FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {useSavedOutfits} from '../../hooks/useSavedOutfits';
import {
  dashboardApiFetch,
  type DashboardFriendEntry,
  type InventoryCosmeticItem,
} from '../../lib/dashboardApi';
import {RESOLVED_PRESENCE_META, usePlayerPresence} from '../../lib/presence';
import type {DashboardTab} from '../../lib/router';
import {getSupportAbsoluteUrl} from '../../lib/surface';
import {filterAndSortTransactions, getTransactionTypeLabel} from '../../lib/transactions';
import {formatCooldownRemaining} from '../../../shared/streakRules';
import {AccountAvatar} from '../AccountAvatar';
import {MaplePlusBadge} from '../MaplePlusBadge';
import {MapleShardIcon} from '../MapleShardIcon';
import {ServerLogoBadge} from '../ServerLogoBadge';
import {DashboardSkinHero} from './DashboardSkinHero';
import {MinecraftFireCanvas} from './MinecraftFireCanvas';

interface OverviewSummaryResponse {
  overview?: {
    profile?: {
      username?: string;
      favoriteServer?: string | null;
      favoriteServerAddress?: string | null;
      favoriteServerLogoUrl?: string | null;
      presenceStatus?: string;
      bodyRenderUrl?: string;
      avatarUrl?: string;
    };
    shards?: {
      balance?: number;
    };
    streak?: {
      currentStreak?: number;
      canClaimToday?: boolean;
      todayRewardShards?: number;
      nextClaimAtIso?: string | null;
      cooldownRemainingMs?: number;
      launcherOpenedToday?: boolean;
      streakSource?: 'launcher';
    };
    playtime?: {
      totalHours?: number;
    };
  };
}

interface OverviewTabProps {
  onNavigateDashboardTab: (tab: DashboardTab) => void;
  onDataMutated: () => void;
}

// Unified sharp popover-matched card surface (neutral obsidian in dark mode, crisp white in light mode)
const CARD_BASE =
  'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]';

export function OverviewTab({onNavigateDashboardTab, onDataMutated}: OverviewTabProps) {
  const {account, transactions, navigate, openMaplePlusModal} = usePlatform();
  const {status: livePresence} = usePlayerPresence(Boolean(account));

  const linkedMc = account?.linkedMinecraft;
  const isVerifiedMc = Boolean(
    linkedMc && linkedMc.ownershipVerifiedViaMicrosoft && linkedMc.minecraftUuid,
  );
  const ownerKey = linkedMc?.minecraftUuid || account?.id || null;

  const [inventory, setInventory] = useState<InventoryCosmeticItem[]>([]);
  const [inventoryLoaded, setInventoryLoaded] = useState(false);
  const [friendsCount, setFriendsCount] = useState<number>(0);
  const [streakDays, setStreakDays] = useState<number>(0);
  const [canClaimStreak, setCanClaimStreak] = useState<boolean>(false);
  const [todayRewardShards, setTodayRewardShards] = useState<number>(0);
  const [nextClaimAtIso, setNextClaimAtIso] = useState<string | null>(null);
  const [launcherOpenedToday, setLauncherOpenedToday] = useState<boolean>(false);
  const [cooldownNowMs, setCooldownNowMs] = useState<number>(() => Date.now());
  const [favoriteServer, setFavoriteServer] = useState<string | null>(null);
  const [favoriteServerAddress, setFavoriteServerAddress] = useState<string | null>(null);
  const [favoriteServerLogoUrl, setFavoriteServerLogoUrl] = useState<string | null>(null);
  const [claimingStreak, setClaimingStreak] = useState(false);

  const [showSaveForm, setShowSaveForm] = useState(false);
  const [newOutfitName, setNewOutfitName] = useState('');
  const [feedback, setFeedback] = useState<{kind: 'ok' | 'err'; text: string} | null>(null);

  const loadData = useCallback(async () => {
    const overviewPromise = dashboardApiFetch<OverviewSummaryResponse>('/api/v1/dashboard/overview');
    const invPromise = isVerifiedMc
      ? dashboardApiFetch<{items?: InventoryCosmeticItem[]}>('/api/v1/account/inventory')
      : Promise.resolve(null);
    const friendsPromise = isVerifiedMc
      ? dashboardApiFetch<{friends?: DashboardFriendEntry[]}>('/api/v1/client/social/friends')
      : Promise.resolve(null);

    const [overviewRes, invRes, friendsRes] = await Promise.all([
      overviewPromise,
      invPromise,
      friendsPromise,
    ]);

    if (overviewRes.ok && overviewRes.data.overview) {
      const ov = overviewRes.data.overview;
      setStreakDays(ov.streak?.currentStreak ?? 0);
      setCanClaimStreak(Boolean(ov.streak?.canClaimToday));
      setTodayRewardShards(ov.streak?.todayRewardShards ?? 0);
      setNextClaimAtIso(ov.streak?.nextClaimAtIso ?? null);
      setLauncherOpenedToday(Boolean(ov.streak?.launcherOpenedToday));
      setCooldownNowMs(Date.now());
      setFavoriteServer(ov.profile?.favoriteServer ?? null);
      setFavoriteServerAddress(ov.profile?.favoriteServerAddress ?? null);
      setFavoriteServerLogoUrl(ov.profile?.favoriteServerLogoUrl ?? null);
    }
    if (invRes && invRes.ok) {
      setInventory(invRes.data.items ?? []);
    }
    if (friendsRes && friendsRes.ok) {
      setFriendsCount(friendsRes.data.friends?.length ?? 0);
    }
    setInventoryLoaded(true);
  }, [isVerifiedMc]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!nextClaimAtIso || canClaimStreak) return;
    const targetMs = Date.parse(nextClaimAtIso);
    if (!Number.isFinite(targetMs)) return;
    const tick = () => {
      const now = Date.now();
      setCooldownNowMs(now);
      if (now >= targetMs) {
        setCanClaimStreak(true);
        setNextClaimAtIso(null);
      }
    };
    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, [nextClaimAtIso, canClaimStreak]);

  const cooldownRemainingMs = useMemo(() => {
    if (canClaimStreak || !nextClaimAtIso) return 0;
    const targetMs = Date.parse(nextClaimAtIso);
    if (!Number.isFinite(targetMs)) return 0;
    return Math.max(0, targetMs - cooldownNowMs);
  }, [canClaimStreak, nextClaimAtIso, cooldownNowMs]);

  const {
    outfits,
    activeOutfitId,
    applyingOutfitId,
    saveCurrentOutfit,
    applyOutfit,
  } = useSavedOutfits({
    ownerKey,
    items: inventory,
    onItemsUpdated: setInventory,
    onChanged: onDataMutated,
  });

  const itemMap = useMemo(() => {
    const map = new Map<string, InventoryCosmeticItem>();
    for (const item of inventory) map.set(item.cosmeticId, item);
    return map;
  }, [inventory]);

  const equippedItems = useMemo(
    () => inventory.filter((item) => item.equipped),
    [inventory],
  );

  const equippedCape = useMemo(
    () => equippedItems.find((item) => /cape|cloak/i.test(item.kind)) ?? null,
    [equippedItems],
  );

  const recentTransactions = useMemo(
    () => filterAndSortTransactions(transactions, {}).slice(0, 4),
    [transactions],
  );

  const displayName =
    linkedMc?.currentUsername ??
    account?.linkedDiscord?.globalName ??
    account?.handle ??
    'Player';

  const presenceMeta = RESOLVED_PRESENCE_META[livePresence] ?? RESOLVED_PRESENCE_META.offline;
  const isMaplePlus = Boolean(account?.maplePlus || account?.maplePlusActive);

  const handleSaveCurrent = (event: FormEvent) => {
    event.preventDefault();
    const res = saveCurrentOutfit(newOutfitName);
    if (!res.ok) {
      setFeedback({kind: 'err', text: res.error});
      return;
    }
    setNewOutfitName('');
    setShowSaveForm(false);
    setFeedback({kind: 'ok', text: `Saved outfit "${res.outfit.name}".`});
  };

  const handleApplyOutfit = async (outfitId: string) => {
    const target = outfits.find((o) => o.id === outfitId);
    if (!target) return;
    setFeedback(null);
    const res = await applyOutfit(target);
    if (!res.ok) {
      setFeedback({kind: 'err', text: res.error});
      return;
    }
    setFeedback({kind: 'ok', text: res.message});
  };

  const handleClaimStreak = async () => {
    if (claimingStreak || !canClaimStreak) return;
    setClaimingStreak(true);
    setFeedback(null);
    const res = await dashboardApiFetch<{
      awardedShards?: number;
      newStreak?: number;
      nextClaimAtIso?: string | null;
      overview?: OverviewSummaryResponse['overview'];
    }>('/api/v1/dashboard/streak/claim', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setClaimingStreak(false);
    if (!res.ok) {
      if (res.data.nextClaimAtIso) {
        setCanClaimStreak(false);
        setNextClaimAtIso(res.data.nextClaimAtIso);
        setCooldownNowMs(Date.now());
      }
      setFeedback({kind: 'err', text: res.data.error ?? 'Could not claim Maple Shards.'});
      return;
    }
    setStreakDays(res.data.overview?.streak?.currentStreak ?? res.data.newStreak ?? streakDays);
    setLauncherOpenedToday(Boolean(res.data.overview?.streak?.launcherOpenedToday));
    setTodayRewardShards(res.data.overview?.streak?.todayRewardShards ?? todayRewardShards);
    setNextClaimAtIso(
      res.data.overview?.streak?.nextClaimAtIso ?? res.data.nextClaimAtIso ?? null,
    );
    setCooldownNowMs(Date.now());
    setCanClaimStreak(false);
    setFeedback({
      kind: 'ok',
      text: `Claimed +${(res.data.awardedShards ?? 0).toLocaleString()} Maple Shards. Next claim in 24h.`,
    });
    onDataMutated();
  };

  return (
    <div className="flex flex-col gap-5">
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
            feedback.kind === 'ok'
              ? 'border-[#E25303]/25 bg-[#FFF3EC] text-[#B44100] dark:border-[#E25303]/35 dark:bg-[#1E1410] dark:text-[#FF9E61]'
              : 'border-red-500/25 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="rounded-md p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Expansive 3-Column Bento Grid filling full 1600px workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        {/* LEFT COLUMN: Live 3D Character Hero Showcase (zoomed-in, idle-only) */}
        <div className="maple-dash-surface maple-widget-snow-cap group relative flex min-h-[480px] flex-col justify-between rounded-2xl border border-white/80 bg-gradient-to-b from-[#FFE9D8] via-[#FFD4B5] to-[#FABF96] p-5 ring-1 ring-slate-900/[0.08] lg:col-span-4 lg:min-h-[540px] xl:col-span-3 dark:border-white/[0.11] dark:bg-gradient-to-b dark:from-[#1B1B22] dark:via-[#14141A] dark:to-[#0E0E13] dark:ring-white/[0.04]">
          {/* Subtle atmospheric sheen & radial stage glow clipped cleanly inside radius */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
            <div className="maple-plane-drift absolute -top-16 -right-12 h-[140%] w-36 bg-white/25 dark:bg-white/[0.03]" />
            <div className="absolute top-[42%] left-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/25 blur-3xl dark:bg-[#E25303]/[0.11]" />
          </div>

          {/* Top label + equipped shortcut */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-bold tracking-wider text-[#9A3803] uppercase dark:text-zinc-300">
              Your Character
            </span>
            {isVerifiedMc && (
              <button
                type="button"
                onClick={() => onNavigateDashboardTab('inventory')}
                className="inline-flex items-center gap-1 rounded-lg border border-white/80 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-slate-900 ring-1 ring-slate-900/[0.06] transition-colors hover:bg-white dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-zinc-100 dark:ring-white/[0.04] dark:hover:bg-white/[0.11]"
              >
                <Sparkles className="maple-sparkle-twinkle h-3 w-3 text-[#E25303] dark:text-[#FF8A45]" aria-hidden="true" />
                <span>{equippedItems.length} equipped</span>
              </button>
            )}
          </div>

          {/* Character Stage — zoomed in closer, strictly idle animation on Dashboard */}
          <div className="relative z-10 my-1 flex flex-1 items-center justify-center">
            {isVerifiedMc && linkedMc?.currentUsername ? (
              <div className="h-[370px] w-full max-w-[340px] sm:h-[405px]">
                <DashboardSkinHero
                  minecraftUsername={linkedMc.currentUsername}
                  minecraftUuid={linkedMc.minecraftUuid}
                  displayName={displayName}
                  equippedCape={
                    equippedCape
                      ? {
                          cosmeticId: equippedCape.cosmeticId,
                          cosmeticName: equippedCape.cosmeticName,
                          textureUrl: equippedCape.textureUrl,
                        }
                      : null
                  }
                />
              </div>
            ) : account ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <AccountAvatar
                  account={account}
                  sizeClassName="h-24 w-24"
                  roundedClassName="rounded-2xl"
                  textSizeClassName="text-3xl"
                />
                <button
                  type="button"
                  onClick={() => navigate('account', 'minecraft')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_rgba(226,83,3,0.32),inset_0_1px_0_rgba(255,255,255,0.25)] transition-colors hover:bg-[#C74602]"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Link Minecraft</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Sharp Welcome Inset Card */}
          <div className="relative z-10 rounded-xl border border-white/80 bg-white/[0.94] px-4 py-3.5 ring-1 ring-slate-900/[0.08] shadow-[0_10px_24px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.95)] dark:border-white/[0.11] dark:bg-[#0F0F14]/[0.96] dark:ring-white/[0.04] dark:shadow-[0_12px_28px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)]">
            <p className="truncate font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-white">
              Welcome back, {displayName}!
            </p>
            <div
              className={`mt-1.5 inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                livePresence === 'dnd'
                  ? 'border-red-500/30 bg-red-500/[0.1] text-red-700 dark:border-red-400/30 dark:bg-red-500/[0.14] dark:text-red-300'
                  : 'border-slate-900/[0.08] bg-slate-100/95 text-slate-700 dark:border-white/[0.08] dark:bg-white/[0.06] dark:text-zinc-300'
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex h-2.5 w-2.5 items-center justify-center rounded-full ${presenceMeta.dotClass} ${
                  livePresence === 'online' ? 'animate-pulse' : ''
                }`}
              >
                {livePresence === 'dnd' && (
                  <span className="h-[1.5px] w-[5.5px] rounded-full bg-white" />
                )}
              </span>
              <span>{presenceMeta.label}</span>
            </div>
          </div>
        </div>

        {/* CENTER COLUMN: Saved Outfits | 3 Metric Cards | Recent Transactions */}
        <div className="flex flex-col gap-5 lg:col-span-5 xl:col-span-6">
          {/* Saved Outfits Quick-Swap Hero Card */}
          <div className={`${CARD_BASE} relative flex min-h-[168px] flex-col justify-between p-5 sm:p-6`}>
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
              <div className="maple-glow-breathe absolute -top-14 -right-14 h-48 w-48 rounded-full bg-[#E25303]/[0.1] blur-3xl dark:bg-[#E25303]/[0.12]" />
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="maple-icon-float h-4 w-4 text-[#E25303] dark:text-[#FF8A45]" aria-hidden="true" />
                <span className="font-mono text-[11px] font-bold tracking-wider text-[#9A3803] uppercase dark:text-zinc-300">
                  Saved Outfits
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {isVerifiedMc && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSaveForm((prev) => !prev);
                      setFeedback(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-2.5 py-1.5 text-[11px] font-bold text-white shadow-[0_4px_12px_rgba(226,83,3,0.3),inset_0_1px_0_rgba(255,255,255,0.24)] transition-colors hover:bg-[#C74602]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Save Look</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigateDashboardTab('inventory')}
                  className="rounded-lg border border-slate-900/[0.08] bg-slate-100/90 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 transition-colors hover:bg-slate-200/80 dark:border-white/[0.11] dark:bg-white/[0.06] dark:text-zinc-200 dark:hover:bg-white/[0.12]"
                >
                  Manage
                </button>
              </div>
            </div>

            {showSaveForm && (
              <form
                onSubmit={handleSaveCurrent}
                className="relative z-10 mt-3 flex items-center gap-2 rounded-xl border border-slate-900/[0.1] bg-slate-50 p-2 dark:border-white/[0.12] dark:bg-[#0D0D12]"
              >
                <input
                  type="text"
                  maxLength={32}
                  value={newOutfitName}
                  onChange={(e) => setNewOutfitName(e.target.value)}
                  placeholder={`Outfit name (${equippedItems.length} equipped)`}
                  aria-label="Outfit name"
                  className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-zinc-500"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C74602]"
                >
                  Save
                </button>
              </form>
            )}

            <div className="relative z-10 mt-4 flex-1">
              {!isVerifiedMc ? (
                <div className="flex h-full min-h-[120px] flex-col items-start justify-center">
                  <p className="font-display text-xl font-extrabold text-slate-950 dark:text-white">
                    Quick-swap your looks
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-zinc-400">
                    Link your Minecraft account to save multi-cosmetic outfits and swap them in one click.
                  </p>
                </div>
              ) : outfits.length === 0 ? (
                <div className="flex h-full min-h-[120px] flex-col items-start justify-end">
                  <p className="font-display text-4xl font-extrabold tabular-nums text-[#E25303] dark:text-[#FF8A45]">
                    0
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
                    Saved Outfits
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                    {equippedItems.length > 0
                      ? `Save your ${equippedItems.length} equipped ${equippedItems.length === 1 ? 'cosmetic' : 'cosmetics'} for instant swapping.`
                      : 'Equip cosmetics in the Cosmetics tab, then save combinations here.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {outfits.slice(0, 6).map((outfit) => {
                    const isActive = activeOutfitId === outfit.id;
                    const isBusy = applyingOutfitId === outfit.id;
                    const thumbs = outfit.cosmeticIds
                      .map((id) => itemMap.get(id))
                      .filter((item): item is InventoryCosmeticItem => Boolean(item))
                      .slice(0, 3);
                    return (
                      <div
                        key={outfit.id}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
                          isActive
                            ? 'border-emerald-500/45 bg-emerald-50/60 dark:border-emerald-400/40 dark:bg-emerald-500/[0.08]'
                            : 'border-slate-900/[0.08] bg-slate-50/80 hover:bg-slate-100/90 dark:border-white/[0.09] dark:bg-[#1B1B22] dark:hover:border-white/[0.16] dark:hover:bg-[#202028]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex -space-x-2">
                            {thumbs.length > 0 ? (
                              thumbs.map((t) => (
                                <div
                                  key={t.cosmeticId}
                                  className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border border-white bg-[#FFF6F0] shadow-xs dark:border-[#141418] dark:bg-[#272730]"
                                >
                                  {t.textureUrl ? (
                                    <img
                                      src={t.textureUrl}
                                      alt={t.cosmeticName}
                                      className="h-full w-full object-contain p-0.5"
                                    />
                                  ) : (
                                    <Sparkles className="h-3.5 w-3.5 text-[#E25303]/70 dark:text-[#FF8A45]" aria-hidden="true" />
                                  )}
                                </div>
                              ))
                            ) : (
                              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#FF8A45]">
                                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-950 dark:text-zinc-100">
                              {outfit.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                              {outfit.cosmeticIds.length}{' '}
                              {outfit.cosmeticIds.length === 1 ? 'cosmetic' : 'cosmetics'}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy || !inventoryLoaded}
                          onClick={() => void handleApplyOutfit(outfit.id)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-60 ${
                            isActive
                              ? 'bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : 'bg-[#E25303] text-white shadow-[0_3px_10px_rgba(226,83,3,0.28)] hover:bg-[#C74602]'
                          }`}
                        >
                          {isActive ? (
                            <>
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>Active</span>
                            </>
                          ) : (
                            <span>{isBusy ? 'Swapping...' : 'Equip'}</span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {outfits.length > 6 && (
                <button
                  type="button"
                  onClick={() => onNavigateDashboardTab('inventory')}
                  className="mt-3 text-left text-[11px] font-semibold text-[#C74602] hover:underline dark:text-[#FF8A45]"
                >
                  View all {outfits.length} saved outfits →
                </button>
              )}
            </div>
          </div>

          {/* 3-Column Metrics Row: Maple Shards | Equipped | Friends */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className={`${CARD_BASE} flex min-h-[116px] flex-col justify-between p-4 sm:p-5`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
                  Maple Shards
                </span>
                <MapleShardIcon className="maple-icon-float h-5 w-5 shrink-0" />
              </div>
              <p className="font-display text-3xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {(account?.shardsBalance ?? 0).toLocaleString()}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigateDashboardTab('inventory')}
              className={`${CARD_BASE} group flex min-h-[116px] flex-col justify-between p-4 text-left transition-colors hover:border-[#E25303]/35 sm:p-5 dark:hover:border-white/[0.22]`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
                  Equipped
                </span>
                <Sparkles className="maple-sparkle-twinkle h-4 w-4 text-[#E25303] dark:text-[#FF8A45]" aria-hidden="true" />
              </div>
              <div className="flex items-baseline gap-2">
                <p className="font-display text-3xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                  {equippedItems.length}
                </p>
                <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  of {inventory.length} owned
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDashboardTab('friends')}
              className={`${CARD_BASE} group flex min-h-[116px] flex-col justify-between p-4 text-left transition-colors hover:border-[#E25303]/35 sm:p-5 dark:hover:border-white/[0.22]`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
                  Friends
                </span>
                <Users className="h-4 w-4 text-emerald-600 transition-transform duration-200 group-hover:scale-110 dark:text-emerald-400" aria-hidden="true" />
              </div>
              <div className="flex items-end justify-between gap-2">
                <p className="font-display text-3xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                  {friendsCount.toLocaleString()}
                </p>
                <ArrowRight className="mb-1 h-4 w-4 text-slate-400 transition-transform duration-200 group-hover:translate-x-0.5 dark:text-zinc-500" aria-hidden="true" />
              </div>
            </button>
          </div>

          {/* Recent Transactions Preview Strip */}
          <div className={`${CARD_BASE} flex flex-1 flex-col p-5`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ReceiptText className="h-4 w-4 text-[#E25303] dark:text-[#FF8A45]" aria-hidden="true" />
                <span className="font-mono text-[11px] font-bold tracking-wider text-slate-600 uppercase dark:text-zinc-300">
                  Recent Transactions
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigateDashboardTab('transactions')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] transition-colors hover:underline dark:text-[#FF8A45]"
              >
                <span>View all</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {recentTransactions.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-zinc-400">
                No transactions yet. Purchases, Shards packs, and gifts will appear here.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {recentTransactions.map((tx) => {
                  const positive = tx.amountShards > 0;
                  const reversed = tx.status === 'refunded' || tx.status === 'disputed';
                  return (
                    <div key={tx.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          {tx.description}
                        </p>
                        <p className="mt-0.5 font-mono text-[10.5px] text-slate-500 dark:text-zinc-500">
                          {getTransactionTypeLabel(tx.type)} ·{' '}
                          {new Date(tx.createdAtIso).toLocaleDateString()}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-xs font-bold tabular-nums ${
                          reversed
                            ? 'text-rose-600 line-through dark:text-rose-300'
                            : positive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-800 dark:text-zinc-200'
                        }`}
                      >
                        {tx.amountShards !== 0
                          ? `${positive ? '+' : ''}${tx.amountShards.toLocaleString()} Shards`
                          : tx.amountCents && tx.amountCents > 0
                            ? `${(tx.currency || 'USD').toUpperCase()} ${(tx.amountCents / 100).toFixed(2)}`
                            : tx.status.toUpperCase()}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Favorite Server | Login Streak (Minecraft Fire!) | Maple+ | Need Help? */}
        <div className="flex flex-col gap-5 lg:col-span-3">
          {/* Favorite Server — displays actual server logo */}
          <div className={`${CARD_BASE} p-4 sm:p-5`}>
            <div className="flex items-start gap-3">
              <ServerLogoBadge
                serverName={favoriteServer}
                serverAddress={favoriteServerAddress}
                logoUrl={favoriteServerLogoUrl}
                sizeClassName="mt-0.5 h-10 w-10"
                roundedClassName="rounded-lg"
                iconClassName="h-4 w-4"
              />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
                  Favorite Server
                </p>
                {favoriteServer ? (
                  <div className="mt-1">
                    <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                      {favoriteServer}
                    </p>
                    {favoriteServerAddress && favoriteServerAddress !== favoriteServer && (
                      <p className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        {favoriteServerAddress}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                    Play with Maple Client on a server to see your favorite here.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Launcher Streak & 24h Shards Claim — Authentic animated pixelated Minecraft fire background */}
          <div className="maple-dash-surface maple-widget-snow-cap relative flex min-h-[168px] flex-col justify-between rounded-2xl border border-orange-500/30 bg-[#1B0E09] p-5 ring-1 ring-orange-500/20 dark:border-orange-400/25 dark:bg-[#140B08] dark:ring-white/[0.04]">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
              <div className="absolute inset-0 bg-gradient-to-b from-[#130906] via-[#210D06] to-[#361205]" />
              <MinecraftFireCanvas className="absolute inset-x-0 bottom-0 h-[92%] w-full opacity-95" />
              <div className="absolute inset-0 bg-gradient-to-b from-[#120805]/72 via-[#120805]/20 to-transparent" />
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-bold tracking-wider text-orange-200/95 uppercase drop-shadow-xs">
                Launcher Streak
              </span>
              <Flame className="maple-flame-flicker h-4 w-4 text-amber-400 drop-shadow-[0_0_6px_rgba(251,191,36,0.65)]" aria-hidden="true" />
            </div>

            <div className="relative z-10 mt-5 flex flex-col gap-2">
              <div className="flex items-end justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-5xl leading-none font-extrabold tabular-nums text-amber-300 drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                    {streakDays}
                  </span>
                  <span className="text-xs font-bold text-orange-100 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
                    {streakDays === 1 ? 'Day Streak' : 'Days Streak'}
                  </span>
                </div>
                {canClaimStreak ? (
                  <button
                    type="button"
                    disabled={claimingStreak}
                    onClick={() => void handleClaimStreak()}
                    className="rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 shadow-[0_4px_14px_rgba(245,158,11,0.45)] transition-colors hover:bg-amber-300 disabled:opacity-60"
                  >
                    {claimingStreak ? '...' : `Claim +${todayRewardShards}`}
                  </button>
                ) : cooldownRemainingMs > 0 ? (
                  <span className="rounded-lg border border-orange-300/25 bg-black/45 px-2.5 py-1 font-mono text-[10.5px] font-semibold text-orange-100/95 backdrop-blur-xs">
                    Next in {formatCooldownRemaining(cooldownRemainingMs)}
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] font-medium text-orange-100/80 drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
                {launcherOpenedToday
                  ? 'Streak counted today via Maple Launcher. Shards reset every 24h.'
                  : 'Open the Maple Launcher daily to grow your streak. Shards reset every 24h.'}
              </p>
            </div>
          </div>

          {/* Maple+ Membership */}
          <div className={`${CARD_BASE} group relative flex-1 p-5`}>
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
              <div className="maple-glow-breathe absolute -right-10 -bottom-10 h-32 w-32 rounded-full bg-amber-400/15 blur-2xl dark:bg-amber-400/[0.08]" />
            </div>
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="maple-icon-float inline-flex">
                    <MaplePlusBadge sizeClassName="h-4 w-4" />
                  </span>
                  <span className="font-mono text-[10.5px] font-bold tracking-wider text-amber-700 uppercase dark:text-amber-300">
                    Maple+ Membership
                  </span>
                </div>
                <h3 className="mt-2 font-display text-lg font-extrabold text-slate-950 dark:text-white">
                  {isMaplePlus ? 'Maple+ Active' : 'Get Maple+'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                  {isMaplePlus
                    ? 'Custom status colors, exclusive perks, and supporter badge active.'
                    : 'Unlock custom statuses, supporter perks, and exclusive Maple+ cosmetics.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openMaplePlusModal()}
                className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-[0_4px_14px_rgba(245,158,11,0.3),inset_0_1px_0_rgba(255,255,255,0.4)] transition-colors hover:bg-amber-400"
              >
                <span>{isMaplePlus ? 'Manage Perks' : 'Explore Maple+'}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Need Help? */}
          <a
            href={getSupportAbsoluteUrl('/')}
            className={`${CARD_BASE} group flex items-center justify-between gap-3 p-4 transition-colors hover:border-[#E25303]/40 dark:hover:border-white/[0.22]`}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/12 text-sky-600 transition-transform duration-300 group-hover:rotate-12 dark:border-sky-400/20 dark:bg-sky-500/15 dark:text-sky-300">
                <LifeBuoy className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
                  Need Help?
                </p>
                <p className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  Visit Support Center
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 group-hover:translate-x-0.5 dark:text-zinc-500" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
