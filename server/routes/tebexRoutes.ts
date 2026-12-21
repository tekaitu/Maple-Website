import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {listBadgeCatalog} from '../services/badgesRepo.ts';
import {
  syncMapleDiscordRoles,
  syncMapleDiscordRolesByMinecraftUuid,
} from '../services/discordOAuth.ts';
import {listCosmeticBundles} from '../services/entitlementsRepo.ts';
import {
  createTebexCheckoutSession,
  getCheckoutSessionStatusForUser,
  getStoreCatalogCapabilities,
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

  app.get('/api/v1/store/catalog', async (_req: Request, res: Response) => {
    try {
      const [capabilities, bundles, badges] = await Promise.all([
        getStoreCatalogCapabilities(db, config),
        listCosmeticBundles(db, {includeInactive: false}),
        listBadgeCatalog(db, {includeInactive: false}),
      ]);
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
      res.json({
        ...capabilities,
        products: Object.values(MAPLE_STORE_PRODUCTS).map((p) => ({
          id: p.id,
          name: p.name,
          productType: p.productType,
          priceCents: p.priceCents,
          shardsAmount: p.shardsAmount,
          maplePlusPlanId: p.maplePlusPlanId ?? null,
          checkoutEnabled: Boolean(capabilities.productAvailability[p.id]),
        })),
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

  app.post(
    '/api/v1/store/checkout',
    csrfMiddleware,
    checkoutRateLimit,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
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
      res.status(500).json({error: 'Unable to process Tebex webhook.'});
    }
  });
}
