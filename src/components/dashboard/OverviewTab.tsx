import {
  ArrowRight,
  Check,
  Flame,
  Layers,
  LifeBuoy,
  Link2,
  Plus,
  Server,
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
import {TeamSkinRender} from '../TeamSkinRender';

interface OverviewSummaryResponse {
  overview?: {
    profile?: {
      username?: string;
      favoriteServer?: string | null;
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

      {/* 3-Column Bento Grid echoing the reference silhouette in Maple's signature style */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        {/* LEFT COLUMN (tall): Live 3D Character Hero Showcase + Welcome inset */}
        <div className="group relative flex min-h-[440px] flex-col justify-between overflow-hidden rounded-3xl border border-[#E25303]/20 bg-gradient-to-b from-[#FFE6D3] via-[#FFD2B3] to-[#FBC098] p-5 shadow-xs lg:col-span-4 lg:min-h-[490px] dark:border-[#E25303]/22 dark:bg-gradient-to-b dark:from-[#3A1C0E] dark:via-[#231411] dark:to-[#131216]">
          {/* Subtle Maple diagonal geometric planes */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute -top-16 -right-12 h-[140%] w-36 rotate-[22deg] bg-white/25 dark:bg-[#E25303]/10" />
            <div className="absolute -bottom-20 left-8 h-[85%] w-24 rotate-[22deg] bg-[#E25303]/10 dark:bg-white/[0.03]" />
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
                className="inline-flex items-center gap-1 rounded-lg border border-[#9A3803]/15 bg-white/65 px-2.5 py-1 text-[11px] font-semibold text-slate-900 backdrop-blur-xs transition-colors hover:bg-white dark:border-white/12 dark:bg-black/35 dark:text-[#F5F3F1] dark:hover:bg-black/55"
              >
                <Sparkles className="h-3 w-3 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                <span>{equippedItems.length} equipped</span>
              </button>
            )}
          </div>

          {/* Character Stage */}
          <div className="relative z-10 my-2 flex flex-1 items-center justify-center">
            {isVerifiedMc && linkedMc?.currentUsername ? (
              <div className="h-[340px] w-full max-w-[300px] sm:h-[370px]">
                <TeamSkinRender
                  minecraftUsername={linkedMc.currentUsername}
                  minecraftUuid={linkedMc.minecraftUuid}
                  displayName={displayName}
                />
              </div>
            ) : account ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <AccountAvatar
                  account={account}
                  sizeClassName="h-24 w-24"
                  roundedClassName="rounded-3xl"
                  textSizeClassName="text-3xl"
                />
                <button
                  type="button"
                  onClick={() => navigate('account', 'minecraft')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#C74602]"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Link Minecraft</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Floating Welcome Inset Card */}
          <div className="relative z-10 rounded-2xl border border-slate-900/10 bg-white/88 px-4 py-3.5 backdrop-blur-md shadow-sm dark:border-white/10 dark:bg-[#0E0E11]/90">
            <p className="truncate font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-white">
              Welcome back, {displayName}!
            </p>
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-slate-900/[0.08] bg-slate-100/90 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-white/10 dark:bg-white/[0.07] dark:text-[#D4CEC8]">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${presenceMeta.dotClass}`}
              />
              <span>{presenceMeta.label}</span>
            </div>
          </div>
        </div>

        {/* CENTER COLUMN: Saved Outfits (dominant hero) | Shards + Equipped | Friends */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Row 1: Saved Outfits Quick-Swap Hero Card (dominant ember/amber gradient) */}
          <div className="relative flex min-h-[224px] flex-1 flex-col justify-between overflow-hidden rounded-3xl border border-[#E25303]/25 bg-gradient-to-br from-[#FFF2E6] via-[#FFE5D1] to-[#FFD2B0] p-5 shadow-xs dark:border-[#C65A24]/35 dark:bg-gradient-to-br dark:from-[#4A220E] dark:via-[#2D180F] dark:to-[#181312]">
            <div aria-hidden="true" className="pointer-events-none absolute -top-10 -right-10 h-44 w-44 rotate-12 rounded-3xl bg-[#E25303]/12 blur-2xl dark:bg-[#E25303]/20" />

            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#C74602] dark:text-[#F09A5A]" aria-hidden="true" />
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
                    className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Save Look</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigateDashboardTab('inventory')}
                  className="rounded-lg border border-slate-900/10 bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition-colors hover:bg-white dark:border-white/12 dark:bg-black/30 dark:text-[#E5DFD9] dark:hover:bg-black/50"
                >
                  Manage
                </button>
              </div>
            </div>

            {showSaveForm && (
              <form
                onSubmit={handleSaveCurrent}
                className="relative z-10 mt-3 flex items-center gap-2 rounded-xl border border-[#E25303]/20 bg-white/85 p-2 backdrop-blur-xs dark:border-white/12 dark:bg-black/40"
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
                        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 backdrop-blur-xs transition-colors ${
                          isActive
                            ? 'border-emerald-500/40 bg-white/90 dark:border-emerald-400/35 dark:bg-black/45'
                            : 'border-slate-900/[0.08] bg-white/70 hover:bg-white/90 dark:border-white/10 dark:bg-black/30 dark:hover:bg-black/45'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex -space-x-2">
                            {thumbs.length > 0 ? (
                              thumbs.map((t) => (
                                <div
                                  key={t.cosmeticId}
                                  className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border border-white bg-[#FFF6F0] dark:border-[#19191D] dark:bg-[#242022]"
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
                              : 'bg-[#E25303] text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]'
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
            <div className="flex min-h-[112px] flex-col justify-between rounded-3xl border border-amber-500/25 bg-gradient-to-br from-[#FFF9E8] to-[#FCEBB6]/75 p-4 shadow-xs dark:border-amber-400/20 dark:bg-gradient-to-br dark:from-[#2B220E] dark:to-[#171512]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-amber-800 uppercase dark:text-amber-300">
                  Maple Shards
                </span>
                <MapleShardIcon className="h-5 w-5 shrink-0" />
              </div>
              <p className="font-display text-3xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {(account?.shardsBalance ?? 0).toLocaleString()}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigateDashboardTab('inventory')}
              className="flex min-h-[112px] flex-col justify-between rounded-3xl border border-teal-500/22 bg-gradient-to-br from-[#ECFAF8] to-[#CCF0EB]/70 p-4 text-left shadow-xs transition-transform hover:-translate-y-0.5 dark:border-teal-400/20 dark:bg-gradient-to-br dark:from-[#0E272B] dark:to-[#12161A]"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-teal-800 uppercase dark:text-teal-300">
                  Equipped
                </span>
                <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-300" aria-hidden="true" />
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

          {/* Row 3: Friends wide card (emerald/forest tint matching bottom center card) */}
          <button
            type="button"
            onClick={() => onNavigateDashboardTab('friends')}
            className="flex min-h-[96px] w-full items-end justify-between gap-4 rounded-3xl border border-emerald-500/22 bg-gradient-to-br from-[#ECFBF3] to-[#C8F2DC]/65 p-4 text-left shadow-xs transition-transform hover:-translate-y-0.5 dark:border-emerald-400/20 dark:bg-gradient-to-br dark:from-[#0E2A1D] dark:to-[#121615]"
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
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>Open Friends</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
          </button>
        </div>

        {/* RIGHT COLUMN: Favorite Server | Maple+ Membership | Login Streak | Need Help? */}
        <div className="flex flex-col gap-4 lg:col-span-3">
          {/* Favorite Server */}
          <div className="rounded-3xl border border-slate-900/10 bg-white p-4 shadow-xs dark:border-white/[0.08] dark:bg-[#16161B]">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-white/[0.06] dark:text-[#A5A09B]">
                <Server className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
                  Favorite Server
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-[#C8C2BC]">
                  {favoriteServer
                    ? favoriteServer
                    : 'Play with Maple Client on a server to see your favorite here.'}
                </p>
              </div>
            </div>
          </div>

          {/* Maple+ Membership */}
          <div className="relative overflow-hidden rounded-3xl border border-[#E25303]/22 bg-gradient-to-br from-[#FFF6EE] to-[#FFE7D4] p-5 shadow-xs dark:border-amber-400/20 dark:bg-gradient-to-br dark:from-[#211A16] dark:to-[#151419]">
            <div className="flex items-center gap-2">
              <MaplePlusBadge sizeClassName="h-4 w-4" />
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
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400"
            >
              <span>{isMaplePlus ? 'Manage Perks' : 'Explore Maple+'}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Login Streak */}
          <div className="rounded-3xl border border-[#E25303]/20 bg-gradient-to-br from-[#FFF3EA] to-white p-4 shadow-xs dark:border-[#C65A24]/25 dark:bg-gradient-to-br dark:from-[#281810] dark:to-[#161519]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-bold tracking-wider text-[#9A3803] uppercase dark:text-[#F09A5A]">
                Login Streak
              </span>
              <Flame className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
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
                  className="rounded-lg bg-[#E25303] px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                >
                  {claimingStreak ? '...' : `Claim +${todayRewardShards}`}
                </button>
              )}
            </div>
          </div>

          {/* Need Help? */}
          <a
            href={getSupportAbsoluteUrl('/')}
            className="mt-auto flex items-center justify-between gap-3 rounded-3xl border border-slate-900/10 bg-white p-4 shadow-xs transition-colors hover:border-[#E25303]/40 dark:border-white/[0.08] dark:bg-[#16161B] dark:hover:border-[#E25303]/45"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:bg-sky-500/18 dark:text-sky-300">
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
            <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#8E8882]" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
