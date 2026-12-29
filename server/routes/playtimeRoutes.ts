import type {Express, NextFunction, Request, Response} from 'express';
import type {MapleDatabase} from '../db/client.ts';
import {
  MAX_PLAYTIME_BATCH,
  PLAYTIME_REPORT_SECONDS,
  deletePlaytime,
  getPlaytimeSummary,
  readPlaySession,
  recordPlaySessions,
} from '../services/playtimeRepo.ts';
import {normalizeMinecraftUuid} from '../services/minecraftOAuth.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';
import {
  createRequireLauncherAuthMiddleware,
  requireFullLauncherScope,
  type LauncherAuthedRequest,
} from './launcherRoutes.ts';

/** Playtime of a player, reported by the launcher and shown only to the player, in the launcher and on the website. */
export function registerPlaytimeRoutes(
  app: Express,
  deps: {db: MapleDatabase; csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void},
): void {
  const {db, csrfMiddleware} = deps;
  const requireLauncherAuth = createRequireLauncherAuthMiddleware(db);
  const requireSession = createRequireSessionMiddleware(db);
  const rateLimit = createRateLimiter({windowMs: 60 * 1000, maxRequests: 60, keyPrefix: 'maple-playtime'});

  const answer =
    <R extends Request>(work: (req: R, res: Response) => Promise<Record<string, unknown> | null>) =>
    async (req: R, res: Response) => {
      try {
        const body = await work(req, res);
        if (!body) return;
        res.setHeader('Cache-Control', 'no-store');
        res.json(body);
      } catch (error) {
        console.error('Playtime error:', error);
        res.status(500).json({error: 'Playtime is unavailable right now.', code: 'INTERNAL_ERROR', status: 500});
      }
    };

  app.post(
    '/api/v1/client/playtime/sessions',
    rateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    answer(async (req: LauncherAuthedRequest, res) => {
      const {sentAtMs, sessions} = (req.body ?? {}) as {sentAtMs?: unknown; sessions?: unknown};
      if (
        typeof sentAtMs !== 'number' ||
        !Number.isFinite(sentAtMs) ||
        !Array.isArray(sessions) ||
        sessions.length === 0 ||
        sessions.length > MAX_PLAYTIME_BATCH
      ) {
        res.status(400).json({
          error: `sentAtMs and 1 to ${MAX_PLAYTIME_BATCH} sessions are required.`,
          code: 'VALIDATION_ERROR',
          status: 400,
        });
        return null;
      }
      const nowMs = Date.now();
      const reports = sessions.map((raw) => readPlaySession(raw, nowMs - sentAtMs, nowMs));
      const accepted = await recordPlaySessions(
        db,
        req.launcherAuth!.minecraftUuid,
        reports.filter((report) => report !== null),
        nowMs,
      );
      // Sending these again would not help, so the launcher may drop them.
      const rejected = sessions
        .filter((_, index) => reports[index] === null)
        .map((raw) => (raw as {sessionId?: unknown} | null)?.sessionId)
        .filter((id) => typeof id === 'string');
      return {ok: true, accepted, rejected, reportSeconds: PLAYTIME_REPORT_SECONDS};
    }),
  );

  app.get(
    '/api/v1/client/playtime',
    rateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    answer(async (req: LauncherAuthedRequest) => ({
      playtime: await getPlaytimeSummary(db, req.launcherAuth!.minecraftUuid),
    })),
  );

  app.delete(
    '/api/v1/client/playtime',
    rateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    answer(async (req: LauncherAuthedRequest) => {
      await deletePlaytime(db, req.launcherAuth!.minecraftUuid);
      return {ok: true};
    }),
  );

  /** The verified Minecraft account of the signed-in website user. */
  const linkedUuid = (req: AuthedRequest): string | null => {
    const linked = req.mapleSession!.account.linkedMinecraft;
    return linked?.ownershipVerifiedViaMicrosoft && linked.minecraftUuid
      ? normalizeMinecraftUuid(linked.minecraftUuid)
      : null;
  };

  app.get(
    '/api/v1/account/playtime',
    rateLimit,
    requireSession,
    answer(async (req: AuthedRequest) => {
      const uuid = linkedUuid(req);
      return {playtime: uuid ? await getPlaytimeSummary(db, uuid) : null};
    }),
  );

  app.delete(
    '/api/v1/account/playtime',
    rateLimit,
    csrfMiddleware,
    requireSession,
    answer(async (req: AuthedRequest) => {
      const uuid = linkedUuid(req);
      if (uuid) await deletePlaytime(db, uuid);
      return {ok: true};
    }),
  );
}
