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

      <div className="relative overflow-hidden rounded-2xl border border-orange-500/30 bg-[#1B0E09] p-6 ring-1 ring-orange-500/20">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute inset-0 bg-gradient-to-r from-[#180A05] via-[#2C1206] to-[#4A1C05]" />
          <MinecraftFireCanvas className="absolute right-0 bottom-0 h-[92%] w-1/2 opacity-80" />
        </div>
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-orange-200 uppercase">
              <Flame className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Daily Login Streak</span>
            </div>
            <div className="mt-2 flex items-baseline gap-3">
              <span className="font-display text-5xl font-extrabold tabular-nums text-amber-300">
                {streakDays}
              </span>
              <span className="text-sm font-bold text-orange-100">
                {streakDays === 1 ? 'Day Streak' : 'Days Streak'} · Best: {longestStreak}
              </span>
            </div>
          </div>

          {canClaim ? (
            <button
              type="button"
              disabled={claiming}
              onClick={() => void handleClaim()}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-extrabold text-slate-950 shadow-lg transition-colors hover:bg-amber-300 disabled:opacity-60"
            >
              {claiming ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Gift className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Claim +{todayReward.toLocaleString()} Shards</span>
            </button>
          ) : (
            <span className="rounded-xl border border-orange-300/25 bg-black/45 px-4 py-2.5 font-mono text-xs font-semibold text-orange-100">
              {cooldownMs > 0 ? `Next reward in ${formatCooldownRemaining(cooldownMs)}` : 'Open Maple Launcher daily'}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {milestones.map((m) => (
          <div
            key={m.day}
            className={`maple-dash-surface maple-widget-snow-cap rounded-2xl border p-4 ring-1 ${
              m.claimed
                ? 'border-emerald-500/40 bg-emerald-50/40 ring-emerald-500/15 dark:bg-emerald-950/20'
                : m.unlocked
                  ? 'border-[#E25303]/45 bg-[#FFF7F2] ring-[#E25303]/15 dark:bg-[#1E1612]'
                  : 'border-white/80 bg-white/[0.97] ring-slate-900/[0.08] dark:border-white/[0.1] dark:bg-[#141418] dark:ring-white/[0.04]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-slate-500 uppercase dark:text-zinc-400">
                Day {m.day}
              </span>
              {m.claimed && <Check className="h-4 w-4 text-emerald-500" aria-hidden="true" />}
            </div>
            <p className="mt-1.5 font-display text-base font-bold text-slate-950 dark:text-white">
              {m.label}
            </p>
            <div className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#E25303] dark:text-[#FF9E61]">
              <MapleShardIcon className="h-3.5 w-3.5" />
              <span>+{m.bonusShards.toLocaleString()} Shards</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
