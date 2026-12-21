import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {resolveSession} from '../services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {
  archiveStoreCosmetic,
  createStoreCosmetic,
  deleteStoreCosmetic,
  getStoreCosmeticById,
  getStoreCosmeticStorageStats,
  getStoreCosmeticSummaryByIdOrSlug,
  listStoreCosmetics,
  listStoreCosmeticSummaries,
  purchaseCosmeticBundleWithShards,
  purchaseStoreCosmeticWithShards,
  updateStoreCosmetic,
  updateStoreCosmeticPreviewImage,
  updateStoreCosmeticTexture,
} from '../services/cosmeticsRepo.ts';
import {listCosmeticBundles} from '../services/entitlementsRepo.ts';
import {resolveAssetBaseUrl} from '../services/cosmeticAssets.ts';
import {getSharedR2Client, type R2StorageClient} from '../services/r2Storage.ts';
import type {CosmeticAnimationMetadataDto} from '../../shared/bbmodel.ts';
import {
  CAPE_MAX_DIMENSION_PX,
  CAPE_MAX_FRAMES,
  CAPE_MAX_FRAME_TIME_MS,
  CAPE_MIN_FRAME_TIME_MS,
} from '../../shared/cape.ts';
import {
  bulkUpdateFeatureFlags,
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

function parseCapeMode(raw: unknown): 'auto' | 'static' | 'animated' | undefined {
  if (raw === 'static' || raw === 'animated' || raw === 'auto') return raw;
  return undefined;
}

function parseAnimationMetaInput(
  raw: unknown,
): {ok: true; value: CosmeticAnimationMetadataDto | null | undefined} | {ok: false; error: string} {
  if (raw === undefined) return {ok: true, value: undefined};
  if (raw === null) return {ok: true, value: null};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return {ok: false, error: 'animationMetadata must be an object or null.'};
  }
  const obj = raw as Record<string, unknown>;
  const frameTimeMsRaw = obj.frameTimeMs ?? 100;
  const frameTimeMs = Number(frameTimeMsRaw);
  if (
    !Number.isFinite(frameTimeMs) ||
    frameTimeMs < CAPE_MIN_FRAME_TIME_MS ||
    frameTimeMs > CAPE_MAX_FRAME_TIME_MS
  ) {
    return {
      ok: false,
      error: `animationMetadata.frameTimeMs must be between ${CAPE_MIN_FRAME_TIME_MS} and ${CAPE_MAX_FRAME_TIME_MS}.`,
    };
  }
  const frameWidth = Number(obj.frameWidth);
  const frameHeight = Number(obj.frameHeight);
  const frameCount = Number(obj.frameCount);
  if (!Number.isFinite(frameWidth) || !Number.isFinite(frameHeight) || !Number.isFinite(frameCount)) {
    return {
      ok: false,
      error: 'animationMetadata requires numeric frameWidth, frameHeight, and frameCount.',
    };
  }
  const fw = Math.round(frameWidth);
  const fh = Math.round(frameHeight);
  const fc = Math.round(frameCount);
  if (fw <= 0 || fw > CAPE_MAX_DIMENSION_PX || fh <= 0 || fh > CAPE_MAX_DIMENSION_PX) {
    return {
      ok: false,
      error: `animationMetadata frame dimensions must be between 1 and ${CAPE_MAX_DIMENSION_PX}px.`,
    };
  }
  if (fc < 2 || fc > CAPE_MAX_FRAMES) {
    return {
      ok: false,
      error: `animationMetadata.frameCount must be between 2 and ${CAPE_MAX_FRAMES}.`,
    };
  }
  let frameDelaysMs: number[] | undefined;
  if (obj.frameDelaysMs !== undefined) {
    if (!Array.isArray(obj.frameDelaysMs) || obj.frameDelaysMs.length !== fc) {
      return {
        ok: false,
        error: `animationMetadata.frameDelaysMs must be an array of ${fc} numbers matching frameCount.`,
      };
    }
    const cleaned: number[] = [];
    for (const rawDelay of obj.frameDelaysMs) {
      const d = Number(rawDelay);
      if (!Number.isFinite(d) || d < CAPE_MIN_FRAME_TIME_MS || d > CAPE_MAX_FRAME_TIME_MS) {
        return {
          ok: false,
          error: `Each entry in animationMetadata.frameDelaysMs must be between ${CAPE_MIN_FRAME_TIME_MS} and ${CAPE_MAX_FRAME_TIME_MS}.`,
        };
      }
      cleaned.push(Math.round(d));
    }
    frameDelaysMs = cleaned;
  }
  return {
    ok: true,
    value: {
      frameWidth: fw,
      frameHeight: fh,
      frameCount: fc,
      frameTimeMs: Math.round(frameTimeMs),
      ...(frameDelaysMs ? {frameDelaysMs} : {}),
      loop: obj.loop !== false,
    },
  };
}

export function registerCosmeticsRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    r2Client?: R2StorageClient;
  },
): void {
  const {config, db, csrfMiddleware} = deps;
  const r2Client = deps.r2Client ?? getSharedR2Client(config);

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
      res.status(403).json({error: 'Admin or Staff authorization required to update sections or features.'});
      return;
    }
    next();
  }

  // Public feature visibility & section beta state for all guests & logged-in players
  app.get('/api/v1/features', async (_req: Request, res: Response) => {
    try {
      const state = await getPublicFeatureState(db);
      res.json(state);
    } catch (error) {
      console.error('Public features error:', error);
      res.status(500).json({error: 'Unable to load feature flags.'});
    }
  });

  // Public storefront cosmetics endpoint (part of Store, controlled by Store · Cosmetics flag)
  app.get('/api/v1/store/cosmetics', async (req: Request, res: Response) => {
    try {
      const cosmeticsEnabled = await isFeatureEnabled(db, COSMETICS_SHOWCASE_FLAG_KEY);
      if (!cosmeticsEnabled) {
        res.setHeader('Cache-Control', 'public, max-age=30');
        res.json({cosmetics: [], bundles: [], enabled: false, betaEnabled: false});
        return;
      }
      const assetBaseUrl = resolveAssetBaseUrl(config);
      const summaryOnly = req.query.summary === 'true' || req.query.summary === '1' || req.query.light === 'true';
      const [cosmetics, bundles] = await Promise.all([
        summaryOnly
          ? listStoreCosmeticSummaries(db, {assetBaseUrl})
          : listStoreCosmetics(db, {includeUnpublished: false, assetBaseUrl}),
        listCosmeticBundles(db, {includeInactive: false}),
      ]);
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      res.json({cosmetics, bundles, enabled: true, betaEnabled: true, summary: summaryOnly});
    } catch (error) {
      console.error('Public store cosmetics error:', error);
      res.status(500).json({error: 'Unable to load cosmetics catalog.'});
    }
  });

  // Public single-item cosmetic detail endpoint for direct product URLs
  app.get('/api/v1/store/cosmetics/:idOrSlug', async (req: Request, res: Response) => {
    try {
      const cosmeticsEnabled = await isFeatureEnabled(db, COSMETICS_SHOWCASE_FLAG_KEY);
      if (!cosmeticsEnabled) {
        res.setHeader('Cache-Control', 'public, max-age=30');
        res.status(404).json({error: 'Cosmetic item not available.', enabled: false});
        return;
      }
      const idOrSlug = paramStr(req.params.idOrSlug).trim();
      if (!idOrSlug || idOrSlug.length > 96) {
        res.status(400).json({error: 'Invalid cosmetic identifier.'});
        return;
      }
      const includeModel = req.query.includeModel === 'true' || req.query.includeModel === '1';
      const assetBaseUrl = resolveAssetBaseUrl(config);
      const item = includeModel
        ? await getStoreCosmeticById(db, idOrSlug, {
            includeUnpublished: false,
            includeArchived: false,
            assetBaseUrl,
          })
        : await getStoreCosmeticSummaryByIdOrSlug(db, idOrSlug, {
            assetBaseUrl,
          });
      if (!item) {
        res.status(404).json({error: 'Cosmetic item not found.'});
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      res.json({cosmetic: item, enabled: true});
    } catch (error) {
      console.error('Public store cosmetic detail error:', error);
      res.status(500).json({error: 'Unable to load cosmetic details.'});
    }
  });

  // Unlock / buy a store cosmetic using Maple Leaf's balance
  app.post(
    '/api/v1/store/cosmetics/:id/purchase',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const cosmeticsEnabled = await isFeatureEnabled(db, COSMETICS_SHOWCASE_FLAG_KEY);
        if (!cosmeticsEnabled) {
          res.status(403).json({
            error: 'Store Cosmetics are currently turned off by Maple administrators.',
          });
          return;
        }
        const result = await purchaseStoreCosmeticWithShards(
          db,
          req.mapleSession!.account,
          paramStr(req.params.id),
          resolveAssetBaseUrl(config),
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

  // Unlock / buy a cosmetic bundle using Maple Leaf's balance
  app.post(
    '/api/v1/store/cosmetics/bundles/:id/purchase',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const cosmeticsEnabled = await isFeatureEnabled(db, COSMETICS_SHOWCASE_FLAG_KEY);
        if (!cosmeticsEnabled) {
          res.status(403).json({
            error: 'Store Cosmetics are currently turned off by Maple administrators.',
          });
          return;
        }
        const result = await purchaseCosmeticBundleWithShards(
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
          bundleId: result.bundleId,
          cosmeticIds: result.cosmeticIds,
          newBalance: result.newBalance,
          message: result.message,
        });
      } catch (error) {
        console.error('Store cosmetic bundle purchase error:', error);
        res.status(500).json({error: 'Unable to complete bundle unlock.'});
      }
    },
  );

  // Staff Panel website sections & features management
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
        res.status(500).json({error: 'Unable to load website sections and features.'});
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
            kind: body.kind === 'feature' ? 'feature' : 'section',
            sortOrder: body.sortOrder !== undefined ? Number(body.sortOrder) : undefined,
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
        res.status(500).json({error: 'Unable to create entry.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/features/bulk',
    csrfMiddleware,
    requireSession,
    requireFeatureAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const keys = Array.isArray(body.keys)
          ? body.keys.filter((k): k is string => typeof k === 'string')
          : [];
        const result = await bulkUpdateFeatureFlags(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          keys,
          {
            ...(typeof body.isBeta === 'boolean' ? {isBeta: body.isBeta} : {}),
            ...(typeof body.isEnabled === 'boolean' ? {isEnabled: body.isEnabled} : {}),
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({features: result.updated});
      } catch (error) {
        console.error('Staff bulk feature flag error:', error);
        res.status(500).json({error: 'Unable to update selected sections or features.'});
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
            ...(body.kind === 'section' || body.kind === 'feature' ? {kind: body.kind} : {}),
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
        res.status(500).json({error: 'Unable to update section or feature.'});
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
        res.status(500).json({error: 'Unable to delete entry.'});
      }
    },
  );

  // Staff Panel cosmetics management (model upload, price & description edit, publish, delete)
  app.get(
    '/api/v1/staff/cosmetics',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const includeArchived = req.query.includeArchived !== 'false';
        const cosmetics = await listStoreCosmetics(db, {
          includeUnpublished: true,
          includeArchived,
          assetBaseUrl: resolveAssetBaseUrl(config),
        });
        res.json({cosmetics});
      } catch (error) {
        console.error('Staff cosmetics list error:', error);
        res.status(500).json({error: 'Unable to load store cosmetics.'});
      }
    },
  );

  // Staff Panel R2 storage status (non-secret booleans + counts)
  app.get(
    '/api/v1/staff/cosmetics/storage-status',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const stats = await getStoreCosmeticStorageStats(db);
        res.json({
          r2Configured: Boolean(config.r2?.configured),
          r2PublicDeliveryConfigured: Boolean(config.r2?.publicDeliveryConfigured),
          publicBaseHost: (() => {
            if (!config.r2?.publicBaseUrl) return null;
            try {
              return new URL(config.r2.publicBaseUrl).hostname;
            } catch {
              return null;
            }
          })(),
          counts: stats,
        });
      } catch (error) {
        console.error('Staff cosmetic storage status error:', error);
        res.status(500).json({error: 'Unable to load storage status.'});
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
        const parsedAnim = parseAnimationMetaInput(body.animationMetadata);
        if (!parsedAnim.ok) {
          res.status(400).json({error: parsedAnim.error});
          return;
        }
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
            capeImageData:
              typeof body.capeImageData === 'string' || body.capeImageData === null
                ? body.capeImageData
                : undefined,
            capeFilename:
              typeof body.capeFilename === 'string' ? body.capeFilename : undefined,
            capeMode: parseCapeMode(body.capeMode),
            previewImageData:
              typeof body.previewImageData === 'string' || body.previewImageData === null
                ? body.previewImageData
                : undefined,
            thumbnailImageData:
              typeof body.thumbnailImageData === 'string' || body.thumbnailImageData === null
                ? body.thumbnailImageData
                : undefined,
            animationMetadata: parsedAnim.value,
            compatibility:
              typeof body.compatibility === 'string' ? body.compatibility : '1.8.9 – 1.21.4+',
            tebexPackageId: typeof body.tebexPackageId === 'string' ? body.tebexPackageId : null,
            isPublished: body.isPublished !== false,
            sortOrder: body.sortOrder !== undefined ? Number(body.sortOrder) : 50,
            assetBaseUrl: resolveAssetBaseUrl(config),
            r2Client,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({
          cosmetic: result.cosmetic,
          ...(result.assetWarnings ? {assetWarnings: result.assetWarnings} : {}),
        });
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
        const parsedAnim = parseAnimationMetaInput(body.animationMetadata);
        if (!parsedAnim.ok) {
          res.status(400).json({error: parsedAnim.error});
          return;
        }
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
            ...(body.capeImageData !== undefined
              ? {
                  capeImageData:
                    typeof body.capeImageData === 'string' ? body.capeImageData : null,
                }
              : {}),
            ...(typeof body.capeFilename === 'string'
              ? {capeFilename: body.capeFilename}
              : {}),
            ...(body.capeMode !== undefined ? {capeMode: parseCapeMode(body.capeMode)} : {}),
            ...(body.previewImageData !== undefined
              ? {
                  previewImageData:
                    typeof body.previewImageData === 'string' ? body.previewImageData : null,
                }
              : {}),
            ...(body.thumbnailImageData !== undefined
              ? {
                  thumbnailImageData:
                    typeof body.thumbnailImageData === 'string' ? body.thumbnailImageData : null,
                }
              : {}),
            ...(body.animationMetadata !== undefined
              ? {animationMetadata: parsedAnim.value}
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
            ...(typeof body.isArchived === 'boolean' ? {isArchived: body.isArchived} : {}),
            ...(body.sortOrder !== undefined ? {sortOrder: Number(body.sortOrder)} : {}),
            assetBaseUrl: resolveAssetBaseUrl(config),
            r2Client,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          cosmetic: result.cosmetic,
          ...(result.assetWarnings ? {assetWarnings: result.assetWarnings} : {}),
        });
      } catch (error) {
        console.error('Staff update cosmetic error:', error);
        res.status(500).json({error: 'Unable to update store cosmetic.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/cosmetics/:id/archive',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const archive = req.body?.archive !== false;
        const result = await archiveStoreCosmetic(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          archive,
          resolveAssetBaseUrl(config),
          r2Client,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          cosmetic: result.cosmetic,
          ...(result.assetWarnings ? {assetWarnings: result.assetWarnings} : {}),
        });
      } catch (error) {
        console.error('Staff archive cosmetic error:', error);
        res.status(500).json({error: 'Unable to update cosmetic archive status.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/cosmetics/:id/texture',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          textureIndex?: unknown;
          name?: unknown;
          dataUri?: unknown;
          capeMode?: unknown;
          animationMetadata?: unknown;
        };
        const parsedAnim = parseAnimationMetaInput(body.animationMetadata);
        if (!parsedAnim.ok) {
          res.status(400).json({error: parsedAnim.error});
          return;
        }
        const result = await updateStoreCosmeticTexture(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          {
            textureIndex:
              typeof body.textureIndex === 'number' ? body.textureIndex : undefined,
            name: typeof body.name === 'string' ? body.name : undefined,
            dataUri: typeof body.dataUri === 'string' ? body.dataUri : '',
            capeMode: parseCapeMode(body.capeMode),
            animationMetadata: parsedAnim.value,
            assetBaseUrl: resolveAssetBaseUrl(config),
            r2Client,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          cosmetic: result.cosmetic,
          ...(result.assetWarnings ? {assetWarnings: result.assetWarnings} : {}),
        });
      } catch (error) {
        console.error('Staff update cosmetic texture error:', error);
        res.status(500).json({error: 'Unable to update cosmetic texture.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/cosmetics/:id/preview',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {dataUri?: unknown; thumbnailDataUri?: unknown};
        const result = await updateStoreCosmeticPreviewImage(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          {
            dataUri: typeof body.dataUri === 'string' ? body.dataUri : null,
            thumbnailDataUri:
              typeof body.thumbnailDataUri === 'string' || body.thumbnailDataUri === null
                ? body.thumbnailDataUri
                : undefined,
            assetBaseUrl: resolveAssetBaseUrl(config),
            r2Client,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          cosmetic: result.cosmetic,
          ...(result.assetWarnings ? {assetWarnings: result.assetWarnings} : {}),
        });
      } catch (error) {
        console.error('Staff update cosmetic preview error:', error);
        res.status(500).json({error: 'Unable to update cosmetic preview image.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/cosmetics/:id/thumbnail',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {dataUri?: unknown};
        const result = await updateStoreCosmetic(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          {
            thumbnailImageData: typeof body.dataUri === 'string' ? body.dataUri : null,
            assetBaseUrl: resolveAssetBaseUrl(config),
            r2Client,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          cosmetic: result.cosmetic,
          ...(result.assetWarnings ? {assetWarnings: result.assetWarnings} : {}),
        });
      } catch (error) {
        console.error('Staff update cosmetic thumbnail error:', error);
        res.status(500).json({error: 'Unable to update cosmetic thumbnail.'});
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
          r2Client,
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
