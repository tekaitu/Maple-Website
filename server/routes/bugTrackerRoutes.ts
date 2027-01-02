import type {Express, NextFunction, Request, Response} from 'express';
import {
  BUG_SEVERITIES,
  BUG_STATUSES,
  type BugSeverity,
  type BugStatus,
} from '../../shared/bugTracker.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  addBugNote,
  getBugIssueDetail,
  getBugOverview,
  listBugAlertsForUser,
  listBugIssues,
  markBugAlertsRead,
  reportBugSafe,
  updateBugIssue,
} from '../services/bugTrackerRepo.ts';
import {listAssignableStaff} from '../services/todosRepo.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function requireBugTrackerAccess(req: AuthedRequest, res: Response, next: NextFunction): void {
  const role = req.mapleSession?.account.role;
  if (role !== 'admin' && role !== 'staff') {
    res.status(403).json({
      error: 'Only authorized administrators and staff engineers can access the internal Bug Tracker.',
    });
    return;
  }
  next();
}

export function registerBugTrackerRoutes(
  app: Express,
  deps: {
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  },
): void {
  const {db, csrfMiddleware} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  // Strict public client telemetry rate limit to prevent spam / DoS.
  const telemetryLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 25,
    keyPrefix: 'maple-client-err',
  });

  app.post('/api/v1/telemetry/client-error', telemetryLimiter, (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        source?: unknown;
        errorName?: unknown;
        message?: unknown;
        stack?: unknown;
        route?: unknown;
        component?: unknown;
        context?: unknown;
      };

      const source = body.source === 'frontend_rejection' ? 'frontend_rejection' : 'frontend_js';
      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1000) : '';
      if (!message) {
        res.status(400).json({error: 'Error message is required.'});
        return;
      }
      const errorName =
        typeof body.errorName === 'string' ? body.errorName.trim().slice(0, 80) : null;
      const stack = typeof body.stack === 'string' ? body.stack.slice(0, 3500) : null;
      const route = typeof body.route === 'string' ? body.route.slice(0, 180) : null;
      const component =
        typeof body.component === 'string' ? body.component.trim().slice(0, 64) : null;
      const context =
        body.context && typeof body.context === 'object' && !Array.isArray(body.context)
          ? (body.context as Record<string, unknown>)
          : {};

      // Non-blocking fail-safe write.
      reportBugSafe(db, {
        source,
        service: 'maple-web-client',
        component: component ?? 'browser',
        httpPath: route,
        errorName,
        message,
        stack,
        context,
      });

      res.status(202).json({accepted: true});
    } catch {
      res.status(202).json({accepted: false});
    }
  });

  app.get(
    '/api/v1/staff/bugs/overview',
    requireSession,
    requireBugTrackerAccess,
    async (req: AuthedRequest, res: Response) => {
      try {
        const overview = await getBugOverview(db, req.mapleSession!.userId);
        const assignees = await listAssignableStaff(db);
        res.json({...overview, assignees});
      } catch (err) {
        console.error('Bug tracker overview error:', err);
        res.status(500).json({error: 'Unable to load bug tracker overview.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/bugs/alerts',
    requireSession,
    requireBugTrackerAccess,
    async (req: AuthedRequest, res: Response) => {
      try {
        const unreadOnly = req.query.unreadOnly === 'true' || req.query.unreadOnly === '1';
        const alerts = await listBugAlertsForUser(db, req.mapleSession!.userId, unreadOnly);
        res.json({alerts});
      } catch (err) {
        console.error('Bug tracker alerts error:', err);
        res.status(500).json({error: 'Unable to load bug tracker alerts.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/bugs/alerts/read',
    csrfMiddleware,
    requireSession,
    requireBugTrackerAccess,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {alertId?: unknown};
        const alertId = typeof body.alertId === 'string' && body.alertId.trim() ? body.alertId.trim() : undefined;
        await markBugAlertsRead(db, req.mapleSession!.userId, alertId);
        res.json({ok: true});
      } catch (err) {
        console.error('Bug tracker mark alerts read error:', err);
        res.status(500).json({error: 'Unable to update alert read state.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/bugs',
    requireSession,
    requireBugTrackerAccess,
    async (req: AuthedRequest, res: Response) => {
      try {
        const sortRaw = typeof req.query.sort === 'string' ? req.query.sort : 'last_seen';
        const sort =
          sortRaw === 'severity' || sortRaw === 'occurrences' || sortRaw === 'first_seen'
            ? sortRaw
            : 'last_seen';
        const limit = Number.parseInt(String(req.query.limit ?? '40'), 10);
        const offset = Number.parseInt(String(req.query.offset ?? '0'), 10);

        const result = await listBugIssues(db, {
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
          source: typeof req.query.source === 'string' ? req.query.source : undefined,
          environment: typeof req.query.environment === 'string' ? req.query.environment : undefined,
          assignedToUserId:
            typeof req.query.assignedToUserId === 'string' ? req.query.assignedToUserId : undefined,
          sort,
          limit: Number.isFinite(limit) ? limit : 40,
          offset: Number.isFinite(offset) ? offset : 0,
        });
        res.json(result);
      } catch (err) {
        console.error('Bug tracker list error:', err);
        res.status(500).json({error: 'Unable to load bug issues.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/bugs/:id',
    requireSession,
    requireBugTrackerAccess,
    async (req: AuthedRequest, res: Response) => {
      try {
        const detail = await getBugIssueDetail(db, paramStr(req.params.id));
        if (!detail) {
          res.status(404).json({error: 'Bug issue not found.'});
          return;
        }
        res.json(detail);
      } catch (err) {
        console.error('Bug tracker detail error:', err);
        res.status(500).json({error: 'Unable to load bug issue details.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/bugs/:id',
    csrfMiddleware,
    requireSession,
    requireBugTrackerAccess,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          status?: unknown;
          severity?: unknown;
          assignedToUserId?: unknown;
        };

        const patch: {
          status?: BugStatus;
          severity?: BugSeverity;
          assignedToUserId?: string | null;
        } = {};

        if (body.status !== undefined) {
          if (typeof body.status !== 'string' || !(BUG_STATUSES as readonly string[]).includes(body.status)) {
            res.status(400).json({error: 'Select a valid bug lifecycle status.'});
            return;
          }
          patch.status = body.status as BugStatus;
        }
        if (body.severity !== undefined) {
          if (typeof body.severity !== 'string' || !(BUG_SEVERITIES as readonly string[]).includes(body.severity)) {
            res.status(400).json({error: 'Select a valid severity level.'});
            return;
          }
          patch.severity = body.severity as BugSeverity;
        }
        if (body.assignedToUserId !== undefined) {
          if (body.assignedToUserId === null) {
            patch.assignedToUserId = null;
          } else if (typeof body.assignedToUserId === 'string') {
            patch.assignedToUserId = body.assignedToUserId;
          } else {
            res.status(400).json({error: 'Invalid assignee.'});
            return;
          }
        }

        const result = await updateBugIssue(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          patch,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({issue: result.issue});
      } catch (err) {
        console.error('Bug tracker update error:', err);
        res.status(500).json({error: 'Unable to update bug issue.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/bugs/:id/notes',
    csrfMiddleware,
    requireSession,
    requireBugTrackerAccess,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {body?: unknown};
        const text = typeof body.body === 'string' ? body.body : '';
        const result = await addBugNote(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          text,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({note: result.note});
      } catch (err) {
        console.error('Bug tracker note error:', err);
        res.status(500).json({error: 'Unable to save internal note.'});
      }
    },
  );
}
