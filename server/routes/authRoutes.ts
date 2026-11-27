import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  resolveSession,
  revokeAllUserSessions,
  revokeSessionByToken,
  unlinkDiscordIdentity,
  unlinkMinecraftIdentity,
  updateHandle,
} from '../services/accountRepo.ts';
import type {AccountView} from '../services/accountRepo.ts';
import type {sendPasswordResetEmail, sendVerificationEmail} from '../services/mailer.ts';
import {clearAuthCookie, SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';

export interface MailerHooks {
  sendVerification?: typeof sendVerificationEmail;
  sendPasswordReset?: typeof sendPasswordResetEmail;
}

export interface AuthedRequest extends Request {
  mapleSession?: {
    sessionId: string;
    userId: string;
    account: AccountView;
  };
}

export function registerAuthAndAccountRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    mailerHooks?: MailerHooks;
  },
): void {
  const {config, db, csrfMiddleware} = deps;

  const authRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 15,
    keyPrefix: 'maple-auth',
  });

  const requireSession = async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await resolveSession(db, rawToken);
    if (!session) {
      res.status(401).json({error: 'Authentication required. Please sign in to your Maple Account.'});
      return;
    }
    req.mapleSession = session;
    next();
  };

  app.get('/api/v1/auth/me', async (req: Request, res: Response) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await resolveSession(db, rawToken);
      if (rawToken && !session) {
        clearAuthCookie(req, res, config, SESSION_COOKIE_NAME);
      }

      res.json({
        account: session?.account ?? null,
        capabilities: {
          discordOAuthConfigured: config.discord.configured,
          discordRedirectUri: config.discord.redirectUri,
          microsoftOAuthConfigured: config.microsoft.configured,
          microsoftRedirectUri: config.microsoft.redirectUri,
          emailDeliveryConfigured: config.email.configured,
        },
      });
    } catch (error) {
      console.error('Failed to resolve Maple session:', error);
      res.status(500).json({error: 'Unable to load account session.'});
    }
  });

  const disabledEmailAuthResponse = (_req: Request, res: Response) => {
    res.status(403).json({
      error:
        'Maple Accounts use Microsoft sign-in only. Account creation and email/password login are disabled.',
    });
  };

  app.post('/api/v1/auth/register', csrfMiddleware, authRateLimit, disabledEmailAuthResponse);

  app.post('/api/v1/auth/login', csrfMiddleware, authRateLimit, disabledEmailAuthResponse);

  app.post('/api/v1/auth/logout', csrfMiddleware, async (req: Request, res: Response) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      if (rawToken) {
        await revokeSessionByToken(db, rawToken);
      }
      clearAuthCookie(req, res, config, SESSION_COOKIE_NAME);
      res.json({ok: true});
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({error: 'Unable to sign out.'});
    }
  });

  app.post(
    '/api/v1/auth/logout-all',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const session = req.mapleSession!;
        await revokeAllUserSessions(db, session.userId, session.sessionId);
        res.json({ok: true, message: 'All other active Maple sessions have been signed out.'});
      } catch (error) {
        console.error('Logout-all error:', error);
        res.status(500).json({error: 'Unable to revoke other sessions.'});
      }
    },
  );

  app.post('/api/v1/auth/verify-email', csrfMiddleware, authRateLimit, disabledEmailAuthResponse);

  app.post(
    '/api/v1/auth/resend-verification',
    csrfMiddleware,
    authRateLimit,
    disabledEmailAuthResponse,
  );

  app.post('/api/v1/auth/forgot-password', csrfMiddleware, authRateLimit, disabledEmailAuthResponse);

  app.post('/api/v1/auth/reset-password', csrfMiddleware, authRateLimit, disabledEmailAuthResponse);

  app.patch(
    '/api/v1/account/handle',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {handle?: unknown};
        const nextHandle = typeof body.handle === 'string' ? body.handle : '';
        const result = await updateHandle(db, req.mapleSession!.userId, nextHandle);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({account: result.account});
      } catch (error) {
        console.error('Handle update error:', error);
        res.status(500).json({error: 'Unable to update Maple handle.'});
      }
    },
  );

  app.post('/api/v1/account/password', csrfMiddleware, requireSession, disabledEmailAuthResponse);

  app.delete(
    '/api/v1/account/links/discord',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await unlinkDiscordIdentity(db, req.mapleSession!.userId);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({account: result.account});
      } catch (error) {
        console.error('Discord unlink error:', error);
        res.status(500).json({error: 'Unable to disconnect Discord account.'});
      }
    },
  );

  app.delete(
    '/api/v1/account/links/minecraft',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await unlinkMinecraftIdentity(db, req.mapleSession!.userId);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({account: result.account});
      } catch (error) {
        console.error('Minecraft unlink error:', error);
        res.status(500).json({error: 'Unable to disconnect Microsoft / Minecraft account.'});
      }
    },
  );
}
