export const SHARDS_CLAIM_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function getUtcDateString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getYesterdayUtcDateString(now = new Date()): string {
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  return prev.toISOString().slice(0, 10);
}

/**
 * Daily Maple Shards claim reward scaled by active launcher streak day.
 * Guarantees the base 25 Shards even when the user's launcher streak is 0.
 */
export function computeDailyRewardShards(streakDay: number): number {
  const safeDay = Math.max(1, Math.floor(Number.isFinite(streakDay) ? streakDay : 1));
  return 25 + Math.min(50, (safeDay - 1) * 5);
}

export interface ShardsClaimState {
  canClaim: boolean;
  nextClaimAtIso: string | null;
  cooldownRemainingMs: number;
}

/**
 * Rolling 24-hour cooldown check for claiming Maple Shards.
 * Does NOT reset at UTC midnight — requires a full 24h since `lastClaimAtIso`.
 */
export function evaluateShardsClaimState(
  lastClaimAtIso: string | null | undefined,
  nowMs = Date.now(),
): ShardsClaimState {
  if (!lastClaimAtIso || typeof lastClaimAtIso !== 'string') {
    return {
      canClaim: true,
      nextClaimAtIso: null,
      cooldownRemainingMs: 0,
    };
  }
  const lastClaimMs = Date.parse(lastClaimAtIso);
  if (!Number.isFinite(lastClaimMs)) {
    return {
      canClaim: true,
      nextClaimAtIso: null,
      cooldownRemainingMs: 0,
    };
  }
  const nextClaimMs = lastClaimMs + SHARDS_CLAIM_COOLDOWN_MS;
  const remainingMs = nextClaimMs - nowMs;
  if (remainingMs <= 0) {
    return {
      canClaim: true,
      nextClaimAtIso: null,
      cooldownRemainingMs: 0,
    };
  }
  return {
    canClaim: false,
    nextClaimAtIso: new Date(nextClaimMs).toISOString(),
    cooldownRemainingMs: remainingMs,
  };
}

export interface LauncherStreakInput {
  currentStreak: number | null | undefined;
  longestStreak: number | null | undefined;
  lastLauncherOpenDate: string | null | undefined;
  lastLauncherOpenAtIso?: string | null | undefined;
}

export interface LauncherStreakState {
  effectiveStreak: number;
  longestStreak: number;
  lastLauncherOpenDate: string | null;
  lastLauncherOpenAtIso: string | null;
  openedToday: boolean;
  streakActive: boolean;
}

/**
 * Evaluates a user's streak strictly from recorded Maple Launcher opens.
 * Website visits and website shard claims never set or advance `lastLauncherOpenDate`.
 */
export function evaluateLauncherStreakState(
  input: LauncherStreakInput,
  now = new Date(),
): LauncherStreakState {
  const todayUtc = getUtcDateString(now);
  const yesterdayUtc = getYesterdayUtcDateString(now);
  const rawStreak = Math.max(0, Math.floor(Number(input.currentStreak ?? 0) || 0));
  const longestStreak = Math.max(0, Math.floor(Number(input.longestStreak ?? 0) || 0));
  const lastOpenDate =
    typeof input.lastLauncherOpenDate === 'string' && input.lastLauncherOpenDate.trim()
      ? input.lastLauncherOpenDate.trim().slice(0, 10)
      : null;
  const lastOpenAtIso =
    typeof input.lastLauncherOpenAtIso === 'string' && input.lastLauncherOpenAtIso.trim()
      ? input.lastLauncherOpenAtIso.trim()
      : null;

  const openedToday = lastOpenDate === todayUtc;
  const streakActive = openedToday || lastOpenDate === yesterdayUtc;
  const effectiveStreak = streakActive ? rawStreak : 0;

  return {
    effectiveStreak,
    longestStreak,
    lastLauncherOpenDate: lastOpenDate,
    lastLauncherOpenAtIso: lastOpenAtIso,
    openedToday,
    streakActive,
  };
}

export interface NextLauncherStreakResult {
  incremented: boolean;
  currentStreak: number;
  longestStreak: number;
  lastLauncherOpenDate: string;
}

/**
 * Computes the updated streak when the user genuinely opens the Maple Launcher.
 * Idempotent per UTC calendar day so multiple opens/refreshes on the same day count once.
 */
export function computeNextLauncherStreak(
  input: {
    prevStreak: number | null | undefined;
    longestStreak: number | null | undefined;
    lastLauncherOpenDate: string | null | undefined;
  },
  now = new Date(),
): NextLauncherStreakResult {
  const todayUtc = getUtcDateString(now);
  const yesterdayUtc = getYesterdayUtcDateString(now);
  const prevSafe = Math.max(0, Math.floor(Number(input.prevStreak ?? 0) || 0));
  const longestSafe = Math.max(0, Math.floor(Number(input.longestStreak ?? 0) || 0));
  const lastOpenDate =
    typeof input.lastLauncherOpenDate === 'string' && input.lastLauncherOpenDate.trim()
      ? input.lastLauncherOpenDate.trim().slice(0, 10)
      : null;

  if (lastOpenDate === todayUtc) {
    const normalizedCurrent = Math.max(1, prevSafe);
    return {
      incremented: false,
      currentStreak: normalizedCurrent,
      longestStreak: Math.max(longestSafe, normalizedCurrent),
      lastLauncherOpenDate: todayUtc,
    };
  }

  const nextStreak = lastOpenDate === yesterdayUtc ? prevSafe + 1 : 1;
  return {
    incremented: true,
    currentStreak: nextStreak,
    longestStreak: Math.max(longestSafe, nextStreak),
    lastLauncherOpenDate: todayUtc,
  };
}

/**
 * Formats a remaining cooldown duration into a compact human-readable label.
 */
export function formatCooldownRemaining(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 'now';
  }
  const totalMinutes = Math.ceil(remainingMs / 60000);
  if (totalMinutes <= 1) {
    return '<1m';
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${minutes}m`;
}
