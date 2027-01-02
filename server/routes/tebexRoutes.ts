import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {reportBugSafe} from '../services/bugTrackerRepo.ts';
import {listBadgeCatalog} from '../services/badgesRepo.ts';
import {
  syncMapleDiscordRoles,
  syncMapleDiscordRolesByMinecraftUuid,
} from '../services/discordOAuth.ts';
import {listCosmeticBundles} from '../services/entitlementsRepo.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {createRequirePanelPermission} from '../services/panelRbac.ts';
import {isEcosystemFeatureEnabled} from '../services/featureFlagsRepo.ts';
import {ECOSYSTEM_FEATURE_KEYS} from '../../shared/ecosystemFeatures.ts';
import {
  deleteShardPackage,
  getShardPackageImageBlob,
  listShardPackages,
  setShardPackagePublished,
  upsertShardPackage,
} from '../services/shardPackagesRepo.ts';
import {
  createTebexCheckoutSession,
  getCheckoutSessionStatusForUser,
  getStoreCatalogCapabilities,
  invalidateTebexPackageMappingsCache,
  MAPLE_STORE_PRODUCTS,
  processTebexWebhook,
} from '../services/tebexService.ts';
import {isStoreRequest, resolveTrustedBaseUrl} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

export interface TebexRawBodyRequest extends Request {
  rawBody?: string;
  rawBodyBuffer?: Buffer;
}

function resolveTrustedReturnBaseUrl(req: Request, config: ServerConfig): string {
  return resolveTrustedBaseUrl(req, config);
}

function extractClientIp(req: Request): string {
  if (process.env.VERCEL === '1') {
    const vercelIp = req.header('x-vercel-forwarded-for')?.split(',')[0]?.trim();
    if (vercelIp) return vercelIp;
    return req.ip || req.socket?.remoteAddress || '';
  }
  return req.socket?.remoteAddress || '';
}

export function registerTebexRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    tebexFetch?: typeof fetch;
    discordFetch?: typeof fetch;
  },
): void {
  const {config, db, csrfMiddleware, tebexFetch, discordFetch} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  const checkoutRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 20,
    keyPrefix: 'maple-tebex-checkout',
  });

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({error: 'Staff authorization is required.'});
      return;
    }
    next();
  };

  const requirePackageManager = createRequirePanelPermission('store.packages.manage');

  app.get('/api/v1/store/catalog', async (_req: Request, res: Response) => {
    try {
      const [capabilities, bundles, badges, shardPackages] = await Promise.all([
        getStoreCatalogCapabilities(db, config),
        listCosmeticBundles(db, {includeInactive: false}),
        listBadgeCatalog(db, {includeInactive: false}),
        listShardPackages(db, {includeUnpublished: false}),
      ]);
      const nonShardProducts = Object.values(MAPLE_STORE_PRODUCTS)
        .filter((p) => p.productType !== 'shards_bundle')
        .map((p) => ({
          id: p.id,
          name: p.name,
          productType: p.productType,
          priceCents: p.priceCents,
          shardsAmount: p.shardsAmount,
          bonusShards: 0,
          description: '',
          imageUrl: null,
          isFeatured: false,
          isPublished: true,
          sortOrder: 100,
          maplePlusPlanId: p.maplePlusPlanId ?? null,
          checkoutEnabled: Boolean(capabilities.productAvailability[p.id]),
        }));
      const dynamicShardProducts = shardPackages.map((pkg) => ({
        id: pkg.id,
        name: pkg.name,
        productType: 'shards_bundle' as const,
        priceCents: pkg.priceCents,
        shardsAmount: pkg.totalShards,
        baseShardsAmount: pkg.shardsAmount,
        bonusShards: pkg.bonusShards,
        description: pkg.description,
        imageUrl: pkg.imageUrl,
        isFeatured: pkg.isFeatured,
        isPublished: pkg.isPublished,
        sortOrder: pkg.sortOrder,
        maplePlusPlanId: null,
        checkoutEnabled: Boolean(capabilities.productAvailability[pkg.id]),
      }));
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ...capabilities,
        products: [...dynamicShardProducts, ...nonShardProducts],
        cosmeticBundles: bundles.map((b) => ({
          ...b,
          checkoutEnabled: Boolean(capabilities.productAvailability[b.id]),
        })),
        purchasableBadges: badges
          .filter((b) => b.isPurchasable)
          .map((b) => ({
            ...b,
            checkoutEnabled: Boolean(capabilities.productAvailability[b.id]),
          })),
      });
    } catch (error) {
      console.error('[Maple Tebex] Catalog status error:', error);
      res.status(500).json({error: 'Unable to load store catalog.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get('/api/v1/public/shard-packages/:id/image', async (req: Request, res: Response) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] ?? '' : req.params.id ?? '';
      const image = await getShardPackageImageBlob(db, id);
      if (!image) {
        res.status(404).json({error: 'Shard package image not found.'});
        return;
      }
      const hasVersion = typeof req.query.v === 'string' && req.query.v.trim().length > 0;
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', image.mimeType);
      res.setHeader(
        'Cache-Control',
        hasVersion
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=60, stale-while-revalidate=300',
      );
      res.send(image.buffer);
    } catch (error) {
      console.error('[Maple Shards] Public image error:', error);
      res.status(500).json({error: 'Unable to load shard package image.'});
    }
  });

  app.get(
    '/api/v1/staff/shards-packages',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const packages = await listShardPackages(db, {includeUnpublished: true});
        res.json({packages});
      } catch (error) {
        console.error('[Maple Shards] Staff list error:', error);
        res.status(500).json({error: 'Unable to load shard packages.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/shards-packages',
    csrfMiddleware,
    requireSession,
    requirePackageManager,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await upsertShardPackage(db, {userId: actor.id, role: actor.role}, {
          id: typeof body.id === 'string' ? body.id : undefined,
          name: typeof body.name === 'string' ? body.name : '',
          description: typeof body.description === 'string' ? body.description : '',
          shardsAmount: Number(body.shardsAmount),
          bonusShards: body.bonusShards === undefined ? 0 : Number(body.bonusShards),
          priceCents: Number(body.priceCents),
          imageUrl: body.imageUrl === null ? null : typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
          isFeatured: Boolean(body.isFeatured),
          isPublished: body.isPublished === undefined ? false : Boolean(body.isPublished),
          sortOrder: body.sortOrder === undefined ? 50 : Number(body.sortOrder),
          tebexPackageId: typeof body.tebexPackageId === 'string' ? body.tebexPackageId : null,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        invalidateTebexPackageMappingsCache(db);
        res.status(201).json({ok: true, package: result.pkg});
      } catch (error) {
        console.error('[Maple Shards] Staff create error:', error);
        res.status(500).json({error: 'Unable to create shard package.'});
      }
    },
  );

  app.put(
    '/api/v1/staff/shards-packages/:id',
    csrfMiddleware,
    requireSession,
    requirePackageManager,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const id = Array.isArray(req.params.id) ? req.params.id[0] ?? '' : req.params.id ?? '';
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await upsertShardPackage(
          db,
          {userId: actor.id, role: actor.role},
          {
            name: typeof body.name === 'string' ? body.name : '',
            description: typeof body.description === 'string' ? body.description : '',
            shardsAmount: Number(body.shardsAmount),
            bonusShards: body.bonusShards === undefined ? 0 : Number(body.bonusShards),
            priceCents: Number(body.priceCents),
            imageUrl: body.imageUrl === null ? null : typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
            isFeatured: Boolean(body.isFeatured),
            isPublished: body.isPublished === undefined ? undefined : Boolean(body.isPublished),
            sortOrder: body.sortOrder === undefined ? 50 : Number(body.sortOrder),
            tebexPackageId: typeof body.tebexPackageId === 'string' ? body.tebexPackageId : null,
          },
          id,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        invalidateTebexPackageMappingsCache(db);
        res.json({ok: true, package: result.pkg});
      } catch (error) {
        console.error('[Maple Shards] Staff update error:', error);
        res.status(500).json({error: 'Unable to save shard package.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/shards-packages/:id/publish',
    csrfMiddleware,
    requireSession,
    requirePackageManager,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const id = Array.isArray(req.params.id) ? req.params.id[0] ?? '' : req.params.id ?? '';
        const body = (req.body ?? {}) as {isPublished?: unknown};
        const result = await setShardPackagePublished(db, id, Boolean(body.isPublished), {
          userId: actor.id,
          role: actor.role,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        invalidateTebexPackageMappingsCache(db);
        res.json({ok: true, package: result.pkg});
      } catch (error) {
        console.error('[Maple Shards] Staff publish error:', error);
        res.status(500).json({error: 'Unable to update publish status.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/shards-packages/:id',
    csrfMiddleware,
    requireSession,
    requirePackageManager,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const id = Array.isArray(req.params.id) ? req.params.id[0] ?? '' : req.params.id ?? '';
        const result = await deleteShardPackage(db, {userId: actor.id, role: actor.role}, id);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        invalidateTebexPackageMappingsCache(db);
        res.json({ok: true});
      } catch (error) {
        console.error('[Maple Shards] Staff delete error:', error);
        res.status(500).json({error: 'Unable to delete shard package.'});
      }
    },
  );

  app.post(
    '/api/v1/store/checkout',
    csrfMiddleware,
    checkoutRateLimit,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const checkoutEnabled = await isEcosystemFeatureEnabled(
          db,
          ECOSYSTEM_FEATURE_KEYS.STORE_CHECKOUT,
        );
        if (!checkoutEnabled) {
          res.status(403).json({
            error: 'Store checkout is currently disabled by Maple administrators.',
          });
          return;
        }
        const session = req.mapleSession!;
        const body = (req.body ?? {}) as {
          productId?: unknown;
          userId?: unknown;
          accountId?: unknown;
          targetUserId?: unknown;
        };

        const claimedUserId =
          typeof body.userId === 'string'
            ? body.userId.trim()
            : typeof body.accountId === 'string'
              ? body.accountId.trim()
              : typeof body.targetUserId === 'string'
                ? body.targetUserId.trim()
                : '';

        if (claimedUserId && claimedUserId !== session.userId) {
          res.status(403).json({
            error: "You cannot initiate checkout for another user's Maple Account.",
          });
          return;
        }

        const productId = typeof body.productId === 'string' ? body.productId : '';
        if (!productId.trim()) {
          res.status(400).json({error: 'productId is required.'});
          return;
        }

        const result = await createTebexCheckoutSession(db, config, {
          userId: session.userId,
          productId,
          returnBaseUrl: resolveTrustedReturnBaseUrl(req, config),
          returnSurface: isStoreRequest(req, config) ? 'store_domain' : 'main_site',
          fetchImpl: tebexFetch,
        });

        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        res.status(201).json({
          checkoutUrl: result.checkoutUrl,
          sessionId: result.sessionId,
          basketIdent: result.basketIdent,
          productId: result.productId,
        });
      } catch (error) {
        console.error('[Maple Tebex] Checkout session creation error:', error);
        reportBugSafe(db, {
          source: 'payment_webhook',
          service: 'maple-tebex',
          component: 'checkout_create',
          httpMethod: req.method,
          httpPath: req.path,
          httpStatus: 500,
          errorName: error instanceof Error ? error.name : 'Error',
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : null,
        });
        res.status(500).json({error: 'Unable to start Tebex checkout right now.'});
      }
    },
  );

  app.get(
    '/api/v1/store/checkout/:sessionId',
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const rawId = req.params.sessionId;
        const sessionId = Array.isArray(rawId) ? (rawId[0] ?? '') : (rawId ?? '');
        const result = await getCheckoutSessionStatusForUser(
          db,
          req.mapleSession!.userId,
          sessionId,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({session: result.session});
      } catch (error) {
        console.error('[Maple Tebex] Checkout session lookup error:', error);
        reportBugSafe(db, {
          source: 'payment_webhook',
          service: 'maple-tebex',
          component: 'checkout_lookup',
          httpMethod: req.method,
          httpPath: req.path,
          httpStatus: 500,
          errorName: error instanceof Error ? error.name : 'Error',
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : null,
        });
        res.status(500).json({error: 'Unable to check checkout status.'});
      }
    },
  );

  app.post('/api/webhooks/tebex', async (req: TebexRawBodyRequest, res: Response) => {
    try {
      const rawBody =
        req.rawBodyBuffer ??
        (typeof req.rawBody === 'string' ? Buffer.from(req.rawBody, 'utf8') : null);

      if (!rawBody) {
        res.status(400).json({error: 'Raw request body is required for webhook verification.'});
        return;
      }

      const signature = req.header('X-Signature');
      const result = await processTebexWebhook(db, config, {
        rawBody,
        signatureHeader: signature,
        sourceIp: extractClientIp(req),
      });

      if (result.affectedMinecraftUuid) {
        await syncMapleDiscordRolesByMinecraftUuid(db, config, result.affectedMinecraftUuid, {
          fetchImpl: discordFetch,
        }).catch(() => null);
      } else if (result.affectedUserId) {
        await syncMapleDiscordRoles(db, config, result.affectedUserId, {
          fetchImpl: discordFetch,
        }).catch(() => null);
      }

      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[Maple Tebex] Webhook route error:', error);
      reportBugSafe(db, {
        source: 'payment_webhook',
        service: 'maple-tebex',
        component: 'webhook',
        httpMethod: req.method,
        httpPath: req.path,
        httpStatus: 500,
        errorName: error instanceof Error ? error.name : 'Error',
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : null,
      });
      res.status(500).json({error: 'Unable to process Tebex webhook.'});
    }
  });
}
