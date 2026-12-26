import {
  ArrowRight,
  Check,
  Flame,
  Layers,
  LifeBuoy,
  Link2,
  Plus,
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
import {AccountAvatar} from '../AccountAvatar';
import {MaplePlusBadge} from '../MaplePlusBadge';
import {MapleShardIcon} from '../MapleShardIcon';
import {ServerLogoBadge} from '../ServerLogoBadge';
import {TeamSkinRender} from '../TeamSkinRender';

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

export function OverviewTab({onNavigateDashboardTab, onDataMutated}: OverviewTabProps) {
  const {account, navigate, openMaplePlusModal} = usePlatform();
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
      overview?: OverviewSummaryResponse['overview'];
    }>('/api/v1/dashboard/streak/claim', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setClaimingStreak(false);
    if (!res.ok) {
      setFeedback({kind: 'err', text: res.data.error ?? 'Could not claim streak reward.'});
      return;
    }
    setStreakDays(res.data.overview?.streak?.currentStreak ?? res.data.newStreak ?? streakDays + 1);
    setCanClaimStreak(false);
    setFeedback({
      kind: 'ok',
      text: `Claimed Day ${res.data.newStreak ?? streakDays + 1} (+${(res.data.awardedShards ?? 0).toLocaleString()} Shards).`,
    });
    onDataMutated();
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
            feedback.kind === 'ok'
              ? 'border-[#E25303]/22 bg-[#FFF3EC] text-[#B44100] dark:border-[#C65A24]/35 dark:bg-[#E25303]/16 dark:text-[#F09A5A]'
              : 'border-red-500/25 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300'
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

      {/* 3-Column Bento Grid: Sharp dropdown-matched surfaces + top-edge snow caps */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        {/* LEFT COLUMN (tall): Live 3D Character Hero Showcase (idle-only!) + Welcome inset */}
        <div className="maple-dash-surface maple-widget-snow-cap group relative flex min-h-[440px] flex-col justify-between rounded-2xl border border-white/80 bg-gradient-to-b from-[#FFE8D8] via-[#FFD3B4] to-[#FBC098] p-5 ring-1 ring-slate-900/[0.08] lg:col-span-4 lg:min-h-[490px] dark:border-white/[0.16] dark:bg-gradient-to-b dark:from-[#3A1C0E] dark:via-[#231411] dark:to-[#131216] dark:ring-white/[0.06]">
          {/* Subtle animated Maple diagonal geometric planes (clipped cleanly inside radius) */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
            <div className="maple-plane-drift absolute -top-16 -right-12 h-[140%] w-36 bg-white/25 dark:bg-[#E25303]/12" />
            <div className="maple-plane-drift absolute -bottom-20 left-8 h-[85%] w-24 bg-[#E25303]/10 [animation-delay:-5s] dark:bg-white/[0.035]" />
          </div>

          {/* Top subtle link to Cosmetics */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-bold tracking-wider text-[#9A3803] uppercase dark:text-[#F09A5A]/90">
              Your Character
            </span>
            {isVerifiedMc && (
              <button
                type="button"
                onClick={() => onNavigateDashboardTab('inventory')}
                className="inline-flex items-center gap-1 rounded-lg border border-white/80 bg-white/78 px-2.5 py-1 text-[11px] font-semibold text-slate-900 ring-1 ring-slate-900/[0.06] backdrop-blur-md transition-colors hover:bg-white dark:border-white/[0.16] dark:bg-black/45 dark:text-[#F5F3F1] dark:ring-white/[0.06] dark:hover:bg-black/65"
              >
                <Sparkles className="maple-sparkle-twinkle h-3 w-3 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                <span>{equippedItems.length} equipped</span>
              </button>
            )}
          </div>

          {/* Character Stage — strictly idle animation on Dashboard */}
          <div className="relative z-10 my-2 flex flex-1 items-center justify-center">
            {isVerifiedMc && linkedMc?.currentUsername ? (
              <div className="h-[340px] w-full max-w-[300px] sm:h-[370px]">
                <TeamSkinRender
                  minecraftUsername={linkedMc.currentUsername}
                  minecraftUuid={linkedMc.minecraftUuid}
                  displayName={displayName}
                  idleOnly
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
          <div className="relative z-10 rounded-xl border border-white/80 bg-white/92 px-4 py-3.5 ring-1 ring-slate-900/[0.08] shadow-[0_10px_24px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.95)] dark:border-white/[0.14] dark:bg-[#111115]/95 dark:ring-white/[0.05] dark:shadow-[0_12px_28px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.12)]">
            <p className="truncate font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-white">
              Welcome back, {displayName}!
            </p>
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-slate-900/[0.08] bg-slate-100/95 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-white/10 dark:bg-white/[0.07] dark:text-[#D4CEC8]">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${presenceMeta.dotClass} ${
                  livePresence === 'online' ? 'animate-pulse' : ''
                }`}
              />
              <span>{presenceMeta.label}</span>
            </div>
          </div>
        </div>

        {/* CENTER COLUMN: Saved Outfits (dominant hero) | Shards + Equipped | Friends */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Row 1: Saved Outfits Quick-Swap Hero Card */}
          <div className="maple-dash-surface maple-widget-snow-cap relative flex min-h-[224px] flex-1 flex-col justify-between rounded-2xl border border-white/80 bg-gradient-to-br from-[#FFF2E6] via-[#FFE5D1] to-[#FFD2B0] p-5 ring-1 ring-[#E25303]/[0.16] dark:border-white/[0.16] dark:bg-gradient-to-br dark:from-[#4A220E] dark:via-[#2D180F] dark:to-[#181312] dark:ring-[#C65A24]/30">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
              <div className="maple-glow-breathe absolute -top-10 -right-10 h-44 w-44 rounded-2xl bg-[#E25303]/16 blur-2xl dark:bg-[#E25303]/24" />
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="maple-icon-float h-4 w-4 text-[#C74602] dark:text-[#F09A5A]" aria-hidden="true" />
                <span className="font-mono text-[11px] font-bold tracking-wider text-[#9A3803] uppercase dark:text-[#F09A5A]">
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
                    className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-2.5 py-1 text-[11px] font-bold text-white shadow-[0_4px_12px_rgba(226,83,3,0.3),inset_0_1px_0_rgba(255,255,255,0.24)] transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Save Look</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigateDashboardTab('inventory')}
                  className="rounded-lg border border-white/80 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-slate-800 ring-1 ring-slate-900/[0.06] transition-colors hover:bg-white dark:border-white/[0.16] dark:bg-black/35 dark:text-[#E5DFD9] dark:ring-white/[0.05] dark:hover:bg-black/55"
                >
                  Manage
                </button>
              </div>
            </div>

            {showSaveForm && (
              <form
                onSubmit={handleSaveCurrent}
                className="relative z-10 mt-3 flex items-center gap-2 rounded-xl border border-white/80 bg-white/90 p-2 ring-1 ring-slate-900/[0.07] dark:border-white/[0.14] dark:bg-black/50 dark:ring-white/[0.06]"
              >
                <input
                  type="text"
                  maxLength={32}
                  value={newOutfitName}
                  onChange={(e) => setNewOutfitName(e.target.value)}
                  placeholder={`Outfit name (${equippedItems.length} equipped)`}
                  aria-label="Outfit name"
                  className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-[#8E8882]"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C74602]"
                >
                  Save
                </button>
              </form>
            )}

            <div className="relative z-10 mt-3 flex-1">
              {!isVerifiedMc ? (
                <div className="flex h-full min-h-[120px] flex-col items-start justify-center">
                  <p className="font-display text-xl font-extrabold text-slate-950 dark:text-white">
                    Quick-swap your looks
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-700 dark:text-[#C4BDB6]">
                    Link your Minecraft account to save multi-cosmetic outfits and swap them in one click.
                  </p>
                </div>
              ) : outfits.length === 0 ? (
                <div className="flex h-full min-h-[130px] flex-col items-start justify-end">
                  <p className="font-display text-4xl font-extrabold tabular-nums text-[#C74602] dark:text-[#FF9E57]">
                    0
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
                    Saved Outfits
                  </p>
                  <p className="mt-1 text-xs text-slate-700 dark:text-[#C8C0B8]">
                    {equippedItems.length > 0
                      ? `Save your ${equippedItems.length} equipped ${equippedItems.length === 1 ? 'cosmetic' : 'cosmetics'} for instant swapping.`
                      : 'Equip cosmetics in the Cosmetics tab, then save combinations here.'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {outfits.slice(0, 4).map((outfit) => {
                    const isActive = activeOutfitId === outfit.id;
                    const isBusy = applyingOutfitId === outfit.id;
                    const thumbs = outfit.cosmeticIds
                      .map((id) => itemMap.get(id))
                      .filter((item): item is InventoryCosmeticItem => Boolean(item))
                      .slice(0, 3);
                    return (
                      <div
                        key={outfit.id}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 ring-1 transition-colors ${
                          isActive
                            ? 'border-emerald-500/45 bg-white/94 ring-emerald-500/15 dark:border-emerald-400/40 dark:bg-black/52 dark:ring-emerald-400/10'
                            : 'border-white/75 bg-white/78 ring-slate-900/[0.06] hover:bg-white/94 dark:border-white/[0.12] dark:bg-black/38 dark:ring-white/[0.04] dark:hover:bg-black/54'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex -space-x-2">
                            {thumbs.length > 0 ? (
                              thumbs.map((t) => (
                                <div
                                  key={t.cosmeticId}
                                  className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border border-white bg-[#FFF6F0] shadow-xs dark:border-[#19191D] dark:bg-[#242022]"
                                >
                                  {t.textureUrl ? (
                                    <img
                                      src={t.textureUrl}
                                      alt={t.cosmeticName}
                                      className="h-full w-full object-contain p-0.5"
                                    />
                                  ) : (
                                    <Sparkles className="h-3.5 w-3.5 text-[#E25303]/70" aria-hidden="true" />
                                  )}
                                </div>
                              ))
                            ) : (
                              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E25303]/15 text-[#E25303]">
                                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-950 dark:text-white">
                              {outfit.name}
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-[#B5AEA8]">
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
                              : 'bg-[#E25303] text-white shadow-[0_3px_10px_rgba(226,83,3,0.28)] hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]'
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
                  {outfits.length > 4 && (
                    <button
                      type="button"
                      onClick={() => onNavigateDashboardTab('inventory')}
                      className="text-left text-[11px] font-semibold text-[#9A3803] hover:underline dark:text-[#F09A5A]"
                    >
                      View all {outfits.length} saved outfits →
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Maple Shards | Equipped */}
          <div className="grid grid-cols-2 gap-4">
            <div className="maple-dash-surface maple-widget-snow-cap relative flex min-h-[112px] flex-col justify-between rounded-2xl border border-white/80 bg-gradient-to-br from-[#FFF9E8] to-[#FCEBB6] p-4 ring-1 ring-amber-600/[0.14] dark:border-white/[0.16] dark:bg-gradient-to-br dark:from-[#2B220E] dark:to-[#171512] dark:ring-amber-400/[0.14]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-amber-800 uppercase dark:text-amber-300">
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
              className="maple-dash-surface maple-widget-snow-cap group relative flex min-h-[112px] flex-col justify-between rounded-2xl border border-white/80 bg-gradient-to-br from-[#ECFAF8] to-[#CCF0EB] p-4 text-left ring-1 ring-teal-600/[0.14] transition-transform hover:-translate-y-0.5 dark:border-white/[0.16] dark:bg-gradient-to-br dark:from-[#0E272B] dark:to-[#12161A] dark:ring-teal-400/[0.14]"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-teal-800 uppercase dark:text-teal-300">
                  Equipped
                </span>
                <Sparkles className="maple-sparkle-twinkle h-4 w-4 text-teal-600 dark:text-teal-300" aria-hidden="true" />
              </div>
              <div>
                <p className="font-display text-3xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                  {equippedItems.length}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-teal-800/80 dark:text-teal-200/75">
                  of {inventory.length} owned
                </p>
              </div>
            </button>
          </div>

          {/* Row 3: Friends wide card */}
          <button
            type="button"
            onClick={() => onNavigateDashboardTab('friends')}
            className="maple-dash-surface maple-widget-snow-cap group relative flex min-h-[96px] w-full items-end justify-between gap-4 rounded-2xl border border-white/80 bg-gradient-to-br from-[#ECFBF3] to-[#C8F2DC] p-4 text-left ring-1 ring-emerald-600/[0.14] transition-transform hover:-translate-y-0.5 dark:border-white/[0.16] dark:bg-gradient-to-br dark:from-[#0E2A1D] dark:to-[#121615] dark:ring-emerald-400/[0.14]"
          >
            <div>
              <span className="font-mono text-[10.5px] font-bold tracking-wider text-emerald-800 uppercase dark:text-emerald-300">
                Friends
              </span>
              <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {friendsCount.toLocaleString()}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <Users className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" aria-hidden="true" />
              <span>Open Friends</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
            </div>
          </button>
        </div>

        {/* RIGHT COLUMN: Favorite Server | Maple+ Membership | Login Streak | Need Help? */}
        <div className="flex flex-col gap-4 lg:col-span-3">
          {/* Favorite Server — displays actual server logo */}
          <div className="maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/95 p-4 ring-1 ring-slate-900/[0.08] dark:border-white/[0.16] dark:bg-[#16161B]/95 dark:ring-white/[0.06]">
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
                <p className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
                  Favorite Server
                </p>
                {favoriteServer ? (
                  <div className="mt-1">
                    <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                      {favoriteServer}
                    </p>
                    {favoriteServerAddress && favoriteServerAddress !== favoriteServer && (
                      <p className="truncate font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        {favoriteServerAddress}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-[#C8C2BC]">
                    Play with Maple Client on a server to see your favorite here.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Maple+ Membership */}
          <div className="maple-dash-surface maple-widget-snow-cap group relative rounded-2xl border border-white/80 bg-gradient-to-br from-[#FFF6EE] to-[#FFE7D4] p-5 ring-1 ring-amber-600/[0.16] dark:border-white/[0.16] dark:bg-gradient-to-br dark:from-[#211A16] dark:to-[#151419] dark:ring-amber-400/[0.14]">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
              <div className="maple-glow-breathe absolute -right-8 -bottom-8 h-28 w-28 rounded-full bg-amber-400/20 blur-2xl dark:bg-amber-400/15" />
            </div>
            <div className="relative z-10">
              <div className="flex items-center gap-2">
                <span className="maple-icon-float inline-flex">
                  <MaplePlusBadge sizeClassName="h-4 w-4" />
                </span>
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-amber-800 uppercase dark:text-amber-300">
                  Maple+ Membership
                </span>
              </div>
              <h3 className="mt-2 font-display text-lg font-extrabold text-slate-950 dark:text-white">
                {isMaplePlus ? 'Maple+ Active' : 'Get Maple+'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-[#B8B1AA]">
                {isMaplePlus
                  ? 'Custom status colors, exclusive perks, and supporter badge active.'
                  : 'Unlock custom statuses, supporter perks, and exclusive Maple+ cosmetics.'}
              </p>
              <button
                type="button"
                onClick={() => openMaplePlusModal()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-[0_4px_14px_rgba(245,158,11,0.3),inset_0_1px_0_rgba(255,255,255,0.4)] transition-colors hover:bg-amber-400"
              >
                <span>{isMaplePlus ? 'Manage Perks' : 'Explore Maple+'}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Login Streak */}
          <div className="maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-gradient-to-br from-[#FFF3EA] to-white p-4 ring-1 ring-[#E25303]/[0.14] dark:border-white/[0.16] dark:bg-gradient-to-br dark:from-[#281810] dark:to-[#161519] dark:ring-[#C65A24]/25">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-bold tracking-wider text-[#9A3803] uppercase dark:text-[#F09A5A]">
                Login Streak
              </span>
              <Flame className="maple-flame-flicker h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            </div>
            <div className="mt-2 flex items-end justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-3xl font-extrabold tabular-nums text-[#E25303] dark:text-[#FF9E57]">
                  {streakDays}
                </span>
                <span className="text-xs font-semibold text-slate-600 dark:text-[#B5AEA8]">
                  {streakDays === 1 ? 'Day' : 'Days'}
                </span>
              </div>
              {canClaimStreak && (
                <button
                  type="button"
                  disabled={claimingStreak}
                  onClick={() => void handleClaimStreak()}
                  className="rounded-lg bg-[#E25303] px-2.5 py-1 text-[11px] font-bold text-white shadow-[0_3px_10px_rgba(226,83,3,0.3)] transition-colors hover:bg-[#C74602] disabled:opacity-60"
                >
                  {claimingStreak ? '...' : `Claim +${todayRewardShards}`}
                </button>
              )}
            </div>
          </div>

          {/* Need Help? */}
          <a
            href={getSupportAbsoluteUrl('/')}
            className="maple-dash-surface maple-widget-snow-cap group mt-auto flex items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/95 p-4 ring-1 ring-slate-900/[0.08] transition-colors hover:border-[#E25303]/40 dark:border-white/[0.16] dark:bg-[#16161B]/95 dark:ring-white/[0.06] dark:hover:border-[#E25303]/45"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/12 text-sky-600 transition-transform duration-300 group-hover:rotate-12 dark:border-sky-400/20 dark:bg-sky-500/18 dark:text-sky-300">
                <LifeBuoy className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
                  Need Help?
                </p>
                <p className="text-xs font-semibold text-slate-800 dark:text-[#E8E4DF]">
                  Visit Support Center
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 group-hover:translate-x-0.5 dark:text-[#8E8882]" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
