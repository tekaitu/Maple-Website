import cookieParser from 'cookie-parser';
import express from 'express';
import type {Express} from 'express';
import minecraftSkinHandler from '../api/minecraft-skin.ts';
import {loadServerConfig} from './config/env.ts';
import type {ServerConfig} from './config/env.ts';
import {createDatabase, setDbErrorReporter} from './db/client.ts';
import type {MapleDatabase} from './db/client.ts';
import {withTimeout} from './db/dbDiagnostics.ts';
import {runStartupMigrationsAndSeed} from './db/migrations.ts';
import {registerAnnouncementsRoutes} from './routes/announcementsRoutes.ts';
import {registerAuthAndAccountRoutes} from './routes/authRoutes.ts';
import type {MailerHooks} from './routes/authRoutes.ts';
import {registerBugTrackerRoutes} from './routes/bugTrackerRoutes.ts';
import {registerClientPlatformRoutes} from './routes/clientPlatformRoutes.ts';
import {registerCosmeticsRoutes} from './routes/cosmeticsRoutes.ts';
import {registerDashboardOverviewRoutes} from './routes/dashboardOverviewRoutes.ts';
import {registerDiscordBotRoutes} from './routes/discordBotRoutes.ts';
import type {RawBodyRequest} from './routes/discordBotRoutes.ts';
import {registerFeedbackRoutes} from './routes/feedbackRoutes.ts';
import {registerHomepageConfigRoutes} from './routes/homepageConfigRoutes.ts';
import {registerLauncherRoutes} from './routes/launcherRoutes.ts';
import {registerMarketRoutes} from './routes/marketRoutes.ts';
import {registerModerationRoutes} from './routes/moderationRoutes.ts';
import {registerOAuthRoutes} from './routes/oauthRoutes.ts';
import type {OAuthProviderOverrides} from './routes/oauthRoutes.ts';
import {registerOgRoutes} from './routes/ogRoutes.ts';
import {registerPartnerRoutes} from './routes/partnerRoutes.ts';
import {registerPlaytimeRoutes} from './routes/playtimeRoutes.ts';
import {registerServerBannerRoutes} from './routes/serverBannerRoutes.ts';
import {registerPartnershipsRoutes} from './routes/partnershipsRoutes.ts';
import {registerRolesRoutes} from './routes/rolesRoutes.ts';
import {registerSocialLinksRoutes} from './routes/socialLinksRoutes.ts';
import {registerSocialRoutes} from './routes/socialRoutes.ts';
import {registerStaffAndSupportRoutes} from './routes/staffAndSupportRoutes.ts';
import type {SupportMailerHooks} from './routes/staffAndSupportRoutes.ts';
import {registerSupportPlatformRoutes} from './routes/supportPlatformRoutes.ts';
import {registerTeamRoutes} from './routes/teamRoutes.ts';
import {registerTebexRoutes} from './routes/tebexRoutes.ts';
import type {TebexRawBodyRequest} from './routes/tebexRoutes.ts';
import {registerTodosRoutes} from './routes/todosRoutes.ts';
import {reportBugSafe} from './services/bugTrackerRepo.ts';
import type {SupportMailerDispatchHooks} from './services/supportRepo.ts';
import {ensureSupportSeeded, isSupportSeeded} from './services/supportSeed.ts';
import {createR2StorageClient, getSharedR2Client, type R2StorageClient} from './services/r2Storage.ts';
import {findActiveIpBlock} from './services/punishmentsRepo.ts';
import {
  createCorsMiddleware,
  createCsrfMiddleware,
  isPanelRequest,
  isStoreRequest,
  isSupportRequest,
} from './utils/cookies.ts';
import {
  isBlockedPanelApiPath,
  isBlockedStoreApiPath,
  isBlockedSupportApiPath,
} from '../shared/storeSurface.ts';

const DISCORD_VERIFICATION_CONTENT = 'dh=9dc6d0cd77a0ba36c47fbdc48430e43b1f023e72';

export interface CreateMapleApiOptions {
  config?: ServerConfig;
  db?: MapleDatabase;
  mailerHooks?: MailerHooks;
  supportMailerHooks?: SupportMailerHooks;
  supportTemplateHooks?: SupportMailerDispatchHooks;
  oauthOverrides?: OAuthProviderOverrides;
  discordFetch?: typeof fetch;
  tebexFetch?: typeof fetch;
  minecraftFetch?: typeof fetch;
  r2Fetch?: typeof fetch;
  r2Client?: R2StorageClient;
}

const LOCAL_DEV_PG_FALLBACK_CODES = new Set([
  '28P01',
  '28000',
  '3D000',
  '08000',
  '08001',
  '08004',
  '08006',
  '57P03',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
]);

function isPostgresUnavailableStartupError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const errObj = err as {
    code?: unknown;
    message?: unknown;
    cause?: unknown;
    errors?: unknown;
  };
  const code = typeof errObj.code === 'string' ? errObj.code.toUpperCase() : '';
  if (code && LOCAL_DEV_PG_FALLBACK_CODES.has(code)) {
    return true;
  }
  const msg = typeof errObj.message === 'string' ? errObj.message : '';
  if (
    /password authentication failed|connection terminated|timeout expired|connect ECONNREFUSED|getaddrinfo/i.test(
      msg,
    )
  ) {
    return true;
  }
  if (Array.isArray(errObj.errors) && errObj.errors.some((nested) => isPostgresUnavailableStartupError(nested))) {
    return true;
  }
  if (errObj.cause && errObj.cause !== err) {
    return isPostgresUnavailableStartupError(errObj.cause);
  }
  return false;
}

export async function createMapleApiApp(options: CreateMapleApiOptions = {}): Promise<{
  app: Express;
  config: ServerConfig;
  db: MapleDatabase;
}> {
  const config = options.config ?? loadServerConfig();

  let db = options.db ?? createDatabase(config);
  let applied: string[];
  try {
    applied = await runStartupMigrationsAndSeed(
      db,
      (lockedDb) => ensureSupportSeeded(lockedDb),
      {isReadyCheck: isSupportSeeded},
    );
  } catch (err) {
    const canFallbackToLocalSqlite =
      !options.db &&
      !config.isProduction &&
      !config.databaseRequired &&
      !config.isVercel &&
      Boolean(config.databaseUrl) &&
      Boolean(config.sqlitePath) &&
      db.dialect === 'postgres' &&
      isPostgresUnavailableStartupError(err);

    if (!canFallbackToLocalSqlite) {
      if (!options.db) {
        await withTimeout(db.close(), 3_000, 'Database close timeout during startup failure').catch(
          () => {},
        );
      }
      throw err;
    }

    const reason =
      err && typeof err === 'object' && typeof (err as {code?: unknown}).code === 'string'
        ? (err as {code: string}).code
        : 'connection unavailable';
    console.warn(
      `[Maple DB] PostgreSQL unavailable in local development (${reason}); falling back to local SQLite (${config.sqlitePath}).`,
    );
    await withTimeout(db.close(), 3_000, 'Database close timeout during SQLite fallback').catch(
      () => {},
    );
    db = createDatabase({...config, databaseUrl: null});
    applied = await runStartupMigrationsAndSeed(
      db,
      (lockedDb) => ensureSupportSeeded(lockedDb),
      {isReadyCheck: isSupportSeeded},
    );
  }
  if (applied.length > 0) {
    console.info(`[Maple DB] Applied migrations: ${applied.join(', ')}`);
  }

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  setDbErrorReporter((ev) => {
    reportBugSafe(db, {
      source: 'database',
      service: 'maple-db',
      component: ev.event,
      errorName: ev.pgCode ? `PG_${ev.pgCode}` : ev.timeoutCategory || 'DatabaseError',
      message: ev.message,
      context: {
        dbEvent: ev.event,
        op: ev.op ?? null,
        pgCode: ev.pgCode ?? null,
        timeoutCategory: ev.timeoutCategory ?? null,
      },
    });
  });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Intercept unexpected 5xx API responses (excluding bug tracker/telemetry endpoints to avoid loops).
    if (
      req.path.startsWith('/api/') &&
      !req.path.startsWith('/api/v1/staff/bugs') &&
      !req.path.startsWith('/api/v1/telemetry/client-error')
    ) {
      res.on('finish', () => {
        if (res.statusCode >= 500) {
          const alreadyReported = Boolean((res.locals as {__bugReported?: boolean}).__bugReported);
          if (!alreadyReported) {
            reportBugSafe(db, {
              source: 'api_error',
              service: 'maple-api',
              component: 'http_5xx',
              httpMethod: req.method,
              httpPath: req.path,
              httpStatus: res.statusCode,
              errorName: `HTTP_${res.statusCode}`,
              message: `API endpoint returned HTTP ${res.statusCode} on ${req.method} ${req.path}`,
            });
          }
        }
      });
    }
    next();
  });
  const largeUploadParser = express.json({
    limit: '12mb',
    verify: (req, _res, buf) => {
      (req as unknown as RawBodyRequest).rawBody = buf.toString('utf8');
      (req as unknown as TebexRawBodyRequest).rawBodyBuffer = buf;
    },
  });
  const defaultJsonParser = express.json({
    limit: '256kb',
    verify: (req, _res, buf) => {
      (req as unknown as RawBodyRequest).rawBody = buf.toString('utf8');
      (req as unknown as TebexRawBodyRequest).rawBodyBuffer = buf;
    },
  });
  const isLargeJsonUploadPath = (req: express.Request): boolean => {
    if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH') return false;
    if (req.path === '/api/v1/support/attachments') return true;
    if (req.path === '/api/v1/support/admin/icons') return true;
    if (req.path === '/api/v1/staff/punishments') return true;
    if (req.path === '/api/v1/discord/bot/punishments') return true;
    if (req.path === '/api/v1/client/punishments') return true;
    if (/^\/api\/v1\/staff\/punishments\/[^/]+\/evidences$/.test(req.path)) return true;
    if (req.path === '/api/v1/staff/cosmetics') return true;
    if (/^\/api\/v1\/staff\/cosmetics\/[^/]+(\/(archive|texture|preview|thumbnail))?$/.test(req.path)) return true;
    if (req.path === '/api/v1/staff/badges/catalog') return true;
    if (/^\/api\/v1\/staff\/shards-packages\/?$/.test(req.path)) return true;
    if (/^\/api\/v1\/staff\/shards-packages\/[^/]+\/?$/.test(req.path)) return true;
    if (/^\/api\/v1\/staff\/server-banners(\/[^/]+)?$/.test(req.path)) return true;
    if (/^\/api\/v1\/staff\/homepage-config\/assets\/(hero|showcase|launcher)$/.test(req.path)) return true;
    if (
      req.path === '/api/v1/partnerships/invite/upload' ||
      req.path === '/api/v1/partnerships/workspace/documents' ||
      req.path === '/api/v1/partnerships/admin/documents'
    ) {
      return true;
    }
    return false;
  };
  app.use((req, res, next) => {
    if (isLargeJsonUploadPath(req)) {
      largeUploadParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });
  app.use(cookieParser());

  // Enforce strict origin-allowlisted CORS for cross-subdomain Maple requests (never '*' with credentials).
  app.use('/api', createCorsMiddleware(config));

  // Isolate dedicated Maple subdomains from API namespaces outside their surface.
  app.use((req, res, next) => {
    if (isStoreRequest(req, config) && isBlockedStoreApiPath(req.path)) {
      res.status(404).json({error: 'Not found.', code: 'NOT_FOUND', status: 404});
      return;
    }
    if (isPanelRequest(req, config) && isBlockedPanelApiPath(req.path)) {
      res.status(404).json({error: 'Not found.', code: 'NOT_FOUND', status: 404});
      return;
    }
    if (isSupportRequest(req, config) && isBlockedSupportApiPath(req.path)) {
      res.status(404).json({error: 'Not found.', code: 'NOT_FOUND', status: 404});
      return;
    }
    next();
  });

  // Enforce active Website IP blocks on non-support routes while always allowing Support Center access.
  app.use(async (req, res, next) => {
    try {
      const p = req.path || '';
      const isExempt =
        isSupportRequest(req, config) ||
        p.startsWith('/api/v1/support') ||
        p === '/api/health' ||
        p.startsWith('/.well-known/') ||
        p === '/api/v1/auth/logout' ||
        p === '/api/v1/auth/me' ||
        p === '/api/v1/account/punishments' ||
        p.startsWith('/api/v1/punishments/evidences/') ||
        p.startsWith('/api/v1/staff/') ||
        p.startsWith('/api/v1/discord/bot/') ||
        p === '/api/discord/interactions' ||
        p === '/api/discord/interactions/' ||
        p.startsWith('/api/v1/client/');
      if (isExempt || (!p.startsWith('/api/') && req.method === 'GET' && /\.[a-zA-Z0-9]+$/.test(p))) {
        next();
        return;
      }
      const blocked = await findActiveIpBlock(db, req.ip, 'account');
      if (blocked) {
        const supportUrl =
          config.supportUrl && config.supportUrl.trim()
            ? config.supportUrl.replace(/\/+$/, '')
            : 'https://support.mapleclient.net';
        res.status(403).json({
          error:
            'Your IP address is blocked from Maple Account. You can still access Maple Support for assistance or appeals.',
          code: 'WEBSITE_IP_BLOCKED',
          punishmentCode: blocked.punishmentCode,
          expiresAtIso: blocked.expiresAtIso,
          supportUrl,
        });
        return;
      }
      next();
    } catch (err) {
      console.error('Website IP block check error:', err);
      next();
    }
  });

  app.get('/.well-known/discord', (_req, res) => {
    res.status(200).type('text/plain; charset=utf-8').send(DISCORD_VERIFICATION_CONTENT);
  });

  app.get('/api/minecraft-skin', (req, res) => {
    void minecraftSkinHandler(req, res);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      dbDialect: db.dialect,
      discordOAuthConfigured: config.discord.configured,
      discordAutoJoinConfigured: config.discord.guildJoinConfigured,
      discordBotInteractionsConfigured: config.discord.botInteractionsConfigured,
      microsoftOAuthConfigured: config.microsoft.configured,
      microsoftSecretFormatWarning: config.microsoft.secretFormatLooksLikeId,
      emailDeliveryConfigured: config.email.configured,
      tebexCheckoutConfigured: config.tebex.configured,
      tebexWebhookConfigured: config.tebex.webhookConfigured,
      r2StorageConfigured: Boolean(config.r2?.configured),
      r2PublicDeliveryConfigured: Boolean(config.r2?.publicDeliveryConfigured),
      storeSurfaceConfigured: true,
      panelSurfaceConfigured: true,
      supportSurfaceConfigured: true,
    });
  });

  const r2Client =
    options.r2Client ??
    (options.r2Fetch
      ? createR2StorageClient(config.r2, {fetchImpl: options.r2Fetch})
      : getSharedR2Client(config));

  const csrfMiddleware = createCsrfMiddleware(config);
  registerAuthAndAccountRoutes(app, {
    config,
    db,
    csrfMiddleware,
    mailerHooks: options.mailerHooks,
    discordFetch: options.discordFetch,
  });
  registerOAuthRoutes(app, {
    config,
    db,
    csrfMiddleware,
    overrides: options.oauthOverrides,
    discordFetch: options.discordFetch,
  });
  registerDiscordBotRoutes(app, {
    config,
    db,
    csrfMiddleware,
    fetchImpl: options.discordFetch,
  });
  registerModerationRoutes(app, {
    config,
    db,
    csrfMiddleware,
    fetchImpl: options.discordFetch,
  });
  registerStaffAndSupportRoutes(app, {
    config,
    db,
    csrfMiddleware,
    supportMailerHooks: options.supportMailerHooks,
    discordFetch: options.discordFetch,
  });
  registerSupportPlatformRoutes(app, {
    config,
    db,
    csrfMiddleware,
    supportTemplateHooks: options.supportTemplateHooks,
  });
  registerTebexRoutes(app, {
    config,
    db,
    csrfMiddleware,
    tebexFetch: options.tebexFetch,
    discordFetch: options.discordFetch,
  });
  registerLauncherRoutes(app, {
    config,
    db,
    csrfMiddleware,
    minecraftFetch: options.minecraftFetch,
  });
  registerCosmeticsRoutes(app, {
    config,
    db,
    csrfMiddleware,
    r2Client,
  });
  registerClientPlatformRoutes(app, {
    config,
    db,
    csrfMiddleware,
    minecraftFetch: options.minecraftFetch,
    r2Client,
  });
  registerRolesRoutes(app, {
    config,
    db,
    csrfMiddleware,
    discordFetch: options.discordFetch,
  });
  registerPartnerRoutes(app, {
    config,
    db,
    csrfMiddleware,
  });
  registerServerBannerRoutes(app, {db, csrfMiddleware});
  registerPlaytimeRoutes(app, {db, csrfMiddleware});
  registerSocialRoutes(app, {
    config,
    db,
    csrfMiddleware,
  });
  registerSocialLinksRoutes(app, {
    config,
    db,
    csrfMiddleware,
  });
  registerMarketRoutes(app, {
    config,
    db,
    csrfMiddleware,
  });
  registerFeedbackRoutes(app, {
    config,
    db,
    csrfMiddleware,
  });
  registerTeamRoutes(app, {
    config,
    db,
    csrfMiddleware,
    minecraftFetch: options.minecraftFetch,
  });
  registerAnnouncementsRoutes(app, {
    config,
    db,
    csrfMiddleware,
  });
  registerDashboardOverviewRoutes(app, {
    config,
    db,
    csrfMiddleware,
  });
  registerOgRoutes(app, {
    config,
    db,
    r2Client,
  });
  registerPartnershipsRoutes(app, {
    config,
    db,
    csrfMiddleware,
    r2Client,
  });
  registerHomepageConfigRoutes(app, {
    config,
    db,
    csrfMiddleware,
  });
  registerBugTrackerRoutes(app, {
    db,
    csrfMiddleware,
  });
  registerTodosRoutes(app, {
    db,
    csrfMiddleware,
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    const errObj = err as {type?: string; status?: number; statusCode?: number; message?: string};
    if (
      errObj?.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && (errObj?.status === 400 || errObj?.statusCode === 400))
    ) {
      res.status(400).json({
        error: 'Malformed JSON request body.',
        code: 'INVALID_JSON',
        status: 400,
      });
      return;
    }
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413 || errObj?.statusCode === 413) {
      res.status(413).json({
        error: 'Request payload exceeds allowed size limit.',
        code: 'PAYLOAD_TOO_LARGE',
        status: 413,
      });
      return;
    }
    console.error('Unhandled API error:', err);
    if (
      !req.path.startsWith('/api/v1/staff/bugs') &&
      !req.path.startsWith('/api/v1/telemetry/client-error')
    ) {
      (res.locals as {__bugReported?: boolean}).__bugReported = true;
      reportBugSafe(db, {
        source: 'api_error',
        service: 'maple-api',
        component: 'express_error_middleware',
        httpMethod: req.method,
        httpPath: req.path,
        httpStatus: 500,
        errorName: err instanceof Error ? err.name : 'UnhandledError',
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : null,
      });
    }
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.status(500).json({
        error: 'Internal server error.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
      return;
    }
    next(err);
  });

  return {app, config, db};
}
