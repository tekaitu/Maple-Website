import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {resolveSession} from '../services/accountRepo.ts';
import {
  handleDiscordInteraction,
  verifyDiscordRequestSignature,
} from '../services/discordBot.ts';
import type {DiscordInteractionPayload} from '../services/discordBot.ts';
import {
  completeDiscordBotLinkSession,
  inspectDiscordBotLinkSession,
} from '../services/discordBotRepo.ts';
import {syncMapleDiscordRoles} from '../services/discordOAuth.ts';
import {createRequireSessionMiddleware} from './authRoutes.ts';
import type {AuthedRequest} from './authRoutes.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';

export interface RawBodyRequest extends Request {
  rawBody?: string;
}

function resolveTrustedLinkBaseUrl(req: Request, config: ServerConfig): string {
  const host = req.headers.host;
  if (!host) return config.appUrl;

  const proto =
    req.secure ||
    (typeof req.headers['x-forwarded-proto'] === 'string' &&
      req.headers['x-forwarded-proto'].split(',')[0].trim() === 'https')
      ? 'https'
      : 'http';

  const hostname = host.split(':')[0].toLowerCase();
  if (
    hostname === 'mapleclient.net' ||
    hostname === 'www.mapleclient.net' ||
    hostname.endsWith('.vercel.app') ||
    hostname.endsWith('.run.app') ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1'
  ) {
    return `${proto}://${host}`;
  }
  return config.appUrl;
}

export function registerDiscordBotRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    fetchImpl?: typeof fetch;
  },
): void {
  const {config, db, csrfMiddleware, fetchImpl} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  const linkRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 25,
    keyPrefix: 'maple-discord-link-session',
  });

  app.post(
    ['/api/discord/interactions', '/api/discord/interactions/'],
    async (req: RawBodyRequest, res: Response) => {
      try {
        const signature = req.header('X-Signature-Ed25519');
        const timestamp = req.header('X-Signature-Timestamp');
        const rawBody = typeof req.rawBody === 'string' ? req.rawBody : '';

        const verified = verifyDiscordRequestSignature({
          publicKeyHex: config.discord.publicKey,
          signatureHex: signature,
          timestamp,
          rawBody,
        });

        if (!verified) {
          res.status(401).json({error: 'Invalid Discord request signature.'});
          return;
        }

        const payload = req.body as DiscordInteractionPayload | undefined;
        if (!payload || typeof payload.type !== 'number') {
          res.status(400).json({error: 'Malformed Discord interaction payload.'});
          return;
        }

        const result = await handleDiscordInteraction({
          config,
          db,
          payload,
          baseUrl: resolveTrustedLinkBaseUrl(req, config),
          fetchImpl,
        });
        res.status(result.status).json(result.body);
      } catch (error) {
        console.error('Discord interaction handler failed:', error);
        res.status(500).json({error: 'Discord interaction failed.'});
      }
    },
  );

  app.get('/api/v1/discord/link-session', linkRateLimit, async (req: Request, res: Response) => {
    try {
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const session = await resolveSession(
        db,
        req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
      );
      const inspected = await inspectDiscordBotLinkSession(db, token, session?.userId ?? null);
      if (!inspected.ok) {
        res.status(inspected.status).json({error: inspected.error});
        return;
      }
      res.json({ok: true, session: inspected.session});
    } catch (error) {
      console.error('Inspect Discord bot link session error:', error);
      res.status(500).json({error: 'Unable to verify Discord linking session.'});
    }
  });

  app.post(
    '/api/v1/discord/link-session/complete',
    csrfMiddleware,
    linkRateLimit,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {token?: unknown};
        const token = typeof body.token === 'string' ? body.token : '';

        const completed = await completeDiscordBotLinkSession(db, {
          token,
          sessionUserId: req.mapleSession!.userId,
        });
        if (!completed.ok) {
          res.status(completed.status).json({error: completed.error});
          return;
        }

        await syncMapleDiscordRoles(db, config, req.mapleSession!.userId, {
          fetchImpl,
        }).catch(() => null);

        res.json({
          ok: true,
          account: completed.account,
          message: `Discord account @${completed.account.linkedDiscord?.username ?? 'discord'} linked successfully to @${completed.account.handle}.`,
        });
      } catch (error) {
        console.error('Complete Discord bot link session error:', error);
        res.status(500).json({error: 'Unable to complete Discord linking session.'});
      }
    },
  );
}
