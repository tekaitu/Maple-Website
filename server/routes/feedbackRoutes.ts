import type {Express, NextFunction, Request, Response} from 'express';
import {UNINSTALL_FEEDBACK_REASONS} from '../../shared/uninstallFeedback.ts';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {
  getUninstallFeedbackAnalytics,
  submitUninstallFeedback,
  validateUninstallFeedbackInput,
} from '../services/feedbackRepo.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

export function registerFeedbackRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    rateLimitMaxRequests?: number;
    rateLimitWindowMs?: number;
  },
): void {
  const {db} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({
        error: 'Staff authorization is required.',
        code: 'FORBIDDEN',
        status: 403,
      });
      return;
    }
    next();
  };

  const uninstallFeedbackLimiter = createRateLimiter({
    windowMs: deps.rateLimitWindowMs ?? 15 * 60 * 1000,
    maxRequests: deps.rateLimitMaxRequests ?? 10,
    keyPrefix: 'maple-uninstall-feedback',
  });

  app.get('/api/v1/feedback/uninstall/reasons', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({reasons: UNINSTALL_FEEDBACK_REASONS});
  });

  app.post(
    '/api/v1/feedback/uninstall',
    uninstallFeedbackLimiter,
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const validation = validateUninstallFeedbackInput(req.body);
      if (!validation.ok) {
        res.status(400).json({
          error: validation.error,
          code: 'VALIDATION_ERROR',
          status: 400,
        });
        return;
      }

      try {
        const result = await submitUninstallFeedback(db, validation.value);
        res.status(201).json({
          ok: true,
          ...result,
        });
      } catch (error) {
        console.error('[Maple Feedback] Failed to save uninstall feedback:', error);
        res.status(500).json({
          error: 'Unable to record uninstall feedback right now.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );

  app.get(
    '/api/v1/staff/feedback/uninstall',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const limitRaw = Number(req.query.limit);
        const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 50;
        const analytics = await getUninstallFeedbackAnalytics(db, limit);
        res.setHeader('Cache-Control', 'no-store');
        res.json(analytics);
      } catch (error) {
        console.error('[Maple Feedback] Failed to load uninstall analytics:', error);
        res.status(500).json({
          error: 'Unable to load uninstall feedback analytics.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );
}
