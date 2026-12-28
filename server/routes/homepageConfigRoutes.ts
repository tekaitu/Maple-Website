import type {Express, NextFunction, Request, Response} from 'express';
import {isHomepageAssetSlot} from '../../shared/homepageConfig.ts';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {
  deleteHomepageAsset,
  getHomepageAssetBlob,
  getHomepageConfig,
  saveHomepageAsset,
  updateHomepageConfig,
} from '../services/homepageConfigRepo.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function registerHomepageConfigRoutes(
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

  const requireHomepageEditor = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || (account.role !== 'admin' && account.role !== 'staff')) {
      res.status(403).json({
        error: 'Admin or Staff authorization is required to edit homepage settings.',
      });
      return;
    }
    next();
  };

  // Public homepage config (safe defaults with empty comparison/review arrays and null images).
  app.get('/api/v1/public/homepage-config', async (_req: Request, res: Response) => {
    try {
      const dto = await getHomepageConfig(db);
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
      res.json({config: dto});
    } catch (error) {
      console.error('[Maple Homepage] Public config read error:', error);
      res.status(500).json({error: 'Unable to load homepage configuration.'});
    }
  });

  // Public homepage image asset bytes for uploaded slots (hero | showcase | launcher).
  app.get('/api/v1/public/homepage-config/assets/:slot', async (req: Request, res: Response) => {
    const slot = paramStr(req.params.slot);
    if (!isHomepageAssetSlot(slot)) {
      res.status(404).json({error: 'Homepage asset slot not found.'});
      return;
    }
    try {
      const asset = await getHomepageAssetBlob(db, slot);
      if (!asset) {
        res.status(404).json({error: 'No image uploaded for this slot.'});
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400');
      res.send(asset.buffer);
    } catch (error) {
      console.error('[Maple Homepage] Asset fetch error:', error);
      res.status(500).json({error: 'Unable to load homepage image.'});
    }
  });

  // Staff read endpoint (always fresh from DB).
  app.get(
    '/api/v1/staff/homepage-config',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const dto = await getHomepageConfig(db, {bypassCache: true});
        res.json({config: dto});
      } catch (error) {
        console.error('[Maple Homepage] Staff config read error:', error);
        res.status(500).json({error: 'Unable to load homepage settings.'});
      }
    },
  );

  // Staff/Admin update endpoint for visibility toggles, copy, FPS data, and reviews.
  app.patch(
    '/api/v1/staff/homepage-config',
    csrfMiddleware,
    requireSession,
    requireHomepageEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const result = await updateHomepageConfig(
          db,
          {userId: actor.id, handle: actor.handle},
          req.body,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({config: result.config});
      } catch (error) {
        console.error('[Maple Homepage] Staff config update error:', error);
        res.status(500).json({error: 'Unable to save homepage settings.'});
      }
    },
  );

  // Staff/Admin upload endpoint for hero / showcase / launcher image slots.
  app.post(
    '/api/v1/staff/homepage-config/assets/:slot',
    csrfMiddleware,
    requireSession,
    requireHomepageEditor,
    async (req: AuthedRequest, res: Response) => {
      const slot = paramStr(req.params.slot);
      if (!isHomepageAssetSlot(slot)) {
        res.status(400).json({error: 'Invalid homepage image slot.'});
        return;
      }
      const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
      try {
        const actor = req.mapleSession!.account;
        const result = await saveHomepageAsset(db, {handle: actor.handle}, slot, dataUrl);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({imageUrl: result.imageUrl, config: result.config});
      } catch (error) {
        console.error('[Maple Homepage] Asset upload error:', error);
        res.status(500).json({error: 'Unable to upload homepage image.'});
      }
    },
  );

  // Staff/Admin delete endpoint to clear an uploaded slot back to the empty frame.
  app.delete(
    '/api/v1/staff/homepage-config/assets/:slot',
    csrfMiddleware,
    requireSession,
    requireHomepageEditor,
    async (req: AuthedRequest, res: Response) => {
      const slot = paramStr(req.params.slot);
      if (!isHomepageAssetSlot(slot)) {
        res.status(400).json({error: 'Invalid homepage image slot.'});
        return;
      }
      try {
        const result = await deleteHomepageAsset(db, slot);
        res.json({config: result.config});
      } catch (error) {
        console.error('[Maple Homepage] Asset delete error:', error);
        res.status(500).json({error: 'Unable to remove homepage image.'});
      }
    },
  );
}
