import type {Express, NextFunction, Request, Response} from 'express';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {
  createServerBanner,
  deleteServerBanner,
  getServerBannerImage,
  listServerBanners,
  updateServerBanner,
} from '../services/serverBannersRepo.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

const optionalText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Banners behind servers in the game's server list. The Maple team decides which servers get one. */
export function registerServerBannerRoutes(
  app: Express,
  deps: {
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
  const requireEditor = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const role = req.mapleSession?.account.role;
    if (role !== 'admin' && role !== 'staff') {
      res.status(403).json({error: 'Admin or Staff authorization is required to change server banners.'});
      return;
    }
    next();
  };
  const actorOf = (req: AuthedRequest) => {
    const account = req.mapleSession!.account;
    return {userId: account.id, handle: account.handle};
  };

  app.get('/api/v1/public/server-banners/:id/:file', async (req: Request, res: Response) => {
    try {
      const image = await getServerBannerImage(db, String(req.params.id), String(req.params.file));
      if (!image) {
        res.status(404).json({error: 'Banner not found.'});
        return;
      }
      // A new picture gets a new address, so this one can be kept for good.
      res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', image.mimeType);
      res.send(image.buffer);
    } catch (error) {
      console.error('[Maple Server Banners] Image error:', error);
      res.status(500).json({error: 'Unable to load the banner.'});
    }
  });

  app.get('/api/v1/staff/server-banners', requireSession, requireStaff, async (_req: Request, res: Response) => {
    try {
      res.json({banners: await listServerBanners(db)});
    } catch (error) {
      console.error('[Maple Server Banners] List error:', error);
      res.status(500).json({error: 'Unable to load server banners.'});
    }
  });

  app.post(
    '/api/v1/staff/server-banners',
    csrfMiddleware,
    requireSession,
    requireEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await createServerBanner(db, actorOf(req), {
          address: optionalText(req.body?.address) ?? '',
          label: optionalText(req.body?.label) ?? '',
          dataUrl: optionalText(req.body?.dataUrl) ?? '',
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({id: result.id, banners: await listServerBanners(db)});
      } catch (error) {
        console.error('[Maple Server Banners] Create error:', error);
        res.status(500).json({error: 'Unable to save the banner.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/server-banners/:id',
    csrfMiddleware,
    requireSession,
    requireEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await updateServerBanner(db, actorOf(req), String(req.params.id), {
          address: optionalText(req.body?.address),
          label: optionalText(req.body?.label),
          dataUrl: optionalText(req.body?.dataUrl),
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({banners: await listServerBanners(db)});
      } catch (error) {
        console.error('[Maple Server Banners] Update error:', error);
        res.status(500).json({error: 'Unable to save the banner.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/server-banners/:id',
    csrfMiddleware,
    requireSession,
    requireEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await deleteServerBanner(db, actorOf(req), String(req.params.id));
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({banners: await listServerBanners(db)});
      } catch (error) {
        console.error('[Maple Server Banners] Delete error:', error);
        res.status(500).json({error: 'Unable to remove the banner.'});
      }
    },
  );
}
