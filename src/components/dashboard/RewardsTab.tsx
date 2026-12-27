import {Check, Flame, Gift, Loader2} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {formatCooldownRemaining} from '../../../shared/streakRules';
import {dashboardApiFetch} from '../../lib/dashboardApi';
import {MapleShardIcon} from '../MapleShardIcon';
import {MinecraftFireCanvas} from './MinecraftFireCanvas';

interface StreakMilestone {
  day: number;
  label: string;
  bonusShards: number;
  unlocked: boolean;
  claimed: boolean;
  claimable: boolean;
}

interface RewardsOverviewPayload {
  overview?: {
    streak?: {
      currentStreak?: number;
      longestStreak?: number;
      canClaimToday?: boolean;
      todayRewardShards?: number;
      cooldownRemainingMs?: number;
      launcherOpenedToday?: boolean;
      milestones?: StreakMilestone[];
    };
  };
}

export function RewardsTab({onDataMutated}: {onDataMutated: () => void}) {
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [streakDays, setStreakDays] = useState(0);
  const [longestStreak, setLongestStreak] = useState(0);
  const [canClaim, setCanClaim] = useState(false);
  const [todayReward, setTodayReward] = useState(0);
  const [cooldownMs, setCooldownMs] = useState(0);
  const [milestones, setMilestones] = useState<StreakMilestone[]>([]);

  const load = useCallback(async () => {
    const res = await dashboardApiFetch<RewardsOverviewPayload>('/api/v1/dashboard/overview');
    setLoading(false);
    if (!res.ok) {
      setError(res.data.error ?? 'Could not load rewards.');
      return;
    }
    const s = res.data.overview?.streak;
    setStreakDays(s?.currentStreak ?? 0);
    setLongestStreak(s?.longestStreak ?? 0);
    setCanClaim(Boolean(s?.canClaimToday));
    setTodayReward(s?.todayRewardShards ?? 0);
    setCooldownMs(s?.cooldownRemainingMs ?? 0);
    setMilestones(s?.milestones ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleClaim = async () => {
    if (claiming || !canClaim) return;
    setClaiming(true);
    setError(null);
    setNotice(null);
    const res = await dashboardApiFetch<{awardedShards?: number}>('/api/v1/dashboard/streak/claim', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setClaiming(false);
    if (!res.ok) {
      setError(res.data.error ?? 'Could not claim daily reward.');
      return;
    }
    setNotice(`Claimed +${(res.data.awardedShards ?? 0).toLocaleString()} Maple Shards!`);
    await load();
    onDataMutated();
  };

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl bg-white/80 dark:bg-[#141418]" />;
  }

  return (
    <div className="flex flex-col gap-5">
      {error && (
        <div className="rounded-xl border border-red-500/25 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <div className="relative overflow-hidden rounded-2xl border border-[#E25303]/25 bg-[#19191D] p-6 ring-1 ring-white/[0.04] dark:border-[#C65A24]/30">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute inset-0 bg-gradient-to-r from-[#111012] via-[#1B1412] to-[#2B170D]" />
          <MinecraftFireCanvas className="absolute right-0 bottom-0 h-[92%] w-1/2 opacity-80" />
        </div>
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F09A5A]">
              <Flame className="h-4 w-4 text-[#E47735]" aria-hidden="true" />
              <span>Daily Login Streak</span>
            </div>
            <div className="mt-2 flex items-baseline gap-3">
              <span className="font-display text-5xl font-extrabold tabular-nums text-[#FF8A45]">
                {streakDays}
              </span>
              <span className="text-sm font-semibold text-[#F5F3F1]/90">
                {streakDays === 1 ? 'Day' : 'Days'} · Best: {longestStreak}
              </span>
            </div>
          </div>

          {canClaim ? (
            <button
              type="button"
              disabled={claiming}
              onClick={() => void handleClaim()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-3 text-sm font-bold text-white shadow-lg transition-colors hover:bg-[#C74602] disabled:opacity-60"
            >
              {claiming ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Gift className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Claim +{todayReward.toLocaleString()} Shards</span>
            </button>
          ) : (
            <div className="text-right drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]">
              <p className="text-xs font-medium text-[#F5F3F1]/75">
                {cooldownMs > 0 ? 'Next reward in' : 'Daily streak'}
              </p>
              <p className="font-display text-2xl leading-tight font-extrabold tabular-nums text-white sm:text-3xl">
                {cooldownMs > 0 ? formatCooldownRemaining(cooldownMs) : 'Open Maple Launcher'}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {milestones.map((m) => (
          <div
            key={m.day}
            className={`maple-dash-surface maple-widget-snow-cap rounded-2xl border p-4 ring-1 ${
              m.claimed
                ? 'border-emerald-500/35 bg-emerald-50/40 ring-emerald-500/10 dark:bg-emerald-950/20'
                : m.unlocked
                  ? 'border-[#E25303]/45 bg-[#FFF3EC] ring-[#E25303]/10 dark:border-[#C65A24]/45 dark:bg-[#201611]'
                  : 'border-slate-900/[0.08] bg-white/[0.97] ring-slate-900/[0.04] dark:border-white/[0.1] dark:bg-[#19191D] dark:ring-white/[0.03]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-[#A5A09B]">
                Day {m.day}
              </span>
              {m.claimed && <Check className="h-4 w-4 text-emerald-500" aria-hidden="true" />}
            </div>
            <p className="mt-1.5 font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
              {m.label}
            </p>
            <div className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
              <MapleShardIcon className="h-3.5 w-3.5" />
              <span>+{m.bonusShards.toLocaleString()} Shards</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
