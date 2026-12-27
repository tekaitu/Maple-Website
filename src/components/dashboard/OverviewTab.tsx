import {
  ArrowRight,
  CalendarDays,
  Check,
  Copy,
  Flame,
  Gamepad2,
  Link2,
  Shield,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {formatCooldownRemaining} from '../../../shared/streakRules';
import {usePlatform} from '../../context/PlatformContext';
import {
  dashboardApiFetch,
  type DashboardFriendEntry,
  getPlayerAvatarUrl,
  type InventoryCosmeticItem,
} from '../../lib/dashboardApi';
import {RESOLVED_PRESENCE_META, usePlayerPresence} from '../../lib/presence';
import type {DashboardTab} from '../../lib/router';
import {getMainSiteAbsoluteUrl} from '../../lib/surface';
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
      sessionCount?: number;
    };
    recentActivities?: Array<{createdAtIso?: string}>;
  };
}

interface OverviewTabProps {
  onNavigateDashboardTab: (tab: DashboardTab) => void;
  onDataMutated: () => void;
}

const CARD_BASE =
  'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#14161D]/[0.98] dark:ring-white/[0.05]';

export function OverviewTab({onNavigateDashboardTab, onDataMutated}: OverviewTabProps) {
  const {account, navigate, openMaplePlusModal} = usePlatform();
  const {status: livePresence} = usePlayerPresence(Boolean(account));

  const linkedMc = account?.linkedMinecraft;
  const isVerifiedMc = Boolean(
    linkedMc && linkedMc.ownershipVerifiedViaMicrosoft && linkedMc.minecraftUuid,
  );

  const [inventory, setInventory] = useState<InventoryCosmeticItem[]>([]);
  const [friends, setFriends] = useState<DashboardFriendEntry[]>([]);
  const [streakDays, setStreakDays] = useState<number>(0);
  const [canClaimStreak, setCanClaimStreak] = useState<boolean>(false);
  const [todayRewardShards, setTodayRewardShards] = useState<number>(0);
  const [nextClaimAtIso, setNextClaimAtIso] = useState<string | null>(null);
  const [launcherOpenedToday, setLauncherOpenedToday] = useState<boolean>(false);
  const [playtimeHours, setPlaytimeHours] = useState<number>(0);
  const [cooldownNowMs, setCooldownNowMs] = useState<number>(() => Date.now());
  const [favoriteServer, setFavoriteServer] = useState<string | null>(null);
  const [favoriteServerAddress, setFavoriteServerAddress] = useState<string | null>(null);
  const [favoriteServerLogoUrl, setFavoriteServerLogoUrl] = useState<string | null>(null);
  const [activityDates, setActivityDates] = useState<Set<string>>(() => new Set());
  const [claimingStreak, setClaimingStreak] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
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
      setPlaytimeHours(Number(ov.playtime?.totalHours ?? 0));
      setCooldownNowMs(Date.now());
      setFavoriteServer(ov.profile?.favoriteServer ?? null);
      setFavoriteServerAddress(ov.profile?.favoriteServerAddress ?? null);
      setFavoriteServerLogoUrl(ov.profile?.favoriteServerLogoUrl ?? null);
      const dates = new Set<string>();
      for (const act of ov.recentActivities ?? []) {
        if (act.createdAtIso) {
          dates.add(act.createdAtIso.slice(0, 10));
        }
      }
      setActivityDates(dates);
    }
    if (invRes && invRes.ok) {
      setInventory(invRes.data.items ?? []);
    }
    if (friendsRes && friendsRes.ok) {
      setFriends(friendsRes.data.friends ?? []);
    }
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

  const equippedItems = useMemo(
    () => inventory.filter((item) => item.equipped),
    [inventory],
  );

  const equippedCape = useMemo(
    () => equippedItems.find((item) => /cape|cloak/i.test(item.kind)) ?? null,
    [equippedItems],
  );

  const onlineFriends = useMemo(
    () =>
      friends.filter(
        (f) => f.presence?.status === 'online' || f.presence?.status === 'in_game',
      ),
    [friends],
  );

  const displayName =
    linkedMc?.currentUsername ??
    account?.linkedDiscord?.globalName ??
    account?.handle ??
    'Player';

  const presenceMeta = RESOLVED_PRESENCE_META[livePresence] ?? RESOLVED_PRESENCE_META.offline;
  const isMaplePlus = Boolean(account?.maplePlus || account?.maplePlusActive);

  // Build 16-week activity heatmap cells (real dates marked from recent activity)
  const heatmapWeeks = useMemo(() => {
    const today = new Date();
    const weeks: Array<Array<{key: string; active: boolean}>> = [];
    for (let w = 15; w >= 0; w--) {
      const col: Array<{key: string; active: boolean}> = [];
      for (let d = 6; d >= 0; d--) {
        const dt = new Date(today);
        dt.setUTCDate(today.getUTCDate() - (w * 7 + d));
        const key = dt.toISOString().slice(0, 10);
        col.push({key, active: activityDates.has(key)});
      }
      weeks.push(col);
    }
    return weeks;
  }, [activityDates]);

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

  const handleCopyInvite = async () => {
    const url = getMainSiteAbsoluteUrl(`/?ref=${encodeURIComponent(account?.handle ?? 'maple')}`);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2200);
    } catch {
      setFeedback({kind: 'err', text: 'Could not copy invite link.'});
    }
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

      {/* Main 3-Column Bento Grid matching reference layout (strictly Maple branding) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        {/* LEFT COLUMN: Tall 3D Character Hero Showcase */}
        <div className="maple-dash-surface maple-widget-snow-cap group relative flex min-h-[500px] flex-col justify-between rounded-2xl border border-white/80 bg-gradient-to-b from-[#FFE9D8] via-[#FFD4B5] to-[#FABF96] p-5 ring-1 ring-slate-900/[0.08] lg:col-span-4 lg:min-h-[540px] dark:border-[#E25303]/30 dark:bg-gradient-to-b dark:from-[#1B2B5C] dark:via-[#162044] dark:to-[#0E1324] dark:ring-white/[0.06]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
            <div className="maple-plane-drift absolute -top-16 -right-12 h-[140%] w-40 bg-white/25 dark:bg-[#E25303]/[0.08]" />
          </div>

          <div className="relative z-10 flex items-center justify-end">
            {isVerifiedMc && (
              <button
                type="button"
                onClick={() => onNavigateDashboardTab('inventory')}
                className="inline-flex items-center gap-1 rounded-lg border border-white/80 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-slate-900 transition-colors hover:bg-white dark:border-white/[0.15] dark:bg-black/30 dark:text-zinc-100 dark:hover:bg-black/45"
              >
                <Sparkles className="h-3 w-3 text-[#E25303] dark:text-[#FF9E61]" aria-hidden="true" />
                <span>{equippedItems.length} equipped</span>
              </button>
            )}
          </div>

          <div className="relative z-10 my-1 flex flex-1 items-center justify-center">
            {isVerifiedMc && linkedMc?.currentUsername ? (
              <div className="h-[380px] w-full max-w-[340px] sm:h-[420px]">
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
                          isAnimated: equippedCape.isAnimated,
                          animationSpriteUrl: equippedCape.animationSpriteUrl,
                          animationMetadata: equippedCape.animationMetadata,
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
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white shadow-md transition-colors hover:bg-[#C74602]"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Link Minecraft</span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="relative z-10 rounded-xl border border-white/80 bg-white/[0.94] px-4 py-3.5 ring-1 ring-slate-900/[0.08] shadow-lg dark:border-white/[0.12] dark:bg-[#0D1017]/[0.94] dark:ring-white/[0.05]">
            <p className="truncate font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-white">
              Welcome back, {displayName}!
            </p>
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-slate-900/[0.08] bg-slate-100/95 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-zinc-300">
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

        {/* CENTER COLUMN: Login Streak | Maple Shards & Friends | Playtime */}
        <div className="flex flex-col gap-5 lg:col-span-4">
          {/* Tall Login Streak Card with Pixelated Fire */}
          <div className="maple-dash-surface maple-widget-snow-cap relative flex min-h-[250px] flex-1 flex-col justify-between overflow-hidden rounded-2xl border border-orange-500/35 bg-[#1B0E09] p-6 ring-1 ring-orange-500/20 dark:border-orange-400/25">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <div className="absolute inset-0 bg-gradient-to-br from-[#3A1B04] via-[#261103] to-[#120804]" />
              <MinecraftFireCanvas className="absolute right-0 bottom-0 h-[78%] w-[62%] opacity-90" />
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-bold tracking-wider text-orange-100/90 uppercase">
                Login Streak
              </span>
              <Flame className="h-4 w-4 text-amber-400" aria-hidden="true" />
            </div>

            <div className="relative z-10 flex flex-wrap items-end justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-6xl leading-none font-extrabold tabular-nums text-amber-400 drop-shadow-[0_3px_14px_rgba(0,0,0,0.75)]">
                  {streakDays}
                </span>
                <span className="text-sm font-bold text-orange-100">
                  {streakDays === 1 ? 'Day Streak' : 'Days Streak'}
                </span>
              </div>

              {canClaimStreak ? (
                <button
                  type="button"
                  disabled={claimingStreak}
                  onClick={() => void handleClaimStreak()}
                  className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-slate-950 shadow-md transition-colors hover:bg-amber-300 disabled:opacity-60"
                >
                  {claimingStreak ? '...' : `Claim +${todayRewardShards}`}
                </button>
              ) : cooldownRemainingMs > 0 ? (
                <span className="rounded-lg border border-orange-300/25 bg-black/45 px-2.5 py-1 font-mono text-[10.5px] font-semibold text-orange-100/95">
                  {formatCooldownRemaining(cooldownRemainingMs)}
                </span>
              ) : null}
            </div>
            <p className="relative z-10 mt-2 text-[11px] font-medium text-orange-100/75">
              {launcherOpenedToday
                ? 'Streak counted today via Maple Client.'
                : 'Launch Maple Client daily to keep your streak alive.'}
            </p>
          </div>

          {/* Side-by-side Maple Shards & Friends Stat Cards */}
          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onNavigateDashboardTab('shards')}
              className="maple-dash-surface maple-widget-snow-cap flex min-h-[126px] flex-col justify-between rounded-2xl border border-amber-500/25 bg-gradient-to-br from-[#FFF8EB] to-[#FFE9BF] p-5 text-left ring-1 ring-amber-500/15 transition-colors hover:border-amber-500/50 dark:border-amber-400/25 dark:from-[#2C230C] dark:to-[#171308]"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-amber-800 uppercase dark:text-amber-300/90">
                  Maple Shards
                </span>
                <MapleShardIcon className="h-4 w-4 shrink-0" />
              </div>
              <p className="font-display text-4xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {(account?.shardsBalance ?? 0).toLocaleString()}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDashboardTab('friends')}
              className="maple-dash-surface maple-widget-snow-cap flex min-h-[126px] flex-col justify-between rounded-2xl border border-sky-500/25 bg-gradient-to-br from-[#EEF9FF] to-[#D6F0FC] p-5 text-left ring-1 ring-sky-500/15 transition-colors hover:border-sky-500/50 dark:border-sky-400/25 dark:from-[#0C2636] dark:to-[#0A1822]"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-sky-800 uppercase dark:text-sky-300/90">
                  Friends
                </span>
                <Users className="h-4 w-4 text-sky-600 dark:text-sky-300" aria-hidden="true" />
              </div>
              <p className="font-display text-4xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {friends.length.toLocaleString()}
              </p>
            </button>
          </div>

          {/* Playtime · Last 7 Days Card */}
          <div className="maple-dash-surface maple-widget-snow-cap flex min-h-[126px] flex-col justify-between rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-[#EFFBF5] to-[#D1F5E3] p-5 ring-1 ring-emerald-500/15 dark:border-emerald-400/25 dark:from-[#0E2E22] dark:to-[#0A1D15]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-bold tracking-wider text-emerald-800 uppercase dark:text-emerald-300/90">
                Playtime · Last 7 Days
              </span>
              <Gamepad2 className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
            </div>
            <p className="font-display text-4xl font-extrabold tabular-nums text-slate-950 dark:text-white">
              {playtimeHours}h
            </p>
          </div>
        </div>

        {/* RIGHT COLUMN: Favourite Server | Maple+ Membership | Invite Friends (NO Creator Code / Help Creator / Need Help) */}
        <div className="flex flex-col gap-5 lg:col-span-4">
          {/* Favourite Server */}
          <div className={`${CARD_BASE} p-5`}>
            <div className="flex items-start gap-3.5">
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
                  Favourite Server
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
                    Play with Maple Client on a server to see your favourite here.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Maple+ Membership */}
          <div className={`${CARD_BASE} group relative flex flex-1 flex-col justify-between overflow-hidden p-5`}>
            <div aria-hidden="true" className="pointer-events-none absolute -right-10 -bottom-10 h-32 w-32 rounded-full bg-amber-400/15 blur-2xl dark:bg-amber-400/[0.1]" />
            <div className="relative z-10">
              <div className="flex items-center gap-2">
                <MaplePlusBadge sizeClassName="h-4 w-4" />
                <span className="font-mono text-[10.5px] font-bold tracking-wider text-amber-700 uppercase dark:text-amber-300">
                  Maple+ Membership
                </span>
              </div>
              <h3 className="mt-2 font-display text-xl font-extrabold text-slate-950 dark:text-white">
                {isMaplePlus ? 'Maple+ Active' : 'Get Maple+'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                {isMaplePlus
                  ? 'Custom status colors, exclusive perks, and supporter badge active.'
                  : 'Shard boost, exclusive supporter badge, custom statuses, and more perks.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openMaplePlusModal()}
              className="relative z-10 mt-4 inline-flex w-fit items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition-colors hover:bg-amber-300"
            >
              <span>{isMaplePlus ? 'Manage Perks' : 'Get it now'}</span>
            </button>
          </div>

          {/* Invite Friends to Maple Client */}
          <div className="maple-dash-surface maple-widget-snow-cap relative flex flex-1 flex-col justify-between overflow-hidden rounded-2xl border border-[#E25303]/30 bg-gradient-to-br from-[#FFF4EC] to-[#FFE2CE] p-5 ring-1 ring-[#E25303]/15 dark:border-[#E25303]/30 dark:from-[#2C1810] dark:to-[#181115]">
            <div>
              <p className="font-mono text-[10.5px] font-bold tracking-wider text-[#C74602] uppercase dark:text-[#FF9E61]">
                Invite Friends to Maple Client
              </p>
              <h3 className="mt-2 font-display text-xl font-extrabold text-slate-950 dark:text-white">
                Play together on Maple
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-zinc-300">
                Share your invite link with friends to see them online, swap cosmetics, and trade Shards.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition-colors hover:bg-amber-300"
            >
              {copiedInvite ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Link copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Row: Badges | Online Friends | In-Game Activity */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Badges */}
        <div className={`${CARD_BASE} flex min-h-[220px] flex-col p-5 lg:col-span-3`}>
          <p className="font-mono text-[11px] font-bold tracking-wider text-slate-600 uppercase dark:text-zinc-300">
            Badges
          </p>
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <Shield className="h-8 w-8 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
            <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400">
              {isMaplePlus
                ? 'Maple+ Supporter badge active'
                : "You don't have any badges yet"}
            </p>
            <button
              type="button"
              onClick={() => onNavigateDashboardTab('profile')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-[#1E212B] dark:text-zinc-200 dark:hover:bg-[#262A36]"
            >
              <span>View Profile</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Online Friends */}
        <div className={`${CARD_BASE} flex min-h-[220px] flex-col p-5 lg:col-span-4`}>
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] font-bold tracking-wider text-slate-600 uppercase dark:text-zinc-300">
              Online Friends
            </p>
            <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-md border border-emerald-500/35 bg-emerald-500/15 px-1.5 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              {onlineFriends.length}
            </span>
          </div>
          {onlineFriends.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <Users className="h-8 w-8 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
              <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400">
                No friends currently online
              </p>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              {onlineFriends.slice(0, 4).map((f) => (
                <button
                  key={f.friendshipId}
                  type="button"
                  onClick={() => onNavigateDashboardTab('friends')}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-900/[0.06] bg-slate-50 p-2 text-left hover:border-[#E25303]/35 dark:border-white/[0.08] dark:bg-[#1B1D24]"
                >
                  <img
                    src={getPlayerAvatarUrl(f.player)}
                    alt={f.player.username}
                    className="h-7 w-7 rounded-md"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                      {f.player.username}
                    </p>
                    <p className="truncate text-[10.5px] text-emerald-600 dark:text-emerald-400">
                      {f.presence?.serverAddress || 'Online'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* In-Game Activity */}
        <div className={`${CARD_BASE} flex min-h-[220px] flex-col p-5 lg:col-span-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-[11px] font-bold tracking-wider text-slate-600 uppercase dark:text-zinc-300">
              In-Game Activity
            </p>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Your Minecraft activity while using Maple Client
            </p>
          </div>
          <div className="relative mt-4 flex flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-900/[0.06] bg-slate-50/70 p-4 dark:border-white/[0.06] dark:bg-[#0F1117]/80">
            <div className="grid grid-flow-col gap-1.5" aria-hidden="true">
              {heatmapWeeks.map((week, wIdx) => (
                <div key={wIdx} className="grid grid-rows-7 gap-1.5">
                  {week.map((cell) => (
                    <span
                      key={cell.key}
                      title={cell.key}
                      className={`h-3 w-3 rounded-[3px] ${
                        cell.active
                          ? 'bg-[#E25303]'
                          : 'bg-slate-200 dark:bg-white/[0.06]'
                      }`}
                    />
                  ))}
                </div>
              ))}
            </div>
            {activityDates.size === 0 && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/65 p-4 text-center backdrop-blur-[1px] dark:bg-[#0F1117]/75">
                <CalendarDays className="h-6 w-6 text-slate-700 dark:text-zinc-200" aria-hidden="true" />
                <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                  In-Game Activity
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-zinc-400">
                  Play with Maple Client to track your activity
                </p>
                <button
                  type="button"
                  onClick={() => navigate('home')}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-900 shadow-xs hover:bg-slate-50 dark:border-white/15 dark:bg-[#1E212B] dark:text-white dark:hover:bg-[#262A36]"
                >
                  <span>Discover Maple Client</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
