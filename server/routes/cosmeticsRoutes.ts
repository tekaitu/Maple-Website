import crypto from 'node:crypto';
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
  getStoreCosmeticPreviewImage,
  getStoreCosmeticR2Pointers,
  getStoreCosmeticStorageStats,
  getStoreCosmeticSummaryByIdOrSlug,
  giftStoreCosmeticWithShards,
  listAccountCosmeticGifts,
  listStoreCosmetics,
  listStoreCosmeticSummaries,
  lookupGiftRecipient,
  purchaseCosmeticBundleWithShards,
  purchaseStoreCosmeticWithShards,
  updateStoreCosmetic,
  updateStoreCosmeticPreviewImage,
  updateStoreCosmeticTexture,
} from '../services/cosmeticsRepo.ts';
import {listCosmeticBundles} from '../services/entitlementsRepo.ts';
import {
  decodeDataUriTexture,
  resolveAssetBaseUrl,
  serializeBbmodelAsset,
} from '../services/cosmeticAssets.ts';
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
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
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

  function applyPublicStoreAssetHeaders(
    res: Response,
    opts: {
      sha256: string;
      requestedVersion: string;
      storageBackend: string;
      modelFormat?: string;
    },
  ): {etag: string} {
    const versionTag = opts.sha256.slice(0, 12);
    const etag = `"${opts.sha256.slice(0, 24)}"`;
    const cacheControl =
      opts.requestedVersion &&
      (opts.requestedVersion === versionTag || opts.requestedVersion === opts.sha256)
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=60, stale-while-revalidate=300';
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('ETag', etag);
    res.setHeader('X-Maple-Asset-Sha256', opts.sha256);
    res.setHeader('X-Maple-Asset-Version', versionTag);
    res.setHeader('X-Maple-Storage-Backend', opts.storageBackend);
    if (opts.modelFormat) {
      res.setHeader('X-Maple-Model-Format', opts.modelFormat);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'If-None-Match');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'ETag, X-Maple-Asset-Sha256, X-Maple-Asset-Version, X-Maple-Model-Format, X-Maple-Storage-Backend',
    );
    return {etag};
  }

  function isStoreAssetNotModified(req: Request, etag: string): boolean {
    const ifNoneMatch = req.header('If-None-Match');
    return Boolean(ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag));
  }

  async function tryServePublicStoreAssetFromR2(
    req: Request,
    res: Response,
    opts: {
      storageKey: string | null | undefined;
      sha256: string | null | undefined;
      fallbackContentType: string;
      modelFormat?: string;
    },
  ): Promise<boolean> {
    if (!r2Client?.configured || !opts.storageKey) return false;
    const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';

    if (opts.sha256) {
      const etag = `"${opts.sha256.slice(0, 24)}"`;
      if (isStoreAssetNotModified(req, etag)) {
        applyPublicStoreAssetHeaders(res, {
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
    const {etag} = applyPublicStoreAssetHeaders(res, {
      sha256,
      requestedVersion,
      storageBackend: 'r2',
      modelFormat: opts.modelFormat,
    });
    if (isStoreAssetNotModified(req, etag)) {
      res.status(304).end();
      return true;
    }
    res.status(200).type(fetched.contentType || opts.fallbackContentType).send(fetched.body);
    return true;
  }

  async function ensurePublishedStoreAssetPointers(idOrSlug: string, res: Response) {
    const cosmeticsEnabled = await isFeatureEnabled(db, COSMETICS_SHOWCASE_FLAG_KEY);
    if (!cosmeticsEnabled) {
      res.setHeader('Cache-Control', 'public, max-age=30');
      res.status(404).json({error: 'Cosmetic item not available.', code: 'NOT_FOUND', status: 404});
      return {ok: false as const};
    }
    if (!idOrSlug || idOrSlug.length > 96) {
      res.status(400).json({error: 'Invalid cosmetic identifier.', code: 'VALIDATION_ERROR', status: 400});
      return {ok: false as const};
    }
    const pointers = await getStoreCosmeticR2Pointers(db, idOrSlug);
    if (pointers && (!pointers.isPublished || pointers.isArchived)) {
      res.status(404).json({error: 'Cosmetic asset not found.', code: 'NOT_FOUND', status: 404});
      return {ok: false as const};
    }
    return {ok: true as const, pointers};
  }

  // Public same-origin Store asset proxy routes (published, non-archived items only).
  // Streams R2 objects server-side with database fallback so browsers work cleanly even when
  // an external CDN custom domain lacks CORS headers or blocks preflight requests.
  app.get('/api/v1/store/cosmetics/:idOrSlug/assets/sprite', async (req: Request, res: Response) => {
    try {
      const idOrSlug = paramStr(req.params.idOrSlug).trim();
      const gate = await ensurePublishedStoreAssetPointers(idOrSlug, res);
      if (!gate.ok) return;
      if (gate.pointers?.animationSpriteStorageKey) {
        const served = await tryServePublicStoreAssetFromR2(req, res, {
          storageKey: gate.pointers.animationSpriteStorageKey,
          sha256: gate.pointers.animationSpriteSha256,
          fallbackContentType: 'image/png',
        });
        if (served) return;
      }

      const assetBaseUrl = resolveAssetBaseUrl(config);
      const cosmetic = await getStoreCosmeticById(db, idOrSlug, {
        includeUnpublished: false,
        includeArchived: false,
        assetBaseUrl,
      });
      if (!cosmetic) {
        res.status(404).json({error: 'Cosmetic sprite not found.', code: 'NOT_FOUND', status: 404});
        return;
      }
      const decoded = decodeDataUriTexture(cosmetic.bbmodel.textures[0]?.source);
      if (!decoded) {
        res.status(404).json({
          error: 'Cosmetic animation sprite is not available.',
          code: 'SPRITE_NOT_FOUND',
          status: 404,
        });
        return;
      }
      const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
      const {etag} = applyPublicStoreAssetHeaders(res, {
        sha256: decoded.sha256,
        requestedVersion,
        storageBackend: 'database',
      });
      if (isStoreAssetNotModified(req, etag)) {
        res.status(304).end();
        return;
      }
      res.status(200).type(decoded.contentType).send(decoded.buffer);
    } catch (error) {
      console.error('Public store cosmetic sprite asset error:', error);
      res.status(500).json({error: 'Unable to load cosmetic sprite.'});
    }
  });

  app.get(
    '/api/v1/store/cosmetics/:idOrSlug/assets/textures/:textureIndex',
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
        const idOrSlug = paramStr(req.params.idOrSlug).trim();
        const gate = await ensurePublishedStoreAssetPointers(idOrSlug, res);
        if (!gate.ok) return;

        if (gate.pointers?.texturesManifestJson) {
          try {
            const manifest = JSON.parse(gate.pointers.texturesManifestJson) as Array<{
              index?: number;
              storageKey?: string | null;
              sha256?: string | null;
              contentType?: string | null;
            }>;
            const entry = manifest.find((t) => t.index === index);
            if (entry?.storageKey) {
              const served = await tryServePublicStoreAssetFromR2(req, res, {
                storageKey: entry.storageKey,
                sha256: entry.sha256,
                fallbackContentType: entry.contentType || 'image/png',
              });
              if (served) return;
            }
          } catch {
            // fall through to DB fallback
          }
        }

        const assetBaseUrl = resolveAssetBaseUrl(config);
        const cosmetic = await getStoreCosmeticById(db, idOrSlug, {
          includeUnpublished: false,
          includeArchived: false,
          assetBaseUrl,
        });
        if (!cosmetic) {
          res.status(404).json({error: 'Cosmetic texture not found.', code: 'NOT_FOUND', status: 404});
          return;
        }
        const decoded = decodeDataUriTexture(cosmetic.bbmodel.textures[index]?.source);
        if (!decoded) {
          res.status(404).json({
            error: 'Requested texture index does not contain an image payload.',
            code: 'TEXTURE_NOT_FOUND',
            status: 404,
          });
          return;
        }
        const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
        const {etag} = applyPublicStoreAssetHeaders(res, {
          sha256: decoded.sha256,
          requestedVersion,
          storageBackend: 'database',
        });
        if (isStoreAssetNotModified(req, etag)) {
          res.status(304).end();
          return;
        }
        res.status(200).type(decoded.contentType).send(decoded.buffer);
      } catch (error) {
        console.error('Public store cosmetic texture asset error:', error);
        res.status(500).json({error: 'Unable to load cosmetic texture.'});
      }
    },
  );

  app.get('/api/v1/store/cosmetics/:idOrSlug/assets/model', async (req: Request, res: Response) => {
    try {
      const idOrSlug = paramStr(req.params.idOrSlug).trim();
      const gate = await ensurePublishedStoreAssetPointers(idOrSlug, res);
      if (!gate.ok) return;
      if (gate.pointers?.modelStorageKey) {
        const served = await tryServePublicStoreAssetFromR2(req, res, {
          storageKey: gate.pointers.modelStorageKey,
          sha256: gate.pointers.modelSha256,
          fallbackContentType: 'application/json; charset=utf-8',
          modelFormat: 'bbmodel',
        });
        if (served) return;
      }

      const assetBaseUrl = resolveAssetBaseUrl(config);
      const cosmetic = await getStoreCosmeticById(db, idOrSlug, {
        includeUnpublished: false,
        includeArchived: false,
        assetBaseUrl,
      });
      if (!cosmetic) {
        res.status(404).json({error: 'Cosmetic model not found.', code: 'NOT_FOUND', status: 404});
        return;
      }
      const {json, sha256} = serializeBbmodelAsset(cosmetic.bbmodel);
      const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
      const {etag} = applyPublicStoreAssetHeaders(res, {
        sha256,
        requestedVersion,
        storageBackend: 'database',
        modelFormat: 'bbmodel',
      });
      if (isStoreAssetNotModified(req, etag)) {
        res.status(304).end();
        return;
      }
      res.status(200).type('application/json; charset=utf-8').send(json);
    } catch (error) {
      console.error('Public store cosmetic model asset error:', error);
      res.status(500).json({error: 'Unable to load cosmetic model.'});
    }
  });

  app.get('/api/v1/store/cosmetics/:idOrSlug/assets/preview', async (req: Request, res: Response) => {
    try {
      const idOrSlug = paramStr(req.params.idOrSlug).trim();
      const gate = await ensurePublishedStoreAssetPointers(idOrSlug, res);
      if (!gate.ok) return;
      if (gate.pointers?.previewStorageKey) {
        const served = await tryServePublicStoreAssetFromR2(req, res, {
          storageKey: gate.pointers.previewStorageKey,
          sha256: gate.pointers.previewSha256,
          fallbackContentType: 'image/png',
        });
        if (served) return;
      }

      const assetBaseUrl = resolveAssetBaseUrl(config);
      const customPreview = await getStoreCosmeticPreviewImage(db, idOrSlug);
      const cosmetic =
        customPreview?.cosmetic &&
        customPreview.cosmetic.isPublished &&
        !customPreview.cosmetic.isArchived
          ? customPreview.cosmetic
          : await getStoreCosmeticById(db, idOrSlug, {
              includeUnpublished: false,
              includeArchived: false,
              assetBaseUrl,
            });
      if (!cosmetic) {
        res.status(404).json({error: 'Cosmetic preview not found.', code: 'NOT_FOUND', status: 404});
        return;
      }
      const decoded = decodeDataUriTexture(
        customPreview?.dataUri ?? cosmetic.bbmodel.textures[0]?.source ?? null,
      );
      if (!decoded) {
        res.status(404).json({
          error: 'Cosmetic preview image is not available.',
          code: 'PREVIEW_NOT_FOUND',
          status: 404,
        });
        return;
      }
      const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
      const {etag} = applyPublicStoreAssetHeaders(res, {
        sha256: decoded.sha256,
        requestedVersion,
        storageBackend: 'database',
      });
      if (isStoreAssetNotModified(req, etag)) {
        res.status(304).end();
        return;
      }
      res.status(200).type(decoded.contentType).send(decoded.buffer);
    } catch (error) {
      console.error('Public store cosmetic preview asset error:', error);
      res.status(500).json({error: 'Unable to load cosmetic preview.'});
    }
  });

  app.get('/api/v1/store/cosmetics/:idOrSlug/assets/thumbnail', async (req: Request, res: Response) => {
    try {
      const idOrSlug = paramStr(req.params.idOrSlug).trim();
      const gate = await ensurePublishedStoreAssetPointers(idOrSlug, res);
      if (!gate.ok) return;
      const thumbKey = gate.pointers?.thumbnailStorageKey ?? gate.pointers?.previewStorageKey;
      const thumbSha = gate.pointers?.thumbnailSha256 ?? gate.pointers?.previewSha256;
      if (thumbKey) {
        const served = await tryServePublicStoreAssetFromR2(req, res, {
          storageKey: thumbKey,
          sha256: thumbSha,
          fallbackContentType: 'image/png',
        });
        if (served) return;
      }

      const assetBaseUrl = resolveAssetBaseUrl(config);
      const customPreview = await getStoreCosmeticPreviewImage(db, idOrSlug);
      const cosmetic =
        customPreview?.cosmetic &&
        customPreview.cosmetic.isPublished &&
        !customPreview.cosmetic.isArchived
          ? customPreview.cosmetic
          : await getStoreCosmeticById(db, idOrSlug, {
              includeUnpublished: false,
              includeArchived: false,
              assetBaseUrl,
            });
      if (!cosmetic) {
        res.status(404).json({error: 'Cosmetic thumbnail not found.', code: 'NOT_FOUND', status: 404});
        return;
      }
      const decoded = decodeDataUriTexture(
        customPreview?.dataUri ?? cosmetic.bbmodel.textures[0]?.source ?? null,
      );
      if (!decoded) {
        res.status(404).json({
          error: 'Cosmetic thumbnail is not available.',
          code: 'THUMBNAIL_NOT_FOUND',
          status: 404,
        });
        return;
      }
      const requestedVersion = typeof req.query.v === 'string' ? req.query.v.trim() : '';
      const {etag} = applyPublicStoreAssetHeaders(res, {
        sha256: decoded.sha256,
        requestedVersion,
        storageBackend: 'database',
      });
      if (isStoreAssetNotModified(req, etag)) {
        res.status(304).end();
        return;
      }
      res.status(200).type(decoded.contentType).send(decoded.buffer);
    } catch (error) {
      console.error('Public store cosmetic thumbnail asset error:', error);
      res.status(500).json({error: 'Unable to load cosmetic thumbnail.'});
    }
  });

  // Unlock / buy a store cosmetic using Maple Shards balance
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

  // Unlock / buy a cosmetic bundle using Maple Shards balance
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

  // Look up a verified Maple player to gift a cosmetic to (no PII/email/balance exposed)
  app.get(
    '/api/v1/store/gift/recipient',
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const query = typeof req.query.query === 'string' ? req.query.query : '';
        const cosmeticId = typeof req.query.cosmeticId === 'string' ? req.query.cosmeticId : null;
        const result = await lookupGiftRecipient(db, {
          query,
          senderUserId: req.mapleSession!.userId,
          senderMinecraftUuid: req.mapleSession!.account.linkedMinecraft?.minecraftUuid ?? null,
          cosmeticId,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({recipient: result.recipient});
      } catch (error) {
        console.error('Store gift recipient lookup error:', error);
        res.status(500).json({error: 'Unable to look up recipient.'});
      }
    },
  );

  // Gift a store cosmetic to another verified Maple player using sender's Maple Shards balance
  app.post(
    '/api/v1/store/cosmetics/:id/gift',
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
        const body = (req.body ?? {}) as {
          recipient?: unknown;
          message?: unknown;
          idempotencyKey?: unknown;
        };
        const recipientQuery = typeof body.recipient === 'string' ? body.recipient : '';
        if (!recipientQuery.trim()) {
          res.status(400).json({error: 'Recipient username, UUID, or handle is required.'});
          return;
        }
        const result = await giftStoreCosmeticWithShards(db, req.mapleSession!.account, {
          cosmeticIdOrSlug: paramStr(req.params.id),
          recipientQuery,
          message: typeof body.message === 'string' ? body.message : null,
          idempotencyKey:
            typeof body.idempotencyKey === 'string'
              ? body.idempotencyKey
              : (req.header('Idempotency-Key') ?? null),
          assetBaseUrl: resolveAssetBaseUrl(config),
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code});
          return;
        }
        res.status(result.duplicate ? 200 : 201).json({
          ok: true,
          duplicate: Boolean(result.duplicate),
          gift: result.gift,
          newBalance: result.newSenderBalance,
          message: result.message,
        });
      } catch (error) {
        console.error('Store cosmetic gift error:', error);
        res.status(500).json({error: 'Unable to send cosmetic gift.'});
      }
    },
  );

  // List sent & received cosmetic gifts for the signed-in account
  app.get(
    '/api/v1/account/gifts',
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const gifts = await listAccountCosmeticGifts(
          db,
          req.mapleSession!.userId,
          req.mapleSession!.account.linkedMinecraft?.minecraftUuid ?? null,
        );
        res.json({gifts});
      } catch (error) {
        console.error('Account gifts list error:', error);
        res.status(500).json({error: 'Unable to load gift history.'});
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
            originalPriceShards:
              body.originalPriceShards === null ||
              body.originalPriceShards === undefined ||
              body.originalPriceShards === ''
                ? null
                : Number(body.originalPriceShards),
            priceUsdCents:
              body.priceUsdCents === null || body.priceUsdCents === undefined || body.priceUsdCents === ''
                ? null
                : Number(body.priceUsdCents),
            originalPriceUsdCents:
              body.originalPriceUsdCents === null ||
              body.originalPriceUsdCents === undefined ||
              body.originalPriceUsdCents === ''
                ? null
                : Number(body.originalPriceUsdCents),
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
            ...(body.originalPriceShards !== undefined
              ? {
                  originalPriceShards:
                    body.originalPriceShards === null || body.originalPriceShards === ''
                      ? null
                      : Number(body.originalPriceShards),
                }
              : {}),
            ...(body.priceUsdCents !== undefined
              ? {
                  priceUsdCents:
                    body.priceUsdCents === null || body.priceUsdCents === ''
                      ? null
                      : Number(body.priceUsdCents),
                }
              : {}),
            ...(body.originalPriceUsdCents !== undefined
              ? {
                  originalPriceUsdCents:
                    body.originalPriceUsdCents === null || body.originalPriceUsdCents === ''
                      ? null
                      : Number(body.originalPriceUsdCents),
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
        res.json({
          ok: true,
          ...(result.r2Cleanup ? {r2Cleanup: result.r2Cleanup} : {}),
        });
      } catch (error) {
        console.error('Staff delete cosmetic error:', error);
        res.status(500).json({error: 'Unable to delete store cosmetic.'});
      }
    },
  );
}
