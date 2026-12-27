import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  claimDailyStreakReward,
  claimStreakMilestoneReward,
  getDashboardOverview,
  markDashboardNotificationsRead,
} from '../services/dashboardOverviewRepo.ts';
import {
  isEcosystemFeatureEnabled,
  isUserBlacklistedFromDailyRewards,
} from '../services/featureFlagsRepo.ts';
import {ECOSYSTEM_FEATURE_KEYS} from '../../shared/ecosystemFeatures.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function registerDashboardOverviewRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  },
): void {
  const {db, csrfMiddleware} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  app.get(
    '/api/v1/dashboard/overview',
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const overview = await getDashboardOverview(db, req.mapleSession!.account);
        res.setHeader('Cache-Control', 'no-store');
        res.json({overview});
      } catch (err) {
        console.error('[Maple Dashboard Overview] Load error:', err);
        res.status(500).json({error: 'Unable to load dashboard overview.'});
      }
    },
  );

  app.post(
    '/api/v1/dashboard/streak/claim',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const rewardsEnabled = await isEcosystemFeatureEnabled(
          db,
          ECOSYSTEM_FEATURE_KEYS.DAILY_REWARDS,
        );
        if (!rewardsEnabled) {
          res.status(403).json({
            error: 'Daily rewards are currently disabled by Maple administrators.',
          });
          return;
        }
        const bl = await isUserBlacklistedFromDailyRewards(db, req.mapleSession!.userId);
        if (bl.blacklisted) {
          res.status(403).json({
            error: bl.reason
              ? `Your account is restricted from daily rewards: ${bl.reason}`
              : 'Your account is currently restricted from claiming daily rewards.',
          });
          return;
        }
        const result = await claimDailyStreakReward(db, req.mapleSession!.account);
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            ...(result.nextClaimAtIso ? {nextClaimAtIso: result.nextClaimAtIso} : {}),
            ...(typeof result.cooldownRemainingMs === 'number'
              ? {cooldownRemainingMs: result.cooldownRemainingMs}
              : {}),
          });
          return;
        }
        const overview = await getDashboardOverview(db, {
          ...req.mapleSession!.account,
          shardsBalance: result.newBalance,
        });
        res.json({
          ok: true,
          awardedShards: result.awardedShards,
          newStreak: result.newStreak,
          newBalance: result.newBalance,
          nextClaimAtIso: result.nextClaimAtIso,
          overview,
        });
      } catch (err) {
        console.error('[Maple Dashboard Overview] Streak claim error:', err);
        res.status(500).json({error: 'Unable to claim daily streak reward.'});
      }
    },
  );

  app.post(
    '/api/v1/dashboard/streak/milestones/:day/claim',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      const day = Number(paramStr(req.params.day));
      if (!Number.isInteger(day) || day <= 0) {
        res.status(400).json({error: 'Invalid milestone day.'});
        return;
      }
      try {
        const rewardsEnabled = await isEcosystemFeatureEnabled(
          db,
          ECOSYSTEM_FEATURE_KEYS.DAILY_REWARDS,
        );
        if (!rewardsEnabled) {
          res.status(403).json({
            error: 'Daily rewards are currently disabled by Maple administrators.',
          });
          return;
        }
        const bl = await isUserBlacklistedFromDailyRewards(db, req.mapleSession!.userId);
        if (bl.blacklisted) {
          res.status(403).json({
            error: bl.reason
              ? `Your account is restricted from daily rewards: ${bl.reason}`
              : 'Your account is currently restricted from claiming daily rewards.',
          });
          return;
        }
        const result = await claimStreakMilestoneReward(db, req.mapleSession!.account, day);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const overview = await getDashboardOverview(db, {
          ...req.mapleSession!.account,
          shardsBalance: result.newBalance,
        });
        res.json({
          ok: true,
          awardedShards: result.awardedShards,
          day: result.day,
          label: result.label,
          newBalance: result.newBalance,
          overview,
        });
      } catch (err) {
        console.error('[Maple Dashboard Overview] Milestone claim error:', err);
        res.status(500).json({error: 'Unable to claim milestone reward.'});
      }
    },
  );

  app.post(
    '/api/v1/dashboard/notifications/read',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          notificationId?: unknown;
          notificationIds?: unknown;
          all?: unknown;
        };
        if (body.all === true) {
          const overview = await getDashboardOverview(db, req.mapleSession!.account);
          await markDashboardNotificationsRead(
            db,
            req.mapleSession!.userId,
            overview.notifications.items.map((item) => item.id),
          );
        } else if (Array.isArray(body.notificationIds)) {
          await markDashboardNotificationsRead(
            db,
            req.mapleSession!.userId,
            body.notificationIds.filter((id): id is string => typeof id === 'string'),
          );
        } else if (typeof body.notificationId === 'string') {
          await markDashboardNotificationsRead(db, req.mapleSession!.userId, [
            body.notificationId,
          ]);
        } else {
          res.status(400).json({error: 'Provide notificationId, notificationIds, or all: true.'});
          return;
        }
        const updated = await getDashboardOverview(db, req.mapleSession!.account);
        res.json({ok: true, notifications: updated.notifications});
      } catch (err) {
        console.error('[Maple Dashboard Overview] Mark read error:', err);
        res.status(500).json({error: 'Unable to update notifications.'});
      }
    },
  );
}
