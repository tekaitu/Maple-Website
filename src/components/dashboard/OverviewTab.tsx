import {
  ArrowLeftRight,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Flame,
  Gift,
  Palette,
  RefreshCw,
  Server,
  Shirt,
  ShoppingBag,
  Sparkles,
  Tag,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {dashboardApiFetch} from '../../lib/dashboardApi';
import type {DashboardTab} from '../../lib/router';
import {getStoreAbsoluteUrl} from '../../lib/surface';
import {MapleShardIcon} from '../MapleShardIcon';

type CosmeticRarity = 'common' | 'rare' | 'epic' | 'legendary';

interface StreakMilestone {
  day: number;
  label: string;
  bonusShards: number;
  unlocked: boolean;
  claimed: boolean;
  claimable: boolean;
}

interface OverviewSkinItem {
  id: string;
  name: string;
  variant: 'classic' | 'slim';
  textureUrl: string;
  active: boolean;
  source: 'active_mc' | 'owned' | 'preset';
}

interface OverviewCosmeticItem {
  id: string;
  slug: string | null;
  name: string;
  category: string;
  rarity: CosmeticRarity;
  imageUrl: string | null;
  priceShards: number;
  owned: boolean;
  equipped: boolean;
}

interface OverviewActivityItem {
  id: string;
  type: 'shard_claim' | 'shard_spend' | 'cosmetic_unlock' | 'trade' | 'listing' | 'streak';
  title: string;
  detail: string;
  deltaShards?: number;
  createdAtIso: string;
}

interface OverviewNotificationItem {
  id: string;
  category: 'trade' | 'listing' | 'streak' | 'announcement';
  title: string;
  body: string;
  actionLabel: string | null;
  actionTarget: 'friends' | 'inventory' | 'trade' | 'listings' | 'overview' | 'store' | null;
  createdAtIso: string;
  read: boolean;
}

interface DashboardOverviewData {
  profile: {
    username: string;
    handle: string;
    minecraftUuid: string | null;
    avatarUrl: string;
    bodyRenderUrl: string;
    rankLabel: string;
    rankColorHex: string;
    favoriteServer: string | null;
    maplePlusActive: boolean;
    customStatus: {
      label: string;
      colorHex: string;
      muteNotifications: boolean;
    } | null;
    presenceStatus: string;
    lastActiveAtIso: string | null;
  };
  playtime: {
    totalSeconds: number;
    totalHours: number;
    sessionCount: number;
    lastActiveAtIso: string | null;
  };
  shards: {
    balance: number;
    pendingBalance: number;
    weeklyEarnedDelta: number;
    weeklySpentDelta: number;
  };
  skins: {
    ownedCount: number;
    activeSkin: OverviewSkinItem;
    items: OverviewSkinItem[];
  };
  cosmetics: {
    ownedCount: number;
    equippedCount: number;
    items: OverviewCosmeticItem[];
  };
  streak: {
    currentStreak: number;
    longestStreak: number;
    totalClaims: number;
    canClaimToday: boolean;
    lastClaimDate: string | null;
    lastClaimAtIso: string | null;
    nextResetAtIso: string;
    todayRewardShards: number;
    nextMilestone: {
      day: number;
      label: string;
      bonusShards: number;
      daysRemaining: number;
      claimable: boolean;
    } | null;
    milestones: StreakMilestone[];
  };
  recentActivities: OverviewActivityItem[];
  notifications: {
    unreadCount: number;
    items: OverviewNotificationItem[];
  };
}

interface OverviewTabProps {
  onNavigateDashboardTab: (tab: DashboardTab) => void;
  onDataMutated: () => void;
}

const RARITY_STYLES: Record<CosmeticRarity, {label: string; className: string}> = {
  common: {
    label: 'Common',
    className:
      'border-slate-400/35 bg-slate-500/12 text-slate-700 dark:border-white/15 dark:bg-white/[0.08] dark:text-[#D4CEC8]',
  },
  rare: {
    label: 'Rare',
    className:
      'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/18 dark:text-sky-300',
  },
  epic: {
    label: 'Epic',
    className:
      'border-purple-500/35 bg-purple-500/12 text-purple-700 dark:border-purple-400/30 dark:bg-purple-500/18 dark:text-purple-300',
  },
  legendary: {
    label: 'Legendary',
    className:
      'border-amber-500/45 bg-amber-500/15 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/20 dark:text-amber-300',
  },
};

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Just now';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ms).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}

function formatCountdown(targetIso: string, nowMs: number): string {
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs)) return '00:00:00';
  const remainingSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const hrs = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function OverviewTab({onNavigateDashboardTab, onDataMutated}: OverviewTabProps) {
  const {navigate} = usePlatform();
  const [data, setData] = useState<DashboardOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [skinIndex, setSkinIndex] = useState(0);
  const [claimingStreak, setClaimingStreak] = useState(false);
  const [claimingMilestoneDay, setClaimingMilestoneDay] = useState<number | null>(null);
  const [markingRead, setMarkingRead] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{kind: 'ok' | 'err'; text: string} | null>(
    null,
  );

  const loadOverview = useCallback(async () => {
    setError(null);
    const res = await dashboardApiFetch<{overview?: DashboardOverviewData}>(
      '/api/v1/dashboard/overview',
    );
    if (!res.ok || !res.data.overview) {
      setError(res.data.error ?? 'Could not load dashboard overview.');
      setLoading(false);
      return;
    }
    setData(res.data.overview);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const skinItems = data?.skins.items ?? [];
  const safeSkinIdx = skinItems.length > 0 ? skinIndex % skinItems.length : 0;
  const currentSkin = skinItems[safeSkinIdx] ?? null;

  const countdownLabel = useMemo(
    () => (data?.streak.nextResetAtIso ? formatCountdown(data.streak.nextResetAtIso, nowMs) : '00:00:00'),
    [data?.streak.nextResetAtIso, nowMs],
  );

  const handleClaimStreak = async () => {
    if (claimingStreak || !data?.streak.canClaimToday) return;
    setClaimingStreak(true);
    setFeedbackBanner(null);
    const res = await dashboardApiFetch<{
      awardedShards?: number;
      newStreak?: number;
      overview?: DashboardOverviewData;
    }>('/api/v1/dashboard/streak/claim', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setClaimingStreak(false);
    if (!res.ok) {
      setFeedbackBanner({kind: 'err', text: res.data.error ?? 'Could not claim streak reward.'});
      return;
    }
    if (res.data.overview) setData(res.data.overview);
    setFeedbackBanner({
      kind: 'ok',
      text: `Claimed Day ${res.data.newStreak ?? 1} reward (+${(res.data.awardedShards ?? 0).toLocaleString()} Shards)!`,
    });
    onDataMutated();
  };

  const handleClaimMilestone = async (day: number) => {
    if (claimingMilestoneDay !== null) return;
    setClaimingMilestoneDay(day);
    setFeedbackBanner(null);
    const res = await dashboardApiFetch<{
      awardedShards?: number;
      label?: string;
      overview?: DashboardOverviewData;
    }>(`/api/v1/dashboard/streak/milestones/${day}/claim`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setClaimingMilestoneDay(null);
    if (!res.ok) {
      setFeedbackBanner({kind: 'err', text: res.data.error ?? 'Could not claim milestone.'});
      return;
    }
    if (res.data.overview) setData(res.data.overview);
    setFeedbackBanner({
      kind: 'ok',
      text: `Unlocked ${res.data.label ?? `Day ${day}`} (+${(res.data.awardedShards ?? 0).toLocaleString()} Shards)!`,
    });
    onDataMutated();
  };

  const handleMarkRead = async (notificationId?: string) => {
    if (markingRead) return;
    setMarkingRead(true);
    const res = await dashboardApiFetch<{
      notifications?: DashboardOverviewData['notifications'];
    }>('/api/v1/dashboard/notifications/read', {
      method: 'POST',
      body: JSON.stringify(notificationId ? {notificationId} : {all: true}),
    });
    setMarkingRead(false);
    if (res.ok && res.data.notifications) {
      setData((prev) => (prev ? {...prev, notifications: res.data.notifications!} : prev));
    }
  };

  const handleNotificationAction = (
    target: OverviewNotificationItem['actionTarget'],
  ) => {
    if (!target) return;
    if (target === 'store') {
      window.location.assign(getStoreAbsoluteUrl('/'));
      return;
    }
    onNavigateDashboardTab(target);
  };

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({length: 6}).map((_, idx) => (
          <div
            key={idx}
            className={`h-44 animate-pulse rounded-2xl bg-white/75 dark:bg-[#19191D]/75 ${
              idx === 0 ? 'lg:col-span-2' : ''
            }`}
          />
        ))}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-red-500/20 bg-white p-6 text-center dark:bg-[#19191D]">
        <p className="text-sm font-medium text-red-600 dark:text-red-400">
          {error ?? 'Could not load overview.'}
        </p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadOverview();
          }}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const {profile, playtime, shards, skins, cosmetics, streak, recentActivities, notifications} =
    data;
  const nextMs = streak.nextMilestone;
  const milestoneProgressPct = nextMs
    ? Math.max(4, Math.min(100, Math.round((streak.currentStreak / nextMs.day) * 100)))
    : 100;

  return (
    <div className="flex flex-col gap-5">
      {feedbackBanner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-sm font-semibold ${
            feedbackBanner.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-xs underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Row 1: 1. Player Profile | 2. Total Playtime | 3. Maple Shards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
        {/* 1. Player Profile */}
        <div className="relative overflow-hidden rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs lg:col-span-6 dark:border-[#302A27] dark:bg-[#19191D]">
          <div className="flex flex-wrap items-center gap-4">
            <div className="relative flex h-24 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#E25303]/16 bg-gradient-to-b from-[#FFF3EC] to-[#FFE2D0] dark:border-white/10 dark:from-[#26201D] dark:to-[#141416]">
              <img
                src={profile.bodyRenderUrl}
                alt={`${profile.username} skin preview`}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = profile.avatarUrl;
                }}
                className="h-20 w-auto object-contain [image-rendering:pixelated]"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
                  {profile.username}
                </h2>
                <span
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs"
                  style={{backgroundColor: profile.rankColorHex}}
                >
                  {profile.rankLabel}
                </span>
              </div>

              <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-[#A5A09B]">
                @{profile.handle}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/10 bg-[#FFF8F4] px-2.5 py-1 text-xs font-semibold text-slate-800 dark:border-white/10 dark:bg-[#141416] dark:text-[#E8E4DF]">
                  <Server className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                  <span>{profile.favoriteServer ?? 'No favorite server yet'}</span>
                </span>

                {profile.customStatus && (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold"
                    style={{
                      borderColor: `${profile.customStatus.colorHex}55`,
                      backgroundColor: `${profile.customStatus.colorHex}18`,
                      color: profile.customStatus.colorHex,
                    }}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{backgroundColor: profile.customStatus.colorHex}}
                      aria-hidden="true"
                    />
                    <span className="truncate max-w-[160px]">{profile.customStatus.label}</span>
                    {profile.customStatus.muteNotifications && (
                      <BellOff className="h-3 w-3 shrink-0" aria-label="Do not disturb" />
                    )}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate('account', 'overview')}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-white/12 dark:bg-[#141416] dark:text-[#D4CEC8] dark:hover:border-[#F09A5A]/45 dark:hover:text-[#F09A5A]"
            >
              <span>Profile</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* 2. Total Playtime */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs lg:col-span-3 dark:border-[#302A27] dark:bg-[#19191D]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
              Total Playtime
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:bg-sky-500/18 dark:text-sky-300">
              <Clock className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          <div className="mt-3">
            <p className="font-display text-3xl font-extrabold tabular-nums text-slate-950 dark:text-white">
              {playtime.totalHours.toLocaleString()}
              <span className="ml-1 text-base font-bold text-slate-500 dark:text-[#9F9A94]">
                hrs
              </span>
            </p>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-[#A5A09B]">
              Last active:{' '}
              <span className="font-semibold text-slate-800 dark:text-[#EAE4DE]">
                {formatRelativeTime(playtime.lastActiveAtIso)}
              </span>
            </p>
          </div>
        </div>

        {/* 3. Maple Shards */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs lg:col-span-3 dark:border-[#302A27] dark:bg-[#19191D]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
              Maple Shards
            </span>
            <MapleShardIcon className="h-7 w-7 shrink-0" />
          </div>

          <div className="mt-3">
            <p className="font-display text-3xl font-extrabold tabular-nums text-slate-950 dark:text-white">
              {shards.balance.toLocaleString()}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-500/18 dark:text-emerald-300">
                <TrendingUp className="h-3 w-3" aria-hidden="true" />
                <span>+{shards.weeklyEarnedDelta.toLocaleString()} this week</span>
              </span>
              {shards.pendingBalance > 0 && (
                <span className="font-medium text-amber-700 dark:text-amber-300">
                  +{shards.pendingBalance.toLocaleString()} pending
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: 6. Streak Counter | 7. Streak Rewards | 4. Skins Carousel */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 6. Streak Counter */}
        <div className="flex flex-col justify-between rounded-2xl border border-amber-500/25 bg-gradient-to-br from-[#FFFBF2] via-white to-[#FFF2E6] p-5 shadow-xs lg:col-span-4 dark:border-amber-400/20 dark:from-[#211A14] dark:via-[#19191D] dark:to-[#1B1715]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold tracking-wide text-amber-800 uppercase dark:text-amber-300">
              Streak Counter
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-300">
              <Flame className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-4xl font-extrabold tabular-nums text-slate-950 dark:text-white">
              Day {streak.currentStreak}
            </span>
            <span className="text-xs font-semibold text-slate-500 dark:text-[#A5A09B]">
              Best: {streak.longestStreak}d
            </span>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-amber-500/20 bg-white/75 px-3 py-2 text-xs dark:border-white/10 dark:bg-[#141416]/80">
            <span className="font-medium text-slate-600 dark:text-[#B5AEA8]">
              Resets in (UTC)
            </span>
            <span className="font-mono font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
              {countdownLabel}
            </span>
          </div>
        </div>

        {/* 7. Streak Rewards */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs lg:col-span-4 dark:border-[#302A27] dark:bg-[#19191D]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
              Streak Rewards
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]">
              <Gift className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          <div className="mt-3">
            <button
              type="button"
              disabled={!streak.canClaimToday || claimingStreak}
              onClick={() => void handleClaimStreak()}
              className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
                streak.canClaimToday
                  ? 'bg-gradient-to-r from-[#E25303] to-[#C74602] text-white shadow-sm hover:brightness-110'
                  : 'cursor-default border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {streak.canClaimToday ? (
                <>
                  <Gift className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {claimingStreak
                      ? 'Claiming...'
                      : `Claim +${streak.todayRewardShards.toLocaleString()} Shards`}
                  </span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Daily Reward Claimed</span>
                </>
              )}
            </button>
          </div>

          {nextMs ? (
            <div className="mt-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-[#EAE4DE]">
                  <Trophy className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                  <span>{nextMs.label} (Day {nextMs.day})</span>
                </span>
                <span className="font-bold text-[#E25303] dark:text-[#F09A5A]">
                  +{nextMs.bonusShards.toLocaleString()}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#E25303] to-amber-400 transition-all duration-300"
                  style={{width: `${milestoneProgressPct}%`}}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-[#A5A09B]">
                <span>
                  {nextMs.claimable
                    ? 'Ready to claim!'
                    : `${nextMs.daysRemaining} ${nextMs.daysRemaining === 1 ? 'day' : 'days'} remaining`}
                </span>
                {nextMs.claimable && (
                  <button
                    type="button"
                    disabled={claimingMilestoneDay === nextMs.day}
                    onClick={() => void handleClaimMilestone(nextMs.day)}
                    className="rounded-lg bg-amber-500 px-2 py-0.5 font-bold text-white hover:bg-amber-600 disabled:opacity-60"
                  >
                    {claimingMilestoneDay === nextMs.day ? '...' : 'Claim Bonus'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              All streak milestones claimed!
            </p>
          )}
        </div>

        {/* 4. Skins Carousel */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs lg:col-span-4 dark:border-[#302A27] dark:bg-[#19191D]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
                Skins
              </span>
              <p className="text-xs font-semibold text-slate-800 dark:text-[#E8E4DF]">
                {skins.ownedCount} owned · Active: {profile.username}
              </p>
            </div>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:bg-indigo-500/18 dark:text-indigo-300">
              <Shirt className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#E25303]/12 bg-[#FFF8F4] px-3 py-2.5 dark:border-white/10 dark:bg-[#141416]">
            <button
              type="button"
              onClick={() =>
                setSkinIndex((prev) => (prev - 1 + skinItems.length) % Math.max(1, skinItems.length))
              }
              aria-label="Previous skin"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-slate-700 shadow-2xs hover:text-[#E25303] dark:bg-white/10 dark:text-[#E8E4DF]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            {currentSkin && (
              <div className="flex min-w-0 flex-1 items-center justify-center gap-3">
                <img
                  src={currentSkin.textureUrl}
                  alt={currentSkin.name}
                  className="h-11 w-11 shrink-0 rounded-lg border border-black/10 object-cover [image-rendering:pixelated] dark:border-white/15"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {currentSkin.name}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500 capitalize dark:text-[#A5A09B]">
                    {currentSkin.variant} · {currentSkin.active ? 'Equipped' : 'Preset'}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setSkinIndex((prev) => (prev + 1) % Math.max(1, skinItems.length))}
              aria-label="Next skin"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-slate-700 shadow-2xs hover:text-[#E25303] dark:bg-white/10 dark:text-[#E8E4DF]"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('account', 'minecraft')}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-900/12 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-white/12 dark:text-[#D4CEC8] dark:hover:border-[#F09A5A]/45 dark:hover:text-[#F09A5A]"
          >
            <span>Swap &amp; manage skins</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Row 3: 5. Cosmetics Showcase */}
      <div className="rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-fuchsia-500/12 text-fuchsia-600 dark:bg-fuchsia-500/18 dark:text-fuchsia-300">
              <Palette className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                Cosmetics
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                {cosmetics.equippedCount} equipped · {cosmetics.ownedCount} owned
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateDashboardTab('inventory')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/12 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-white/12 dark:text-[#D4CEC8] dark:hover:text-[#F09A5A]"
            >
              <span>Open Inventory</span>
            </button>
            <a
              href={getStoreAbsoluteUrl('/')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
            >
              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Browse Store</span>
            </a>
          </div>
        </div>

        {cosmetics.items.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-white/15 dark:text-[#A5A09B]">
            No cosmetics available yet. Check the Maple Store for capes, wings, and hats.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cosmetics.items.map((item) => {
              const rarityStyle = RARITY_STYLES[item.rarity] ?? RARITY_STYLES.common;
              return (
                <div
                  key={item.id}
                  className="group flex flex-col justify-between rounded-xl border border-[#E25303]/12 bg-[#FFF8F4] p-3 transition-colors hover:border-[#E25303]/40 dark:border-white/10 dark:bg-[#141416] dark:hover:border-[#F09A5A]/40"
                >
                  <div>
                    <div className="flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-lg bg-white/80 dark:bg-[#1E1E22]">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="h-full w-full object-contain p-2 transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <Sparkles className="h-7 w-7 text-slate-300 dark:text-white/20" aria-hidden="true" />
                      )}
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${rarityStyle.className}`}
                      >
                        {rarityStyle.label}
                      </span>
                      {item.equipped ? (
                        <span className="text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400">
                          Equipped
                        </span>
                      ) : item.owned ? (
                        <span className="text-[10.5px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                          Owned
                        </span>
                      ) : (
                        <span className="text-[10.5px] font-semibold text-[#E25303] dark:text-[#F09A5A]">
                          {item.priceShards > 0 ? `${item.priceShards.toLocaleString()} Shards` : 'Store'}
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 truncate text-sm font-bold text-slate-900 dark:text-white">
                      {item.name}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (item.owned) {
                        onNavigateDashboardTab('inventory');
                      } else if (item.slug) {
                        window.location.assign(
                          getStoreAbsoluteUrl(`/item/${encodeURIComponent(item.slug)}`),
                        );
                      } else {
                        window.location.assign(getStoreAbsoluteUrl('/'));
                      }
                    }}
                    className="mt-2.5 inline-flex w-full items-center justify-center rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-white/10 dark:bg-[#19191D] dark:text-[#E8E4DF] dark:hover:text-[#F09A5A]"
                  >
                    {item.owned ? 'Quick Open' : 'View in Store'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Row 4: 8. Recent Activities | 9. Notifications */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 8. Recent Activities */}
        <div className="rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs dark:border-[#302A27] dark:bg-[#19191D]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
              Recent Activities
            </h3>
            <span className="text-xs font-medium text-slate-500 dark:text-[#A5A09B]">
              Latest {recentActivities.length}
            </span>
          </div>

          {recentActivities.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-white/15 dark:text-[#A5A09B]">
              Your recent claims, cosmetic unlocks, trades, and listings will appear here.
            </p>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              {recentActivities.map((act) => {
                const Icon =
                  act.type === 'streak'
                    ? Flame
                    : act.type === 'cosmetic_unlock'
                      ? Sparkles
                      : act.type === 'trade'
                        ? ArrowLeftRight
                        : act.type === 'listing'
                          ? Tag
                          : TrendingUp;
                return (
                  <div
                    key={act.id}
                    className="flex items-start gap-3 rounded-xl border border-slate-900/[0.06] bg-[#FFF8F4]/70 px-3 py-2.5 dark:border-white/[0.06] dark:bg-[#141416]"
                  >
                    <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {act.title}
                        </p>
                        <span className="shrink-0 text-[11px] text-slate-500 dark:text-[#9A948E]">
                          {formatRelativeTime(act.createdAtIso)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-600 dark:text-[#A5A09B]">
                        {act.detail}
                      </p>
                    </div>
                    {typeof act.deltaShards === 'number' && act.deltaShards !== 0 && (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                          act.deltaShards > 0
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-[#D4CEC8]'
                        }`}
                      >
                        {act.deltaShards > 0 ? `+${act.deltaShards}` : act.deltaShards}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 9. Notifications */}
        <div className="rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs dark:border-[#302A27] dark:bg-[#19191D]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                Notifications
              </h3>
              {notifications.unreadCount > 0 && (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#E25303] px-1.5 font-mono text-[10px] font-bold text-white">
                  {notifications.unreadCount}
                </span>
              )}
            </div>

            {notifications.unreadCount > 0 && (
              <button
                type="button"
                disabled={markingRead}
                onClick={() => void handleMarkRead()}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#E25303] transition-colors hover:bg-[#FFF3EC] disabled:opacity-50 dark:text-[#F09A5A] dark:hover:bg-white/[0.08]"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {notifications.items.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-white/15 dark:text-[#A5A09B]">
              You&apos;re all caught up! Alerts for trades, listings, and streak reminders will show here.
            </p>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              {notifications.items.map((note) => (
                <div
                  key={note.id}
                  className={`flex items-start justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                    note.read
                      ? 'border-slate-900/[0.06] bg-slate-50/70 opacity-75 dark:border-white/[0.06] dark:bg-[#141416]/60'
                      : 'border-[#E25303]/22 bg-[#FFF8F4] dark:border-[#E25303]/30 dark:bg-[#231B17]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {!note.read && (
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full bg-[#E25303]"
                        />
                      )}
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {note.title}
                      </p>
                    </div>
                    <p className="mt-0.5 text-xs leading-snug text-slate-600 dark:text-[#B5AEA8]">
                      {note.body}
                    </p>
                    <div className="mt-1.5 flex items-center gap-3 text-[11px]">
                      <span className="text-slate-400 dark:text-[#8E8882]">
                        {formatRelativeTime(note.createdAtIso)}
                      </span>
                      {note.actionLabel && note.actionTarget && note.actionTarget !== 'overview' && (
                        <button
                          type="button"
                          onClick={() => handleNotificationAction(note.actionTarget)}
                          className="font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
                        >
                          {note.actionLabel}
                        </button>
                      )}
                    </div>
                  </div>

                  {!note.read && (
                    <button
                      type="button"
                      disabled={markingRead}
                      onClick={() => void handleMarkRead(note.id)}
                      title="Mark as read"
                      aria-label={`Mark "${note.title}" as read`}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white hover:text-emerald-600 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-emerald-400"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
