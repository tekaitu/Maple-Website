import crypto from 'node:crypto';
import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole, resolveSession} from '../services/accountRepo.ts';
import {getGameDashboard} from '../services/gameDashboard.ts';
import {resolveLauncherAccessToken} from '../services/launcherRepo.ts';
import {
  archivePartnerServer,
  createPartnerCampaign,
  createPartnerIntegration,
  createPartnerServer,
  deletePartnerServer,
  getPartnerServerById,
  getPlayerPartnerOverview,
  ingestPartnerPluginEvent,
  listCampaignGrants,
  listCampaignProgress,
  listPartnerCampaigns,
  listPartnerIntegrationEvents,
  listPartnerIntegrations,
  listPartnerServers,
  revokePartnerIntegration,
  rotatePartnerIntegrationSecret,
  setPartnerCampaignStatus,
  setPartnerIntegrationEnabled,
  updatePartnerCampaign,
  updatePartnerServer,
  type PartnerBadgePolicy,
  type PartnerCampaignMode,
  type PartnerServerStatus,
} from '../services/partnersRepo.ts';
import {assignServerBanners, loadServerBannerUrls} from '../services/serverBannersRepo.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';
import type {TebexRawBodyRequest} from './tebexRoutes.ts';
import {createRequireLauncherAuthMiddleware, type LauncherAuthedRequest} from './launcherRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function getClientIp(req: Request): string | null {
  return req.ip || req.socket?.remoteAddress || null;
}

export function registerPartnerRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  },
): void {
  const {config, db, csrfMiddleware} = deps;
  const requireSession = createRequireSessionMiddleware(db);
  const requireLauncherAuth = createRequireLauncherAuthMiddleware(db);

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({error: 'Staff authorization is required.'});
      return;
    }
    next();
  };

  const requireStaffEditor = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const role = req.mapleSession?.account.role;
    if (role !== 'admin' && role !== 'staff') {
      res.status(403).json({error: 'Admin or Staff authorization is required to modify partner servers.'});
      return;
    }
    next();
  };

  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (req.mapleSession?.account.role !== 'admin') {
      res.status(403).json({error: 'Admin authorization is required.'});
      return;
    }
    next();
  };

  const pluginIngestRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 240,
    keyPrefix: 'maple-partner-plugin',
  });

  const clientReadRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyPrefix: 'maple-partner-read',
  });

  // ── 1. Official Partner Server Plugin Event Ingestion (HMAC raw body) ────────
  app.post('/api/v1/partner/events', pluginIngestRateLimit, async (req: Request, res: Response) => {
    try {
      const rawReq = req as TebexRawBodyRequest;
      const rawBody =
        typeof rawReq.rawBody === 'string'
          ? rawReq.rawBody
          : Buffer.isBuffer(rawReq.rawBodyBuffer)
            ? rawReq.rawBodyBuffer.toString('utf8')
            : req.body && typeof req.body === 'object'
              ? JSON.stringify(req.body)
              : '';

      const result = await ingestPartnerPluginEvent(db, {
        encryptionSecret: config.sessionSecret,
        keyId: req.header('X-Maple-Partner-Key'),
        timestampHeader: req.header('X-Maple-Timestamp'),
        signatureHeader: req.header('X-Maple-Signature'),
        rawBody,
        sourceIp: getClientIp(req),
      });

      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          code: result.code,
          status: result.status,
        });
        return;
      }

      res.status(result.duplicate ? 200 : 202).json(result);
    } catch (error) {
      console.error('[Maple Partners] Plugin ingest error:', error);
      res.status(500).json({error: 'Unable to process partner plugin event.', code: 'INTERNAL_ERROR'});
    }
  });

  // ── 2. Public & Consumer Discovery + Progress ───────────────────────────────
  app.get('/api/v1/partners', async (req: Request, res: Response) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = rawToken ? await resolveSession(db, rawToken).catch(() => null) : null;
      const mcUuid =
        session?.account.linkedMinecraft?.ownershipVerifiedViaMicrosoft &&
        session.account.linkedMinecraft.minecraftUuid
          ? session.account.linkedMinecraft.minecraftUuid
          : null;
      const overview = await getPlayerPartnerOverview(db, mcUuid);
      res.json(overview);
    } catch (error) {
      console.error('[Maple Partners] Public overview error:', error);
      res.status(500).json({error: 'Unable to load partner servers.'});
    }
  });

  app.get('/api/v1/account/partners', requireSession, async (req: AuthedRequest, res: Response) => {
    try {
      const account = req.mapleSession!.account;
      const mcUuid =
        account.linkedMinecraft?.ownershipVerifiedViaMicrosoft &&
        account.linkedMinecraft.minecraftUuid
          ? account.linkedMinecraft.minecraftUuid
          : null;
      const overview = await getPlayerPartnerOverview(db, mcUuid);
      res.json(overview);
    } catch (error) {
      console.error('[Maple Partners] Account partner overview error:', error);
      res.status(500).json({error: 'Unable to load partner participation.'});
    }
  });

  app.get(
    '/api/v1/client/partners',
    clientReadRateLimit,
    requireLauncherAuth,
    async (_req: LauncherAuthedRequest, res: Response) => {
      try {
        const [overview, bannerUrls] = await Promise.all([
          getPlayerPartnerOverview(db, null),
          loadServerBannerUrls(db, config.appUrl),
        ]);
        res.json(assignServerBanners(overview.servers, bannerUrls));
      } catch (error) {
        console.error('[Maple Partners] Client partner catalog error:', error);
        res.status(500).json({error: 'Unable to load partner servers.'});
      }
    },
  );

  app.get(
    '/api/v1/client/servers/partners',
    clientReadRateLimit,
    async (req: Request, res: Response) => {
      try {
        const auth = await resolveLauncherAccessToken(db, req.header('Authorization'));
        const [overview, bannerUrls] = await Promise.all([
          getPlayerPartnerOverview(db, auth?.minecraftUuid ?? null),
          loadServerBannerUrls(db, config.appUrl),
        ]);
        const {servers, banners} = assignServerBanners(overview.servers, bannerUrls);
        if (!auth) {
          const payload = {authenticated: false, servers, banners};
          const json = JSON.stringify(payload);
          const etag = `"${crypto.createHash('sha256').update(json).digest('hex').slice(0, 24)}"`;
          res.setHeader('Cache-Control', 'public, max-age=60');
          res.setHeader('ETag', etag);
          const ifNoneMatch = req.header('If-None-Match');
          if (ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
            res.status(304).end();
            return;
          }
          res.status(200).type('application/json').send(json);
          return;
        }
        res.setHeader('Cache-Control', 'private, max-age=15');
        res.setHeader('Vary', 'Authorization');
        res.json({
          authenticated: true,
          minecraftUuid: auth.minecraftUuid,
          servers,
          banners,
          playerProgress: overview.campaignProgress,
        });
      } catch (error) {
        console.error('[Maple Partners] Client servers/partners error:', error);
        res.status(500).json({error: 'Unable to load partner servers.'});
      }
    },
  );

  // Partners, news and the store button for the dashboard in the game.
  app.get('/api/v1/client/dashboard', clientReadRateLimit, async (_req: Request, res: Response) => {
    try {
      const dashboard = await getGameDashboard(db, config);
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json(dashboard);
    } catch (error) {
      console.error('[Maple Dashboard] Game dashboard error:', error);
      res.status(500).json({error: 'Unable to load the dashboard.'});
    }
  });

  app.get(
    '/api/v1/client/partners/progress',
    clientReadRateLimit,
    requireLauncherAuth,
    async (req: LauncherAuthedRequest, res: Response) => {
      try {
        const mcUuid = req.launcherAuth?.minecraftUuid ?? null;
        const overview = await getPlayerPartnerOverview(db, mcUuid);
        res.json(overview);
      } catch (error) {
        console.error('[Maple Partners] Client partner progress error:', error);
        res.status(500).json({error: 'Unable to load partner progress.'});
      }
    },
  );

  // ── 3. Staff Partner Server Management ──────────────────────────────────────
  app.get('/api/v1/staff/partners', requireSession, requireStaff, async (req: Request, res: Response) => {
    try {
      const statusParam = typeof req.query.status === 'string' ? req.query.status : 'all';
      const status: PartnerServerStatus | 'all' =
        statusParam === 'draft' || statusParam === 'published' || statusParam === 'archived'
          ? statusParam
          : 'all';
      const includeArchived =
        req.query.includeArchived === 'true' || req.query.includeArchived === '1' || status === 'archived';
      const servers = await listPartnerServers(db, {status, includeArchived});
      res.json({servers});
    } catch (error) {
      console.error('[Maple Partners] Staff list error:', error);
      res.status(500).json({error: 'Unable to load partner servers.'});
    }
  });

  app.post(
    '/api/v1/staff/partners',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const actor = req.mapleSession!.account;
        const result = await createPartnerServer(
          db,
          {
            name: typeof body.name === 'string' ? body.name : '',
            slug: typeof body.slug === 'string' ? body.slug : undefined,
            logoUrl: typeof body.logoUrl === 'string' || body.logoUrl === null ? body.logoUrl : undefined,
            description: typeof body.description === 'string' ? body.description : undefined,
            minecraftAddress: typeof body.minecraftAddress === 'string' ? body.minecraftAddress : '',
            category: typeof body.category === 'string' ? body.category : undefined,
            websiteUrl: typeof body.websiteUrl === 'string' || body.websiteUrl === null ? body.websiteUrl : undefined,
            discordInvite: typeof body.discordInvite === 'string' || body.discordInvite === null ? body.discordInvite : undefined,
            status:
              body.status === 'draft' || body.status === 'published' || body.status === 'archived'
                ? body.status
                : undefined,
            isFeatured: typeof body.isFeatured === 'boolean' ? body.isFeatured : undefined,
            displayPriority:
              typeof body.displayPriority === 'number' ? body.displayPriority : undefined,
            partnerBadgeId:
              typeof body.partnerBadgeId === 'string' || body.partnerBadgeId === null
                ? body.partnerBadgeId
                : undefined,
            badgePolicy:
              body.badgePolicy === 'none' ||
              body.badgePolicy === 'first_join' ||
              body.badgePolicy === 'min_visits' ||
              body.badgePolicy === 'only_while_active'
                ? (body.badgePolicy as PartnerBadgePolicy)
                : undefined,
            badgeMinVisits:
              typeof body.badgeMinVisits === 'number' ? body.badgeMinVisits : undefined,
            revokeBadgeWhenInactive:
              typeof body.revokeBadgeWhenInactive === 'boolean'
                ? body.revokeBadgeWhenInactive
                : undefined,
          },
          actor.id,
          actor.handle,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({server: result.server});
      } catch (error) {
        console.error('[Maple Partners] Create server error:', error);
        res.status(500).json({error: 'Unable to create partner server.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/partners/:id',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const actor = req.mapleSession!.account;
        const result = await updatePartnerServer(
          db,
          paramStr(req.params.id),
          {
            name: typeof body.name === 'string' ? body.name : undefined,
            logoUrl:
              typeof body.logoUrl === 'string' || body.logoUrl === null ? body.logoUrl : undefined,
            description: typeof body.description === 'string' ? body.description : undefined,
            minecraftAddress:
              typeof body.minecraftAddress === 'string' ? body.minecraftAddress : undefined,
            category: typeof body.category === 'string' ? body.category : undefined,
            websiteUrl:
              typeof body.websiteUrl === 'string' || body.websiteUrl === null
                ? body.websiteUrl
                : undefined,
            discordInvite:
              typeof body.discordInvite === 'string' || body.discordInvite === null
                ? body.discordInvite
                : undefined,
            status:
              body.status === 'draft' || body.status === 'published' || body.status === 'archived'
                ? body.status
                : undefined,
            isFeatured: typeof body.isFeatured === 'boolean' ? body.isFeatured : undefined,
            displayPriority:
              typeof body.displayPriority === 'number' ? body.displayPriority : undefined,
            partnerBadgeId:
              typeof body.partnerBadgeId === 'string' || body.partnerBadgeId === null
                ? body.partnerBadgeId
                : undefined,
            badgePolicy:
              body.badgePolicy === 'none' ||
              body.badgePolicy === 'first_join' ||
              body.badgePolicy === 'min_visits' ||
              body.badgePolicy === 'only_while_active'
                ? (body.badgePolicy as PartnerBadgePolicy)
                : undefined,
            badgeMinVisits:
              typeof body.badgeMinVisits === 'number' ? body.badgeMinVisits : undefined,
            revokeBadgeWhenInactive:
              typeof body.revokeBadgeWhenInactive === 'boolean'
                ? body.revokeBadgeWhenInactive
                : undefined,
          },
          {actorUserId: actor.id, actorHandle: actor.handle},
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({server: result.server});
      } catch (error) {
        console.error('[Maple Partners] Update server error:', error);
        res.status(500).json({error: 'Unable to update partner server.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/archive',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {archive?: boolean};
        const archive = typeof body.archive === 'boolean' ? body.archive : true;
        const actor = req.mapleSession!.account;
        const result = await archivePartnerServer(db, paramStr(req.params.id), archive, {
          actorUserId: actor.id,
          actorHandle: actor.handle,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({server: result.server});
      } catch (error) {
        console.error('[Maple Partners] Archive server error:', error);
        res.status(500).json({error: 'Unable to update partner archive status.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/partners/:id',
    csrfMiddleware,
    requireSession,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await deletePartnerServer(db, paramStr(req.params.id));
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ok: true});
      } catch (error) {
        console.error('[Maple Partners] Delete server error:', error);
        res.status(500).json({error: 'Unable to delete partner server.'});
      }
    },
  );

  // ── 4. Staff Partner Integrations (Key / Secret / Rotation / Toggle / Revoke) ─
  app.get(
    '/api/v1/staff/partners/:id/integrations',
    requireSession,
    requireStaff,
    async (req: Request, res: Response) => {
      try {
        const server = await getPartnerServerById(db, paramStr(req.params.id));
        if (!server) {
          res.status(404).json({error: 'Partner server not found.'});
          return;
        }
        const integrations = await listPartnerIntegrations(db, server.id);
        res.json({integrations});
      } catch (error) {
        console.error('[Maple Partners] List integrations error:', error);
        res.status(500).json({error: 'Unable to load partner integrations.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/integrations',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {label?: string; allowedScopes?: string[]};
        const actor = req.mapleSession!.account;
        const result = await createPartnerIntegration(db, config.sessionSecret, {
          partnerServerId: paramStr(req.params.id),
          label: typeof body.label === 'string' ? body.label : undefined,
          allowedScopes: Array.isArray(body.allowedScopes)
            ? body.allowedScopes.filter((s): s is string => typeof s === 'string')
            : undefined,
          actorUserId: actor.id,
          actorHandle: actor.handle,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({
          integration: result.integration,
          plaintextSecret: result.plaintextSecret,
        });
      } catch (error) {
        console.error('[Maple Partners] Create integration error:', error);
        res.status(500).json({error: 'Unable to create partner integration key.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/integrations/:integrationId/rotate',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const result = await rotatePartnerIntegrationSecret(
          db,
          config.sessionSecret,
          paramStr(req.params.id),
          paramStr(req.params.integrationId),
          {actorUserId: actor.id, actorHandle: actor.handle},
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          integration: result.integration,
          plaintextSecret: result.plaintextSecret,
        });
      } catch (error) {
        console.error('[Maple Partners] Rotate secret error:', error);
        res.status(500).json({error: 'Unable to rotate partner secret.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/partners/:id/integrations/:integrationId/toggle',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {isEnabled?: boolean};
        if (typeof body.isEnabled !== 'boolean') {
          res.status(400).json({error: 'isEnabled boolean is required.'});
          return;
        }
        const actor = req.mapleSession!.account;
        const result = await setPartnerIntegrationEnabled(
          db,
          paramStr(req.params.id),
          paramStr(req.params.integrationId),
          body.isEnabled,
          {actorUserId: actor.id, actorHandle: actor.handle},
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({integration: result.integration});
      } catch (error) {
        console.error('[Maple Partners] Toggle integration error:', error);
        res.status(500).json({error: 'Unable to toggle partner integration.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/integrations/:integrationId/revoke',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const result = await revokePartnerIntegration(
          db,
          paramStr(req.params.id),
          paramStr(req.params.integrationId),
          actor.id,
          actor.handle,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({integration: result.integration});
      } catch (error) {
        console.error('[Maple Partners] Revoke integration error:', error);
        res.status(500).json({error: 'Unable to revoke partner integration.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/partners/:id/events',
    requireSession,
    requireStaff,
    async (req: Request, res: Response) => {
      try {
        const limitRaw = Number(req.query.limit);
        const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 60;
        const events = await listPartnerIntegrationEvents(db, paramStr(req.params.id), limit);
        res.json({events});
      } catch (error) {
        console.error('[Maple Partners] Events lookup error:', error);
        res.status(500).json({error: 'Unable to load partner events.'});
      }
    },
  );

  // ── 5. Staff Time-Limited Partner Badge Campaigns ───────────────────────────
  app.get(
    '/api/v1/staff/partners/:id/campaigns',
    requireSession,
    requireStaff,
    async (req: Request, res: Response) => {
      try {
        const includeEnded = req.query.includeEnded !== 'false';
        const campaigns = await listPartnerCampaigns(db, paramStr(req.params.id), {includeEnded});
        res.json({campaigns});
      } catch (error) {
        console.error('[Maple Partners] List campaigns error:', error);
        res.status(500).json({error: 'Unable to load partner campaigns.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/campaigns',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const actor = req.mapleSession!.account;
        const result = await createPartnerCampaign(db, {
          partnerServerId: paramStr(req.params.id),
          badgeId: typeof body.badgeId === 'string' ? body.badgeId : '',
          name: typeof body.name === 'string' ? body.name : '',
          description: typeof body.description === 'string' ? body.description : undefined,
          startsAtIso: typeof body.startsAtIso === 'string' ? body.startsAtIso : '',
          endsAtIso: typeof body.endsAtIso === 'string' ? body.endsAtIso : '',
          requiredPlaytimeMinutes:
            typeof body.requiredPlaytimeMinutes === 'number'
              ? body.requiredPlaytimeMinutes
              : Number(body.requiredPlaytimeMinutes ?? 0),
          playtimeMode:
            body.playtimeMode === 'continuous'
              ? ('continuous' as PartnerCampaignMode)
              : 'cumulative',
          minSeparateVisits:
            typeof body.minSeparateVisits === 'number'
              ? body.minSeparateVisits
              : Number(body.minSeparateVisits ?? 1),
          retainAfterEnd: typeof body.retainAfterEnd === 'boolean' ? body.retainAfterEnd : true,
          actorUserId: actor.id,
          actorHandle: actor.handle,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({campaign: result.campaign});
      } catch (error) {
        console.error('[Maple Partners] Create campaign error:', error);
        res.status(500).json({error: 'Unable to create partner campaign.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/partners/:id/campaigns/:campaignId',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const actor = req.mapleSession!.account;
        const result = await updatePartnerCampaign(
          db,
          paramStr(req.params.id),
          paramStr(req.params.campaignId),
          {
            name: typeof body.name === 'string' ? body.name : undefined,
            description: typeof body.description === 'string' ? body.description : undefined,
            startsAtIso: typeof body.startsAtIso === 'string' ? body.startsAtIso : undefined,
            endsAtIso: typeof body.endsAtIso === 'string' ? body.endsAtIso : undefined,
            requiredPlaytimeMinutes:
              typeof body.requiredPlaytimeMinutes === 'number'
                ? body.requiredPlaytimeMinutes
                : undefined,
            playtimeMode:
              body.playtimeMode === 'continuous' || body.playtimeMode === 'cumulative'
                ? (body.playtimeMode as PartnerCampaignMode)
                : undefined,
            minSeparateVisits:
              typeof body.minSeparateVisits === 'number' ? body.minSeparateVisits : undefined,
            retainAfterEnd:
              typeof body.retainAfterEnd === 'boolean' ? body.retainAfterEnd : undefined,
            actorUserId: actor.id,
            actorHandle: actor.handle,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({campaign: result.campaign});
      } catch (error) {
        console.error('[Maple Partners] Update campaign error:', error);
        res.status(500).json({error: 'Unable to update partner campaign.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/campaigns/:campaignId/pause',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const result = await setPartnerCampaignStatus(db, {
          partnerServerId: paramStr(req.params.id),
          campaignId: paramStr(req.params.campaignId),
          status: 'paused',
          actorUserId: actor.id,
          actorHandle: actor.handle,
          reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({campaign: result.campaign});
      } catch (error) {
        console.error('[Maple Partners] Pause campaign error:', error);
        res.status(500).json({error: 'Unable to pause partner campaign.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/campaigns/:campaignId/resume',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const result = await setPartnerCampaignStatus(db, {
          partnerServerId: paramStr(req.params.id),
          campaignId: paramStr(req.params.campaignId),
          status: 'active',
          actorUserId: actor.id,
          actorHandle: actor.handle,
          reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({campaign: result.campaign});
      } catch (error) {
        console.error('[Maple Partners] Resume campaign error:', error);
        res.status(500).json({error: 'Unable to resume partner campaign.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/campaigns/:campaignId/extend',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          endsAtIso?: string;
          extendMinutes?: number;
          reason?: string;
        };
        const actor = req.mapleSession!.account;
        const result = await setPartnerCampaignStatus(db, {
          partnerServerId: paramStr(req.params.id),
          campaignId: paramStr(req.params.campaignId),
          status: 'extended',
          endsAtIso: typeof body.endsAtIso === 'string' ? body.endsAtIso : undefined,
          extendMinutes: typeof body.extendMinutes === 'number' ? body.extendMinutes : undefined,
          actorUserId: actor.id,
          actorHandle: actor.handle,
          reason: typeof body.reason === 'string' ? body.reason : undefined,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({campaign: result.campaign});
      } catch (error) {
        console.error('[Maple Partners] Extend campaign error:', error);
        res.status(500).json({error: 'Unable to extend partner campaign.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/partners/:id/campaigns/:campaignId/end',
    csrfMiddleware,
    requireSession,
    requireStaffEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const result = await setPartnerCampaignStatus(db, {
          partnerServerId: paramStr(req.params.id),
          campaignId: paramStr(req.params.campaignId),
          status: 'ended',
          actorUserId: actor.id,
          actorHandle: actor.handle,
          reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({campaign: result.campaign});
      } catch (error) {
        console.error('[Maple Partners] End campaign error:', error);
        res.status(500).json({error: 'Unable to end partner campaign.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/partners/:id/campaigns/:campaignId/progress',
    requireSession,
    requireStaff,
    async (req: Request, res: Response) => {
      try {
        const limitRaw = Number(req.query.limit);
        const progress = await listCampaignProgress(
          db,
          paramStr(req.params.id),
          paramStr(req.params.campaignId),
          Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 100,
        );
        res.json({progress});
      } catch (error) {
        console.error('[Maple Partners] Campaign progress error:', error);
        res.status(500).json({error: 'Unable to load campaign progress.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/partners/:id/campaigns/:campaignId/grants',
    requireSession,
    requireStaff,
    async (req: Request, res: Response) => {
      try {
        const limitRaw = Number(req.query.limit);
        const grants = await listCampaignGrants(
          db,
          paramStr(req.params.id),
          paramStr(req.params.campaignId),
          Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 100,
        );
        res.json({grants});
      } catch (error) {
        console.error('[Maple Partners] Campaign grants error:', error);
        res.status(500).json({error: 'Unable to load campaign grants.'});
      }
    },
  );
}
