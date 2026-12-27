import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {resolveSession} from '../services/accountRepo.ts';
import {resolveAssetBaseUrl} from '../services/cosmeticAssets.ts';
import {
  acceptTradeOffer,
  buyMarketListing,
  cancelMarketListing,
  cancelTradeOffer,
  countPendingIncomingTrades,
  createMarketListing,
  createTradeOffer,
  getPlayerInventory,
  listActiveMarketListings,
  listMyMarketListings,
  listMyTrades,
  listPlayerTradableInventory,
  rejectTradeOffer,
  togglePlayerCosmeticEquip,
} from '../services/marketRepo.ts';
import {normalizeMinecraftUuid} from '../services/minecraftOAuth.ts';
import {isEcosystemFeatureEnabled} from '../services/featureFlagsRepo.ts';
import {ECOSYSTEM_FEATURE_KEYS} from '../../shared/ecosystemFeatures.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';

interface MarketAuthContext {
  minecraftUuid: string;
  minecraftUsername: string;
  linkedUserId: string;
}

interface MarketAuthedRequest extends Request {
  marketAuth?: MarketAuthContext;
}

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function marketRateKey(req: Request): string {
  const mReq = req as MarketAuthedRequest;
  if (mReq.marketAuth?.minecraftUuid) {
    return mReq.marketAuth.minecraftUuid;
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function registerMarketRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  },
): void {
  const {config, db, csrfMiddleware} = deps;
  const assetBaseUrl = resolveAssetBaseUrl(config);

  const requireVerifiedWebUser = async (
    req: MarketAuthedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const rawSession = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const webSession = rawSession ? await resolveSession(db, rawSession) : null;
      if (!webSession) {
        res.status(401).json({
          error: 'Sign in with your Maple account to continue.',
          code: 'UNAUTHORIZED',
          status: 401,
        });
        return;
      }
      const linkedMc = webSession.account.linkedMinecraft;
      if (!linkedMc || !linkedMc.ownershipVerifiedViaMicrosoft || !linkedMc.minecraftUuid) {
        res.status(403).json({
          error: 'Link and verify your Minecraft Java account to manage cosmetics, trades, and listings.',
          code: 'MINECRAFT_VERIFICATION_REQUIRED',
          status: 403,
        });
        return;
      }

      const method = req.method.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        let csrfPassed = false;
        csrfMiddleware(req, res, () => {
          csrfPassed = true;
        });
        if (!csrfPassed) return;
      }

      req.marketAuth = {
        minecraftUuid: normalizeMinecraftUuid(linkedMc.minecraftUuid),
        minecraftUsername: linkedMc.currentUsername,
        linkedUserId: webSession.userId,
      };
      next();
    } catch (error) {
      console.error('Market auth middleware error:', error);
      res.status(500).json({
        error: 'Unable to validate account session.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
    }
  };

  const readLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyPrefix: 'maple-market-read',
    keyFn: marketRateKey,
  });

  const writeLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 40,
    keyPrefix: 'maple-market-write',
    keyFn: marketRateKey,
  });

  // 1. Account Inventory
  app.get(
    '/api/v1/account/inventory',
    requireVerifiedWebUser,
    readLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const items = await getPlayerInventory(db, req.marketAuth!.minecraftUuid, assetBaseUrl);
        res.setHeader('Cache-Control', 'no-store');
        res.json({items, count: items.length});
      } catch (error) {
        console.error('Inventory list error:', error);
        res.status(500).json({error: 'Unable to load inventory.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/account/inventory/equip',
    requireVerifiedWebUser,
    writeLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {cosmeticId?: unknown; equipped?: unknown};
        const cosmeticId = typeof body.cosmeticId === 'string' ? body.cosmeticId : '';
        const equipped = Boolean(body.equipped);
        const result = await togglePlayerCosmeticEquip(
          db,
          req.marketAuth!.minecraftUuid,
          cosmeticId,
          equipped,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        const items = await getPlayerInventory(db, req.marketAuth!.minecraftUuid, assetBaseUrl);
        res.json({ok: true, cosmeticId: result.cosmeticId, equipped: result.equipped, items});
      } catch (error) {
        console.error('Inventory equip error:', error);
        res.status(500).json({error: 'Unable to update equipped cosmetic.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // 2. Marketplace Listings
  app.get(
    '/api/v1/market/listings',
    readLimit,
    async (req: Request, res: Response) => {
      try {
        const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 60;
        const listings = await listActiveMarketListings(
          db,
          Number.isFinite(rawLimit) ? rawLimit : 60,
          assetBaseUrl,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({listings, count: listings.length});
      } catch (error) {
        console.error('Market listings browse error:', error);
        res.status(500).json({error: 'Unable to load listings.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/market/listings/mine',
    requireVerifiedWebUser,
    readLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const listings = await listMyMarketListings(db, req.marketAuth!.minecraftUuid, assetBaseUrl);
        res.setHeader('Cache-Control', 'no-store');
        res.json({listings, count: listings.length});
      } catch (error) {
        console.error('My listings error:', error);
        res.status(500).json({error: 'Unable to load your listings.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/market/listings',
    requireVerifiedWebUser,
    writeLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const sellingEnabled = await isEcosystemFeatureEnabled(db, ECOSYSTEM_FEATURE_KEYS.SELLING);
        if (!sellingEnabled) {
          res.status(403).json({
            error: 'Listing items for sale is currently disabled by Maple administrators.',
            code: 'FEATURE_DISABLED',
            status: 403,
          });
          return;
        }
        const body = (req.body ?? {}) as {cosmeticId?: unknown; priceShards?: unknown};
        const result = await createMarketListing(
          db,
          req.marketAuth!.minecraftUuid,
          {cosmeticId: body.cosmeticId, priceShards: body.priceShards},
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(201).json({ok: true, listing: result.listing});
      } catch (error) {
        console.error('Create listing error:', error);
        res.status(500).json({error: 'Unable to create listing.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.delete(
    '/api/v1/market/listings/:id',
    requireVerifiedWebUser,
    writeLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const result = await cancelMarketListing(
          db,
          req.marketAuth!.minecraftUuid,
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Cancel listing error:', error);
        res.status(500).json({error: 'Unable to cancel listing.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/market/listings/:id/buy',
    requireVerifiedWebUser,
    writeLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const marketEnabled = await isEcosystemFeatureEnabled(db, ECOSYSTEM_FEATURE_KEYS.MARKETPLACE);
        if (!marketEnabled) {
          res.status(403).json({
            error: 'Marketplace purchases are currently disabled by Maple administrators.',
            code: 'FEATURE_DISABLED',
            status: 403,
          });
          return;
        }
        const result = await buyMarketListing(
          db,
          req.marketAuth!.minecraftUuid,
          req.marketAuth!.linkedUserId,
          paramStr(req.params.id),
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Buy listing error:', error);
        res.status(500).json({error: 'Unable to complete purchase.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // 3. Tradable Inventory Lookup & Simple Trades
  app.get(
    '/api/v1/market/players/:uuid/inventory',
    requireVerifiedWebUser,
    readLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const result = await listPlayerTradableInventory(
          db,
          req.marketAuth!.minecraftUuid,
          paramStr(req.params.uuid),
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.json({items: result.items, count: result.items.length});
      } catch (error) {
        console.error('Player tradable inventory error:', error);
        res.status(500).json({error: 'Unable to load player inventory.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/market/trades',
    requireVerifiedWebUser,
    readLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        if (req.query.summary === '1') {
          const pendingIncomingCount = await countPendingIncomingTrades(
            db,
            req.marketAuth!.minecraftUuid,
          );
          res.json({pendingIncomingCount});
          return;
        }
        const result = await listMyTrades(db, req.marketAuth!.minecraftUuid, assetBaseUrl);
        res.json(result);
      } catch (error) {
        console.error('List trades error:', error);
        res.status(500).json({error: 'Unable to load trades.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/market/trades',
    requireVerifiedWebUser,
    writeLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const tradingEnabled = await isEcosystemFeatureEnabled(db, ECOSYSTEM_FEATURE_KEYS.TRADING);
        if (!tradingEnabled) {
          res.status(403).json({
            error: 'Player trading is currently disabled by Maple administrators.',
            code: 'FEATURE_DISABLED',
            status: 403,
          });
          return;
        }
        const body = (req.body ?? {}) as {
          recipientUuid?: unknown;
          offeredCosmeticIds?: unknown;
          requestedCosmeticIds?: unknown;
          offeredShards?: unknown;
          requestedShards?: unknown;
          note?: unknown;
        };
        const result = await createTradeOffer(
          db,
          req.marketAuth!.minecraftUuid,
          {
            recipientUuid: body.recipientUuid,
            offeredCosmeticIds: body.offeredCosmeticIds,
            requestedCosmeticIds: body.requestedCosmeticIds,
            offeredShards: body.offeredShards,
            requestedShards: body.requestedShards,
            note: body.note,
          },
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(201).json({ok: true, trade: result.trade});
      } catch (error) {
        console.error('Create trade error:', error);
        res.status(500).json({error: 'Unable to create trade offer.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/market/trades/:id/accept',
    requireVerifiedWebUser,
    writeLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const tradingEnabled = await isEcosystemFeatureEnabled(db, ECOSYSTEM_FEATURE_KEYS.TRADING);
        if (!tradingEnabled) {
          res.status(403).json({
            error: 'Player trading is currently disabled by Maple administrators.',
            code: 'FEATURE_DISABLED',
            status: 403,
          });
          return;
        }
        const result = await acceptTradeOffer(
          db,
          req.marketAuth!.minecraftUuid,
          req.marketAuth!.linkedUserId,
          paramStr(req.params.id),
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Accept trade error:', error);
        res.status(500).json({error: 'Unable to accept trade offer.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/market/trades/:id/reject',
    requireVerifiedWebUser,
    writeLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const result = await rejectTradeOffer(
          db,
          req.marketAuth!.minecraftUuid,
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Reject trade error:', error);
        res.status(500).json({error: 'Unable to reject trade offer.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.delete(
    '/api/v1/market/trades/:id',
    requireVerifiedWebUser,
    writeLimit,
    async (req: MarketAuthedRequest, res: Response) => {
      try {
        const result = await cancelTradeOffer(
          db,
          req.marketAuth!.minecraftUuid,
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Cancel trade error:', error);
        res.status(500).json({error: 'Unable to cancel trade offer.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );
}
