import crypto from 'node:crypto';
import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {resolveSession} from '../services/accountRepo.ts';
import {
  createPunishment,
  listPunishments,
  normalizePunishmentEvidenceType,
  normalizePunishmentPlatform,
  normalizePunishmentType,
  type EvidenceInput,
} from '../services/punishmentsRepo.ts';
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

function verifyDiscordBotSecret(req: Request, secret: string): boolean {
  if (!secret || !secret.trim()) return false;
  const auth = req.header('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice('Bearer '.length).trim();
  if (!token) return false;
  const providedDigest = crypto.createHash('sha256').update(token).digest();
  const expectedDigest = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

function parseDiscordPunishmentEvidences(raw: unknown): EvidenceInput[] {
  if (!Array.isArray(raw)) return [];
  const results: EvidenceInput[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const evType = normalizePunishmentEvidenceType(obj.evidenceType);
    if (!evType) continue;
    results.push({
      evidenceType: evType,
      title: typeof obj.title === 'string' ? obj.title : undefined,
      url: typeof obj.url === 'string' ? obj.url : undefined,
      note: typeof obj.note === 'string' ? obj.note : undefined,
      originalName: typeof obj.originalName === 'string' ? obj.originalName : undefined,
      mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : undefined,
      contentBase64: typeof obj.contentBase64 === 'string' ? obj.contentBase64 : undefined,
    });
  }
  return results;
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

  // Discord Bot cross-platform punishment endpoints
  app.get('/api/v1/discord/bot/punishments', async (req: Request, res: Response) => {
    try {
      if (!verifyDiscordBotSecret(req, config.discord.botSecret ?? '')) {
        res.status(401).json({error: 'Unauthorized.'});
        return;
      }
      const punishments = await listPunishments(db, {
        platform: typeof req.query.platform === 'string' ? req.query.platform : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        discordId: typeof req.query.discordId === 'string' ? req.query.discordId : undefined,
        targetUserId: typeof req.query.userId === 'string' ? req.query.userId : undefined,
        minecraftUuid: typeof req.query.minecraftUuid === 'string' ? req.query.minecraftUuid : undefined,
      });
      res.json({punishments});
    } catch (error) {
      console.error('Discord bot punishments list error:', error);
      res.status(500).json({error: 'Unable to load Discord punishments.'});
    }
  });

  app.post('/api/v1/discord/bot/punishments', async (req: Request, res: Response) => {
    try {
      if (!verifyDiscordBotSecret(req, config.discord.botSecret ?? '')) {
        res.status(401).json({error: 'Unauthorized.'});
        return;
      }
      const body = (req.body ?? {}) as {
        targetIdentifier?: unknown;
        targetUserId?: unknown;
        targetEmail?: unknown;
        targetDiscordId?: unknown;
        targetDiscordUsername?: unknown;
        targetMinecraftUuid?: unknown;
        targetMinecraftUsername?: unknown;
        punishmentType?: unknown;
        platform?: unknown;
        reasonId?: unknown;
        useEscalation?: unknown;
        reasons?: unknown;
        reasonText?: unknown;
        durationMinutes?: unknown;
        issuedByHandle?: unknown;
        evidences?: unknown;
      };
      const punishmentType = normalizePunishmentType(body.punishmentType);
      const platform = normalizePunishmentPlatform(body.platform ?? 'discord');
      const reasonId = typeof body.reasonId === 'string' && body.reasonId.trim() ? body.reasonId.trim() : null;
      if ((!punishmentType && !reasonId) || !platform) {
        res.status(400).json({error: 'Valid punishmentType (or reasonId) and platform are required.'});
        return;
      }
      const actorHandle =
        typeof body.issuedByHandle === 'string' && body.issuedByHandle.trim()
          ? body.issuedByHandle.trim()
          : 'MapleDiscordBot';
      const result = await createPunishment(
        db,
        {userId: null, handle: actorHandle},
        {
          targetIdentifier:
            typeof body.targetIdentifier === 'string' ? body.targetIdentifier : undefined,
          targetUserId: typeof body.targetUserId === 'string' ? body.targetUserId : null,
          targetEmail: typeof body.targetEmail === 'string' ? body.targetEmail : null,
          targetDiscordId: typeof body.targetDiscordId === 'string' ? body.targetDiscordId : null,
          targetDiscordUsername:
            typeof body.targetDiscordUsername === 'string' ? body.targetDiscordUsername : null,
          targetMinecraftUuid:
            typeof body.targetMinecraftUuid === 'string' ? body.targetMinecraftUuid : null,
          targetMinecraftUsername:
            typeof body.targetMinecraftUsername === 'string' ? body.targetMinecraftUsername : null,
          punishmentType,
          platform,
          reasonId,
          useEscalation: body.useEscalation !== false,
          reasons: Array.isArray(body.reasons)
            ? body.reasons.filter((r): r is string => typeof r === 'string')
            : [],
          reasonText: typeof body.reasonText === 'string' ? body.reasonText : '',
          durationMinutes:
            body.durationMinutes === null || body.durationMinutes === undefined || body.durationMinutes === ''
              ? null
              : Number(body.durationMinutes),
          evidences: parseDiscordPunishmentEvidences(body.evidences),
        },
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.status(201).json({
        punishment: result.punishment,
        linkedPunishments: result.linkedPunishments,
      });
    } catch (error) {
      console.error('Discord bot create punishment error:', error);
      res.status(500).json({error: 'Unable to record Discord punishment.'});
    }
  });
}
