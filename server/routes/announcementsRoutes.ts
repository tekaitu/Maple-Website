import type {Express, NextFunction, Request, Response} from 'express';
import {validateAnnouncementInput} from '../../shared/announcements.ts';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {createRequirePanelPermission} from '../services/panelRbac.ts';
import {
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncementById,
  listActiveAnnouncements,
  listAllAnnouncements,
  updateAnnouncement,
} from '../services/announcementsRepo.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function registerAnnouncementsRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  },
): void {
  const {db, csrfMiddleware} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({error: 'Staff authorization is required.'});
      return;
    }
    next();
  };

  const requireAnnouncementManager = createRequirePanelPermission('announcements.manage');

  // Public community notifications endpoint (only active, non-expired entries)
  app.get('/api/v1/announcements', async (_req: Request, res: Response) => {
    try {
      const announcements = await listActiveAnnouncements(db);
      res.setHeader('Cache-Control', 'no-store');
      res.json({announcements});
    } catch (error) {
      console.error('[Maple Announcements] Public list error:', error);
      res.status(500).json({error: 'Unable to load notifications.'});
    }
  });

  // Staff list of all announcements (active, paused, and expired)
  app.get(
    '/api/v1/staff/announcements',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const announcements = await listAllAnnouncements(db);
        res.json({announcements});
      } catch (error) {
        console.error('[Maple Announcements] Staff list error:', error);
        res.status(500).json({error: 'Unable to load announcements.'});
      }
    },
  );

  // Staff create announcement
  app.post(
    '/api/v1/staff/announcements',
    csrfMiddleware,
    requireSession,
    requireAnnouncementManager,
    async (req: AuthedRequest, res: Response) => {
      const validation = validateAnnouncementInput(req.body);
      if (!validation.ok || !validation.data) {
        res.status(400).json({error: validation.error ?? 'Invalid notification payload.'});
        return;
      }
      try {
        const account = req.mapleSession!.account;
        const announcement = await createAnnouncement(db, validation.data, {
          userId: account.id,
          handle: account.handle,
        });
        res.status(201).json({announcement});
      } catch (error) {
        console.error('[Maple Announcements] Create error:', error);
        res.status(500).json({error: 'Unable to send notification.'});
      }
    },
  );

  // Staff update announcement (also supports toggling active/paused with partial body)
  app.patch(
    '/api/v1/staff/announcements/:id',
    csrfMiddleware,
    requireSession,
    requireAnnouncementManager,
    async (req: AuthedRequest, res: Response) => {
      const id = paramStr(req.params.id).trim();
      if (!id) {
        res.status(400).json({error: 'Notification ID is required.'});
        return;
      }
      try {
        const existing = await getAnnouncementById(db, id);
        if (!existing) {
          res.status(404).json({error: 'Notification not found.'});
          return;
        }
        const rawBody = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const merged = {
          title: rawBody.title !== undefined ? rawBody.title : existing.title,
          body: rawBody.body !== undefined ? rawBody.body : existing.body,
          severity: rawBody.severity !== undefined ? rawBody.severity : existing.severity,
          linkLabel: rawBody.linkLabel !== undefined ? rawBody.linkLabel : existing.linkLabel,
          linkUrl: rawBody.linkUrl !== undefined ? rawBody.linkUrl : existing.linkUrl,
          isActive: rawBody.isActive !== undefined ? rawBody.isActive : existing.isActive,
          expiresAt: rawBody.expiresAt !== undefined ? rawBody.expiresAt : existing.expiresAt,
        };
        const validation = validateAnnouncementInput(merged);
        if (!validation.ok || !validation.data) {
          res.status(400).json({error: validation.error ?? 'Invalid notification update.'});
          return;
        }
        const updated = await updateAnnouncement(db, id, validation.data);
        res.json({announcement: updated});
      } catch (error) {
        console.error('[Maple Announcements] Update error:', error);
        res.status(500).json({error: 'Unable to update notification.'});
      }
    },
  );

  // Staff delete announcement
  app.delete(
    '/api/v1/staff/announcements/:id',
    csrfMiddleware,
    requireSession,
    requireAnnouncementManager,
    async (req: AuthedRequest, res: Response) => {
      const id = paramStr(req.params.id).trim();
      if (!id) {
        res.status(400).json({error: 'Notification ID is required.'});
        return;
      }
      try {
        const deleted = await deleteAnnouncement(db, id);
        if (!deleted) {
          res.status(404).json({error: 'Notification not found.'});
          return;
        }
        res.json({ok: true});
      } catch (error) {
        console.error('[Maple Announcements] Delete error:', error);
        res.status(500).json({error: 'Unable to delete notification.'});
      }
    },
  );
}
