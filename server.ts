import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import 'dotenv/config';
import express from 'express';
import type {Express} from 'express';
import {createMapleApiApp} from './server/app.ts';
import {
  getRequestHostname,
  isPanelRequest,
  isStoreRequest,
  isSupportRequest,
} from './server/utils/cookies.ts';
import {injectLinkPreviewIntoHtmlAsync} from './server/utils/linkPreview.ts';
import {
  DEFAULT_MAIN_SITE_HOSTS,
  resolveOldPanelRedirectUrl,
  resolveOldStoreRedirectUrl,
  resolveOldSupportRedirectUrl,
} from './shared/storeSurface.ts';
import type {ServerConfig} from './server/config/env.ts';
import type {MapleDatabase} from './server/db/client.ts';
import type {MailerHooks} from './server/routes/authRoutes.ts';
import type {OAuthProviderOverrides} from './server/routes/oauthRoutes.ts';
import type {SupportMailerHooks} from './server/routes/staffAndSupportRoutes.ts';
import {reportBugSafe} from './server/services/bugTrackerRepo.ts';
import {processScheduledSupportWorkflows} from './server/services/supportEngine.ts';
import type {SupportMailerDispatchHooks} from './server/services/supportRepo.ts';

export interface CreateMapleAppOptions {
  config?: ServerConfig;
  db?: MapleDatabase;
  skipFrontend?: boolean;
  mailerHooks?: MailerHooks;
  supportMailerHooks?: SupportMailerHooks;
  supportTemplateHooks?: SupportMailerDispatchHooks;
  oauthOverrides?: OAuthProviderOverrides;
  discordFetch?: typeof fetch;
  tebexFetch?: typeof fetch;
  minecraftFetch?: typeof fetch;
}

export async function createMapleApp(options: CreateMapleAppOptions = {}): Promise<{
  app: Express;
  config: ServerConfig;
  db: MapleDatabase;
}> {
  const {app, config, db} = await createMapleApiApp({
    config: options.config,
    db: options.db,
    mailerHooks: options.mailerHooks,
    supportMailerHooks: options.supportMailerHooks,
    supportTemplateHooks: options.supportTemplateHooks,
    oauthOverrides: options.oauthOverrides,
    discordFetch: options.discordFetch,
    tebexFetch: options.tebexFetch,
    minecraftFetch: options.minecraftFetch,
  });

  if (!options.skipFrontend) {
    const isHtmlPageRequest = (reqPath: string): boolean =>
      !reqPath.startsWith('/api/') &&
      !reqPath.startsWith('/.well-known/') &&
      !reqPath.startsWith('/src/') &&
      !reqPath.startsWith('/assets/') &&
      !reqPath.startsWith('/@') &&
      !reqPath.startsWith('/node_modules/') &&
      !/\.[a-z0-9]+$/i.test(reqPath);

    if (!config.isProduction) {
      const {createServer: createViteServer} = await import('vite');
      const vite = await createViteServer({
        server: {middlewareMode: true, hmr: false},
        appType: 'spa',
      });
      const indexPath = path.resolve(process.cwd(), 'index.html');
      app.use(async (req, res, next) => {
        if (req.method !== 'GET' || !isHtmlPageRequest(req.path)) {
          next();
          return;
        }
        try {
          const template = await fs.readFile(indexPath, 'utf8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, template);
          const html = await injectLinkPreviewIntoHtmlAsync(transformed, req, config.appUrl, db);
          res
            .status(200)
            .set({
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-cache',
            })
            .send(html);
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      let cachedDistHtml: string | null = null;
      app.use(express.static(distDir, {index: false}));
      app.get(/^\/(?!api\/|\.well-known\/).*$/, async (req, res, next) => {
        try {
          const hostname = getRequestHostname(req);
          const isMainSiteHost = (DEFAULT_MAIN_SITE_HOSTS as readonly string[]).includes(hostname);
          if (
            isMainSiteHost &&
            !isStoreRequest(req, config) &&
            !isPanelRequest(req, config) &&
            !isSupportRequest(req, config)
          ) {
            const qIdx = req.originalUrl.indexOf('?');
            const search = qIdx >= 0 ? req.originalUrl.slice(qIdx) : '';
            const redirectTarget =
              resolveOldStoreRedirectUrl(req.path, search, config.storeUrl) ??
              resolveOldPanelRedirectUrl(req.path, search, config.panelUrl) ??
              resolveOldSupportRedirectUrl(req.path, search, config.supportUrl);
            if (redirectTarget) {
              res.redirect(308, redirectTarget);
              return;
            }
          }
          if (!cachedDistHtml) {
            cachedDistHtml = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');
          }
          const html = await injectLinkPreviewIntoHtmlAsync(cachedDistHtml, req, config.appUrl, db);
          res
            .status(200)
            .set({
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-cache',
            })
            .send(html);
        } catch (err) {
          next(err);
        }
      });
    }
  }

  return {app, config, db};
}

const isEntryPoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  createMapleApp()
    .then(({app, config, db}) => {
      process.on('uncaughtExceptionMonitor', (err) => {
        reportBugSafe(db, {
          source: 'backend_runtime',
          service: 'maple-server',
          component: 'uncaughtExceptionMonitor',
          errorName: err?.name || 'UncaughtException',
          message: err?.message || String(err),
          stack: err?.stack ?? null,
          severityHint: 'critical',
        });
      });
      process.on('unhandledRejection', (reason) => {
        const err = reason instanceof Error ? reason : null;
        reportBugSafe(db, {
          source: 'backend_runtime',
          service: 'maple-server',
          component: 'unhandledRejection',
          errorName: err?.name || 'UnhandledRejection',
          message: err?.message || String(reason),
          stack: err?.stack ?? null,
          severityHint: 'high',
        });
      });

      app.listen(config.port, '0.0.0.0', () => {
        console.info(`Maple server listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`);
      });
      const interval = setInterval(() => {
        void processScheduledSupportWorkflows(db, config, {
          triggerSource: 'local_interval',
        }).catch((err) => {
          console.warn('[Maple Support Scheduler] Tick error:', err);
          reportBugSafe(db, {
            source: 'scheduled_job',
            service: 'maple-scheduler',
            component: 'support_workflows',
            errorName: err instanceof Error ? err.name : 'SchedulerError',
            message: err instanceof Error ? err.message : String(err),
            stack: err instanceof Error ? err.stack : null,
          });
        });
      }, 5 * 60 * 1000);
      interval.unref();
    })
    .catch((err) => {
      console.error('Failed to start Maple server:', err);
      process.exit(1);
    });
}
