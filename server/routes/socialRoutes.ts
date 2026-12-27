import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole, resolveSession} from '../services/accountRepo.ts';
import {resolveAssetBaseUrl} from '../services/cosmeticAssets.ts';
import {resolveLauncherAccessToken} from '../services/launcherRepo.ts';
import {recordLauncherStreakOpen} from '../services/dashboardOverviewRepo.ts';
import {normalizeMinecraftUuid} from '../services/minecraftOAuth.ts';
import {isEcosystemFeatureEnabled} from '../services/featureFlagsRepo.ts';
import {ECOSYSTEM_FEATURE_KEYS} from '../../shared/ecosystemFeatures.ts';
import {
  blockPlayer,
  cancelFriendRequest,
  createSocialReport,
  getBatchPresence,
  getOrCreateDmConversation,
  getRelationshipStatus,
  getSocialPrivacySettings,
  listBlockedPlayers,
  listDmConversations,
  listDmMessages,
  listFriendRequests,
  listFriends,
  listSocialReportsForStaff,
  markDmConversationRead,
  pollSocialEvents,
  removeFriend,
  respondToFriendRequest,
  reviewSocialReportByStaff,
  searchSocialPlayers,
  sendDmMessage,
  sendFriendRequest,
  unblockPlayer,
  updateSocialPrivacySettings,
  upsertPresenceHeartbeat,
} from '../services/socialRepo.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';
import {
  deleteCustomStatusForMinecraftUuid,
  deleteCustomStatusForUser,
  getCustomStatusForMinecraftUuid,
  getCustomStatusForUser,
  isMaplePlusActiveForMinecraftUuid,
  upsertCustomStatus,
  validateCustomStatusInput,
} from '../services/customStatusRepo.ts';

export interface SocialAuthContext {
  minecraftUuid: string;
  minecraftUsername: string;
  authSource: 'launcher' | 'mod' | 'web';
  linkedUserId: string | null;
}

export interface SocialAuthedRequest extends Request {
  socialAuth?: SocialAuthContext;
}

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function parseUuidQueryList(raw: unknown): string[] {
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        for (const part of item.split(',')) {
          const t = part.trim();
          if (t) out.push(t);
        }
      }
    }
    return out;
  }
  return [];
}

function socialRateKey(req: Request): string {
  const socialReq = req as SocialAuthedRequest;
  if (socialReq.socialAuth?.minecraftUuid) {
    return socialReq.socialAuth.minecraftUuid;
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function registerSocialRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  },
): void {
  const {config, db, csrfMiddleware} = deps;
  const assetBaseUrl = resolveAssetBaseUrl(config);
  const requireWebSession = createRequireSessionMiddleware(db);

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({
        error: 'Staff permissions are required for this action.',
        code: 'FORBIDDEN',
        status: 403,
      });
      return;
    }
    next();
  };

  const requireSocialAuth = async (
    req: SocialAuthedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const authHeader = req.header('Authorization') ?? '';
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        const launcherAuth = await resolveLauncherAccessToken(db, authHeader);
        if (!launcherAuth) {
          res.status(401).json({
            error: 'Invalid or expired Launcher or Mod access token.',
            code: 'UNAUTHORIZED',
            status: 401,
          });
          return;
        }
        req.socialAuth = {
          minecraftUuid: launcherAuth.minecraftUuid,
          minecraftUsername: launcherAuth.minecraftUsername,
          authSource: launcherAuth.tokenScope === 'mod' ? 'mod' : 'launcher',
          linkedUserId: launcherAuth.linkedUserId,
        };
        next();
        return;
      }

      const rawSession = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const webSession = rawSession ? await resolveSession(db, rawSession) : null;
      if (!webSession) {
        res.status(401).json({
          error: 'Valid Maple Launcher, Mod, or verified Website session is required.',
          code: 'UNAUTHORIZED',
          status: 401,
        });
        return;
      }

      const linkedMc = webSession.account.linkedMinecraft;
      if (!linkedMc || !linkedMc.ownershipVerifiedViaMicrosoft || !linkedMc.minecraftUuid) {
        res.status(403).json({
          error: 'Link and verify your Minecraft Java account to use Maple social features.',
          code: 'MINECRAFT_VERIFICATION_REQUIRED',
          status: 403,
        });
        return;
      }

      const method = req.method.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        let csrfPassed = false;
        csrfMiddleware(req, res, () => {
          csrfPassed = true;
        });
        if (!csrfPassed) return;
      }

      req.socialAuth = {
        minecraftUuid: normalizeMinecraftUuid(linkedMc.minecraftUuid),
        minecraftUsername: linkedMc.currentUsername,
        authSource: 'web',
        linkedUserId: webSession.userId,
      };
      next();
    } catch (error) {
      console.error('Social auth middleware error:', error);
      res.status(500).json({
        error: 'Unable to validate social authentication.',
        code: 'INTERNAL_ERROR',
        status: 500,
      });
    }
  };

  const socialReadLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyPrefix: 'maple-social-read',
    keyFn: socialRateKey,
  });

  const socialHeartbeatLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 60,
    keyPrefix: 'maple-social-heartbeat',
    keyFn: socialRateKey,
  });

  const socialWriteLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 60,
    keyPrefix: 'maple-social-write',
    keyFn: socialRateKey,
  });

  const socialMessageLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 45,
    keyPrefix: 'maple-social-dm-send',
    keyFn: socialRateKey,
  });

  const socialReportLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 15,
    keyPrefix: 'maple-social-report',
    keyFn: socialRateKey,
  });

  // 1. Player Search & Relationship Status
  app.get(
    '/api/v1/client/social/players/search',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const q = typeof req.query.q === 'string' ? req.query.q : '';
        if (q.trim().length < 2) {
          res.status(400).json({
            error: 'Query parameter q must be at least 2 characters.',
            code: 'VALIDATION_ERROR',
            status: 400,
          });
          return;
        }
        const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 20;
        const limit = Number.isFinite(rawLimit) ? rawLimit : 20;
        const players = await searchSocialPlayers(
          db,
          req.socialAuth!.minecraftUuid,
          q,
          limit,
          assetBaseUrl,
        );
        res.json({players});
      } catch (error) {
        console.error('Social search error:', error);
        res.status(500).json({error: 'Unable to search players.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/social/relationship/:minecraftUuid',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const result = await getRelationshipStatus(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.minecraftUuid),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json({relationship: result.relationship});
      } catch (error) {
        console.error('Social relationship lookup error:', error);
        res.status(500).json({error: 'Unable to resolve relationship.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // 2. Friends, Friend Requests & Blocks
  app.get(
    '/api/v1/client/social/friends',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const friends = await listFriends(db, req.socialAuth!.minecraftUuid, assetBaseUrl);
        res.json({friends, count: friends.length});
      } catch (error) {
        console.error('Social list friends error:', error);
        res.status(500).json({error: 'Unable to load friends list.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/social/friends/requests',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const requests = await listFriendRequests(db, req.socialAuth!.minecraftUuid, assetBaseUrl);
        res.json(requests);
      } catch (error) {
        console.error('Social list friend requests error:', error);
        res.status(500).json({error: 'Unable to load friend requests.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/social/friends/requests',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const friendsEnabled = await isEcosystemFeatureEnabled(
          db,
          ECOSYSTEM_FEATURE_KEYS.FRIEND_REQUESTS,
        );
        if (!friendsEnabled) {
          res.status(403).json({
            error: 'Friend requests are currently disabled by Maple administrators.',
            code: 'FEATURE_DISABLED',
            status: 403,
          });
          return;
        }
        const body = (req.body ?? {}) as {
          targetUuid?: unknown;
          targetUsername?: unknown;
          minecraftUuid?: unknown;
          username?: unknown;
        };
        const result = await sendFriendRequest(
          db,
          req.socialAuth!.minecraftUuid,
          {
            targetUuid: body.targetUuid ?? body.minecraftUuid,
            targetUsername: body.targetUsername ?? body.username,
          },
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(result.status).json({
          ok: true,
          action: result.action,
          request: result.request,
          friendship: result.friendship,
        });
      } catch (error) {
        console.error('Social send friend request error:', error);
        res.status(500).json({error: 'Unable to send friend request.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/social/friends/requests/:requestId/accept',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const result = await respondToFriendRequest(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.requestId),
          'accept',
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json({
          ok: true,
          action: result.action,
          requestId: result.requestId,
          friendship: result.friendship,
        });
      } catch (error) {
        console.error('Social accept friend request error:', error);
        res.status(500).json({error: 'Unable to accept friend request.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/social/friends/requests/:requestId/reject',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const result = await respondToFriendRequest(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.requestId),
          'reject',
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json({
          ok: true,
          action: result.action,
          requestId: result.requestId,
          friendship: null,
        });
      } catch (error) {
        console.error('Social reject friend request error:', error);
        res.status(500).json({error: 'Unable to reject friend request.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.delete(
    '/api/v1/client/social/friends/requests/:requestId',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const result = await cancelFriendRequest(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.requestId),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json({ok: true, cancelled: true, requestId: result.requestId});
      } catch (error) {
        console.error('Social cancel friend request error:', error);
        res.status(500).json({error: 'Unable to cancel friend request.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.delete(
    '/api/v1/client/social/friends/:minecraftUuid',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const result = await removeFriend(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.minecraftUuid),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json({ok: true, removed: result.removed, targetUuid: result.targetUuid});
      } catch (error) {
        console.error('Social remove friend error:', error);
        res.status(500).json({error: 'Unable to remove friend.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/social/blocks',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const blocks = await listBlockedPlayers(db, req.socialAuth!.minecraftUuid, assetBaseUrl);
        res.json({blocks, count: blocks.length});
      } catch (error) {
        console.error('Social list blocks error:', error);
        res.status(500).json({error: 'Unable to load blocked players.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/social/blocks',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          targetUuid?: unknown;
          targetUsername?: unknown;
          minecraftUuid?: unknown;
          username?: unknown;
          reason?: unknown;
        };
        const result = await blockPlayer(db, req.socialAuth!.minecraftUuid, {
          targetUuid: body.targetUuid ?? body.minecraftUuid,
          targetUsername: body.targetUsername ?? body.username,
          reason: body.reason,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(201).json(result);
      } catch (error) {
        console.error('Social block player error:', error);
        res.status(500).json({error: 'Unable to block player.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.delete(
    '/api/v1/client/social/blocks/:minecraftUuid',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const result = await unblockPlayer(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.minecraftUuid),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Social unblock player error:', error);
        res.status(500).json({error: 'Unable to unblock player.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // 3. Online Presence
  app.post(
    '/api/v1/client/social/presence/heartbeat',
    requireSocialAuth,
    socialHeartbeatLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          status?: unknown;
          clientSurface?: unknown;
          serverAddress?: unknown;
        };
        const defaultSurface = req.socialAuth!.authSource;
        const result = await upsertPresenceHeartbeat(db, req.socialAuth!.minecraftUuid, {
          status: body.status ?? 'online',
          clientSurface: body.clientSurface ?? defaultSurface,
          serverAddress: body.serverAddress,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        if (
          req.socialAuth!.authSource === 'launcher' &&
          result.presence.clientSurface === 'launcher'
        ) {
          await recordLauncherStreakOpen(db, {
            minecraftUuid: req.socialAuth!.minecraftUuid,
            userId: req.socialAuth!.linkedUserId,
          }).catch(() => null);
        }
        res.json({ok: true, presence: result.presence});
      } catch (error) {
        console.error('Social presence heartbeat error:', error);
        res.status(500).json({error: 'Unable to update presence.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/social/presence',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const uuids = parseUuidQueryList(req.query.uuids);
        if (uuids.length === 0) {
          res.status(400).json({
            error: 'Provide one or more UUIDs via ?uuids=uuid1,uuid2.',
            code: 'VALIDATION_ERROR',
            status: 400,
          });
          return;
        }
        const batch = await getBatchPresence(db, req.socialAuth!.minecraftUuid, uuids);
        res.json(batch);
      } catch (error) {
        console.error('Social presence batch error:', error);
        res.status(500).json({error: 'Unable to look up presence.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // 4. 1-to-1 Direct Messages & Delta Event Polling
  app.get(
    '/api/v1/client/social/conversations',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
        const conversations = await listDmConversations(
          db,
          req.socialAuth!.minecraftUuid,
          Number.isFinite(rawLimit) ? rawLimit : 50,
          assetBaseUrl,
        );
        res.json({conversations});
      } catch (error) {
        console.error('Social list conversations error:', error);
        res.status(500).json({error: 'Unable to load direct message conversations.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/social/conversations',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          peerUuid?: unknown;
          peerUsername?: unknown;
          targetUuid?: unknown;
          targetUsername?: unknown;
        };
        const result = await getOrCreateDmConversation(
          db,
          req.socialAuth!.minecraftUuid,
          {
            peerUuid: body.peerUuid ?? body.targetUuid,
            peerUsername: body.peerUsername ?? body.targetUsername,
          },
          assetBaseUrl,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(result.created ? 201 : 200).json({
          ok: true,
          created: result.created,
          conversation: result.conversation,
        });
      } catch (error) {
        console.error('Social open conversation error:', error);
        res.status(500).json({error: 'Unable to open direct message conversation.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/social/conversations/:conversationId/messages',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const result = await listDmMessages(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.conversationId),
          {
            before: req.query.before,
            after: req.query.after,
            limit: req.query.limit,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Social list messages error:', error);
        res.status(500).json({error: 'Unable to load messages.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/social/conversations/:conversationId/messages',
    requireSocialAuth,
    socialMessageLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {body?: unknown; clientNonce?: unknown};
        const result = await sendDmMessage(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.conversationId),
          {body: body.body, clientNonce: body.clientNonce},
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(result.status).json({
          ok: true,
          deduplicated: result.deduplicated,
          message: result.message,
        });
      } catch (error) {
        console.error('Social send DM error:', error);
        res.status(500).json({error: 'Unable to send direct message.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/social/conversations/:conversationId/read',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {lastReadMessageId?: unknown};
        const result = await markDmConversationRead(
          db,
          req.socialAuth!.minecraftUuid,
          paramStr(req.params.conversationId),
          {lastReadMessageId: body.lastReadMessageId},
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Social mark read error:', error);
        res.status(500).json({error: 'Unable to update read receipt.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/social/events',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const result = await pollSocialEvents(db, req.socialAuth!.minecraftUuid, {
          after: req.query.after,
          limit: req.query.limit,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.json(result);
      } catch (error) {
        console.error('Social events poll error:', error);
        res.status(500).json({error: 'Unable to poll social events.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // 5. Privacy Settings & Abuse Reporting
  app.get(
    '/api/v1/client/social/privacy',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const settings = await getSocialPrivacySettings(db, req.socialAuth!.minecraftUuid);
        res.json({settings});
      } catch (error) {
        console.error('Social get privacy error:', error);
        res.status(500).json({error: 'Unable to load privacy settings.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.patch(
    '/api/v1/client/social/privacy',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          friendRequestsPolicy?: unknown;
          presencePolicy?: unknown;
          dmPolicy?: unknown;
        };
        const result = await updateSocialPrivacySettings(db, req.socialAuth!.minecraftUuid, body);
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json({ok: true, settings: result.settings});
      } catch (error) {
        console.error('Social update privacy error:', error);
        res.status(500).json({error: 'Unable to update privacy settings.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.post(
    '/api/v1/client/social/reports',
    requireSocialAuth,
    socialReportLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          reportedUuid?: unknown;
          reportedUsername?: unknown;
          category?: unknown;
          reason?: unknown;
          conversationId?: unknown;
          messageId?: unknown;
        };
        const result = await createSocialReport(db, req.socialAuth!.minecraftUuid, body);
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.status(201).json({ok: true, report: result.report});
      } catch (error) {
        console.error('Social create report error:', error);
        res.status(500).json({error: 'Unable to submit social report.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  // 6. Staff Moderation for Social Reports
  app.get(
    '/api/v1/staff/social/reports',
    requireWebSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const reports = await listSocialReportsForStaff(db, {
          status: req.query.status,
          limit: req.query.limit,
        });
        res.json({reports});
      } catch (error) {
        console.error('Staff list social reports error:', error);
        res.status(500).json({error: 'Unable to load social moderation reports.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.patch(
    '/api/v1/staff/social/reports/:id',
    csrfMiddleware,
    requireWebSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {status?: unknown; reviewNote?: unknown};
        const result = await reviewSocialReportByStaff(
          db,
          paramStr(req.params.id),
          req.mapleSession!.userId,
          body,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code, status: result.status});
          return;
        }
        res.json({ok: true, report: result.report});
      } catch (error) {
        console.error('Staff review social report error:', error);
        res.status(500).json({error: 'Unable to update social report.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );
  // 7. Maple+ Custom Status (Web Account + Client Social API)
  app.get(
    '/api/v1/account/custom-status',
    requireWebSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const account = req.mapleSession!.account;
        const allowed = Boolean(account.maplePlus || account.maplePlusActive);
        const customStatus = allowed
          ? await getCustomStatusForUser(db, req.mapleSession!.userId)
          : null;
        res.json({ok: true, allowed, customStatus});
      } catch (error) {
        console.error('Get custom status error:', error);
        res.status(500).json({error: 'Unable to load custom status.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.put(
    '/api/v1/account/custom-status',
    csrfMiddleware,
    requireWebSession,
    socialWriteLimit,
    async (req: AuthedRequest, res: Response) => {
      try {
        const account = req.mapleSession!.account;
        const allowed = Boolean(account.maplePlus || account.maplePlusActive);
        if (!allowed) {
          res.status(403).json({
            error: 'An active Maple+ subscription is required to set a custom status.',
            code: 'MAPLE_PLUS_REQUIRED',
            status: 403,
          });
          return;
        }
        const validated = validateCustomStatusInput((req.body ?? {}) as Record<string, unknown>);
        if (!validated.ok) {
          res.status(400).json({error: validated.error, code: 'VALIDATION_ERROR', status: 400});
          return;
        }
        const mcUuid = account.linkedMinecraft?.ownershipVerifiedViaMicrosoft
          ? account.linkedMinecraft.minecraftUuid
          : null;
        const customStatus = await upsertCustomStatus(db, {
          userId: req.mapleSession!.userId,
          minecraftUuid: mcUuid,
          label: validated.label,
          colorHex: validated.colorHex,
          muteNotifications: validated.muteNotifications,
        });
        res.json({ok: true, customStatus});
      } catch (error) {
        console.error('Save custom status error:', error);
        res.status(500).json({error: 'Unable to save custom status.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.delete(
    '/api/v1/account/custom-status',
    csrfMiddleware,
    requireWebSession,
    socialWriteLimit,
    async (req: AuthedRequest, res: Response) => {
      try {
        await deleteCustomStatusForUser(db, req.mapleSession!.userId);
        res.json({ok: true, customStatus: null});
      } catch (error) {
        console.error('Delete custom status error:', error);
        res.status(500).json({error: 'Unable to clear custom status.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.get(
    '/api/v1/client/social/custom-status',
    requireSocialAuth,
    socialReadLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const uuid = req.socialAuth!.minecraftUuid;
        const allowed = await isMaplePlusActiveForMinecraftUuid(db, uuid);
        const customStatus = allowed
          ? await getCustomStatusForMinecraftUuid(db, uuid)
          : null;
        res.json({ok: true, allowed, customStatus});
      } catch (error) {
        console.error('Client get custom status error:', error);
        res.status(500).json({error: 'Unable to load custom status.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.put(
    '/api/v1/client/social/custom-status',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        const uuid = req.socialAuth!.minecraftUuid;
        const allowed = await isMaplePlusActiveForMinecraftUuid(db, uuid);
        if (!allowed) {
          res.status(403).json({
            error: 'An active Maple+ subscription is required to set a custom status.',
            code: 'MAPLE_PLUS_REQUIRED',
            status: 403,
          });
          return;
        }
        const validated = validateCustomStatusInput((req.body ?? {}) as Record<string, unknown>);
        if (!validated.ok) {
          res.status(400).json({error: validated.error, code: 'VALIDATION_ERROR', status: 400});
          return;
        }
        const userId = req.socialAuth!.linkedUserId ?? `mc:${uuid}`;
        const customStatus = await upsertCustomStatus(db, {
          userId,
          minecraftUuid: uuid,
          label: validated.label,
          colorHex: validated.colorHex,
          muteNotifications: validated.muteNotifications,
        });
        res.json({ok: true, customStatus});
      } catch (error) {
        console.error('Client save custom status error:', error);
        res.status(500).json({error: 'Unable to save custom status.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );

  app.delete(
    '/api/v1/client/social/custom-status',
    requireSocialAuth,
    socialWriteLimit,
    async (req: SocialAuthedRequest, res: Response) => {
      try {
        await deleteCustomStatusForMinecraftUuid(db, req.socialAuth!.minecraftUuid);
        res.json({ok: true, customStatus: null});
      } catch (error) {
        console.error('Client delete custom status error:', error);
        res.status(500).json({error: 'Unable to clear custom status.', code: 'INTERNAL_ERROR', status: 500});
      }
    },
  );
}
