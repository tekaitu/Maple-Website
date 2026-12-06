import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {resolveSession} from '../services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {
  createStoreCosmetic,
  deleteStoreCosmetic,
  listStoreCosmetics,
  purchaseStoreCosmeticWithShards,
  updateStoreCosmetic,
} from '../services/cosmeticsRepo.ts';
import {
  COSMETICS_SHOWCASE_FLAG_KEY,
  createFeatureFlag,
  deleteFeatureFlag,
  getPublicFeatureState,
  isFeatureEnabled,
  listFeatureFlags,
  updateFeatureFlag,
} from '../services/featureFlagsRepo.ts';
import type {AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function registerCosmeticsRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  },
): void {
  const {db, csrfMiddleware} = deps;

  async function requireSession(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await resolveSession(db, rawToken);
    if (!session) {
      res.status(401).json({error: 'Sign in required.'});
      return;
    }
    req.mapleSession = session;
    next();
  }

  function requireStaff(req: AuthedRequest, res: Response, next: NextFunction): void {
    const role = req.mapleSession?.account.role;
    if (role !== 'admin' && role !== 'staff' && role !== 'moderator') {
      res.status(403).json({error: 'Staff authorization required.'});
      return;
    }
    next();
  }

  function requireFeatureAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
    const role = req.mapleSession?.account.role;
    if (role !== 'admin' && role !== 'staff') {
      res.status(403).json({error: 'Admin or Staff authorization required to toggle platform features.'});
      return;
    }
    next();
  }

  // Public feature visibility endpoint for all guests & logged-in players
  app.get('/api/v1/features', async (_req: Request, res: Response) => {
    try {
      const state = await getPublicFeatureState(db);
      res.json(state);
    } catch (error) {
      console.error('Public features error:', error);
      res.status(500).json({error: 'Unable to load feature flags.'});
    }
  });

  // Public storefront cosmetics endpoint (strictly gated by DB beta_cosmetics_showcase flag)
  app.get('/api/v1/store/cosmetics', async (_req: Request, res: Response) => {
    try {
      const betaEnabled = await isFeatureEnabled(db, COSMETICS_SHOWCASE_FLAG_KEY);
      if (!betaEnabled) {
        res.json({cosmetics: [], betaEnabled: false});
        return;
      }
      const cosmetics = await listStoreCosmetics(db, {includeUnpublished: false});
      res.json({cosmetics, betaEnabled: true});
    } catch (error) {
      console.error('Public store cosmetics error:', error);
      res.status(500).json({error: 'Unable to load cosmetics catalog.'});
    }
  });

  // Unlock / buy a store cosmetic using Maple Leaf's balance
  app.post(
    '/api/v1/store/cosmetics/:id/purchase',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const betaEnabled = await isFeatureEnabled(db, COSMETICS_SHOWCASE_FLAG_KEY);
        if (!betaEnabled) {
          res.status(403).json({
            error: '3D Cosmetics is currently turned off by Maple administrators.',
          });
          return;
        }
        const result = await purchaseStoreCosmeticWithShards(
          db,
          req.mapleSession!.account,
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          ok: true,
          cosmeticId: result.cosmeticId,
          newBalance: result.newBalance,
          message: result.message,
        });
      } catch (error) {
        console.error('Store cosmetic purchase error:', error);
        res.status(500).json({error: 'Unable to complete cosmetic unlock.'});
      }
    },
  );

  // Staff Panel feature flag management
  app.get(
    '/api/v1/staff/features',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const features = await listFeatureFlags(db);
        res.json({features});
      } catch (error) {
        console.error('Staff features list error:', error);
        res.status(500).json({error: 'Unable to load platform features.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/features',
    csrfMiddleware,
    requireSession,
    requireFeatureAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await createFeatureFlag(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          {
            key: typeof body.key === 'string' ? body.key : undefined,
            label: typeof body.label === 'string' ? body.label : '',
            description: typeof body.description === 'string' ? body.description : '',
            buttonLabel: typeof body.buttonLabel === 'string' ? body.buttonLabel : undefined,
            targetPath: typeof body.targetPath === 'string' ? body.targetPath : '/store',
            isBeta: body.isBeta !== false,
            isEnabled: body.isEnabled === true,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({feature: result.flag});
      } catch (error) {
        console.error('Staff create feature flag error:', error);
        res.status(500).json({error: 'Unable to create feature toggle.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/features/:key',
    csrfMiddleware,
    requireSession,
    requireFeatureAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await updateFeatureFlag(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.key),
          {
            ...(typeof body.label === 'string' ? {label: body.label} : {}),
            ...(typeof body.description === 'string' ? {description: body.description} : {}),
            ...(typeof body.buttonLabel === 'string' ? {buttonLabel: body.buttonLabel} : {}),
            ...(typeof body.targetPath === 'string' ? {targetPath: body.targetPath} : {}),
            ...(typeof body.isBeta === 'boolean' ? {isBeta: body.isBeta} : {}),
            ...(typeof body.isEnabled === 'boolean' ? {isEnabled: body.isEnabled} : {}),
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({feature: result.flag});
      } catch (error) {
        console.error('Staff update feature flag error:', error);
        res.status(500).json({error: 'Unable to update feature toggle.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/features/:key',
    csrfMiddleware,
    requireSession,
    requireFeatureAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await deleteFeatureFlag(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.key),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ok: true});
      } catch (error) {
        console.error('Staff delete feature flag error:', error);
        res.status(500).json({error: 'Unable to delete feature toggle.'});
      }
    },
  );

  // Staff Panel cosmetics management (model upload, price & description edit, publish, delete)
  app.get(
    '/api/v1/staff/cosmetics',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const cosmetics = await listStoreCosmetics(db, {includeUnpublished: true});
        res.json({cosmetics});
      } catch (error) {
        console.error('Staff cosmetics list error:', error);
        res.status(500).json({error: 'Unable to load store cosmetics.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/cosmetics',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await createStoreCosmetic(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          {
            name: typeof body.name === 'string' ? body.name : '',
            category: body.category,
            description: typeof body.description === 'string' ? body.description : '',
            priceShards: Number(body.priceShards ?? 0),
            priceUsdCents:
              body.priceUsdCents === null || body.priceUsdCents === undefined || body.priceUsdCents === ''
                ? null
                : Number(body.priceUsdCents),
            bbmodel: body.bbmodel ?? body.bbmodelJson,
            bbmodelFilename:
              typeof body.bbmodelFilename === 'string' ? body.bbmodelFilename : 'model.bbmodel',
            compatibility:
              typeof body.compatibility === 'string' ? body.compatibility : '1.8.9 – 1.21.4+',
            tebexPackageId: typeof body.tebexPackageId === 'string' ? body.tebexPackageId : null,
            isPublished: body.isPublished !== false,
            sortOrder: body.sortOrder !== undefined ? Number(body.sortOrder) : 50,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({cosmetic: result.cosmetic});
      } catch (error) {
        console.error('Staff create cosmetic error:', error);
        res.status(500).json({error: 'Unable to upload cosmetic model.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/cosmetics/:id',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await updateStoreCosmetic(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          {
            ...(typeof body.name === 'string' ? {name: body.name} : {}),
            ...(body.category !== undefined ? {category: body.category} : {}),
            ...(typeof body.description === 'string' ? {description: body.description} : {}),
            ...(body.priceShards !== undefined ? {priceShards: Number(body.priceShards)} : {}),
            ...(body.priceUsdCents !== undefined
              ? {
                  priceUsdCents:
                    body.priceUsdCents === null || body.priceUsdCents === ''
                      ? null
                      : Number(body.priceUsdCents),
                }
              : {}),
            ...(body.bbmodel !== undefined || body.bbmodelJson !== undefined
              ? {bbmodel: body.bbmodel ?? body.bbmodelJson}
              : {}),
            ...(typeof body.bbmodelFilename === 'string'
              ? {bbmodelFilename: body.bbmodelFilename}
              : {}),
            ...(typeof body.compatibility === 'string'
              ? {compatibility: body.compatibility}
              : {}),
            ...(body.tebexPackageId !== undefined
              ? {
                  tebexPackageId:
                    typeof body.tebexPackageId === 'string' ? body.tebexPackageId : null,
                }
              : {}),
            ...(typeof body.isPublished === 'boolean' ? {isPublished: body.isPublished} : {}),
            ...(body.sortOrder !== undefined ? {sortOrder: Number(body.sortOrder)} : {}),
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({cosmetic: result.cosmetic});
      } catch (error) {
        console.error('Staff update cosmetic error:', error);
        res.status(500).json({error: 'Unable to update store cosmetic.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/cosmetics/:id',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await deleteStoreCosmetic(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ok: true});
      } catch (error) {
        console.error('Staff delete cosmetic error:', error);
        res.status(500).json({error: 'Unable to delete store cosmetic.'});
      }
    },
  );
}
