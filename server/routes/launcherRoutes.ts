import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {resolveSession} from '../services/accountRepo.ts';
import {
  equipCosmeticFromLauncher,
  exchangeMinecraftSession,
  getLauncherSnapshot,
  getLauncherSyncedSettings,
  listLauncherPunishments,
  listLauncherTransactions,
  lookupVerifiedPlayersForMod,
  mintModTokenFromLauncherSession,
  refreshLauncherSession,
  resolveLauncherAccessToken,
  revokeLauncherSession,
  updateLauncherSyncedSettings,
  type LauncherAuthContext,
} from '../services/launcherRepo.ts';
import {resolveAssetBaseUrl} from '../services/cosmeticAssets.ts';
import {recordLauncherStreakOpen} from '../services/dashboardOverviewRepo.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';

export interface LauncherAuthedRequest extends Request {
  launcherAuth?: LauncherAuthContext;
}

function getClientIp(req: Request): string | null {
  return req.ip || req.socket?.remoteAddress || null;
}

export function createRequireLauncherAuthMiddleware(db: MapleDatabase) {
  return async (
    req: LauncherAuthedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const auth = await resolveLauncherAccessToken(db, req.header('Authorization'));
      if (!auth) {
        res.status(401).json({
          error: 'Launcher authentication required or access token expired.',
          code: 'UNAUTHORIZED',
          status: 401,
        });
        return;
      }
      req.launcherAuth = auth;
      next();
    } catch (error) {
      console.error('Launcher auth middleware error:', error);
      res.status(500).json({error: 'Unable to validate launcher session.', code: 'INTERNAL_ERROR', status: 500});
    }
  };
}

export function requireFullLauncherScope(
  req: LauncherAuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (req.launcherAuth?.tokenScope !== 'launcher') {
    res.status(403).json({
      error: 'Mod tokens are read-only; a full Maple Launcher session token is required for this endpoint.',
      code: 'INSUFFICIENT_SCOPE',
      status: 403,
    });
    return;
  }
  next();
}

export function registerLauncherRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware?: (req: Request, res: Response, next: NextFunction) => void;
    minecraftFetch?: typeof fetch;
  },
): void {
  const {config, db, csrfMiddleware, minecraftFetch} = deps;
  const requireLauncherAuth = createRequireLauncherAuthMiddleware(db);

  const authRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    keyPrefix: 'maple-launcher-auth',
  });

  const modLookupRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 90,
    keyPrefix: 'maple-mod-verified-lookup',
  });

  app.post('/api/v1/launcher/auth/exchange', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        minecraftAccessToken?: unknown;
        deviceLabel?: unknown;
      };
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

      const assetBaseUrl = resolveAssetBaseUrl(config);
      const result = await exchangeMinecraftSession(db, {
        minecraftAccessToken,
        deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
        ipAddress: getClientIp(req),
        websiteUrl: config.appUrl,
        assetBaseUrl,
        fetchImpl: minecraftFetch,
      });

      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          code:
            result.status === 401
              ? 'UNAUTHORIZED'
              : result.status === 403
                ? 'FORBIDDEN'
                : 'EXCHANGE_FAILED',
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
      console.error('Launcher auth exchange error:', error);
      res.status(500).json({
        error: 'Unable to complete launcher authentication exchange.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
    }
  });

  app.post('/api/v1/launcher/auth/refresh', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {refreshToken?: unknown};
      const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken : '';
      if (!refreshToken.trim()) {
        res.status(400).json({
          error: 'refreshToken is required.',
          code: 'VALIDATION_ERROR',
          status: 400,
        });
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
          code: result.code,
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
      console.error('Launcher auth refresh error:', error);
      res.status(500).json({
        error: 'Unable to refresh launcher session.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
    }
  });

  app.post('/api/v1/launcher/auth/revoke', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        refreshToken?: unknown;
        revokeAll?: unknown;
      };
      const authHeader = req.header('Authorization') ?? '';
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      const accessToken = match?.[1]?.trim() ?? null;
      const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken : null;

      if (!accessToken && !refreshToken) {
        res.status(400).json({
          error: 'Provide a launcher Bearer token or refreshToken to revoke.',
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
      console.error('Launcher auth revoke error:', error);
      res.status(500).json({
        error: 'Unable to revoke launcher session.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
    }
  });

  app.post(
    '/api/v1/launcher/auth/mod-token',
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
        console.error('Launcher mod-token mint error:', error);
        res.status(500).json({error: 'Unable to mint scoped mod token.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/launcher/me',
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        if (req.launcherAuth!.tokenScope === 'launcher') {
          await recordLauncherStreakOpen(db, {
            minecraftUuid: req.launcherAuth!.minecraftUuid,
            userId: req.launcherAuth!.linkedUserId,
          }).catch(() => null);
        }
        const snapshot = await getLauncherSnapshot(
          db,
          req.launcherAuth!.minecraftUuid,
          config.appUrl,
          null,
          resolveAssetBaseUrl(config),
        );
        if (!snapshot) {
          res.status(404).json({
            error: 'Launcher entitlement profile not found.',
            code: 'NOT_FOUND',
            status: 404,
          });
          return;
        }
        res.json({
          account: snapshot,
          snapshot,
        });
      } catch (error) {
        console.error('Launcher me error:', error);
        res.status(500).json({
          error: 'Unable to load launcher entitlements.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );

  app.get(
    '/api/v1/launcher/transactions',
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const result = await listLauncherTransactions(db, req.launcherAuth!.minecraftUuid);
        res.json(result);
      } catch (error) {
        console.error('Launcher transactions error:', error);
        res.status(500).json({
          error: 'Unable to load launcher transaction history.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );

  const handleCosmeticEquip = async (req: LauncherAuthedRequest, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {cosmeticId?: unknown; equipped?: unknown};
      const cosmeticId = typeof body.cosmeticId === 'string' ? body.cosmeticId.trim() : '';
      if (!cosmeticId) {
        res.status(400).json({
          error: 'cosmeticId is required.',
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
        resolveAssetBaseUrl(config),
      );
      res.json({ok: true, account: snapshot, snapshot});
    } catch (error) {
      console.error('Launcher cosmetic equip error:', error);
      res.status(500).json({
        error: 'Unable to update equipped cosmetic.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
    }
  };

  app.post('/api/v1/launcher/cosmetics/equip', requireLauncherAuth, requireFullLauncherScope, handleCosmeticEquip);
  app.patch('/api/v1/launcher/cosmetics/equip', requireLauncherAuth, requireFullLauncherScope, handleCosmeticEquip);

  app.get(
    '/api/v1/launcher/settings',
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const settings = await getLauncherSyncedSettings(db, req.launcherAuth!.minecraftUuid);
        if (!settings) {
          res.status(404).json({
            error: 'Launcher entitlement profile not found.',
            code: 'NOT_FOUND',
            status: 404,
          });
          return;
        }
        res.json({settings});
      } catch (error) {
        console.error('Launcher get settings error:', error);
        res.status(500).json({
          error: 'Unable to load launcher settings.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );

  app.put(
    '/api/v1/launcher/settings',
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          reduceMotion?: unknown;
          performancePackChoice?: unknown;
        };
        const result = await updateLauncherSyncedSettings(
          db,
          req.launcherAuth!.minecraftUuid,
          body,
        );
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            code: result.status === 400 ? 'VALIDATION_ERROR' : 'SETTINGS_UPDATE_FAILED',
            status: result.status,
          });
          return;
        }
        const snapshot = await getLauncherSnapshot(
          db,
          req.launcherAuth!.minecraftUuid,
          config.appUrl,
          null,
          resolveAssetBaseUrl(config),
        );
        res.json({ok: true, settings: result.settings, account: snapshot, snapshot});
      } catch (error) {
        console.error('Launcher settings error:', error);
        res.status(500).json({
          error: 'Unable to sync launcher settings.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );

  app.get(
    '/api/v1/launcher/punishments',
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const punishments = await listLauncherPunishments(db, req.launcherAuth!.minecraftUuid);
        res.json({
          minecraftUuid: req.launcherAuth!.minecraftUuid,
          punishments,
        });
      } catch (error) {
        console.error('Launcher punishments error:', error);
        res.status(500).json({
          error: 'Unable to load player punishments.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );

  app.get(
    '/api/v1/launcher/auth/discord-link-url',
    requireLauncherAuth,
    requireFullLauncherScope,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const auth = req.launcherAuth!;
        if (!auth.linkedUserId) {
          res.status(409).json({
            linkedMapleAccount: false,
            code: 'MAPLE_ACCOUNT_LINK_REQUIRED',
            status: 409,
            websiteUrl: `${config.appUrl}/account`,
            error:
              'Link your Microsoft/Minecraft account to a Maple Account on the website before linking Discord.',
          });
          return;
        }
        res.json({
          linkedMapleAccount: true,
          mapleAccountCompleted: auth.linkedAccountCompleted,
          authorizeUrl: `${config.appUrl}/account/connections`,
          url: `${config.appUrl}/account/connections`,
        });
      } catch (error) {
        console.error('Launcher discord-link-url error:', error);
        res.status(500).json({
          error: 'Unable to resolve Discord link URL.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );

  app.post(
    '/api/v1/mod/verified-players',
    modLookupRateLimit,
    (req: Request, res: Response, next: NextFunction) => {
      const auth = req.header('Authorization') ?? '';
      if (/^Bearer\s+mpl_(la|md)_/i.test(auth.trim())) {
        next();
        return;
      }
      if (csrfMiddleware) {
        csrfMiddleware(req, res, next);
        return;
      }
      next();
    },
    async (req: Request, res: Response) => {
      try {
        const launcherAuth = await resolveLauncherAccessToken(db, req.header('Authorization'));
        const webSession = !launcherAuth
          ? await resolveSession(db, req.cookies?.[SESSION_COOKIE_NAME] as string | undefined)
          : null;

        if (!launcherAuth && !webSession) {
          res.status(401).json({
            error: 'Valid launcher token or authenticated Maple session required.',
            code: 'UNAUTHORIZED',
            status: 401,
          });
          return;
        }

        const body = (req.body ?? {}) as {uuids?: unknown};
        if (!Array.isArray(body.uuids)) {
          res.status(400).json({
            error: 'uuids array is required.',
            code: 'VALIDATION_ERROR',
            status: 400,
          });
          return;
        }

        const result = await lookupVerifiedPlayersForMod(
          db,
          body.uuids,
          resolveAssetBaseUrl(config),
        );
        res.json(result);
      } catch (error) {
        console.error('Mod verified-players lookup error:', error);
        res.status(500).json({
          error: 'Unable to look up verified Maple players.',
          code: 'INTERNAL_ERROR',
          status: 500,
        });
      }
    },
  );
}
