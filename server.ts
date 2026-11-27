import path from 'node:path';
import {pathToFileURL} from 'node:url';
import 'dotenv/config';
import cookieParser from 'cookie-parser';
import express from 'express';
import type {Express} from 'express';
import minecraftSkinHandler from './api/minecraft-skin.ts';
import {loadServerConfig} from './server/config/env.ts';
import type {ServerConfig} from './server/config/env.ts';
import {createDatabase} from './server/db/client.ts';
import type {MapleDatabase} from './server/db/client.ts';
import {runMigrations} from './server/db/migrations.ts';
import {registerAuthAndAccountRoutes} from './server/routes/authRoutes.ts';
import type {MailerHooks} from './server/routes/authRoutes.ts';
import {registerOAuthRoutes} from './server/routes/oauthRoutes.ts';
import type {OAuthProviderOverrides} from './server/routes/oauthRoutes.ts';
import {createCsrfMiddleware} from './server/utils/cookies.ts';

const DISCORD_VERIFICATION_CONTENT = 'dh=9dc6d0cd77a0ba36c47fbdc48430e43b1f023e72';

export interface CreateMapleAppOptions {
  config?: ServerConfig;
  db?: MapleDatabase;
  skipFrontend?: boolean;
  mailerHooks?: MailerHooks;
  oauthOverrides?: OAuthProviderOverrides;
}

export async function createMapleApp(options: CreateMapleAppOptions = {}): Promise<{
  app: Express;
  config: ServerConfig;
  db: MapleDatabase;
}> {
  const config = options.config ?? loadServerConfig();

  const db = options.db ?? createDatabase(config);
  const applied = await runMigrations(db);
  if (applied.length > 0) {
    console.info(`[Maple DB] Applied migrations: ${applied.join(', ')}`);
  }

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({limit: '64kb'}));
  app.use(cookieParser());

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
      microsoftOAuthConfigured: config.microsoft.configured,
      emailDeliveryConfigured: config.email.configured,
    });
  });

  const csrfMiddleware = createCsrfMiddleware(config);
  registerAuthAndAccountRoutes(app, {
    config,
    db,
    csrfMiddleware,
    mailerHooks: options.mailerHooks,
  });
  registerOAuthRoutes(app, {
    config,
    db,
    csrfMiddleware,
    overrides: options.oauthOverrides,
  });

  if (!options.skipFrontend) {
    if (!config.isProduction) {
      const {createServer: createViteServer} = await import('vite');
      const vite = await createViteServer({
        server: {middlewareMode: true, hmr: false},
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir, {index: false}));
      app.get(/^\/(?!api\/|\.well-known\/).*$/, (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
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
    .then(({app, config}) => {
      app.listen(config.port, '0.0.0.0', () => {
        console.info(`Maple server listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`);
      });
    })
    .catch((err) => {
      console.error('Failed to start Maple server:', err);
      process.exit(1);
    });
}
