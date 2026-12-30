import type {PlaytimeSummaryDto} from '../../shared/playtime.ts';
import {getPlaytimeSummary} from './playtimeRepo.ts';
import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import type {AccountView} from './accountRepo.ts';
import {listActiveAnnouncements} from './announcementsRepo.ts';
import {listStoreCosmeticSummaries} from './cosmeticsRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  SHARDS_CLAIM_COOLDOWN_MS,
  computeDailyRewardShards,
  computeNextLauncherStreak,
  evaluateLauncherStreakState,
  evaluateShardsClaimState,
  formatCooldownRemaining,
  getUtcDateString,
} from '../../shared/streakRules.ts';

export type CosmeticRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface StreakMilestoneDto {
  day: number;
  label: string;
  bonusShards: number;
  unlocked: boolean;
  claimed: boolean;
  claimable: boolean;
}

export interface DashboardOverviewSkinItem {
  id: string;
  name: string;
  variant: 'classic' | 'slim';
  textureUrl: string;
  active: boolean;
  source: 'active_mc' | 'owned' | 'preset';
}

export interface DashboardOverviewCosmeticItem {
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

export interface DashboardActivityItem {
  id: string;
  type: 'shard_claim' | 'shard_spend' | 'cosmetic_unlock' | 'trade' | 'listing' | 'streak';
  title: string;
  detail: string;
  deltaShards?: number;
  createdAtIso: string;
}

export interface DashboardNotificationItem {
  id: string;
  category: 'trade' | 'listing' | 'streak' | 'announcement';
  title: string;
  body: string;
  actionLabel: string | null;
  actionTarget: 'friends' | 'inventory' | 'trade' | 'listings' | 'overview' | 'store' | null;
  createdAtIso: string;
  read: boolean;
}

export interface DashboardOverviewDto {
  profile: {
    username: string;
    handle: string;
    minecraftUuid: string | null;
    avatarUrl: string;
    bodyRenderUrl: string;
    rankLabel: string;
    rankColorHex: string;
    favoriteServer: string | null;
    favoriteServerAddress: string | null;
    favoriteServerLogoUrl: string | null;
    maplePlusActive: boolean;
    customStatus: {
      label: string;
      colorHex: string;
      muteNotifications: boolean;
    } | null;
    presenceStatus: string;
    lastActiveAtIso: string | null;
  };
  /** Null while no Minecraft account is linked. */
  playtime: PlaytimeSummaryDto | null;
  shards: {
    balance: number;
    pendingBalance: number;
    weeklyEarnedDelta: number;
    weeklySpentDelta: number;
  };
  skins: {
    ownedCount: number;
    activeSkin: DashboardOverviewSkinItem;
    items: DashboardOverviewSkinItem[];
  };
  cosmetics: {
    ownedCount: number;
    equippedCount: number;
    items: DashboardOverviewCosmeticItem[];
  };
  streak: {
    currentStreak: number;
    longestStreak: number;
    totalClaims: number;
    canClaimToday: boolean;
    lastClaimDate: string | null;
    lastClaimAtIso: string | null;
    nextResetAtIso: string;
    nextClaimAtIso: string | null;
    claimCooldownMs: number;
    cooldownRemainingMs: number;
    lastLauncherOpenDate: string | null;
    lastLauncherOpenAtIso: string | null;
    launcherOpenedToday: boolean;
    streakSource: 'launcher';
    todayRewardShards: number;
    nextMilestone: {
      day: number;
      label: string;
      bonusShards: number;
      daysRemaining: number;
      claimable: boolean;
    } | null;
    milestones: StreakMilestoneDto[];
  };
  recentActivities: DashboardActivityItem[];
  notifications: {
    unreadCount: number;
    items: DashboardNotificationItem[];
  };
}

export const STREAK_MILESTONES: {day: number; label: string; bonusShards: number}[] = [
  {day: 3, label: '3-Day Spark', bonusShards: 50},
  {day: 7, label: 'Weekly Warrior', bonusShards: 150},
  {day: 14, label: 'Fortnight Legend', bonusShards: 350},
  {day: 30, label: 'Maple Champion', bonusShards: 1000},
];

const DEFAULT_PRESET_SKINS: {id: string; name: string; variant: 'classic' | 'slim'; file: string}[] = [
  {id: 'preset_steve', name: 'Steve', variant: 'classic', file: '/assets/minecraft-skins/wide/steve.png'},
  {id: 'preset_alex', name: 'Alex', variant: 'slim', file: '/assets/minecraft-skins/slim/alex.png'},
  {id: 'preset_kai', name: 'Kai', variant: 'classic', file: '/assets/minecraft-skins/wide/kai.png'},
  {id: 'preset_sunny', name: 'Sunny', variant: 'slim', file: '/assets/minecraft-skins/slim/sunny.png'},
  {id: 'preset_efe', name: 'Efe', variant: 'slim', file: '/assets/minecraft-skins/slim/efe.png'},
  {id: 'preset_zuri', name: 'Zuri', variant: 'classic', file: '/assets/minecraft-skins/wide/zuri.png'},
];

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
}

function parseClaimedMilestones(raw: unknown): number[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0);
  } catch {
    return [];
  }
}

function deriveCosmeticRarity(priceShards: number, isAnimated?: boolean): CosmeticRarity {
  if (isAnimated || priceShards >= 1500) return 'legendary';
  if (priceShards >= 750) return 'epic';
  if (priceShards >= 350) return 'rare';
  return 'common';
}

function resolveRankForOverview(account: AccountView): {label: string; colorHex: string} {
  if (account.teamRole?.label) {
    return {
      label: account.teamRole.label,
      colorHex: account.teamRole.colorHex || '#EF4444',
    };
  }
  const primary = account.primaryRole;
  const primaryId = primary?.id?.toLowerCase() ?? '';
  if (primary?.name && primaryId !== 'player' && primaryId !== 'member' && primaryId !== 'default') {
    return {
      label: primary.name,
      colorHex: primary.iconColorHex || '#E25303',
    };
  }
  const secondary = account.secondaryRoles?.find((sr) => {
    const id = (sr.roleId || sr.id || '').toLowerCase();
    return Boolean(sr.name) && id !== 'player' && id !== 'member' && id !== 'default';
  });
  if (secondary) {
    return {
      label: secondary.name,
      colorHex: secondary.iconColorHex || '#E25303',
    };
  }
  if (account.role === 'admin') return {label: 'Admin', colorHex: '#EF4444'};
  if (account.role === 'staff') return {label: 'Staff', colorHex: '#E25303'};
  if (account.role === 'moderator') return {label: 'Moderator', colorHex: '#06B6D4'};
  if (account.maplePlus || account.maplePlusActive) return {label: 'Maple+', colorHex: '#D97706'};
  return {label: 'Member', colorHex: '#64748B'};
}

interface StreakRow extends Record<string, unknown> {
  user_id: string;
  minecraft_uuid: string | null;
  current_streak: number;
  longest_streak: number;
  last_claim_date: string | null;
  last_claim_at: string | null;
  total_claims: number;
  claimed_milestones_json: string;
  last_launcher_open_date?: string | null;
  last_launcher_open_at?: string | null;
  total_launcher_opens?: number | null;
  updated_at: string;
}

const STREAK_SELECT_COLS = `user_id, minecraft_uuid, current_streak, longest_streak, last_claim_date,
  last_claim_at, total_claims, claimed_milestones_json,
  last_launcher_open_date, last_launcher_open_at, total_launcher_opens, updated_at`;

function pickStreakRowForAccount(
  primaryRow: StreakRow | null,
  mcFallbackRow: StreakRow | null,
): StreakRow | null {
  if (!primaryRow) return mcFallbackRow;
  if (!mcFallbackRow || mcFallbackRow.user_id === primaryRow.user_id) return primaryRow;

  const primaryOpen = primaryRow.last_launcher_open_date ?? '';
  const fallbackOpen = mcFallbackRow.last_launcher_open_date ?? '';
  if (fallbackOpen > primaryOpen) {
    return {
      ...primaryRow,
      current_streak: mcFallbackRow.current_streak,
      longest_streak: Math.max(
        Number(primaryRow.longest_streak ?? 0),
        Number(mcFallbackRow.longest_streak ?? 0),
      ),
      last_launcher_open_date: mcFallbackRow.last_launcher_open_date ?? null,
      last_launcher_open_at: mcFallbackRow.last_launcher_open_at ?? null,
      total_launcher_opens:
        Number(primaryRow.total_launcher_opens ?? 0) +
        Number(mcFallbackRow.total_launcher_opens ?? 0),
    };
  }
  return primaryRow;
}

function buildStreakState(row: StreakRow | null, now = new Date()): DashboardOverviewDto['streak'] {
  const nowMs = now.getTime();
  const totalClaims = Math.max(0, Number(row?.total_claims ?? 0));
  const claimState = evaluateShardsClaimState(row?.last_claim_at ?? null, nowMs);
  const launcherState = evaluateLauncherStreakState(
    {
      currentStreak: row?.current_streak ?? 0,
      longestStreak: row?.longest_streak ?? 0,
      lastLauncherOpenDate: row?.last_launcher_open_date ?? null,
      lastLauncherOpenAtIso: row?.last_launcher_open_at ?? null,
    },
    now,
  );
  const todayRewardShards = computeDailyRewardShards(launcherState.effectiveStreak);

  const claimedSet = new Set(parseClaimedMilestones(row?.claimed_milestones_json));
  const milestones: StreakMilestoneDto[] = STREAK_MILESTONES.map((m) => {
    const unlocked = Math.max(launcherState.effectiveStreak, launcherState.longestStreak) >= m.day;
    const claimed = claimedSet.has(m.day);
    return {
      ...m,
      unlocked,
      claimed,
      claimable: unlocked && !claimed,
    };
  });

  const claimableMilestone = milestones.find((m) => m.claimable);
  const upcomingMilestone = milestones.find((m) => !m.claimed);
  const nextMilestone = claimableMilestone
    ? {
        day: claimableMilestone.day,
        label: claimableMilestone.label,
        bonusShards: claimableMilestone.bonusShards,
        daysRemaining: 0,
        claimable: true,
      }
    : upcomingMilestone
      ? {
          day: upcomingMilestone.day,
          label: upcomingMilestone.label,
          bonusShards: upcomingMilestone.bonusShards,
          daysRemaining: Math.max(1, upcomingMilestone.day - launcherState.effectiveStreak),
          claimable: false,
        }
      : null;

  return {
    currentStreak: launcherState.effectiveStreak,
    longestStreak: launcherState.longestStreak,
    totalClaims,
    canClaimToday: claimState.canClaim,
    lastClaimDate: row?.last_claim_date ?? null,
    lastClaimAtIso: row?.last_claim_at ?? null,
    nextResetAtIso: claimState.nextClaimAtIso ?? now.toISOString(),
    nextClaimAtIso: claimState.nextClaimAtIso,
    claimCooldownMs: SHARDS_CLAIM_COOLDOWN_MS,
    cooldownRemainingMs: claimState.cooldownRemainingMs,
    lastLauncherOpenDate: launcherState.lastLauncherOpenDate,
    lastLauncherOpenAtIso: launcherState.lastLauncherOpenAtIso,
    launcherOpenedToday: launcherState.openedToday,
    streakSource: 'launcher',
    todayRewardShards,
    nextMilestone,
    milestones,
  };
}

/**
 * Records an authentic Maple Launcher open for streak counting.
 * Must ONLY be called from verified Launcher session flows (token_scope = 'launcher'),
 * never from website visits, cookie sessions, shard claims, or mod tokens.
 */
export async function recordLauncherStreakOpen(
  db: MapleDatabase,
  params: {
    minecraftUuid: string;
    userId?: string | null;
    now?: Date;
  },
): Promise<{
  incremented: boolean;
  currentStreak: number;
  longestStreak: number;
  lastLauncherOpenDate: string;
} | null> {
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    return null;
  }

  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const syntheticUserId = `mc:${normUuid}`;
  const linkedUserId =
    typeof params.userId === 'string' && params.userId.trim() ? params.userId.trim() : null;
  const targetUserId = linkedUserId ?? syntheticUserId;

  return db.transaction(async (tx) => {
    const lockClause = tx.dialect === 'postgres' ? ' FOR UPDATE' : '';
    const primaryRow = await tx.queryOne<StreakRow>(
      `SELECT ${STREAK_SELECT_COLS}
       FROM maple_daily_streaks
       WHERE user_id = $1${lockClause}`,
      [targetUserId],
    );
    const syntheticRow =
      linkedUserId && linkedUserId !== syntheticUserId
        ? await tx.queryOne<StreakRow>(
            `SELECT ${STREAK_SELECT_COLS}
             FROM maple_daily_streaks
             WHERE user_id = $1${lockClause}`,
            [syntheticUserId],
          )
        : null;

    const mergedBase = pickStreakRowForAccount(primaryRow, syntheticRow);
    const next = computeNextLauncherStreak(
      {
        prevStreak: mergedBase?.current_streak ?? 0,
        longestStreak: mergedBase?.longest_streak ?? 0,
        lastLauncherOpenDate: mergedBase?.last_launcher_open_date ?? null,
      },
      now,
    );

    const prevOpens = Math.max(
      0,
      Number(primaryRow?.total_launcher_opens ?? 0) +
        Number(syntheticRow?.total_launcher_opens ?? 0),
    );
    const nextOpens = next.incremented ? prevOpens + 1 : Math.max(1, prevOpens);

    await tx.execute(
      `INSERT INTO maple_daily_streaks (
         user_id, minecraft_uuid, current_streak, longest_streak,
         last_claim_date, last_claim_at, total_claims, claimed_milestones_json,
         last_launcher_open_date, last_launcher_open_at, total_launcher_opens, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (user_id) DO UPDATE SET
         minecraft_uuid = EXCLUDED.minecraft_uuid,
         current_streak = EXCLUDED.current_streak,
         longest_streak = EXCLUDED.longest_streak,
         last_launcher_open_date = EXCLUDED.last_launcher_open_date,
         last_launcher_open_at = EXCLUDED.last_launcher_open_at,
         total_launcher_opens = EXCLUDED.total_launcher_opens,
         updated_at = EXCLUDED.updated_at`,
      [
        targetUserId,
        normUuid,
        next.currentStreak,
        next.longestStreak,
        primaryRow?.last_claim_date ?? null,
        primaryRow?.last_claim_at ?? null,
        Math.max(0, Number(primaryRow?.total_claims ?? 0)),
        primaryRow?.claimed_milestones_json ?? '[]',
        next.lastLauncherOpenDate,
        nowIso,
        nextOpens,
        nowIso,
      ],
    );

    // Clean up merged synthetic row after folding it into the linked Maple account row
    if (syntheticRow) {
      await tx.execute(`DELETE FROM maple_daily_streaks WHERE user_id = $1`, [syntheticUserId]);
    }

    return next;
  });
}

async function creditShardsForUser(
  tx: SqlExecutor,
  params: {
    userId: string;
    minecraftUuid: string | null;
    deltaShards: number;
    entryType: string;
    referenceId: string;
    description: string;
    nowIso: string;
  },
): Promise<number> {
  const lockClause = tx.dialect === 'postgres' ? ' FOR UPDATE' : '';
  const userRow = await tx.queryOne<{shards_balance: number}>(
    `SELECT shards_balance FROM maple_users WHERE id = $1${lockClause}`,
    [params.userId],
  );
  let nextBalance = Math.max(0, Number(userRow?.shards_balance ?? 0)) + params.deltaShards;

  if (params.minecraftUuid) {
    const entRow = await tx.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
      [params.minecraftUuid],
    );
    if (entRow) {
      nextBalance = Math.max(0, Number(entRow.shards_balance ?? 0)) + params.deltaShards;
      await tx.execute(
        `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
        [nextBalance, params.nowIso, params.minecraftUuid],
      );
      await tx.execute(
        `INSERT INTO minecraft_shards_ledger (
           id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
           delta_shards, balance_after, reference_id, description, created_at
         ) VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, $8, $9)`,
        [
          makeId('mcled'),
          params.minecraftUuid,
          params.userId,
          params.entryType,
          params.deltaShards,
          nextBalance,
          params.referenceId,
          params.description,
          params.nowIso,
        ],
      );
    }
  }

  await tx.execute(
    `UPDATE maple_users SET shards_balance = $1, updated_at = $2 WHERE id = $3`,
    [nextBalance, params.nowIso, params.userId],
  );

  return nextBalance;
}

export async function getDashboardOverview(
  db: MapleDatabase,
  account: AccountView,
): Promise<DashboardOverviewDto> {
  const now = new Date();
  const mcUuid = account.linkedMinecraft?.minecraftUuid
    ? normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid)
    : null;
  const username =
    account.linkedMinecraft?.currentUsername ??
    account.linkedDiscord?.globalName ??
    account.handle;
  const rank = resolveRankForOverview(account);
  const avatarUrl = `https://mc-heads.net/avatar/${encodeURIComponent(username)}/96`;
  const bodyRenderUrl = `https://mc-heads.net/body/${encodeURIComponent(username)}/180`;
  const sevenDaysAgoIso = new Date(now.getTime() - 7 * 86_400_000).toISOString();

  const [
    primaryStreakRow,
    syntheticStreakRow,
    readRows,
    activeAnnouncements,
    catalogCosmetics,
    presenceRow,
    favoriteServerRow,
    playtime,
    ledgerRows,
    ownedCosmeticRows,
    tradeRows,
    listingRows,
    lastWebSessionRow,
  ] = await Promise.all([
    db
      .queryOne<StreakRow>(
        `SELECT ${STREAK_SELECT_COLS}
         FROM maple_daily_streaks
         WHERE user_id = $1
         LIMIT 1`,
        [account.id],
      )
      .catch(() => null),
    mcUuid
      ? db
          .queryOne<StreakRow>(
            `SELECT ${STREAK_SELECT_COLS}
             FROM maple_daily_streaks
             WHERE user_id = $1
             LIMIT 1`,
            [`mc:${mcUuid}`],
          )
          .catch(() => null)
      : Promise.resolve(null),
    db
      .queryAll<{notification_id: string}>(
        `SELECT notification_id FROM maple_dashboard_notification_reads WHERE user_id = $1`,
        [account.id],
      )
      .catch(() => []),
    listActiveAnnouncements(db).catch(() => []),
    listStoreCosmeticSummaries(db).catch(() => []),
    mcUuid
      ? db
          .queryOne<{status: string; server_address: string | null; last_seen_at: string | null}>(
            `SELECT status, server_address, last_seen_at
             FROM maple_player_presence
             WHERE minecraft_uuid = $1
             LIMIT 1`,
            [mcUuid],
          )
          .catch(() => null)
      : Promise.resolve(null),
    mcUuid
      ? db
          .queryOne<{
            name: string;
            logo_url: string | null;
            minecraft_address: string | null;
            visit_count: number;
            last_joined_at: string;
          }>(
            `SELECT ps.name, ps.logo_url, ps.minecraft_address, v.visit_count, v.last_joined_at
             FROM partner_player_visits v
             INNER JOIN partner_servers ps ON ps.id = v.partner_server_id
             WHERE v.minecraft_uuid = $1
             ORDER BY v.visit_count DESC, v.last_joined_at DESC
             LIMIT 1`,
            [mcUuid],
          )
          .catch(() => null)
      : Promise.resolve(null),
    mcUuid
      ? getPlaytimeSummary(db, mcUuid).catch(() => null)
      : Promise.resolve(null),
    mcUuid
      ? db
          .queryAll<{
            id: string;
            entry_type: string;
            delta_shards: number;
            description: string;
            created_at: string;
          }>(
            `SELECT id, entry_type, delta_shards, description, created_at
             FROM minecraft_shards_ledger
             WHERE minecraft_uuid = $1
             ORDER BY created_at DESC
             LIMIT 40`,
            [mcUuid],
          )
          .catch(() => [])
      : Promise.resolve([]),
    mcUuid
      ? db
          .queryAll<{
            cosmetic_id: string;
            cosmetic_name: string;
            kind: string;
            equipped: number | boolean;
            texture_url: string | null;
            granted_at: string;
          }>(
            `SELECT cosmetic_id, cosmetic_name, kind, equipped, texture_url, granted_at
             FROM minecraft_owned_cosmetics
             WHERE minecraft_uuid = $1 AND status = 'active'
             ORDER BY equipped DESC, granted_at DESC`,
            [mcUuid],
          )
          .catch(() => [])
      : Promise.resolve([]),
    mcUuid
      ? db
          .queryAll<{
            id: string;
            sender_uuid: string;
            recipient_uuid: string;
            offered_shards: number;
            requested_shards: number;
            status: string;
            created_at: string;
            updated_at: string;
          }>(
            `SELECT id, sender_uuid, recipient_uuid, offered_shards, requested_shards, status, created_at, updated_at
             FROM cosmetic_trade_offers
             WHERE sender_uuid = $1 OR recipient_uuid = $1
             ORDER BY updated_at DESC
             LIMIT 15`,
            [mcUuid],
          )
          .catch(() => [])
      : Promise.resolve([]),
    mcUuid
      ? db
          .queryAll<{
            id: string;
            seller_uuid: string;
            buyer_uuid: string | null;
            cosmetic_name: string;
            price_shards: number;
            status: string;
            updated_at: string;
            sold_at: string | null;
          }>(
            `SELECT id, seller_uuid, buyer_uuid, cosmetic_name, price_shards, status, updated_at, sold_at
             FROM cosmetic_market_listings
             WHERE seller_uuid = $1 OR buyer_uuid = $1
             ORDER BY updated_at DESC
             LIMIT 15`,
            [mcUuid],
          )
          .catch(() => [])
      : Promise.resolve([]),
    db
      .queryOne<{last_seen_at: string | null}>(
        `SELECT MAX(last_seen_at) AS last_seen_at FROM sessions WHERE user_id = $1`,
        [account.id],
      )
      .catch(() => null),
  ]);

  const readSet = new Set(readRows.map((r) => r.notification_id));
  const streakRow = pickStreakRowForAccount(primaryStreakRow, syntheticStreakRow);
  const streak = buildStreakState(streakRow, now);

  // Weekly shard deltas
  let weeklyEarnedDelta = 0;
  let weeklySpentDelta = 0;
  for (const row of ledgerRows) {
    if (row.created_at < sevenDaysAgoIso) continue;
    const delta = Number(row.delta_shards ?? 0);
    if (delta > 0) weeklyEarnedDelta += delta;
    else if (delta < 0) weeklySpentDelta += Math.abs(delta);
  }

  // Last active timestamp across real sources
  const candidateTimestamps = [
    presenceRow?.last_seen_at,
    playtime?.lastPlayedAtIso,
    favoriteServerRow?.last_joined_at,
    lastWebSessionRow?.last_seen_at,
  ].filter((v): v is string => Boolean(v));
  candidateTimestamps.sort((a, b) => b.localeCompare(a));
  const lastActiveAtIso = candidateTimestamps[0] ?? null;

  // Favorite server
  const favoriteServer =
    favoriteServerRow?.name?.trim() ||
    presenceRow?.server_address?.trim() ||
    null;
  const favoriteServerAddress =
    favoriteServerRow?.minecraft_address?.trim() ||
    presenceRow?.server_address?.trim() ||
    null;
  const favoriteServerLogoUrl =
    favoriteServerRow?.logo_url?.trim() || null;

  // Skins
  const activeSkin: DashboardOverviewSkinItem = {
    id: 'active_mc_skin',
    name: `${username} (Active)`,
    variant: account.linkedMinecraft?.skinVariant ?? 'classic',
    textureUrl: avatarUrl,
    active: true,
    source: 'active_mc',
  };
  const ownedSkins = ownedCosmeticRows
    .filter((c) => (c.kind || '').toLowerCase() === 'skin')
    .map((c) => ({
      id: c.cosmetic_id,
      name: c.cosmetic_name,
      variant: 'classic' as const,
      textureUrl: c.texture_url || avatarUrl,
      active: Boolean(c.equipped),
      source: 'owned' as const,
    }));
  const presetSkins: DashboardOverviewSkinItem[] = DEFAULT_PRESET_SKINS.map((p) => ({
    id: p.id,
    name: p.name,
    variant: p.variant,
    textureUrl: p.file,
    active: false,
    source: 'preset',
  }));
  const skinItems = [activeSkin, ...ownedSkins, ...presetSkins].slice(0, 8);

  // Cosmetics (owned + featured catalog cards)
  const ownedSet = new Set(ownedCosmeticRows.map((c) => c.cosmetic_id));
  const catalogById = new Map(catalogCosmetics.map((c) => [c.id, c]));
  const nonSkinOwned = ownedCosmeticRows.filter((c) => (c.kind || '').toLowerCase() !== 'skin');
  const equippedCount = nonSkinOwned.filter((c) => c.equipped === true || c.equipped === 1).length;

  const cosmeticCards: DashboardOverviewCosmeticItem[] = [];
  for (const owned of nonSkinOwned.slice(0, 4)) {
    const cat = catalogById.get(owned.cosmetic_id);
    const price = cat?.priceShards ?? 0;
    cosmeticCards.push({
      id: owned.cosmetic_id,
      slug: cat?.slug ?? null,
      name: owned.cosmetic_name,
      category: cat?.category ?? owned.kind ?? 'cosmetic',
      rarity: deriveCosmeticRarity(price, cat?.isAnimated),
      imageUrl: cat?.thumbnailUrl ?? cat?.previewImageUrl ?? owned.texture_url ?? null,
      priceShards: price,
      owned: true,
      equipped: owned.equipped === true || owned.equipped === 1,
    });
  }
  if (cosmeticCards.length < 4) {
    for (const cat of catalogCosmetics) {
      if (ownedSet.has(cat.id)) continue;
      cosmeticCards.push({
        id: cat.id,
        slug: cat.slug,
        name: cat.name,
        category: cat.category,
        rarity: deriveCosmeticRarity(cat.priceShards, cat.isAnimated),
        imageUrl: cat.thumbnailUrl ?? cat.previewImageUrl ?? cat.textureUrl ?? null,
        priceShards: cat.priceShards,
        owned: false,
        equipped: false,
      });
      if (cosmeticCards.length >= 4) break;
    }
  }

  // Recent activities (chronological merge)
  const activities: DashboardActivityItem[] = [];
  for (const row of ledgerRows.slice(0, 8)) {
    const delta = Number(row.delta_shards ?? 0);
    const isStreak = row.entry_type.includes('streak') || row.entry_type === 'daily_shards_claim';
    activities.push({
      id: `act_led_${row.id}`,
      type: isStreak ? 'streak' : delta >= 0 ? 'shard_claim' : 'shard_spend',
      title:
        row.entry_type === 'daily_streak_milestone'
          ? 'Streak milestone reward'
          : isStreak
            ? '24h Shards reward'
            : delta >= 0
              ? 'Shards credited'
              : 'Shards spent',
      detail: row.description,
      deltaShards: delta,
      createdAtIso: row.created_at,
    });
  }
  for (const cos of ownedCosmeticRows.slice(0, 5)) {
    activities.push({
      id: `act_cos_${cos.cosmetic_id}`,
      type: 'cosmetic_unlock',
      title: 'Cosmetic unlocked',
      detail: cos.cosmetic_name,
      createdAtIso: cos.granted_at,
    });
  }
  for (const tr of tradeRows.slice(0, 4)) {
    const incoming = mcUuid && tr.recipient_uuid === mcUuid;
    activities.push({
      id: `act_trade_${tr.id}`,
      type: 'trade',
      title:
        tr.status === 'accepted'
          ? 'Trade completed'
          : tr.status === 'pending'
            ? incoming
              ? 'Incoming trade offer'
              : 'Trade offer sent'
            : `Trade ${tr.status}`,
      detail:
        tr.offered_shards > 0 || tr.requested_shards > 0
          ? `Includes ${Math.max(tr.offered_shards, tr.requested_shards).toLocaleString()} Shards`
          : 'Cosmetic exchange',
      createdAtIso: tr.updated_at,
    });
  }
  for (const li of listingRows.slice(0, 4)) {
    activities.push({
      id: `act_list_${li.id}`,
      type: 'listing',
      title:
        li.status === 'sold'
          ? li.buyer_uuid === mcUuid
            ? 'Marketplace purchase'
            : 'Listing sold'
          : li.status === 'cancelled'
            ? 'Listing cancelled'
            : 'Cosmetic listed',
      detail: `${li.cosmetic_name} · ${li.price_shards.toLocaleString()} Shards`,
      createdAtIso: li.sold_at ?? li.updated_at,
    });
  }
  if (streakRow?.last_claim_at && !activities.some((a) => a.type === 'streak')) {
    activities.push({
      id: `act_streak_${streakRow.last_claim_date ?? 'latest'}`,
      type: 'streak',
      title: '24h Shards claimed',
      detail:
        streak.currentStreak > 0
          ? `Active ${streak.currentStreak}-day launcher streak`
          : 'Open the Maple Launcher daily to grow your streak',
      createdAtIso: streakRow.last_claim_at,
    });
  }
  activities.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

  // Notifications
  const notifications: DashboardNotificationItem[] = [];
  if (streak.canClaimToday) {
    const id = `streak_reminder_${getUtcDateString(now)}`;
    notifications.push({
      id,
      category: 'streak',
      title: '24h Maple Shards reward is ready',
      body: `Claim ${streak.todayRewardShards.toLocaleString()} Maple Shards now. Open the Maple Launcher daily to grow your streak.`,
      actionLabel: 'Claim now',
      actionTarget: 'overview',
      createdAtIso: now.toISOString(),
      read: readSet.has(id),
    });
  }
  for (const ms of streak.milestones) {
    if (ms.claimable) {
      const id = `streak_milestone_${ms.day}`;
      notifications.push({
        id,
        category: 'streak',
        title: `Milestone unlocked: ${ms.label}`,
        body: `You reached Day ${ms.day}! Claim your +${ms.bonusShards.toLocaleString()} Shards bonus.`,
        actionLabel: 'Claim bonus',
        actionTarget: 'overview',
        createdAtIso: streak.lastClaimAtIso ?? now.toISOString(),
        read: readSet.has(id),
      });
    }
  }
  if (mcUuid) {
    for (const tr of tradeRows) {
      if (tr.recipient_uuid === mcUuid && tr.status === 'pending') {
        const id = `trade_pending_${tr.id}`;
        notifications.push({
          id,
          category: 'trade',
          title: 'Pending trade offer',
          body: 'Another player sent you a cosmetic trade offer waiting for your response.',
          actionLabel: 'Review trade',
          actionTarget: 'trade',
          createdAtIso: tr.created_at,
          read: readSet.has(id),
        });
      }
    }
    for (const li of listingRows) {
      if (li.seller_uuid === mcUuid && li.status === 'sold') {
        const id = `listing_sold_${li.id}`;
        notifications.push({
          id,
          category: 'listing',
          title: 'Your listing sold!',
          body: `${li.cosmetic_name} sold for ${li.price_shards.toLocaleString()} Shards.`,
          actionLabel: 'View listings',
          actionTarget: 'listings',
          createdAtIso: li.sold_at ?? li.updated_at,
          read: readSet.has(id),
        });
      }
    }
  }
  for (const ann of activeAnnouncements.slice(0, 3)) {
    const id = `announcement_${ann.id}`;
    notifications.push({
      id,
      category: 'announcement',
      title: ann.title,
      body: ann.body,
      actionLabel: null,
      actionTarget: null,
      createdAtIso: ann.createdAt,
      read: readSet.has(id),
    });
  }
  notifications.sort((a, b) => {
    if (a.read !== b.read) return a.read ? 1 : -1;
    return b.createdAtIso.localeCompare(a.createdAtIso);
  });

  const unreadCount = notifications.filter((n) => !n.read).length;

  return {
    profile: {
      username,
      handle: account.handle,
      minecraftUuid: mcUuid,
      avatarUrl,
      bodyRenderUrl,
      rankLabel: rank.label,
      rankColorHex: rank.colorHex,
      favoriteServer,
      favoriteServerAddress,
      favoriteServerLogoUrl,
      maplePlusActive: Boolean(account.maplePlus || account.maplePlusActive),
      customStatus: account.customStatus
        ? {
            label: account.customStatus.label,
            colorHex: account.customStatus.colorHex,
            muteNotifications: account.customStatus.muteNotifications,
          }
        : null,
      presenceStatus: presenceRow?.status ?? 'online',
      lastActiveAtIso,
    },
    playtime,
    shards: {
      balance: account.shardsBalance,
      pendingBalance: account.pendingShardsBalance,
      weeklyEarnedDelta,
      weeklySpentDelta,
    },
    skins: {
      ownedCount: Math.max(1, 1 + ownedSkins.length),
      activeSkin,
      items: skinItems,
    },
    cosmetics: {
      ownedCount: nonSkinOwned.length,
      equippedCount,
      items: cosmeticCards,
    },
    streak,
    recentActivities: activities.slice(0, 10),
    notifications: {
      unreadCount,
      items: notifications.slice(0, 12),
    },
  };
}

/**
 * Rewards are paid to the Minecraft account, so they are also counted per Minecraft account.
 * Locking the account rows first makes parallel claims wait for each other even when the
 * player has no streak row yet.
 */
async function lockRewardAccounts(
  tx: SqlExecutor,
  userId: string,
  minecraftUuid: string | null,
): Promise<void> {
  if (tx.dialect !== 'postgres') return;
  await tx.queryOne(`SELECT id FROM maple_users WHERE id = $1 FOR UPDATE`, [userId]);
  if (minecraftUuid) {
    await tx.queryOne(
      `SELECT minecraft_uuid FROM minecraft_entitlements WHERE minecraft_uuid = $1 FOR UPDATE`,
      [minecraftUuid],
    );
  }
}

/** The last daily claim another (or a since deleted) Maple account made for this Minecraft account. */
async function findLastDailyClaimByOtherAccount(
  tx: SqlExecutor,
  minecraftUuid: string | null,
  userId: string,
): Promise<string | null> {
  if (!minecraftUuid) return null;
  const row = await tx.queryOne<{created_at: string}>(
    `SELECT created_at FROM minecraft_shards_ledger
     WHERE minecraft_uuid = $1 AND entry_type = 'daily_shards_claim'
       AND (initiated_by_user_id IS NULL OR initiated_by_user_id <> $2)
     ORDER BY created_at DESC
     LIMIT 1`,
    [minecraftUuid, userId],
  );
  return row?.created_at ?? null;
}

async function hasMinecraftClaimedMilestone(
  tx: SqlExecutor,
  minecraftUuid: string | null,
  day: number,
): Promise<boolean> {
  if (!minecraftUuid) return false;
  const rows = await tx.queryAll<{reference_id: string}>(
    `SELECT reference_id FROM minecraft_shards_ledger
     WHERE minecraft_uuid = $1 AND entry_type = 'daily_streak_milestone'`,
    [minecraftUuid],
  );
  return rows.some((row) => row.reference_id.startsWith(`streak_ms_${day}_`));
}

export async function claimDailyStreakReward(
  db: MapleDatabase,
  account: AccountView,
  nowOverride?: Date,
): Promise<
  | {
      ok: true;
      awardedShards: number;
      newStreak: number;
      newBalance: number;
      nextClaimAtIso: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      nextClaimAtIso?: string | null;
      cooldownRemainingMs?: number;
    }
> {
  const now = nowOverride ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayUtc = getUtcDateString(now);
  const mcUuid = account.linkedMinecraft?.minecraftUuid
    ? normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid)
    : null;

  return db.transaction(async (tx) => {
    const lockClause = tx.dialect === 'postgres' ? ' FOR UPDATE' : '';
    await lockRewardAccounts(tx, account.id, mcUuid);
    const existing = await tx.queryOne<StreakRow>(
      `SELECT ${STREAK_SELECT_COLS}
       FROM maple_daily_streaks
       WHERE user_id = $1${lockClause}`,
      [account.id],
    );
    const syntheticRow = mcUuid
      ? await tx.queryOne<StreakRow>(
          `SELECT ${STREAK_SELECT_COLS}
           FROM maple_daily_streaks
           WHERE user_id = $1${lockClause}`,
          [`mc:${mcUuid}`],
        )
      : null;

    const lastClaims = [
      existing?.last_claim_at ?? null,
      await findLastDailyClaimByOtherAccount(tx, mcUuid, account.id),
    ].filter((iso): iso is string => Boolean(iso) && Number.isFinite(Date.parse(iso as string)));
    const lastClaimAt =
      lastClaims.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? existing?.last_claim_at ?? null;
    const claimState = evaluateShardsClaimState(lastClaimAt, nowMs);
    if (!claimState.canClaim) {
      return {
        ok: false as const,
        status: 409,
        nextClaimAtIso: claimState.nextClaimAtIso,
        cooldownRemainingMs: claimState.cooldownRemainingMs,
        error: `You already claimed your Maple Shards recently. Next claim available in ${formatCooldownRemaining(claimState.cooldownRemainingMs)}.`,
      };
    }

    const effectiveRow = pickStreakRowForAccount(existing, syntheticRow);
    const launcherState = evaluateLauncherStreakState(
      {
        currentStreak: effectiveRow?.current_streak ?? 0,
        longestStreak: effectiveRow?.longest_streak ?? 0,
        lastLauncherOpenDate: effectiveRow?.last_launcher_open_date ?? null,
        lastLauncherOpenAtIso: effectiveRow?.last_launcher_open_at ?? null,
      },
      now,
    );

    const nextTotalClaims = Math.max(0, Number(existing?.total_claims ?? 0)) + 1;
    const awardedShards = computeDailyRewardShards(launcherState.effectiveStreak);
    const nextClaimAtIso = new Date(nowMs + SHARDS_CLAIM_COOLDOWN_MS).toISOString();

    await tx.execute(
      `INSERT INTO maple_daily_streaks (
         user_id, minecraft_uuid, current_streak, longest_streak,
         last_claim_date, last_claim_at, total_claims, claimed_milestones_json,
         last_launcher_open_date, last_launcher_open_at, total_launcher_opens, updated_at
       ) VALUES ($1, $2, 0, 0, $3, $4, $5, $6, NULL, NULL, 0, $7)
       ON CONFLICT (user_id) DO UPDATE SET
         minecraft_uuid = EXCLUDED.minecraft_uuid,
         last_claim_date = EXCLUDED.last_claim_date,
         last_claim_at = EXCLUDED.last_claim_at,
         total_claims = EXCLUDED.total_claims,
         updated_at = EXCLUDED.updated_at`,
      [
        account.id,
        mcUuid,
        todayUtc,
        nowIso,
        nextTotalClaims,
        existing?.claimed_milestones_json ?? '[]',
        nowIso,
      ],
    );

    const newBalance = await creditShardsForUser(tx, {
      userId: account.id,
      minecraftUuid: mcUuid,
      deltaShards: awardedShards,
      entryType: 'daily_shards_claim',
      referenceId: `shards_24h_${Math.floor(nowMs / 1000)}_${account.id}`,
      description:
        launcherState.effectiveStreak > 0
          ? `24h Maple Shards claim (Day ${launcherState.effectiveStreak} launcher streak, +${awardedShards} Shards)`
          : `24h Maple Shards claim (+${awardedShards} Shards)`,
      nowIso,
    });

    return {
      ok: true as const,
      awardedShards,
      newStreak: launcherState.effectiveStreak,
      newBalance,
      nextClaimAtIso,
    };
  });
}

export async function claimStreakMilestoneReward(
  db: MapleDatabase,
  account: AccountView,
  day: number,
): Promise<
  | {ok: true; awardedShards: number; day: number; label: string; newBalance: number}
  | {ok: false; status: number; error: string}
> {
  const milestone = STREAK_MILESTONES.find((m) => m.day === day);
  if (!milestone) {
    return {ok: false, status: 404, error: 'Streak milestone not found.'};
  }

  const nowIso = new Date().toISOString();
  const mcUuid = account.linkedMinecraft?.minecraftUuid
    ? normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid)
    : null;

  return db.transaction(async (tx) => {
    const lockClause = tx.dialect === 'postgres' ? ' FOR UPDATE' : '';
    await lockRewardAccounts(tx, account.id, mcUuid);
    const existing = await tx.queryOne<StreakRow>(
      `SELECT ${STREAK_SELECT_COLS}
       FROM maple_daily_streaks
       WHERE user_id = $1${lockClause}`,
      [account.id],
    );
    const syntheticRow = mcUuid
      ? await tx.queryOne<StreakRow>(
          `SELECT ${STREAK_SELECT_COLS}
           FROM maple_daily_streaks
           WHERE user_id = $1${lockClause}`,
          [`mc:${mcUuid}`],
        )
      : null;
    const effective = pickStreakRowForAccount(existing, syntheticRow);
    const launcherState = evaluateLauncherStreakState(
      {
        currentStreak: effective?.current_streak ?? 0,
        longestStreak: effective?.longest_streak ?? 0,
        lastLauncherOpenDate: effective?.last_launcher_open_date ?? null,
        lastLauncherOpenAtIso: effective?.last_launcher_open_at ?? null,
      },
      new Date(),
    );

    const maxReached = Math.max(launcherState.effectiveStreak, launcherState.longestStreak);
    if (!effective || maxReached < milestone.day) {
      return {
        ok: false as const,
        status: 400,
        error: `Reach a ${milestone.day}-day launcher streak to unlock ${milestone.label}.`,
      };
    }

    const claimed = new Set(parseClaimedMilestones(existing?.claimed_milestones_json));
    if (
      claimed.has(milestone.day) ||
      (await hasMinecraftClaimedMilestone(tx, mcUuid, milestone.day))
    ) {
      return {
        ok: false as const,
        status: 409,
        error: 'This milestone reward has already been claimed.',
      };
    }

    claimed.add(milestone.day);
    const claimedJson = JSON.stringify(Array.from(claimed).sort((a, b) => a - b));
    await tx.execute(
      `INSERT INTO maple_daily_streaks (
         user_id, minecraft_uuid, current_streak, longest_streak,
         last_claim_date, last_claim_at, total_claims, claimed_milestones_json,
         last_launcher_open_date, last_launcher_open_at, total_launcher_opens, updated_at
       ) VALUES ($1, $2, $3, $4, NULL, NULL, 0, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id) DO UPDATE SET
         claimed_milestones_json = EXCLUDED.claimed_milestones_json,
         updated_at = EXCLUDED.updated_at`,
      [
        account.id,
        mcUuid,
        Number(effective.current_streak ?? 0),
        Number(effective.longest_streak ?? 0),
        claimedJson,
        effective.last_launcher_open_date ?? null,
        effective.last_launcher_open_at ?? null,
        Math.max(0, Number(effective.total_launcher_opens ?? 0)),
        nowIso,
      ],
    );

    const newBalance = await creditShardsForUser(tx, {
      userId: account.id,
      minecraftUuid: mcUuid,
      deltaShards: milestone.bonusShards,
      entryType: 'daily_streak_milestone',
      referenceId: `streak_ms_${milestone.day}_${account.id}`,
      description: `Streak milestone: ${milestone.label} (+${milestone.bonusShards} Shards)`,
      nowIso,
    });

    return {
      ok: true as const,
      awardedShards: milestone.bonusShards,
      day: milestone.day,
      label: milestone.label,
      newBalance,
    };
  });
}

export async function markDashboardNotificationsRead(
  db: MapleDatabase,
  userId: string,
  notificationIds: string[],
): Promise<void> {
  const cleaned = Array.from(
    new Set(
      notificationIds
        .map((id) => (typeof id === 'string' ? id.trim().slice(0, 128) : ''))
        .filter(Boolean),
    ),
  );
  if (cleaned.length === 0) return;

  const nowIso = new Date().toISOString();
  for (const notificationId of cleaned) {
    await db.execute(
      `INSERT INTO maple_dashboard_notification_reads (user_id, notification_id, read_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, notification_id) DO NOTHING`,
      [userId, notificationId, nowIso],
    );
  }
}
