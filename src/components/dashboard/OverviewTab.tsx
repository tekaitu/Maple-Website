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
import {CountryFlag} from '../CountryFlag';
import {MaplePlusBadge} from '../MaplePlusBadge';
import {MapleShardIcon} from '../MapleShardIcon';
import {ServerLogoBadge} from '../ServerLogoBadge';
import {
  type AccountCountryFlagPreference,
  StaffCountryFlagCard,
} from '../StaffCountryFlagCard';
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
  'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-slate-900/[0.08] bg-white/[0.97] ring-1 ring-slate-900/[0.04] dark:border-white/[0.1] dark:bg-[#19191D]/[0.96] dark:ring-white/[0.03]';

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
  const [flagPref, setFlagPref] = useState<{
    countryCode: string | null;
    showCountryFlag: boolean;
  }>({countryCode: null, showCountryFlag: false});

  const loadData = useCallback(async () => {
    const overviewPromise = dashboardApiFetch<OverviewSummaryResponse>('/api/v1/dashboard/overview');
    const flagPromise = dashboardApiFetch<AccountCountryFlagPreference>('/api/v1/account/country-flag');
    const invPromise = isVerifiedMc
      ? dashboardApiFetch<{items?: InventoryCosmeticItem[]}>('/api/v1/account/inventory')
      : Promise.resolve(null);
    const friendsPromise = isVerifiedMc
      ? dashboardApiFetch<{friends?: DashboardFriendEntry[]}>('/api/v1/client/social/friends')
      : Promise.resolve(null);

    const [overviewRes, flagRes, invRes, friendsRes] = await Promise.all([
      overviewPromise,
      flagPromise,
      invPromise,
      friendsPromise,
    ]);

    if (flagRes.ok) {
      setFlagPref({
        countryCode: flagRes.data.countryCode ?? null,
        showCountryFlag: Boolean(flagRes.data.showCountryFlag),
      });
    }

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
    const timer = window.setInterval(tick, 15_000);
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

      {/* Main 3-Column Bento Grid in Maple's signature warm light / charcoal dark theme */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        {/* LEFT COLUMN: Tall 3D Character Hero Showcase */}
        <div className="maple-dash-surface maple-widget-snow-cap group relative flex min-h-[500px] flex-col justify-between rounded-2xl border border-[#E25303]/15 bg-gradient-to-b from-[#FFF8F4] via-[#FFF0E6] to-[#FFE2D1] p-5 ring-1 ring-slate-900/[0.04] lg:col-span-4 lg:min-h-[540px] dark:border-white/[0.1] dark:bg-gradient-to-b dark:from-[#201A17] dark:via-[#19191D] dark:to-[#141416] dark:ring-white/[0.03]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
            <div className="maple-plane-drift absolute -top-16 -right-12 h-[140%] w-40 bg-white/30 dark:bg-[#C65A24]/[0.07]" />
          </div>

          <div className="relative z-10 flex items-center justify-end">
            {isVerifiedMc && (
              <button
                type="button"
                onClick={() => onNavigateDashboardTab('inventory')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-white/85 px-2.5 py-1 text-xs font-semibold text-slate-900 transition-colors hover:bg-white dark:border-white/[0.12] dark:bg-[#202024]/90 dark:text-[#F5F3F1] dark:hover:bg-[#2A2A2F]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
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
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Link Minecraft</span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="relative z-10 rounded-xl border border-slate-900/[0.08] bg-white/[0.95] px-4 py-3.5 shadow-sm dark:border-white/[0.1] dark:bg-[#141416]/[0.95]">
            <p className="flex items-center gap-2 truncate font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
              <span className="truncate">Welcome back, {displayName}!</span>
              {flagPref.showCountryFlag && flagPref.countryCode && (
                <CountryFlag code={flagPref.countryCode} className="h-3.5 w-5 shrink-0" />
              )}
            </p>
            <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-[#A5A09B]">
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
          {/* Login Streak Card with Pixelated Fire */}
          <div className="maple-dash-surface maple-widget-snow-cap relative flex min-h-[250px] flex-1 flex-col justify-between overflow-hidden rounded-2xl border border-[#E25303]/25 bg-[#19191D] p-6 ring-1 ring-white/[0.04] dark:border-[#C65A24]/30">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <div className="absolute inset-0 bg-gradient-to-br from-[#2B170D] via-[#1B1412] to-[#111012]" />
              <MinecraftFireCanvas className="absolute right-0 bottom-0 h-[78%] w-[60%] opacity-90" />
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F09A5A]">
                Login Streak
              </span>
              <Flame className="h-4 w-4 text-[#E47735]" aria-hidden="true" />
            </div>

            <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-6xl leading-none font-extrabold tabular-nums text-[#FF8A45] drop-shadow-[0_3px_14px_rgba(0,0,0,0.65)]">
                  {streakDays}
                </span>
                <span className="text-sm font-semibold text-[#F5F3F1]/90">
                  {streakDays === 1 ? 'Day' : 'Days'}
                </span>
              </div>

              {canClaimStreak ? (
                <button
                  type="button"
                  disabled={claimingStreak}
                  onClick={() => void handleClaimStreak()}
                  className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white shadow-md transition-colors hover:bg-[#C74602] disabled:opacity-60"
                >
                  {claimingStreak ? '...' : `Claim +${todayRewardShards}`}
                </button>
              ) : cooldownRemainingMs > 0 ? (
                <div className="text-right drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]">
                  <p className="text-[11px] font-medium text-[#F5F3F1]/75">
                    Next claim in
                  </p>
                  <p className="font-display text-2xl leading-tight font-extrabold tabular-nums text-white sm:text-[28px]">
                    {formatCooldownRemaining(cooldownRemainingMs)}
                  </p>
                </div>
              ) : null}
            </div>
            <p className="relative z-10 mt-2 text-xs text-[#F5F3F1]/75">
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
              className={`${CARD_BASE} flex min-h-[126px] flex-col justify-between p-5 text-left transition-colors hover:border-slate-900/20 dark:hover:border-white/22`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
                  Maple Shards
                </span>
                <MapleShardIcon className="h-4 w-4 shrink-0" />
              </div>
              <p className="font-display text-4xl font-extrabold tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                {(account?.shardsBalance ?? 0).toLocaleString()}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDashboardTab('friends')}
              className={`${CARD_BASE} flex min-h-[126px] flex-col justify-between p-5 text-left transition-colors hover:border-slate-900/20 dark:hover:border-white/22`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
                  Friends
                </span>
                <Users className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              </div>
              <p className="font-display text-4xl font-extrabold tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                {friends.length.toLocaleString()}
              </p>
            </button>
          </div>

          {/* Playtime · Last 7 Days Card */}
          <div className={`${CARD_BASE} flex min-h-[126px] flex-col justify-between p-5`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
                Playtime · Last 7 Days
              </span>
              <Gamepad2 className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            </div>
            <p className="font-display text-4xl font-extrabold tabular-nums text-slate-950 dark:text-[#F5F3F1]">
              {playtimeHours}h
            </p>
          </div>
        </div>

        {/* RIGHT COLUMN: Favourite Server | Maple+ Membership | Invite Friends */}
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
                <p className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
                  Favourite Server
                </p>
                {favoriteServer ? (
                  <div className="mt-1">
                    <p className="truncate text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                      {favoriteServer}
                    </p>
                    {favoriteServerAddress && favoriteServerAddress !== favoriteServer && (
                      <p className="truncate font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        {favoriteServerAddress}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                    Play with Maple Client on a server to see your favourite here.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Maple+ Membership */}
          <div className={`${CARD_BASE} group relative flex flex-1 flex-col justify-between overflow-hidden p-5`}>
            <div aria-hidden="true" className="pointer-events-none absolute -right-10 -bottom-10 h-32 w-32 rounded-full bg-[#E25303]/10 blur-2xl dark:bg-[#C65A24]/[0.12]" />
            <div className="relative z-10">
              <div className="flex items-center gap-2">
                <MaplePlusBadge sizeClassName="h-4 w-4" />
                <span className="text-xs font-semibold text-[#C74602] dark:text-[#F09A5A]">
                  Maple+ Membership
                </span>
              </div>
              <h3 className="mt-2 font-display text-xl font-extrabold text-slate-950 dark:text-[#F5F3F1]">
                {isMaplePlus ? 'Maple+ Active' : 'Get Maple+'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                {isMaplePlus
                  ? 'Custom status colors, exclusive perks, and supporter badge active.'
                  : 'Shard boost, exclusive supporter badge, custom statuses, and more perks.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openMaplePlusModal()}
              className="relative z-10 mt-4 inline-flex w-fit items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
            >
              <span>{isMaplePlus ? 'Manage Perks' : 'Get it now'}</span>
            </button>
          </div>

          {/* Invite Friends to Maple Client */}
          <div className={`${CARD_BASE} relative flex flex-1 flex-col justify-between overflow-hidden p-5`}>
            <div>
              <p className="text-xs font-semibold text-[#C74602] dark:text-[#F09A5A]">
                Invite Friends
              </p>
              <h3 className="mt-2 font-display text-xl font-extrabold text-slate-950 dark:text-[#F5F3F1]">
                Play together on Maple
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                Share your invite link with friends to see them online, swap cosmetics, and trade Shards.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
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
          <p className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
            Badges
          </p>
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <Shield className="h-8 w-8 text-slate-400 dark:text-[#A5A09B]" aria-hidden="true" />
            <p className="mt-2 text-xs text-slate-500 dark:text-[#A5A09B]">
              {isMaplePlus
                ? 'Maple+ Supporter badge active'
                : "You don't have any badges yet"}
            </p>
            <button
              type="button"
              onClick={() => navigate('account', 'overview')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/12 dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:bg-[#2A2A2F]"
            >
              <span>View Profile</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Online Friends */}
        <div className={`${CARD_BASE} flex min-h-[220px] flex-col p-5 lg:col-span-4`}>
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
              Online Friends
            </p>
            <span className="font-mono text-xs font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
              {onlineFriends.length}
            </span>
          </div>
          {onlineFriends.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <Users className="h-8 w-8 text-slate-400 dark:text-[#A5A09B]" aria-hidden="true" />
              <p className="mt-2 text-xs text-slate-500 dark:text-[#A5A09B]">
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
                  className="flex items-center gap-2.5 rounded-xl border border-slate-900/[0.06] bg-slate-50 p-2 text-left transition-colors hover:border-slate-900/20 dark:border-white/[0.08] dark:bg-[#141416] dark:hover:border-white/22"
                >
                  <img
                    src={getPlayerAvatarUrl(f.player)}
                    alt={f.player.username}
                    className="h-7 w-7 rounded-md"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-slate-900 dark:text-[#F5F3F1]">
                      {f.player.username}
                    </p>
                    <p className="truncate text-[11px] text-emerald-700 dark:text-emerald-400">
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
            <p className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
              In-Game Activity
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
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

      {/* Country Flag Preference (visible for everyone) */}
      <StaffCountryFlagCard
        variant="dashboard"
        onSaved={(pref) =>
          setFlagPref({
            countryCode: pref.countryCode ?? null,
            showCountryFlag: Boolean(pref.showCountryFlag),
          })
        }
      />
    </div>
  );
}
