import crypto from 'node:crypto';
import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {getOpenApiSpec} from '../docs/openApiSpec.ts';
import {resolveSession} from '../services/accountRepo.ts';
import {
  equipBadgeForMinecraftUuid,
  getBadgeImageAsset,
  getPublicPlayerProfile,
  listBadgeCatalog,
  resolveBadgesForMinecraftUuid,
  unequipBadgeForMinecraftUuid,
} from '../services/badgesRepo.ts';
import {
  decodeDataUriTexture,
  resolveApprovedAssetCdnHosts,
  resolveAssetBaseUrl,
  resolveAssetCdnBaseUrl,
  serializeBbmodelAsset,
  SUPPORTED_COSMETIC_MODEL_FORMATS,
} from '../services/cosmeticAssets.ts';
import {
  getStoreCosmeticById,
  getStoreCosmeticPreviewImage,
  getStoreCosmeticR2Pointers,
  listStoreCosmetics,
  listStoreCosmeticSummaries,
} from '../services/cosmeticsRepo.ts';
import {
  getPublishedCosmeticRuntimeAsset,
  getPublishedCosmeticRuntimePackage,
} from '../services/cosmeticPackageRepo.ts';
import {listPublicClaimCampaignsByCosmetic} from '../services/cosmeticCampaignsRepo.ts';
import {
  claimFreeCosmetic,
  sanitizeCosmeticForPublicViewer,
  syncAutoGrantedCosmeticsForPlayer,
} from '../services/cosmeticDistributionRepo.ts';
import {evaluateCosmeticDistributionState} from '../../shared/cosmeticManagement.ts';
import {getAccountViewByUserId} from '../services/accountRepo.ts';
import {getSharedR2Client, isApprovedAssetUrl, type R2StorageClient} from '../services/r2Storage.ts';
import {
  getPlayerEntitlementSummary,
  listCosmeticBundles,
  listLauncherAnnouncements,
} from '../services/entitlementsRepo.ts';
import {getPublicFeatureState} from '../services/featureFlagsRepo.ts';
import {
  createPkceAuthorizationCode,
  equipCosmeticFromLauncher,
  exchangeMinecraftSession,
  exchangePkceAuthorizationCode,
  getLauncherSnapshot,
  listLauncherPunishments,
  listLauncherSessions,
  lookupVerifiedPlayersForMod,
  mintModTokenFromLauncherSession,
  refreshLauncherSession,
  resolveLauncherAccessToken,
  revokeLauncherSession,
  revokeLauncherSessionById,
  setEquippedCosmeticsBatch,
} from '../services/launcherRepo.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {
  CLIENT_PRESENCE_HEARTBEAT_SECONDS,
  endClientPresence,
  listActiveClientUuids,
  normalizePresenceSessionId,
  reportClientPresence,
} from '../services/clientPresenceRepo.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';
import {
  createRequireLauncherAuthMiddleware,
  requireFullLauncherScope,
  type LauncherAuthedRequest,
} from './launcherRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function getClientIp(req: Request): string | null {
  return req.ip || req.socket?.remoteAddress || null;
}

function sendJsonWithEtag(
  req: Request,
  res: Response,
  payload: unknown,
  cacheControl: string,
  extraHeaders?: Record<string, string>,
  etagSource?: unknown,
): void {
  const json = JSON.stringify(payload);
  const hashInput = etagSource !== undefined ? JSON.stringify(etagSource) : json;
  const etag = `"${crypto.createHash('sha256').update(hashInput).digest('hex').slice(0, 24)}"`;
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  const ifNoneMatch = req.header('If-None-Match');
  if (ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
    res.status(304).end();
    return;
  }
  res.status(200).type('application/json').send(json);
}

function setPublicAssetCorsHeaders(res: Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'If-None-Match');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'ETag, X-Maple-Asset-Sha256, X-Maple-Asset-Version, X-Maple-Model-Format, X-Maple-Storage-Backend',
  );
}

export function registerClientPlatformRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    minecraftFetch?: typeof fetch;
    r2Client?: R2StorageClient;
  },
): void {
  const {config, db, csrfMiddleware, minecraftFetch} = deps;
  const r2Client = deps.r2Client ?? getSharedR2Client(config);
  const requireLauncherAuth = createRequireLauncherAuthMiddleware(db);
  const requireWebSession = createRequireSessionMiddleware(db);

  const authRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    keyPrefix: 'maple-client-auth',
  });

  const readRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyPrefix: 'maple-client-read',
  });

  const modLookupRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 90,
    keyPrefix: 'maple-client-mod-lookup',
  });

  const presenceRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 60,
    keyPrefix: 'maple-client-presence',
  });

  const publicProfileRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyPrefix: 'maple-public-profile',
  });

  // Live OpenAPI 3.1 Specification Endpoints
  app.get(['/api/v1/openapi.json', '/api/v1/client/openapi.json'], (req: Request, res: Response) => {
    const spec = getOpenApiSpec(config.appUrl);
    sendJsonWithEtag(req, res, spec, 'public, max-age=300');
  });

  // 1. Auth Endpoints (/api/v1/client/auth/*)
  app.post('/api/v1/client/auth/exchange', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {minecraftAccessToken?: unknown; deviceLabel?: unknown};
      const minecraftAccessToken =
        typeof body.minecraftAccessToken === 'string' ? body.minecraftAccessToken : '';
      if (!minecraftAccessToken.trim()) {
        res.status(400).json({
          error: 'A valid Minecraft Services access token is required.',
          code: 'VALIDATION_ERROR',
          status: 400,
        });
        return;
      }

      const result = await exchangeMinecraftSession(db, {
        minecraftAccessToken,
        deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
        ipAddress: getClientIp(req),
        websiteUrl: config.appUrl,
        assetBaseUrl: resolveAssetBaseUrl(config),
        fetchImpl: minecraftFetch,
      });
      if (!result.ok) {
        const code =
          result.status === 403
            ? 'MINECRAFT_OWNERSHIP_REQUIRED'
            : result.status === 401
              ? 'INVALID_MINECRAFT_TOKEN'
              : 'EXCHANGE_FAILED';
        res.status(result.status).json({error: result.error, code, status: result.status});
        return;
      }

      res.status(200).json({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        accessExpiresAtIso: result.accessExpiresAtIso,
        refreshExpiresAtIso: result.refreshExpiresAtIso,
        tokenType: result.tokenType,
        account: result.snapshot,
        snapshot: result.snapshot,
      });
    } catch (error) {
      console.error('Client auth exchange error:', error);
      res.status(500).json({
        error: 'Unable to complete launcher authentication exchange.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
    }
  });

  app.post(
    '/api/v1/client/auth/pkce/authorize',
    csrfMiddleware,
    authRateLimit,
    requireWebSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          codeChallenge?: unknown;
          codeChallengeMethod?: unknown;
          redirectUri?: unknown;
          deviceLabel?: unknown;
        };
        const result = await createPkceAuthorizationCode(db, {
          userId: req.mapleSession!.userId,
          codeChallenge: typeof body.codeChallenge === 'string' ? body.codeChallenge : '',
          codeChallengeMethod:
            typeof body.codeChallengeMethod === 'string' ? body.codeChallengeMethod : 'S256',
          redirectUri: typeof body.redirectUri === 'string' ? body.redirectUri : '',
          deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(201).json({
          code: result.code,
          expiresAtIso: result.expiresAtIso,
          redirectUri: result.redirectUri,
          minecraftUuid: result.minecraftUuid,
          username: result.username,
        });
      } catch (error) {
        console.error('Client PKCE authorize error:', error);
        res.status(500).json({
          error: 'Unable to create PKCE authorization code.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );

  app.post('/api/v1/client/auth/pkce/exchange', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        code?: unknown;
        codeVerifier?: unknown;
        redirectUri?: unknown;
        deviceLabel?: unknown;
      };
      const result = await exchangePkceAuthorizationCode(db, {
        code: typeof body.code === 'string' ? body.code : '',
        codeVerifier: typeof body.codeVerifier === 'string' ? body.codeVerifier : '',
        redirectUri: typeof body.redirectUri === 'string' ? body.redirectUri : '',
        deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
        ipAddress: getClientIp(req),
        websiteUrl: config.appUrl,
        assetBaseUrl: resolveAssetBaseUrl(config),
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error, code: result.code, status: result.status});
        return;
      }
      res.status(200).json({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        accessExpiresAtIso: result.accessExpiresAtIso,
        refreshExpiresAtIso: result.refreshExpiresAtIso,
        tokenType: result.tokenType,
        account: result.snapshot,
        snapshot: result.snapshot,
      });
    } catch (error) {
      console.error('Client PKCE exchange error:', error);
      res.status(500).json({
        error: 'Unable to exchange PKCE authorization code.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
    }
  });

  app.post('/api/v1/client/auth/refresh', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {refreshToken?: unknown};
      const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken : '';
      if (!refreshToken.trim()) {
        res.status(400).json({error: 'refreshToken is required.', code: 'VALIDATION_ERROR', status: 400});
        return;
      }

      const result = await refreshLauncherSession(db, {
        refreshToken,
        ipAddress: getClientIp(req),
        websiteUrl: config.appUrl,
        assetBaseUrl: resolveAssetBaseUrl(config),
      });
      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          code: result.code ?? 'REFRESH_FAILED',
          status: result.status,
        });
        return;
      }

      res.status(200).json({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        accessExpiresAtIso: result.accessExpiresAtIso,
        refreshExpiresAtIso: result.refreshExpiresAtIso,
        tokenType: result.tokenType,
        account: result.snapshot,
        snapshot: result.snapshot,
      });
    } catch (error) {
      console.error('Client auth refresh error:', error);
      res.status(500).json({error: 'Unable to refresh session.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.post(
    '/api/v1/client/auth/mod-token',
    authRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {deviceLabel?: unknown};
        const result = await mintModTokenFromLauncherSession(db, {
          launcherAuth: req.launcherAuth!,
          deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
          ipAddress: getClientIp(req),
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(200).json(result);
      } catch (error) {
        console.error('Client mod-token error:', error);
        res.status(500).json({error: 'Unable to mint scoped mod token.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post('/api/v1/client/auth/revoke', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {refreshToken?: unknown; revokeAll?: unknown};
      const authHeader = req.header('Authorization') ?? '';
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      const accessToken = match?.[1]?.trim() ?? null;
      const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken : null;
      if (!accessToken && !refreshToken) {
        res.status(400).json({
          error: 'Provide a Bearer token or refreshToken to revoke.',
          code: 'VALIDATION_ERROR',
          status: 400,
        });
        return;
      }

      const result = await revokeLauncherSession(db, {
        accessToken,
        refreshToken,
        revokeAllForUuid: body.revokeAll === true,
      });
      res.json({ok: true, revokedCount: result.revokedCount});
    } catch (error) {
      console.error('Client auth revoke error:', error);
      res.status(500).json({error: 'Unable to revoke client session.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get(
    '/api/v1/client/auth/sessions',
    readRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const sessions = await listLauncherSessions(
          db,
          req.launcherAuth!.minecraftUuid,
          req.launcherAuth!.sessionId,
        );
        res.json({sessions});
      } catch (error) {
        console.error('Client sessions list error:', error);
        res.status(500).json({error: 'Unable to load client sessions.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.delete(
    '/api/v1/client/auth/sessions/:sessionId',
    authRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const result = await revokeLauncherSessionById(
          db,
          req.launcherAuth!.minecraftUuid,
          paramStr(req.params.sessionId),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json({ok: true, revokedCount: result.revokedCount});
      } catch (error) {
        console.error('Client session delete error:', error);
        res.status(500).json({error: 'Unable to revoke session.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  const assetBaseUrl = resolveAssetBaseUrl(config);
  const assetCdnBaseUrl = resolveAssetCdnBaseUrl(config);
  const approvedCdnHosts = resolveApprovedAssetCdnHosts(config);
  const assetDeliveryDescriptor = {
    supportedModelFormats: [...SUPPORTED_COSMETIC_MODEL_FORMATS],
    approvedCdnHosts,
    assetBaseUrl: assetCdnBaseUrl,
    r2StorageConfigured: Boolean(config.r2?.configured),
    r2PublicDeliveryConfigured: Boolean(config.r2?.publicDeliveryConfigured),
    modelEndpointTemplate: '/api/v1/client/cosmetics/{cosmeticId}/model',
    textureEndpointTemplate: '/api/v1/client/cosmetics/{cosmeticId}/textures/{textureIndex}',
    previewEndpointTemplate: '/api/v1/client/cosmetics/{cosmeticId}/preview',
    thumbnailEndpointTemplate: '/api/v1/client/cosmetics/{cosmeticId}/thumbnail',
    spriteEndpointTemplate: '/api/v1/client/cosmetics/{cosmeticId}/sprite',
    checksumHeader: 'X-Maple-Asset-Sha256',
    storageBackendHeader: 'X-Maple-Storage-Backend',
    versionQueryParam: 'v',
  };

  // 2. Identity, Player & Unified Entitlements
  app.get(
    '/api/v1/client/identity',
    readRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const auth = req.launcherAuth!;
        const snapshot = await getLauncherSnapshot(
          db,
          auth.minecraftUuid,
          config.appUrl,
          null,
          assetBaseUrl,
        );
        if (!snapshot) {
          res.status(404).json({error: 'Verified player record not found.', code: 'NOT_FOUND', status: 404});
          return;
        }
        res.json({
          minecraftUuid: auth.minecraftUuid,
          username: snapshot.username,
          skinUrl: snapshot.skinUrl,
          skinVariant: snapshot.skinVariant,
          minecraftVerified: true,
          tokenScope: auth.tokenScope,
          scopes: auth.scopes,
          rank: snapshot.rank,
          role: snapshot.role,
          primaryRole: snapshot.primaryRole,
          secondaryRoles: snapshot.secondaryRoles,
          mapleIcon: snapshot.mapleIcon,
          maplePlus: snapshot.maplePlus,
          equippedBadgeId: snapshot.equippedBadgeId,
          equippedBadge: snapshot.equippedBadge,
          optionalMapleAccount: snapshot.optionalMapleAccount,
        });
      } catch (error) {
        console.error('Client identity error:', error);
        res.status(500).json({error: 'Unable to resolve verified identity.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/player',
    readRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const auth = req.launcherAuth!;
        const [snapshot, summary, punishments] = await Promise.all([
          getLauncherSnapshot(db, auth.minecraftUuid, config.appUrl, null, assetBaseUrl),
          getPlayerEntitlementSummary(db, auth.minecraftUuid),
          listLauncherPunishments(db, auth.minecraftUuid),
        ]);
        if (!snapshot || !summary) {
          res.status(404).json({error: 'Player profile not found.', code: 'NOT_FOUND', status: 404});
          return;
        }
        const hasActivePunishments = punishments.some((p) => p.status === 'active');
        res.json({
          minecraftUuid: snapshot.minecraftUuid,
          username: snapshot.username,
          skinUrl: snapshot.skinUrl,
          skinVariant: snapshot.skinVariant,
          minecraftVerified: true,
          tokenScope: auth.tokenScope,
          scopes: auth.scopes,
          rank: snapshot.rank,
          role: snapshot.role,
          adminPanelRole: snapshot.adminPanelRole,
          primaryRole: snapshot.primaryRole,
          secondaryRoles: snapshot.secondaryRoles,
          mapleIcon: snapshot.mapleIcon,
          maplePlus: summary.maplePlus,
          maplePlusActive: summary.maplePlus.active,
          betaAccess: summary.betaAccess,
          creatorPartner: summary.creatorPartner,
          serverPartner: summary.serverPartner,
          shardsBalance: snapshot.shardsBalance,
          pendingShardsBalance: snapshot.pendingShardsBalance,
          hasActivePunishments,
          equippedBadgeId: snapshot.equippedBadgeId,
          equippedBadge: snapshot.equippedBadge,
          badges: snapshot.badges,
          cosmetics: snapshot.cosmetics,
          syncedSettings: snapshot.syncedSettings,
          optionalMapleAccount: snapshot.optionalMapleAccount,
          snapshot,
          entitlementSummary: summary,
        });
      } catch (error) {
        console.error('Client player summary error:', error);
        res.status(500).json({error: 'Unable to load player summary.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/entitlements',
    readRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const summary = await getPlayerEntitlementSummary(db, req.launcherAuth!.minecraftUuid);
        if (!summary) {
          res.status(404).json({error: 'Entitlements not found.', code: 'NOT_FOUND', status: 404});
          return;
        }
        res.json(summary);
      } catch (error) {
        console.error('Client entitlements error:', error);
        res.status(500).json({error: 'Unable to load entitlements.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/maple-plus',
    readRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const summary = await getPlayerEntitlementSummary(db, req.launcherAuth!.minecraftUuid);
        if (!summary) {
          res.status(404).json({error: 'Player not found.', code: 'NOT_FOUND', status: 404});
          return;
        }
        res.json(summary.maplePlus);
      } catch (error) {
        console.error('Client maple-plus error:', error);
        res.status(500).json({error: 'Unable to load Maple+ status.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  async function authorizeCosmeticAssetAccess(
    req: Request,
    cosmetic: {id: string; slug: string; isPublished: boolean; isArchived?: boolean},
  ): Promise<{ok: true} | {ok: false; status: 401 | 403; code: string; error: string}> {
    if (cosmetic.isPublished && !cosmetic.isArchived) {
      return {ok: true};
    }

    const launcherAuth = await resolveLauncherAccessToken(db, req.header('Authorization'));
    const webSession = !launcherAuth
      ? await resolveSession(db, req.cookies?.[SESSION_COOKIE_NAME] as string | undefined)
      : null;

    if (!launcherAuth && !webSession) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        error: 'Authentication required to access unpublished cosmetic assets.',
      };
    }

    const role = webSession?.account.role;
    if (role === 'admin' || role === 'staff' || role === 'moderator') {
      return {ok: true};
    }

    const mcUuid =
      launcherAuth?.minecraftUuid ??
      (webSession?.account.linkedMinecraft?.ownershipVerifiedViaMicrosoft
        ? webSession.account.linkedMinecraft.minecraftUuid
        : null);

    if (mcUuid) {
      const owned = await db.queryOne<{id: string}>(
        `SELECT id FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND (cosmetic_id = $2 OR cosmetic_id = $3) AND status = 'active'
           AND (expires_at IS NULL OR expires_at > $4)
         LIMIT 1`,
        [mcUuid, cosmetic.id, cosmetic.slug, new Date().toISOString()],
      );
      if (owned) {
        return {ok: true};
      }
      const grant = await db.queryOne<{id: string}>(
        `SELECT id FROM minecraft_entitlement_grants
         WHERE minecraft_uuid = $1 AND entitlement_type = 'cosmetic'
           AND (item_key = $2 OR item_key = $3) AND status = 'active'
         LIMIT 1`,
        [mcUuid, cosmetic.id, cosmetic.slug],
      );
      if (grant) {
        return {ok: true};
      }
    }

    return {
      ok: false,
      status: 403,
      code: 'ASSET_OWNERSHIP_REQUIRED',
      error: 'Cosmetic ownership verification failed for this unpublished asset.',
    };
  }

  // Narrow read-only CORS preflight ONLY for published cosmetic/badge GET assets
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'OPTIONS') {
      next();
      return;
    }
    const cosmeticMatch = /^\/api\/v1\/client\/cosmetics\/([^/]+)\/(?:model|textures\/\d+|preview|thumbnail|sprite)$/.exec(
      req.path,
    );
    if (cosmeticMatch) {
      try {
        const cosmetic = await getStoreCosmeticById(db, decodeURIComponent(cosmeticMatch[1]), {
          includeUnpublished: false,
          assetBaseUrl,
        });
        if (!cosmetic) {
          res.status(404).end();
          return;
        }
        setPublicAssetCorsHeaders(res);
        res.status(204).end();
      } catch {
        res.status(404).end();
      }
      return;
    }
    const badgeMatch = /^\/api\/v1\/(?:client\/)?badges\/([^/]+)\/image$/.exec(req.path);
    if (badgeMatch) {
      try {
        const asset = await getBadgeImageAsset(db, decodeURIComponent(badgeMatch[1]));
        if (!asset || asset.isArchived || !asset.isPublished || !asset.isActive) {
          res.status(404).end();
          return;
        }
        setPublicAssetCorsHeaders(res);
        res.status(204).end();
      } catch {
        res.status(404).end();
      }
      return;
    }
    next();
  });

  // 3. Cosmetics, 3D Asset Delivery & Badges
  app.get('/api/v1/client/cosmetics', readRateLimit, async (req: Request, res: Response) => {
    try {
      const auth = await resolveLauncherAccessToken(db, req.header('Authorization'));
      const summaryOnly =
        req.query.summary === 'true' ||
        req.query.summary === '1' ||
        req.query.includeModel === 'false';
      const [catalog, bundles] = await Promise.all([
        summaryOnly
          ? listStoreCosmeticSummaries(db, {assetBaseUrl})
          : listStoreCosmetics(db, {includeUnpublished: false, assetBaseUrl}),
        listCosmeticBundles(db, {includeInactive: false}),
      ]);

      const catalogByKey = new Map<string, (typeof catalog)[number]>();
      for (const item of catalog) {
        catalogByKey.set(item.id, item);
        catalogByKey.set(item.slug, item);
      }

      const enrichedBundles = bundles.map((bundle) => ({
        ...bundle,
        items: bundle.cosmeticIds
          .map((cid) => catalogByKey.get(cid))
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
          .map((c) => ({
            id: c.id,
            slug: c.slug,
            name: c.name,
            category: c.category,
            modelFormat: c.modelFormat ?? 'bbmodel',
            assetVersion: c.assetVersion ?? null,
            modelUrl: c.modelUrl ?? null,
            modelSha256: c.modelSha256 ?? null,
            textureUrl: c.textureUrl ?? null,
            textureSha256: c.textureSha256 ?? null,
            previewUrl: c.previewUrl ?? c.previewImageUrl ?? null,
            previewImageUrl: c.previewImageUrl ?? null,
            thumbnailUrl: c.thumbnailUrl ?? c.previewUrl ?? c.previewImageUrl ?? null,
            isAnimated: Boolean(c.isAnimated),
            animationSpriteUrl: c.animationSpriteUrl ?? null,
            animationMetadata: c.animationMetadata ?? null,
            storageBackend: c.storageBackend ?? 'database',
          })),
      }));

      if (!auth) {
        const campaignMap = await listPublicClaimCampaignsByCosmetic(db, null);
        const publicCatalog = catalog.map((item) => {
          const activeClaimCampaign = campaignMap.get(item.id) ?? null;
          const distributionState = evaluateCosmeticDistributionState(
            {...item, activeClaimCampaign},
            {authenticated: false, minecraftVerified: false, maplePlusActive: false, owned: false},
          );
          const safe = sanitizeCosmeticForPublicViewer(item);
          return {...safe, activeClaimCampaign, distributionState};
        });
        sendJsonWithEtag(
          req,
          res,
          {
            authenticated: false,
            assetDelivery: assetDeliveryDescriptor,
            catalog: publicCatalog,
            bundles: enrichedBundles,
          },
          'public, max-age=60',
        );
        return;
      }

      const viewerAccount = auth.linkedUserId
        ? await getAccountViewByUserId(db, auth.linkedUserId).catch(() => null)
        : null;
      if (viewerAccount) {
        await syncAutoGrantedCosmeticsForPlayer(db, viewerAccount).catch(() => []);
      }

      const [snapshot, campaignMap, allNonArchived] = await Promise.all([
        getLauncherSnapshot(db, auth.minecraftUuid, config.appUrl, null, assetBaseUrl),
        listPublicClaimCampaignsByCosmetic(db, viewerAccount),
        listStoreCosmetics(db, {
          includeUnpublished: true,
          includeArchived: false,
          includeUnlisted: true,
          assetBaseUrl,
        }),
      ]);
      const ownedCosmetics = snapshot?.cosmetics ?? [];
      const equippedCosmetics = ownedCosmetics.filter((c) => c.equipped);
      const ownedIds = new Set(ownedCosmetics.map((c) => c.cosmeticId));
      const equippedIds = new Set(equippedCosmetics.map((c) => c.cosmeticId));

      // Include already-owned AND claimable non-store-listed items so launcher never hides them.
      const mergedById = new Map<string, (typeof catalog)[number]>();
      for (const item of catalog) mergedById.set(item.id, item);
      for (const item of allNonArchived) {
        if (mergedById.has(item.id)) continue;
        const isOwned = ownedIds.has(item.id) || ownedIds.has(item.slug);
        const isClaimable = Boolean(item.publicClaimEnabled || item.isFree || campaignMap.has(item.id));
        if (isOwned || isClaimable) {
          mergedById.set(item.id, item);
        }
      }

      const playerCatalog = Array.from(mergedById.values()).map((item) => {
        const owned = ownedIds.has(item.id) || ownedIds.has(item.slug);
        const equipped = equippedIds.has(item.id) || equippedIds.has(item.slug);
        const activeClaimCampaign = campaignMap.get(item.id) ?? null;
        const distributionState = evaluateCosmeticDistributionState(
          {...item, activeClaimCampaign},
          {
            authenticated: true,
            role: viewerAccount?.role ?? null,
            minecraftVerified: true,
            minecraftUuid: auth.minecraftUuid,
            maplePlusActive: Boolean(viewerAccount?.maplePlusActive),
            owned,
          },
        );
        const safe = sanitizeCosmeticForPublicViewer(item);
        return {
          ...safe,
          previewUrl: safe.previewUrl ?? safe.previewImageUrl ?? null,
          activeClaimCampaign,
          distributionState,
          owned,
          equipped,
        };
      });

      sendJsonWithEtag(
        req,
        res,
        {
          authenticated: true,
          minecraftUuid: auth.minecraftUuid,
          assetDelivery: assetDeliveryDescriptor,
          catalog: playerCatalog,
          bundles: enrichedBundles,
          ownedCosmetics,
          equippedCosmetics,
        },
        'private, max-age=15',
        {Vary: 'Authorization'},
      );
    } catch (error) {
      console.error('Client cosmetics fetch error:', error);
      res.status(500).json({error: 'Unable to load cosmetics.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  // Launcher / in-game direct free cosmetic claim endpoint (works for campaign & direct free items)
  app.post(
    '/api/v1/client/cosmetics/:id/claim',
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const launcher = req.launcherAuth!;
        const account = launcher.linkedUserId
          ? await getAccountViewByUserId(db, launcher.linkedUserId).catch(() => null)
          : null;
        if (!account) {
          res.status(401).json({
            error: 'Sign in with a linked Maple account to claim cosmetics.',
            reason: 'not_authenticated',
          });
          return;
        }
        const body = (req.body ?? {}) as Record<string, unknown>;
        const campaignId = typeof body.campaignId === 'string' ? body.campaignId : null;
        const result = await claimFreeCosmetic(db, paramStr(req.params.id), account, {campaignId});
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            reason: result.reason,
          });
          return;
        }
        const snapshot = await getLauncherSnapshot(
          db,
          launcher.minecraftUuid,
          config.appUrl,
          null,
          assetBaseUrl,
        );
        res.json({
          ok: true,
          cosmeticId: result.cosmeticId,
          cosmeticName: result.cosmeticName,
          campaignId: result.campaignId,
          source: result.source,
          entitlementGrantId: result.entitlementGrantId,
          remainingClaims: result.remainingClaims,
          message: result.message,
          ownedCosmetics: snapshot?.cosmetics ?? [],
        });
      } catch (error) {
        console.error('Client free cosmetic claim error:', error);
        res.status(500).json({error: 'Unable to claim this cosmetic right now.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  function wantsRedirect(req: Request): boolean {
    return req.query.redirect === '1' || req.query.redirect === 'true';
  }

  function applyBinaryAssetHeaders(
    res: Response,
    opts: {
      isPublished: boolean;
      sha256: string;
      requestedVersion: string;
      storageBackend: string;
      modelFormat?: string;
    },
  ): {etag: string} {
    const versionTag = opts.sha256.slice(0, 12);
    const etag = `"${opts.sha256.slice(0, 24)}"`;
    const cacheControl = !opts.isPublished
      ? 'private, no-store'
      : opts.requestedVersion === versionTag || opts.requestedVersion === opts.sha256
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=60';

    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('ETag', etag);
    res.setHeader('X-Maple-Asset-Sha256', opts.sha256);
    res.setHeader('X-Maple-Asset-Version', versionTag);
    res.setHeader('X-Maple-Storage-Backend', opts.storageBackend);
    if (opts.modelFormat) {
      res.setHeader('X-Maple-Model-Format', opts.modelFormat);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (opts.isPublished) {
      setPublicAssetCorsHeaders(res);
    }
    return {etag};
  }

  function isNotModified(req: Request, etag: string): boolean {
    const ifNoneMatch = req.header('If-None-Match');
    return Boolean(ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag));
  }

  async function tryServeFromR2(
    req: Request,
    res: Response,
    opts: {
      isPublished: boolean;
      storageKey: string | null | undefined;
      publicUrl: string | null | undefined;
      sha256: string | null | undefined;
      fallbackContentType: string;
      modelFormat?: string;
    },
  ): Promise<boolean> {
    if (!opts.isPublished) return false;
    const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';

    if (
      wantsRedirect(req) &&
      opts.publicUrl &&
      isApprovedAssetUrl(opts.publicUrl, {
        approvedHosts: approvedCdnHosts,
        requireHttps: true,
      })
    ) {
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.setHeader('X-Maple-Storage-Backend', 'r2');
      if (opts.sha256) res.setHeader('X-Maple-Asset-Sha256', opts.sha256);
      setPublicAssetCorsHeaders(res);
      res.redirect(302, opts.publicUrl);
      return true;
    }

    if (!r2Client?.configured || !opts.storageKey) return false;

    if (opts.sha256) {
      const etag = `"${opts.sha256.slice(0, 24)}"`;
      if (isNotModified(req, etag)) {
        applyBinaryAssetHeaders(res, {
          isPublished: true,
          sha256: opts.sha256,
          requestedVersion,
          storageBackend: 'r2',
          modelFormat: opts.modelFormat,
        });
        res.status(304).end();
        return true;
      }
    }

    const fetched = await r2Client.getObject(opts.storageKey);
    if (!fetched.ok) return false;

    const sha256 =
      opts.sha256 || crypto.createHash('sha256').update(fetched.body).digest('hex');
    const {etag} = applyBinaryAssetHeaders(res, {
      isPublished: true,
      sha256,
      requestedVersion,
      storageBackend: 'r2',
      modelFormat: opts.modelFormat,
    });
    if (isNotModified(req, etag)) {
      res.status(304).end();
      return true;
    }
    res.status(200).type(fetched.contentType || opts.fallbackContentType).send(fetched.body);
    return true;
  }

  app.get('/api/v1/client/cosmetics/:id/model', readRateLimit, async (req: Request, res: Response) => {
    try {
      const id = paramStr(req.params.id);
      const pointers = await getStoreCosmeticR2Pointers(db, id);
      if (pointers && pointers.isPublished && !pointers.isArchived && (pointers.modelStorageKey || pointers.modelUrl)) {
        const served = await tryServeFromR2(req, res, {
          isPublished: true,
          storageKey: pointers.modelStorageKey,
          publicUrl: pointers.modelUrl,
          sha256: pointers.modelSha256,
          fallbackContentType: 'application/json; charset=utf-8',
          modelFormat: 'bbmodel',
        });
        if (served) return;
      }

      const cosmetic = await getStoreCosmeticById(db, id, {
        includeUnpublished: true,
        assetBaseUrl,
      });
      if (!cosmetic) {
        res.status(404).json({
          error: 'Cosmetic 3D model not found.',
          code: 'NOT_FOUND',
          status: 404,
        });
        return;
      }

      const access = await authorizeCosmeticAssetAccess(req, cosmetic);
      if (!access.ok) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.status(access.status).json({error: access.error, code: access.code, status: access.status});
        return;
      }

      const {json, sha256} = serializeBbmodelAsset(cosmetic.bbmodel);
      const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
      const {etag} = applyBinaryAssetHeaders(res, {
        isPublished: cosmetic.isPublished,
        sha256,
        requestedVersion,
        storageBackend: 'database',
        modelFormat: 'bbmodel',
      });
      if (isNotModified(req, etag)) {
        res.status(304).end();
        return;
      }

      res.status(200).type('application/json; charset=utf-8').send(json);
    } catch (error) {
      console.error('Client cosmetic model asset error:', error);
      res.status(500).json({error: 'Unable to load cosmetic 3D model.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get('/api/v1/client/cosmetics/:id/package', readRateLimit, requireLauncherAuth, async (req: Request, res: Response) => {
    try {
      const id = paramStr(req.params.id).trim();
      if (!id || id.length > 96) {
        res.status(400).json({error: 'Invalid cosmetic identifier.', code: 'VALIDATION_ERROR', status: 400});
        return;
      }
      const stored = await getPublishedCosmeticRuntimePackage(db, id);
      if (!stored) {
        res.status(404).json({error: 'Published runtime package not found.', code: 'PACKAGE_NOT_FOUND', status: 404});
        return;
      }
      sendJsonWithEtag(
        req,
        res,
        {
          cosmeticId: stored.package.cosmeticId,
          packageVersion: stored.package.packageVersion,
          packageSha256: stored.packageSha256,
          package: stored.package,
          assetUrls: Object.fromEntries(
            [stored.package.assets.model, ...stored.package.assets.textures, ...(stored.package.assets.preview ? [stored.package.assets.preview] : [])]
              .map((asset) => [
                asset.id,
                `${config.appUrl.replace(/\/$/, '')}/api/v1/client/cosmetics/${encodeURIComponent(stored.package.cosmeticId)}/package/${encodeURIComponent(stored.package.packageVersion)}/assets/${encodeURIComponent(asset.id)}`,
              ]),
          ),
        },
        'public, max-age=60, stale-while-revalidate=300',
        {'X-Maple-Cosmetic-Package-Version': stored.package.packageVersion},
        stored.packageSha256,
      );
    } catch (error) {
      console.error('Client cosmetic runtime package error:', error);
      res.status(500).json({error: 'Unable to load cosmetic runtime package.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get(
    '/api/v1/client/cosmetics/:id/package/:packageVersion/assets/:assetId',
    readRateLimit,
    requireLauncherAuth,
    async (req: Request, res: Response) => {
      try {
        const id = paramStr(req.params.id).trim();
        const packageVersion = paramStr(req.params.packageVersion).trim();
        const assetId = paramStr(req.params.assetId).trim();
        if (!id || id.length > 96 || !/^sha256:[a-f0-9]{64}$/.test(packageVersion) || !/^r2obj_[a-f0-9]{20}$/.test(assetId)) {
          res.status(400).json({error: 'Invalid runtime package asset reference.', code: 'VALIDATION_ERROR', status: 400});
          return;
        }
        const asset = await getPublishedCosmeticRuntimeAsset(db, id, packageVersion, assetId);
        if (!asset) {
          res.status(404).json({error: 'Published runtime package asset not found.', code: 'PACKAGE_ASSET_NOT_FOUND', status: 404});
          return;
        }
        if (!r2Client.configured) {
          res.status(503).json({error: 'Runtime asset storage is temporarily unavailable.', code: 'ASSET_STORAGE_UNAVAILABLE', status: 503});
          return;
        }
        const fetched = await r2Client.getObject(asset.storageKey);
        if (!fetched.ok) {
          res.status(fetched.notFound ? 404 : 502).json({error: 'Runtime package asset could not be loaded.', code: 'ASSET_LOAD_FAILED', status: fetched.notFound ? 404 : 502});
          return;
        }
        const digest = crypto.createHash('sha256').update(fetched.body).digest('hex');
        if (digest !== asset.sha256 || fetched.body.byteLength !== asset.byteLength) {
          res.status(502).json({error: 'Runtime package asset failed integrity verification.', code: 'ASSET_INTEGRITY_FAILED', status: 502});
          return;
        }
        const etag = `"${digest}"`;
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('ETag', etag);
        res.setHeader('X-Maple-Asset-Sha256', digest);
        res.setHeader('X-Maple-Asset-Version', digest);
        res.setHeader('X-Maple-Cosmetic-Package-Version', asset.packageVersion);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (req.header('If-None-Match')?.split(',').map((value) => value.trim()).includes(etag)) {
          res.status(304).end();
          return;
        }
        res.status(200).type(asset.contentType).send(fetched.body);
      } catch (error) {
        console.error('Client cosmetic runtime asset error:', error);
        res.status(500).json({error: 'Unable to load cosmetic runtime asset.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/cosmetics/:id/textures/:textureIndex',
    readRateLimit,
    async (req: Request, res: Response) => {
      try {
        const rawIndex = paramStr(req.params.textureIndex);
        if (!/^\d+$/.test(rawIndex)) {
          res.status(400).json({
            error: 'textureIndex must be a non-negative integer.',
            code: 'VALIDATION_ERROR',
            status: 400,
          });
          return;
        }
        const index = Number.parseInt(rawIndex, 10);
        const id = paramStr(req.params.id);

        const pointers = await getStoreCosmeticR2Pointers(db, id);
        if (pointers && pointers.isPublished && !pointers.isArchived && pointers.texturesManifestJson) {
          try {
            const manifest = JSON.parse(pointers.texturesManifestJson) as Array<{
              index?: number;
              storageKey?: string | null;
              url?: string | null;
              sha256?: string | null;
              contentType?: string | null;
            }>;
            const entry = manifest.find((t) => t.index === index);
            if (entry && (entry.storageKey || entry.url)) {
              const served = await tryServeFromR2(req, res, {
                isPublished: true,
                storageKey: entry.storageKey,
                publicUrl: entry.url,
                sha256: entry.sha256,
                fallbackContentType: entry.contentType || 'image/png',
              });
              if (served) return;
            }
          } catch {
            // fall through to DB fallback
          }
        }

        const cosmetic = await getStoreCosmeticById(db, id, {
          includeUnpublished: true,
          assetBaseUrl,
        });
        if (!cosmetic) {
          res.status(404).json({
            error: 'Cosmetic texture asset not found.',
            code: 'NOT_FOUND',
            status: 404,
          });
          return;
        }

        const access = await authorizeCosmeticAssetAccess(req, cosmetic);
        if (!access.ok) {
          res.setHeader('Cache-Control', 'private, no-store');
          res.status(access.status).json({error: access.error, code: access.code, status: access.status});
          return;
        }

        const tex = cosmetic.bbmodel.textures[index];
        const decoded = decodeDataUriTexture(tex?.source);
        if (!decoded) {
          res.status(404).json({
            error: 'Requested texture index does not contain an image payload.',
            code: 'TEXTURE_NOT_FOUND',
            status: 404,
          });
          return;
        }

        const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
        const {etag} = applyBinaryAssetHeaders(res, {
          isPublished: cosmetic.isPublished,
          sha256: decoded.sha256,
          requestedVersion,
          storageBackend: 'database',
        });
        if (isNotModified(req, etag)) {
          res.status(304).end();
          return;
        }

        res.status(200).type(decoded.contentType).send(decoded.buffer);
      } catch (error) {
        console.error('Client cosmetic texture asset error:', error);
        res.status(500).json({error: 'Unable to load cosmetic texture.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get('/api/v1/client/cosmetics/:id/preview', readRateLimit, async (req: Request, res: Response) => {
    try {
      const id = paramStr(req.params.id);
      const pointers = await getStoreCosmeticR2Pointers(db, id);
      if (pointers && pointers.isPublished && !pointers.isArchived && (pointers.previewStorageKey || pointers.previewUrl)) {
        const served = await tryServeFromR2(req, res, {
          isPublished: true,
          storageKey: pointers.previewStorageKey,
          publicUrl: pointers.previewUrl,
          sha256: pointers.previewSha256,
          fallbackContentType: 'image/png',
        });
        if (served) return;
      }

      const customPreview = await getStoreCosmeticPreviewImage(db, id);
      const cosmetic =
        customPreview?.cosmetic ??
        (await getStoreCosmeticById(db, id, {
          includeUnpublished: true,
          assetBaseUrl,
        }));
      if (!cosmetic) {
        res.status(404).json({
          error: 'Cosmetic preview image not found.',
          code: 'NOT_FOUND',
          status: 404,
        });
        return;
      }

      const access = await authorizeCosmeticAssetAccess(req, cosmetic);
      if (!access.ok) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.status(access.status).json({error: access.error, code: access.code, status: access.status});
        return;
      }

      const sourceUri = customPreview?.dataUri ?? cosmetic.bbmodel.textures[0]?.source ?? null;
      const decoded = decodeDataUriTexture(sourceUri);
      if (!decoded) {
        res.status(404).json({
          error: 'Cosmetic preview image is not available.',
          code: 'PREVIEW_NOT_FOUND',
          status: 404,
        });
        return;
      }

      const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
      const {etag} = applyBinaryAssetHeaders(res, {
        isPublished: cosmetic.isPublished,
        sha256: decoded.sha256,
        requestedVersion,
        storageBackend: 'database',
      });
      if (isNotModified(req, etag)) {
        res.status(304).end();
        return;
      }

      res.status(200).type(decoded.contentType).send(decoded.buffer);
    } catch (error) {
      console.error('Client cosmetic preview asset error:', error);
      res.status(500).json({error: 'Unable to load cosmetic preview.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get('/api/v1/client/cosmetics/:id/thumbnail', readRateLimit, async (req: Request, res: Response) => {
    try {
      const id = paramStr(req.params.id);
      const pointers = await getStoreCosmeticR2Pointers(db, id);
      if (pointers && pointers.isPublished && !pointers.isArchived) {
        const servedThumb = await tryServeFromR2(req, res, {
          isPublished: true,
          storageKey: pointers.thumbnailStorageKey ?? pointers.previewStorageKey,
          publicUrl: pointers.thumbnailUrl ?? pointers.previewUrl,
          sha256: pointers.thumbnailSha256 ?? pointers.previewSha256,
          fallbackContentType: 'image/png',
        });
        if (servedThumb) return;
      }

      const customPreview = await getStoreCosmeticPreviewImage(db, id);
      const cosmetic =
        customPreview?.cosmetic ??
        (await getStoreCosmeticById(db, id, {
          includeUnpublished: true,
          assetBaseUrl,
        }));
      if (!cosmetic) {
        res.status(404).json({
          error: 'Cosmetic thumbnail not found.',
          code: 'NOT_FOUND',
          status: 404,
        });
        return;
      }

      const access = await authorizeCosmeticAssetAccess(req, cosmetic);
      if (!access.ok) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.status(access.status).json({error: access.error, code: access.code, status: access.status});
        return;
      }

      const sourceUri = customPreview?.dataUri ?? cosmetic.bbmodel.textures[0]?.source ?? null;
      const decoded = decodeDataUriTexture(sourceUri);
      if (!decoded) {
        res.status(404).json({
          error: 'Cosmetic thumbnail is not available.',
          code: 'THUMBNAIL_NOT_FOUND',
          status: 404,
        });
        return;
      }

      const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
      const {etag} = applyBinaryAssetHeaders(res, {
        isPublished: cosmetic.isPublished,
        sha256: decoded.sha256,
        requestedVersion,
        storageBackend: 'database',
      });
      if (isNotModified(req, etag)) {
        res.status(304).end();
        return;
      }

      res.status(200).type(decoded.contentType).send(decoded.buffer);
    } catch (error) {
      console.error('Client cosmetic thumbnail asset error:', error);
      res.status(500).json({error: 'Unable to load cosmetic thumbnail.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get('/api/v1/client/cosmetics/:id/sprite', readRateLimit, async (req: Request, res: Response) => {
    try {
      const id = paramStr(req.params.id);
      const pointers = await getStoreCosmeticR2Pointers(db, id);
      if (pointers && pointers.isPublished && !pointers.isArchived && (pointers.animationSpriteStorageKey || pointers.animationSpriteUrl)) {
        const served = await tryServeFromR2(req, res, {
          isPublished: true,
          storageKey: pointers.animationSpriteStorageKey,
          publicUrl: pointers.animationSpriteUrl,
          sha256: pointers.animationSpriteSha256,
          fallbackContentType: 'image/png',
        });
        if (served) return;
      }

      const cosmetic = await getStoreCosmeticById(db, id, {
        includeUnpublished: true,
        assetBaseUrl,
      });
      if (!cosmetic) {
        res.status(404).json({
          error: 'Cosmetic animation sprite not found.',
          code: 'NOT_FOUND',
          status: 404,
        });
        return;
      }

      const access = await authorizeCosmeticAssetAccess(req, cosmetic);
      if (!access.ok) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.status(access.status).json({error: access.error, code: access.code, status: access.status});
        return;
      }

      const tex = cosmetic.bbmodel.textures[0];
      const decoded = decodeDataUriTexture(tex?.source);
      if (!decoded) {
        res.status(404).json({
          error: 'Cosmetic animation sprite is not available.',
          code: 'SPRITE_NOT_FOUND',
          status: 404,
        });
        return;
      }

      const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
      const {etag} = applyBinaryAssetHeaders(res, {
        isPublished: cosmetic.isPublished,
        sha256: decoded.sha256,
        requestedVersion,
        storageBackend: 'database',
      });
      if (isNotModified(req, etag)) {
        res.status(304).end();
        return;
      }

      res.status(200).type(decoded.contentType).send(decoded.buffer);
    } catch (error) {
      console.error('Client cosmetic sprite asset error:', error);
      res.status(500).json({error: 'Unable to load cosmetic sprite.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.post(
    '/api/v1/client/cosmetics/refresh',
    readRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const auth = req.launcherAuth!;
        const [summary, snapshot] = await Promise.all([
          getPlayerEntitlementSummary(db, auth.minecraftUuid),
          getLauncherSnapshot(db, auth.minecraftUuid, config.appUrl, null, assetBaseUrl),
        ]);
        const ownedCosmetics = snapshot?.cosmetics ?? [];
        const equippedCosmetics = ownedCosmetics.filter((c) => c.equipped);
        res.json({
          minecraftUuid: auth.minecraftUuid,
          ownedCosmetics,
          equippedCosmetics,
          ownedCosmeticIds: summary?.ownedCosmeticIds ?? [],
          cosmetics: ownedCosmetics,
          snapshot,
          account: snapshot,
          refreshedAtIso: new Date().toISOString(),
        });
      } catch (error) {
        console.error('Client cosmetics refresh error:', error);
        res.status(500).json({error: 'Unable to refresh cosmetics inventory.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  const handleBatchOrSingleEquip = async (
    req: LauncherAuthedRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {
        cosmeticId?: unknown;
        equipped?: unknown;
        cosmeticIds?: unknown;
      };

      if (Array.isArray(body.cosmeticIds)) {
        const ids = body.cosmeticIds.filter((c): c is string => typeof c === 'string');
        const result = await setEquippedCosmeticsBatch(db, req.launcherAuth!.minecraftUuid, ids);
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        const snapshot = await getLauncherSnapshot(
          db,
          req.launcherAuth!.minecraftUuid,
          config.appUrl,
          null,
          assetBaseUrl,
        );
        res.json({
          ok: true,
          equippedIds: result.equippedIds,
          equippedCosmetics: snapshot?.cosmetics.filter((c) => c.equipped) ?? [],
          cosmetics: snapshot?.cosmetics ?? [],
          snapshot,
          account: snapshot,
        });
        return;
      }

      const cosmeticId = typeof body.cosmeticId === 'string' ? body.cosmeticId.trim() : '';
      if (!cosmeticId) {
        res.status(400).json({
          error: 'Provide cosmeticId (with optional equipped boolean) or cosmeticIds array.',
          code: 'VALIDATION_ERROR',
          status: 400,
        });
        return;
      }

      const result = await equipCosmeticFromLauncher(
        db,
        req.launcherAuth!.minecraftUuid,
        cosmeticId,
        body.equipped !== false,
      );
      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          code: result.status === 404 ? 'COSMETIC_NOT_OWNED' : 'EQUIP_FAILED',
          status: result.status,
        });
        return;
      }

      const snapshot = await getLauncherSnapshot(
        db,
        req.launcherAuth!.minecraftUuid,
        config.appUrl,
        null,
        assetBaseUrl,
      );
      res.json({
        ok: true,
        equippedCosmetics: snapshot?.cosmetics.filter((c) => c.equipped) ?? [],
        cosmetics: snapshot?.cosmetics ?? [],
        snapshot,
        account: snapshot,
      });
    } catch (error) {
      console.error('Client cosmetics equipped error:', error);
      res.status(500).json({error: 'Unable to update equipped cosmetics.', code: 'INTERNAL_ERROR', status: 500});
    }
  };

  app.patch(
    '/api/v1/client/cosmetics/equipped',
    readRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    handleBatchOrSingleEquip,
  );
  app.put(
    '/api/v1/client/cosmetics/equipped',
    readRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    handleBatchOrSingleEquip,
  );

  app.get('/api/v1/client/badges/:id/image', readRateLimit, async (req: Request, res: Response) => {
    try {
      const badgeId = Array.isArray(req.params.id) ? req.params.id[0] ?? '' : req.params.id ?? '';
      const asset = await getBadgeImageAsset(db, badgeId);
      if (!asset || asset.isArchived || !asset.isPublished || !asset.isActive) {
        res.status(404).json({error: 'Badge image not found.', code: 'BADGE_IMAGE_NOT_FOUND', status: 404});
        return;
      }
      const etag = `"${asset.sha256}"`;
      if (req.header('if-none-match') === etag) {
        res.status(304).end();
        return;
      }
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
      setPublicAssetCorsHeaders(res);
      res.send(asset.bytes);
    } catch (error) {
      console.error('Client badge image error:', error);
      res.status(500).json({error: 'Unable to load badge image.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get('/api/v1/client/badges', readRateLimit, async (req: Request, res: Response) => {
    try {
      const [catalog, auth] = await Promise.all([
        listBadgeCatalog(db, {includeInactive: false, assetBaseUrl}),
        resolveLauncherAccessToken(db, req.header('Authorization')),
      ]);
      const purchasableBadges = catalog.filter((b) => b.isPurchasable);
      if (!auth) {
        sendJsonWithEtag(
          req,
          res,
          {authenticated: false, catalog, purchasableBadges},
          'public, max-age=120',
        );
        return;
      }
      const snapshot = await getLauncherSnapshot(
        db,
        auth.minecraftUuid,
        config.appUrl,
        null,
        assetBaseUrl,
      );
      const playerBadges =
        snapshot?.badges ?? (await resolveBadgesForMinecraftUuid(db, auth.minecraftUuid, {assetBaseUrl}));
      const equippedBadge = snapshot?.equippedBadge ?? playerBadges.find((b) => b.equipped) ?? null;
      sendJsonWithEtag(
        req,
        res,
        {
          authenticated: true,
          minecraftUuid: auth.minecraftUuid,
          catalog,
          purchasableBadges,
          equippedBadgeId: equippedBadge?.id ?? null,
          equippedBadge,
          playerBadges,
          badges: playerBadges,
        },
        'private, max-age=15',
        {Vary: 'Authorization'},
      );
    } catch (error) {
      console.error('Client badges error:', error);
      res.status(500).json({error: 'Unable to load badges.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get(
    '/api/v1/client/badges/equipped',
    readRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const auth = req.launcherAuth!;
        const playerBadges = await resolveBadgesForMinecraftUuid(db, auth.minecraftUuid, {
          assetBaseUrl,
        });
        const equippedBadge = playerBadges.find((b) => b.equipped) ?? null;
        res.setHeader('Cache-Control', 'private, max-age=15');
        res.setHeader('Vary', 'Authorization');
        res.json({
          badgeId: equippedBadge?.id ?? null,
          equippedBadgeId: equippedBadge?.id ?? null,
          badge: equippedBadge,
          equippedBadge,
          playerBadges,
          badges: playerBadges,
        });
      } catch (error) {
        console.error('Client get equipped badge error:', error);
        res.status(500).json({error: 'Unable to load equipped badge.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.patch(
    '/api/v1/client/badges/equipped',
    readRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {badgeId?: unknown};
        const rawBadgeId = body.badgeId;
        if (rawBadgeId !== null && typeof rawBadgeId !== 'string') {
          res.status(400).json({
            error: 'badgeId must be a badge string ID or null.',
            code: 'VALIDATION_ERROR',
            status: 400,
          });
          return;
        }
        const auth = req.launcherAuth!;
        const badgeId = typeof rawBadgeId === 'string' ? rawBadgeId.trim() : '';

        if (!badgeId) {
          const unequipRes = await unequipBadgeForMinecraftUuid(db, {
            minecraftUuid: auth.minecraftUuid,
            assetBaseUrl,
          });
          if (!unequipRes.ok) {
            res.status(unequipRes.status).json({
              error: unequipRes.error,
              code: 'UNEQUIP_FAILED',
              status: unequipRes.status,
            });
            return;
          }
          const snapshot = await getLauncherSnapshot(
            db,
            auth.minecraftUuid,
            config.appUrl,
            null,
            assetBaseUrl,
          );
          res.json({
            ok: true,
            badgeId: null,
            equippedBadgeId: null,
            badge: null,
            equippedBadge: null,
            playerBadges: unequipRes.badges,
            badges: unequipRes.badges,
            snapshot,
            account: snapshot,
          });
          return;
        }

        const result = await equipBadgeForMinecraftUuid(db, {
          minecraftUuid: auth.minecraftUuid,
          badgeId,
          assetBaseUrl,
        });
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            code: result.code,
            status: result.status,
          });
          return;
        }
        const snapshot = await getLauncherSnapshot(
          db,
          auth.minecraftUuid,
          config.appUrl,
          null,
          assetBaseUrl,
        );
        res.json({
          ok: true,
          badgeId: result.equippedBadge.id,
          equippedBadgeId: result.equippedBadge.id,
          badge: result.equippedBadge,
          equippedBadge: result.equippedBadge,
          playerBadges: result.badges,
          badges: result.badges,
          snapshot,
          account: snapshot,
        });
      } catch (error) {
        console.error('Client patch equipped badge error:', error);
        res.status(500).json({error: 'Unable to update equipped badge.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  const handleLauncherBadgeEquip = async (
    req: LauncherAuthedRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {badgeId?: unknown; equipped?: unknown};
      const badgeId = typeof body.badgeId === 'string' ? body.badgeId.trim() : '';
      if (body.equipped === false) {
        const unequipRes = await unequipBadgeForMinecraftUuid(db, {
          minecraftUuid: req.launcherAuth!.minecraftUuid,
          assetBaseUrl,
        });
        if (!unequipRes.ok) {
          res.status(unequipRes.status).json({
            error: unequipRes.error,
            code: 'UNEQUIP_FAILED',
            status: unequipRes.status,
          });
          return;
        }
        res.json({
          ok: true,
          badgeId: null,
          equippedBadgeId: null,
          equippedBadge: null,
          playerBadges: unequipRes.badges,
          badges: unequipRes.badges,
        });
        return;
      }
      if (!badgeId) {
        res.status(400).json({
          error: 'badgeId is required.',
          code: 'VALIDATION_ERROR',
          status: 400,
        });
        return;
      }
      const result = await equipBadgeForMinecraftUuid(db, {
        minecraftUuid: req.launcherAuth!.minecraftUuid,
        badgeId,
        assetBaseUrl,
      });
      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          code: result.code,
          status: result.status,
        });
        return;
      }
      res.json({
        ok: true,
        badgeId: result.equippedBadge.id,
        equippedBadgeId: result.equippedBadge.id,
        equippedBadge: result.equippedBadge,
        playerBadges: result.badges,
        badges: result.badges,
      });
    } catch (error) {
      console.error('Client badge equip error:', error);
      res.status(500).json({error: 'Unable to update equipped badge.', code: 'INTERNAL_ERROR', status: 500});
    }
  };

  app.post(
    '/api/v1/client/badges/equip',
    readRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    handleLauncherBadgeEquip,
  );
  app.patch(
    '/api/v1/client/badges/equip',
    readRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    handleLauncherBadgeEquip,
  );
  app.put(
    '/api/v1/client/badges/equip',
    readRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    handleLauncherBadgeEquip,
  );

  app.post(
    '/api/v1/client/badges/unequip',
    readRateLimit,
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const result = await unequipBadgeForMinecraftUuid(db, {
          minecraftUuid: req.launcherAuth!.minecraftUuid,
          assetBaseUrl,
        });
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            code: 'UNEQUIP_FAILED',
            status: result.status,
          });
          return;
        }
        res.json({
          ok: true,
          badgeId: null,
          equippedBadgeId: null,
          equippedBadge: null,
          playerBadges: result.badges,
          badges: result.badges,
        });
      } catch (error) {
        console.error('Client badge unequip error:', error);
        res.status(500).json({error: 'Unable to unequip badge.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // 4. Launcher Config & Mod Bootstrap / Lookup
  app.get('/api/v1/client/launcher/config', readRateLimit, async (req: Request, res: Response) => {
    try {
      const [announcements, featureState] = await Promise.all([
        listLauncherAnnouncements(db, {includeInactive: false}),
        getPublicFeatureState(db),
      ]);
      const payload = {
        platform: 'maple-backend-authority',
        apiVersion: '1.0.0',
        websiteUrl: config.appUrl,
        supportedMinecraftVersions: [
          '1.21.11',
          '1.21.10',
          '1.21.8',
          '1.21.5',
          '1.21.4',
          '1.21.3',
          '1.21.1',
          '1.20.6',
          '1.20.4',
          '1.20.1',
          '1.19.4',
          '1.18.2',
          '1.16.5',
          '1.8.9',
        ],
        auth: {
          exchangeEndpoint: '/api/v1/client/auth/exchange',
          pkceHandoffPath: '/auth/launcher-handoff',
          pkceAuthorizeEndpoint: '/api/v1/client/auth/pkce/authorize',
          pkceExchangeEndpoint: '/api/v1/client/auth/pkce/exchange',
          refreshEndpoint: '/api/v1/client/auth/refresh',
          modTokenEndpoint: '/api/v1/client/auth/mod-token',
        },
        store: {
          catalogEndpoint: '/api/v1/store/catalog',
          cosmeticsEndpoint: '/api/v1/client/cosmetics',
          badgesEndpoint: '/api/v1/client/badges',
        },
        assetDelivery: assetDeliveryDescriptor,
        announcements,
        features: featureState,
      };
      sendJsonWithEtag(req, res, payload, 'public, max-age=60');
    } catch (error) {
      console.error('Client launcher config error:', error);
      res.status(500).json({error: 'Unable to load launcher configuration.', code: 'INTERNAL_ERROR', status: 500});
    }
  });

  app.get(
    '/api/v1/client/mod/bootstrap',
    readRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const auth = req.launcherAuth!;
        const [snapshot, featureState] = await Promise.all([
          getLauncherSnapshot(db, auth.minecraftUuid, config.appUrl, null, assetBaseUrl),
          getPublicFeatureState(db),
        ]);
        if (!snapshot) {
          res.status(404).json({error: 'Player record not found.', code: 'NOT_FOUND', status: 404});
          return;
        }
        const flatFeatures: Record<string, boolean> = {};
        for (const [key, entry] of Object.entries(featureState.featureFlags)) {
          flatFeatures[key] = Boolean(entry.enabled);
        }
        const cacheableBootstrapState = {
          minecraftUuid: snapshot.minecraftUuid,
          username: snapshot.username,
          mapleVerified: true,
          tokenScope: auth.tokenScope,
          scopes: auth.scopes,
          rank: snapshot.rank,
          role: snapshot.role,
          primaryRole: snapshot.primaryRole,
          secondaryRoles: snapshot.secondaryRoles,
          mapleIcon: snapshot.mapleIcon,
          maplePlusActive: snapshot.maplePlus,
          maplePlus: {
            active: snapshot.maplePlus,
            indicator: snapshot.maplePlus ? '+Maple' : null,
            colorHex: snapshot.maplePlus ? '#EAB308' : null,
            grantsAdminPermissions: false,
            tier: snapshot.entitlement.tier,
            planId: snapshot.maplePlusPlanId,
            expiresAtIso: snapshot.maplePlusExpiresAtIso,
          },
          equippedBadgeId: snapshot.equippedBadge?.id ?? null,
          equippedBadge: snapshot.equippedBadge,
          badges: snapshot.equippedBadge ? [snapshot.equippedBadge] : [],
          approvedCdnHosts: assetDeliveryDescriptor.approvedCdnHosts,
          assetDelivery: assetDeliveryDescriptor,
          equippedCosmetics: snapshot.cosmetics
            .filter((c) => c.equipped)
            .map((c) => ({
              id: c.cosmeticId,
              kind: c.kind,
              name: c.name,
              textureUrl: c.textureUrl,
              previewUrl: c.previewUrl ?? null,
              thumbnailUrl: c.thumbnailUrl ?? c.previewUrl ?? null,
              ...(c.modelUrl
                ? {
                    modelFormat: c.modelFormat,
                    assetVersion: c.assetVersion,
                    modelUrl: c.modelUrl,
                    modelSha256: c.modelSha256,
                    textureSha256: c.textureSha256,
                  }
                : {}),
              ...(c.isAnimated !== undefined ? {isAnimated: c.isAnimated} : {}),
              ...(c.animationSpriteUrl ? {animationSpriteUrl: c.animationSpriteUrl} : {}),
              ...(c.animationSpriteSha256 ? {animationSpriteSha256: c.animationSpriteSha256} : {}),
              ...(c.animationMetadata ? {animationMetadata: c.animationMetadata} : {}),
              ...(c.storageBackend ? {storageBackend: c.storageBackend} : {}),
            })),
          features: flatFeatures,
          featureDetails: featureState,
        };
        const payload = {
          ...cacheableBootstrapState,
          syncedAtIso: snapshot.syncedAt,
        };
        sendJsonWithEtag(
          req,
          res,
          payload,
          'private, max-age=15',
          {Vary: 'Authorization'},
          cacheableBootstrapState,
        );
      } catch (error) {
        console.error('Client mod bootstrap error:', error);
        res.status(500).json({error: 'Unable to load mod bootstrap payload.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/mod/players/lookup',
    modLookupRateLimit,
    async (req: Request, res: Response) => {
      try {
        const launcherAuth = await resolveLauncherAccessToken(db, req.header('Authorization'));
        const webSession = !launcherAuth
          ? await resolveSession(db, req.cookies?.[SESSION_COOKIE_NAME] as string | undefined)
          : null;
        if (!launcherAuth && !webSession) {
          res.status(401).json({
            error: 'Valid Launcher or Mod Bearer token required.',
            code: 'UNAUTHORIZED',
            status: 401,
          });
          return;
        }

        const body = (req.body ?? {}) as {uuids?: unknown};
        if (!Array.isArray(body.uuids)) {
          res.status(400).json({error: 'uuids array is required.', code: 'VALIDATION_ERROR', status: 400});
          return;
        }
        // `verifiedUuids` are players Maple knows. `activeUuids` are those who are in game with Maple now, and only the game may ask.
        const [result, activeUuids] = await Promise.all([
          lookupVerifiedPlayersForMod(db, body.uuids, assetBaseUrl),
          launcherAuth ? listActiveClientUuids(db, body.uuids) : null,
        ]);
        res.json(activeUuids ? {...result, activeUuids} : result);
      } catch (error) {
        console.error('Client mod players lookup error:', error);
        res.status(500).json({error: 'Unable to look up verified players.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // Global presence. The player is the one the token was issued to after Mojang confirmed their Minecraft account; a UUID in the
  // body is ignored. No Maple account is needed, and no server address is accepted or stored.
  const withPresenceSession =
    (answer: (minecraftUuid: string, sessionId: string) => Promise<Record<string, unknown>>) =>
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const auth = req.launcherAuth!;
        if (auth.tokenScope !== 'mod') {
          res.status(403).json({
            error: 'Only a running game can report that it is in use.',
            code: 'INSUFFICIENT_SCOPE',
            status: 403,
          });
          return;
        }
        const sessionId = normalizePresenceSessionId((req.body as {sessionId?: unknown} | undefined)?.sessionId);
        if (!sessionId) {
          res.status(400).json({
            error: 'sessionId must be 32 lowercase hexadecimal characters.',
            code: 'VALIDATION_ERROR',
            status: 400,
          });
          return;
        }
        res.json({ok: true, ...(await answer(auth.minecraftUuid, sessionId))});
      } catch (error) {
        console.error('Client presence error:', error);
        res.status(500).json({error: 'Unable to update presence.', code: 'INTERNAL_ERROR', status: 500});
      }
    };

  app.post(
    '/api/v1/client/mod/presence',
    presenceRateLimit,
    requireLauncherAuth,
    withPresenceSession(async (minecraftUuid, sessionId) => ({
      ...(await reportClientPresence(db, minecraftUuid, sessionId)),
      heartbeatSeconds: CLIENT_PRESENCE_HEARTBEAT_SECONDS,
    })),
  );

  app.post(
    '/api/v1/client/mod/presence/end',
    presenceRateLimit,
    requireLauncherAuth,
    withPresenceSession(async (minecraftUuid, sessionId) => {
      await endClientPresence(db, minecraftUuid, sessionId);
      return {};
    }),
  );

  // 5. Public PII-Free Player Profile (with ETag & Cache-Control)
  app.get(
    ['/api/v1/players/:uuidOrUsername/profile', '/api/v1/client/players/:uuidOrUsername/profile'],
    publicProfileRateLimit,
    async (req: Request, res: Response) => {
      try {
        const key = paramStr(req.params.uuidOrUsername);
        const profile = await getPublicPlayerProfile(db, key, assetBaseUrl);
        if (!profile) {
          res.status(404).json({
            error: 'Player profile not found in Maple registry.',
            code: 'PLAYER_NOT_FOUND',
            status: 404,
          });
          return;
        }
        sendJsonWithEtag(req, res, profile, 'public, max-age=60');
      } catch (error) {
        console.error('Public player profile error:', error);
        res.status(500).json({error: 'Unable to load public player profile.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );
}
