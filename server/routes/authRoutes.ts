import crypto from 'node:crypto';
import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  changeAccountEmail,
  changeOrSetEmailPassword,
  claimLegacyEntitlementsForUser,
  completeMapleAccount,
  createPasswordResetRequest,
  createSession,
  deleteOwnAccount,
  equipCosmeticForMinecraftUuid,
  issueEmailVerification,
  loginWithEmail,
  normalizeNotifyPreference,
  registerWithEmail,
  resetPasswordWithToken,
  resolveSession,
  revokeAllUserSessions,
  revokeSessionByToken,
  SESSION_TTL_SECONDS,
  unlinkDiscordIdentity,
  unlinkMinecraftIdentity,
  updateHandle,
  updatePunishmentNotifyPreference,
  verifyEmailToken,
} from '../services/accountRepo.ts';
import type {AccountView} from '../services/accountRepo.ts';
import {
  equipBadgeForMinecraftUuid,
  resolveBadgesForMinecraftUuid,
  unequipBadgeForMinecraftUuid,
} from '../services/badgesRepo.ts';
import {getStoreCatalogCapabilities} from '../services/tebexService.ts';
import {resolveAssetBaseUrl} from '../services/cosmeticAssets.ts';
import {removeMapleDiscordRoles, syncMapleDiscordRoles} from '../services/discordOAuth.ts';
import {sendPasswordResetEmail, sendVerificationEmail} from '../services/mailer.ts';
import {
  createDiscordLinkCode,
  listOwnPaymentRecords,
  verifyDiscordBotLinkCode,
} from '../services/staffRepo.ts';
import {getPublicFeatureState} from '../services/featureFlagsRepo.ts';
import {resolveSupportStaffContext} from '../services/supportRbac.ts';
import {
  clearAuthCookie,
  isSupportRequest,
  resolveTrustedBaseUrl,
  SESSION_COOKIE_NAME,
  setAuthCookie,
} from '../utils/cookies.ts';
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

function getClientMeta(req: Request): {userAgent: string; ipAddress: string} {
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  const ip = req.ip || req.socket?.remoteAddress || '';
  return {userAgent: ua, ipAddress: ip};
}

function resolveRequestBaseUrl(req: Request, config: ServerConfig): string {
  return resolveTrustedBaseUrl(req, config);
}

export function createRequireSessionMiddleware(
  db: MapleDatabase,
  options?: {allowBlockedForSupport?: boolean},
) {
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await resolveSession(db, rawToken, {
      allowBlockedForSupport: options?.allowBlockedForSupport,
    });
    if (!session) {
      res
        .status(401)
        .json({error: 'Authentication required. Please sign in to your Maple Account.'});
      return;
    }
    req.mapleSession = session;
    next();
  };
}

export function createRequireCompletedMapleAccountMiddleware() {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account) {
      res
        .status(401)
        .json({error: 'Authentication required. Please sign in to your Maple Account.'});
      return;
    }
    if (!account.mapleAccountCompleted) {
      res.status(403).json({
        code: 'MAPLE_ACCOUNT_INCOMPLETE',
        error:
          'Complete your Maple Account in Account Settings before opening linked Support Tickets.',
      });
      return;
    }
    next();
  };
}

export function registerAuthAndAccountRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    mailerHooks?: MailerHooks;
    discordFetch?: typeof fetch;
  },
): void {
  const {config, db, csrfMiddleware, discordFetch} = deps;
  const sendVerifyMail = deps.mailerHooks?.sendVerification ?? sendVerificationEmail;
  const sendResetMail = deps.mailerHooks?.sendPasswordReset ?? sendPasswordResetEmail;

  const authRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 15,
    keyPrefix: 'maple-auth',
  });

  const requireSession = createRequireSessionMiddleware(db);
  const legacyPasswordAuthEnabled = Boolean(config.auth?.enableLegacyPasswordAuth);
  const rejectLegacyPasswordAuth = (_req: Request, res: Response, next: NextFunction): void => {
    if (legacyPasswordAuthEnabled) {
      next();
      return;
    }
    res.status(410).json({
      code: 'MICROSOFT_AUTH_ONLY',
      error:
        'Maple Account password authentication and registration have been removed. Sign in with Microsoft instead.',
    });
  };

  app.get('/api/v1/auth/me', async (req: Request, res: Response) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await resolveSession(db, rawToken, {
        assetBaseUrl: resolveAssetBaseUrl(config),
        allowBlockedForSupport: isSupportRequest(req, config),
      });
      if (rawToken && !session) {
        clearAuthCookie(req, res, config, SESSION_COOKIE_NAME);
      }

      const verifiedMcUuid =
        session?.account.linkedMinecraft?.ownershipVerifiedViaMicrosoft
          ? session.account.linkedMinecraft.minecraftUuid
          : null;
      const [payments, tebexCapabilities, supportStaff, publicFeatureState] = await Promise.all([
        session
          ? listOwnPaymentRecords(db, session.userId, verifiedMcUuid)
          : Promise.resolve([]),
        getStoreCatalogCapabilities(db, config),
        resolveSupportStaffContext(db, session?.account),
        getPublicFeatureState(db),
      ]);
      const staffTeamRow =
        supportStaff.isSupportStaff && supportStaff.teamId
          ? await db
              .queryOne<{name: string}>(`SELECT name FROM support_teams WHERE id = $1`, [
                supportStaff.teamId,
              ])
              .catch(() => null)
          : null;

      res.json({
        account: session?.account ?? null,
        supportAccess: {
          isSupportStaff: supportStaff.isSupportStaff,
          isAdminPanelEligible: supportStaff.isAdminPanelEligible,
          roleSlug: supportStaff.roleSlug,
          roleName: supportStaff.roleName,
          teamId: supportStaff.teamId,
          teamName: staffTeamRow?.name ?? null,
          availability: supportStaff.availability,
          displayName: supportStaff.displayName,
          avatarIconId: supportStaff.avatarIconId,
          avatarIconUrl: supportStaff.avatarIconUrl,
          permissions: Array.from(supportStaff.permissions),
        },
        transactions: payments.map((p) => {
          const isManual =
            p.provider === 'staff_adjustment' ||
            p.provider === 'manual_grant' ||
            p.provider === 'staff_manual_receipt';
          const txType = isManual
            ? ('reward_grant' as const)
            : p.bundleId.startsWith('maple-plus-')
              ? ('maple_plus_subscription' as const)
              : p.shardsAmount === 0
                ? ('cosmetic_purchase' as const)
                : ('shards_bundle_purchase' as const);

          return {
            id: p.id,
            type: txType,
            amountShards: p.shardsAmount,
            status: p.status === 'disputed' ? ('disputed' as const) : p.status,
            description: `${p.bundleName}${p.notes ? ` · ${p.notes}` : ''}`,
            referenceId: p.providerTxId ?? p.id,
            productId: p.bundleId,
            amountCents: p.amountCents,
            currency: p.currency,
            verificationSource: p.verificationSource,
            createdAtIso: p.createdAtIso,
          };
        }),
        capabilities: {
          discordOAuthConfigured: config.discord.configured,
          discordAutoJoinConfigured: config.discord.guildJoinConfigured,
          discordBotInteractionsConfigured: config.discord.botInteractionsConfigured,
          discordRedirectUri: config.discord.redirectUri,
          microsoftOAuthConfigured: config.microsoft.configured,
          microsoftSecretFormatWarning: config.microsoft.secretFormatLooksLikeId,
          microsoftRedirectUri: config.microsoft.redirectUri,
          microsoftOnlyAuth: !legacyPasswordAuthEnabled,
          legacyPasswordAuthEnabled,
          guestEmailSupportEnabled: true,
          emailDeliveryConfigured: config.email.configured,
          tebexCheckoutConfigured: tebexCapabilities.tebexCheckoutConfigured,
          tebexWebhookConfigured: tebexCapabilities.tebexWebhookConfigured,
          tebexProductAvailability: tebexCapabilities.productAvailability,
          featureFlags: publicFeatureState.featureFlags,
          publicBetaFeatures: publicFeatureState.publicFeatures,
        },
      });
    } catch (error) {
      console.error('Failed to resolve Maple session:', error);
      res.status(500).json({error: 'Unable to load account session.'});
    }
  });

  app.post(
    '/api/v1/auth/register',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    authRateLimit,
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          handle?: unknown;
          email?: unknown;
          password?: unknown;
        };
        const result = await registerWithEmail(db, {
          handle: typeof body.handle === 'string' ? body.handle : undefined,
          email: typeof body.email === 'string' ? body.email : '',
          password: typeof body.password === 'string' ? body.password : '',
          requireVerifiedStaffEmail: config.isProduction,
        });

        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        const session = await createSession(db, result.account.id, getClientMeta(req));
        setAuthCookie(req, res, config, SESSION_COOKIE_NAME, session.token, SESSION_TTL_SECONDS);

        let emailSent = false;
        try {
          const mailRes = await sendVerifyMail(config, {
            to: result.account.email ?? '',
            handle: result.account.handle,
            token: result.verificationToken,
            baseUrl: resolveRequestBaseUrl(req, config),
          });
          emailSent = mailRes.sent;
        } catch (err) {
          console.warn('[Maple Auth] Verification email failed:', err);
        }

        res.status(201).json({
          account: result.account,
          emailSent,
          message: emailSent
            ? 'Maple Account created. Check your inbox to verify your email address.'
            : 'Maple Account created and signed in.',
        });
      } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({error: 'Unable to create Maple Account.'});
      }
    },
  );

  app.post(
    '/api/v1/auth/login',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    authRateLimit,
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as {email?: unknown; password?: unknown};
        const result = await loginWithEmail(db, {
          email: typeof body.email === 'string' ? body.email : '',
          password: typeof body.password === 'string' ? body.password : '',
          requireVerifiedStaffEmail: config.isProduction,
          allowBlockedForSupport: isSupportRequest(req, config),
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        const session = await createSession(db, result.account.id, getClientMeta(req));
        setAuthCookie(req, res, config, SESSION_COOKIE_NAME, session.token, SESSION_TTL_SECONDS);

        res.json({account: result.account});
      } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({error: 'Unable to sign in.'});
      }
    },
  );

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

  app.get('/api/v1/account/preferences', requireSession, async (req: AuthedRequest, res: Response) => {
    try {
      res.json({
        punishmentNotifyPreference: req.mapleSession!.account.punishmentNotifyPreference,
        discordConnected: Boolean(req.mapleSession!.account.linkedDiscord?.discordUserId),
        emailConfigured: Boolean(req.mapleSession!.account.email),
        emailVerified: Boolean(req.mapleSession!.account.emailVerified),
      });
    } catch (error) {
      console.error('Get account preferences error:', error);
      res.status(500).json({error: 'Unable to load account preferences.'});
    }
  });

  app.patch(
    '/api/v1/account/preferences',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {punishmentNotifyPreference?: unknown};
        const raw = body.punishmentNotifyPreference;
        if (raw !== 'both' && raw !== 'discord' && raw !== 'email' && raw !== 'none') {
          res.status(400).json({
            error: 'Select a valid notification preference (both, discord, email, or none).',
          });
          return;
        }
        const updated = await updatePunishmentNotifyPreference(
          db,
          req.mapleSession!.userId,
          normalizeNotifyPreference(raw),
        );
        if (!updated) {
          res.status(404).json({error: 'Account not found.'});
          return;
        }
        res.json({
          account: updated,
          punishmentNotifyPreference: updated.punishmentNotifyPreference,
          message: 'Punishment notification preferences updated.',
        });
      } catch (error) {
        console.error('Update account preferences error:', error);
        res.status(500).json({error: 'Unable to save account preferences.'});
      }
    },
  );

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

  app.post(
    '/api/v1/auth/verify-email',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    authRateLimit,
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as {token?: unknown};
        const token = typeof body.token === 'string' ? body.token : '';
        const result = await verifyEmailToken(db, token);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({account: result.account, message: 'Your email address is now verified.'});
      } catch (error) {
        console.error('Verify email error:', error);
        res.status(500).json({error: 'Unable to verify email.'});
      }
    },
  );

  app.post(
    '/api/v1/auth/resend-verification',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    authRateLimit,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const issued = await issueEmailVerification(db, req.mapleSession!.userId);
        if (!issued.ok) {
          res.status(issued.status).json({error: issued.error});
          return;
        }
        const mailRes = await sendVerifyMail(config, {
          to: issued.email,
          handle: issued.handle,
          token: issued.token,
          baseUrl: resolveRequestBaseUrl(req, config),
        });
        res.json({
          ok: true,
          emailSent: mailRes.sent,
          message: mailRes.sent
            ? `Verification link sent to ${issued.email}.`
            : 'Email transport is not configured yet on this server.',
        });
      } catch (error) {
        console.error('Resend verification error:', error);
        res.status(500).json({error: 'Unable to resend verification email.'});
      }
    },
  );

  app.post(
    '/api/v1/auth/forgot-password',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    authRateLimit,
    async (req: Request, res: Response) => {
      try {
        if (!config.email.configured && !deps.mailerHooks?.sendPasswordReset && !config.email.allowDevPreview) {
          res.status(503).json({
            error:
              'Email delivery is not configured on the server yet (missing SMTP_HOST, SMTP_USER, or SMTP_PASS).',
          });
          return;
        }

        const body = (req.body ?? {}) as {email?: unknown};
        const rawEmail = typeof body.email === 'string' ? body.email : '';
        const resetReq = await createPasswordResetRequest(db, rawEmail);
        if (resetReq.found) {
          try {
            const mailRes = await sendResetMail(config, {
              to: resetReq.email,
              handle: resetReq.handle,
              token: resetReq.token,
              baseUrl: resolveRequestBaseUrl(req, config),
            });
            if (!mailRes.sent && !mailRes.devPreviewUrl) {
              res.status(503).json({
                error:
                  'Email delivery is not ready on this server. Verify SMTP_HOST, SMTP_USER, SMTP_PASS, and EMAIL_FROM.',
              });
              return;
            }
          } catch (mailErr) {
            const errMsg = mailErr instanceof Error ? mailErr.message : 'SMTP error';
            console.error('[Maple Auth] Password reset email delivery failed:', errMsg);
            res.status(502).json({
              error:
                'Unable to send the password reset email through the mail server. Check SMTP credentials and domain SPF/DKIM settings.',
            });
            return;
          }
        }
        res.json({
          ok: true,
          message:
            'If an email-backed Maple Account matches that address, a password reset link has been sent (check Inbox and Spam).',
        });
      } catch (error) {
        console.error('Forgot password error:', error);
        res.status(500).json({error: 'Unable to process password reset request.'});
      }
    },
  );

  app.post(
    '/api/v1/auth/reset-password',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    authRateLimit,
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as {token?: unknown; newPassword?: unknown};
        const result = await resetPasswordWithToken(db, {
          token: typeof body.token === 'string' ? body.token : '',
          newPassword: typeof body.newPassword === 'string' ? body.newPassword : '',
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          ok: true,
          message: 'Password updated. Please sign in with your new password.',
        });
      } catch (error) {
        console.error('Reset password error:', error);
        res.status(500).json({error: 'Unable to reset password.'});
      }
    },
  );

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

  app.post(
    '/api/v1/account/password',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          currentPassword?: unknown;
          newPassword?: unknown;
          email?: unknown;
        };
        const result = await changeOrSetEmailPassword(db, {
          userId: req.mapleSession!.userId,
          currentPassword:
            typeof body.currentPassword === 'string' ? body.currentPassword : undefined,
          newPassword: typeof body.newPassword === 'string' ? body.newPassword : '',
          emailForOAuthOnlyAccount: typeof body.email === 'string' ? body.email : undefined,
          currentSessionId: req.mapleSession!.sessionId,
          requireVerifiedStaffEmail: config.isProduction,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          account: result.account,
          message: 'Password settings updated.',
        });
      } catch (error) {
        console.error('Account password update error:', error);
        res.status(500).json({error: 'Unable to update account password.'});
      }
    },
  );

  app.patch(
    '/api/v1/account/email',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    authRateLimit,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          newEmail?: unknown;
          email?: unknown;
          currentPassword?: unknown;
        };
        const rawEmail =
          typeof body.newEmail === 'string'
            ? body.newEmail
            : typeof body.email === 'string'
              ? body.email
              : '';
        const result = await changeAccountEmail(db, {
          userId: req.mapleSession!.userId,
          newEmail: rawEmail,
          currentPassword:
            typeof body.currentPassword === 'string' ? body.currentPassword : undefined,
          currentSessionId: req.mapleSession!.sessionId,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        let emailSent = false;
        try {
          const mailRes = await sendVerifyMail(config, {
            to: result.newEmail,
            handle: result.account.handle,
            token: result.verificationToken,
            baseUrl: resolveRequestBaseUrl(req, config),
          });
          emailSent = mailRes.sent;
        } catch (err) {
          console.warn('[Maple Auth] Email change verification email failed:', err);
        }

        res.json({
          ok: true,
          account: result.account,
          emailSent,
          message: emailSent
            ? `Email updated to ${result.newEmail}. Check your new inbox to verify it.`
            : `Email updated to ${result.newEmail}. Verify your new address once email delivery is available.`,
        });
      } catch (error) {
        console.error('Account email change error:', error);
        res.status(500).json({error: 'Unable to change account email address.'});
      }
    },
  );

  app.delete(
    '/api/v1/account',
    csrfMiddleware,
    authRateLimit,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          currentPassword?: unknown;
          reauthToken?: unknown;
          confirmText?: unknown;
        };
        const result = await deleteOwnAccount(db, {
          userId: req.mapleSession!.userId,
          currentPassword:
            typeof body.currentPassword === 'string' ? body.currentPassword : undefined,
          reauthToken: typeof body.reauthToken === 'string' ? body.reauthToken : undefined,
          confirmText: typeof body.confirmText === 'string' ? body.confirmText : '',
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        if (result.discordUserId) {
          await removeMapleDiscordRoles(config, {
            discordUserId: result.discordUserId,
            removeDiscordLinked: true,
            removeMinecraftLinked: true,
            removeMaplePlus: true,
            fetchImpl: discordFetch,
          }).catch(() => null);
        }

        clearAuthCookie(req, res, config, SESSION_COOKIE_NAME);
        res.json({
          ok: true,
          deletedUserId: result.deletedUserId,
          message: 'Your Maple Account has been permanently deleted.',
        });
      } catch (error) {
        console.error('Account self-delete error:', error);
        res.status(500).json({error: 'Unable to delete account.'});
      }
    },
  );

  app.post(
    '/api/v1/account/complete',
    rejectLegacyPasswordAuth,
    csrfMiddleware,
    authRateLimit,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          handle?: unknown;
          email?: unknown;
          password?: unknown;
        };
        const result = await completeMapleAccount(db, {
          userId: req.mapleSession!.userId,
          handle: typeof body.handle === 'string' ? body.handle : undefined,
          email: typeof body.email === 'string' ? body.email : '',
          password: typeof body.password === 'string' ? body.password : '',
          requireVerifiedStaffEmail: config.isProduction,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        let emailSent = false;
        if (result.verificationToken && result.account.email) {
          try {
            const mailRes = await sendVerifyMail(config, {
              to: result.account.email,
              handle: result.account.handle,
              token: result.verificationToken,
              baseUrl: resolveRequestBaseUrl(req, config),
            });
            emailSent = mailRes.sent;
          } catch (err) {
            console.warn('[Maple Auth] Completion verification email failed:', err);
          }
        }

        res.json({
          ok: true,
          account: result.account,
          emailSent,
          message: emailSent
            ? 'Maple Account completed. Check your inbox to verify your email address.'
            : 'Maple Account completed. You can now open Support Tickets and manage full account settings.',
        });
      } catch (error) {
        console.error('Complete Maple Account error:', error);
        res.status(500).json({error: 'Unable to complete Maple Account.'});
      }
    },
  );

  app.post(
    '/api/v1/account/claims/legacy',
    csrfMiddleware,
    authRateLimit,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const claimed = await claimLegacyEntitlementsForUser(db, req.mapleSession!.userId);
        if (!claimed.ok) {
          res.status(claimed.status).json({error: claimed.error});
          return;
        }

        if (claimed.claimedCount > 0) {
          await syncMapleDiscordRoles(db, config, req.mapleSession!.userId, {
            fetchImpl: discordFetch,
          }).catch(() => null);
        }

        res.json({
          ok: true,
          claimedCount: claimed.claimedCount,
          minecraftUuid: claimed.minecraftUuid,
          account: claimed.account,
          message:
            claimed.claimedCount > 0
              ? `Claimed ${claimed.claimedCount} legacy entitlement(s) onto Minecraft UUID ${claimed.minecraftUuid}.`
              : 'No pending legacy entitlements found to claim.',
        });
      } catch (error) {
        console.error('Legacy entitlement claim error:', error);
        res.status(500).json({error: 'Unable to claim legacy entitlements.'});
      }
    },
  );

  app.patch(
    '/api/v1/account/cosmetics/equip',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const account = req.mapleSession!.account;
        if (!account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
          res.status(403).json({
            error: 'Link and verify a Minecraft: Java Edition account before managing cosmetics.',
          });
          return;
        }
        const body = (req.body ?? {}) as {cosmeticId?: unknown; equipped?: unknown};
        const cosmeticId = typeof body.cosmeticId === 'string' ? body.cosmeticId.trim() : '';
        if (!cosmeticId) {
          res.status(400).json({error: 'cosmeticId is required.'});
          return;
        }
        const equipped = body.equipped !== false;
        const equipRes = await equipCosmeticForMinecraftUuid(
          db,
          account.linkedMinecraft.minecraftUuid,
          cosmeticId,
          equipped,
        );
        if (!equipRes.ok) {
          res.status(equipRes.status).json({error: equipRes.error});
          return;
        }
        const refreshed = await resolveSession(
          db,
          req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
          {assetBaseUrl: resolveAssetBaseUrl(config)},
        );
        res.json({ok: true, account: refreshed?.account ?? account});
      } catch (error) {
        console.error('Cosmetic equip error:', error);
        res.status(500).json({error: 'Unable to update cosmetic equip state.'});
      }
    },
  );

  app.get('/api/v1/account/badges', requireSession, async (req: AuthedRequest, res: Response) => {
    try {
      const account = req.mapleSession!.account;
      const mcUuid =
        account.linkedMinecraft?.ownershipVerifiedViaMicrosoft && account.linkedMinecraft.minecraftUuid
          ? account.linkedMinecraft.minecraftUuid
          : null;
      const badges = mcUuid ? await resolveBadgesForMinecraftUuid(db, mcUuid) : [];
      res.json({
        badges,
        equippedBadge: badges.find((b) => b.equipped) ?? null,
      });
    } catch (error) {
      console.error('Account badges list error:', error);
      res.status(500).json({error: 'Unable to load account badges.'});
    }
  });

  const handleAccountBadgeEquip = async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const account = req.mapleSession!.account;
      if (!account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
        res.status(403).json({
          error: 'Link and verify a Minecraft: Java Edition account before managing badges.',
        });
        return;
      }
      const body = (req.body ?? {}) as {badgeId?: unknown; equipped?: unknown};
      const badgeId = typeof body.badgeId === 'string' ? body.badgeId.trim() : '';
      if (body.equipped === false) {
        const unequipRes = await unequipBadgeForMinecraftUuid(db, {
          minecraftUuid: account.linkedMinecraft.minecraftUuid,
          actorUserId: account.id,
          actorHandle: account.handle,
        });
        if (!unequipRes.ok) {
          res.status(unequipRes.status).json({error: unequipRes.error});
          return;
        }
        const refreshed = await resolveSession(
          db,
          req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
          {assetBaseUrl: resolveAssetBaseUrl(config)},
        );
        res.json({
          ok: true,
          equippedBadge: null,
          badges: unequipRes.badges,
          account: refreshed?.account ?? account,
        });
        return;
      }
      if (!badgeId) {
        res.status(400).json({error: 'badgeId is required.'});
        return;
      }
      const equipRes = await equipBadgeForMinecraftUuid(db, {
        minecraftUuid: account.linkedMinecraft.minecraftUuid,
        badgeId,
        actorUserId: account.id,
        actorHandle: account.handle,
      });
      if (!equipRes.ok) {
        res.status(equipRes.status).json({error: equipRes.error, code: equipRes.code});
        return;
      }
      const refreshed = await resolveSession(
        db,
        req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
        {assetBaseUrl: resolveAssetBaseUrl(config)},
      );
      res.json({
        ok: true,
        equippedBadge: equipRes.equippedBadge,
        badges: equipRes.badges,
        account: refreshed?.account ?? account,
      });
    } catch (error) {
      console.error('Account badge equip error:', error);
      res.status(500).json({error: 'Unable to update equipped badge.'});
    }
  };

  app.post('/api/v1/account/badges/equip', csrfMiddleware, requireSession, handleAccountBadgeEquip);
  app.patch('/api/v1/account/badges/equip', csrfMiddleware, requireSession, handleAccountBadgeEquip);

  app.post(
    '/api/v1/account/badges/unequip',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const account = req.mapleSession!.account;
        if (!account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
          res.status(403).json({
            error: 'Link and verify a Minecraft: Java Edition account before managing badges.',
          });
          return;
        }
        const unequipRes = await unequipBadgeForMinecraftUuid(db, {
          minecraftUuid: account.linkedMinecraft.minecraftUuid,
          actorUserId: account.id,
          actorHandle: account.handle,
        });
        if (!unequipRes.ok) {
          res.status(unequipRes.status).json({error: unequipRes.error});
          return;
        }
        const refreshed = await resolveSession(
          db,
          req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
          {assetBaseUrl: resolveAssetBaseUrl(config)},
        );
        res.json({
          ok: true,
          equippedBadge: null,
          badges: unequipRes.badges,
          account: refreshed?.account ?? account,
        });
      } catch (error) {
        console.error('Account badge unequip error:', error);
        res.status(500).json({error: 'Unable to unequip badge.'});
      }
    },
  );

  app.post(
    '/api/v1/discord/link-code',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const created = await createDiscordLinkCode(db, req.mapleSession!.userId);
        res.json(created);
      } catch (error) {
        console.error('Discord link code generation error:', error);
        res.status(500).json({error: 'Unable to generate Discord link code.'});
      }
    },
  );

  app.post('/api/v1/discord/bot/verify-link', async (req: Request, res: Response) => {
    try {
      if (!config.discord.botSecret) {
        res.status(503).json({
          error: 'DISCORD_BOT_SECRET is not configured on the Maple web server.',
        });
        return;
      }
      const authHeader = req.headers.authorization ?? '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const expectedDigest = crypto.createHash('sha256').update(config.discord.botSecret).digest();
      const providedDigest = crypto.createHash('sha256').update(token).digest();
      if (!token || !crypto.timingSafeEqual(expectedDigest, providedDigest)) {
        res.status(401).json({error: 'Invalid Discord bot secret.'});
        return;
      }

      const body = (req.body ?? {}) as {
        code?: unknown;
        discordUserId?: unknown;
        username?: unknown;
        globalName?: unknown;
        avatarUrl?: unknown;
        guildMemberVerified?: unknown;
      };
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      const discordUserId = typeof body.discordUserId === 'string' ? body.discordUserId.trim() : '';
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!code || !discordUserId || !username) {
        res.status(400).json({error: 'code, discordUserId, and username are required.'});
        return;
      }

      const result = await verifyDiscordBotLinkCode(db, {
        code,
        discordUserId,
        username,
        globalName: typeof body.globalName === 'string' ? body.globalName : undefined,
        avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl : null,
        guildMemberVerified: typeof body.guildMemberVerified === 'boolean' ? body.guildMemberVerified : true,
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      await syncMapleDiscordRoles(db, config, result.userId, {
        fetchImpl: discordFetch,
      }).catch(() => null);
      res.json(result);
    } catch (error) {
      console.error('Discord bot verify-link error:', error);
      res.status(500).json({error: 'Unable to verify Discord link code.'});
    }
  });

  app.delete(
    '/api/v1/account/links/discord',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const existingDiscord = await db.queryOne<{discord_user_id: string}>(
          `SELECT discord_user_id FROM linked_discord_identities WHERE user_id = $1`,
          [req.mapleSession!.userId],
        );
        const result = await unlinkDiscordIdentity(db, req.mapleSession!.userId);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        if (existingDiscord?.discord_user_id) {
          await removeMapleDiscordRoles(config, {
            discordUserId: existingDiscord.discord_user_id,
            removeDiscordLinked: true,
            removeMinecraftLinked: true,
            removeMaplePlus: true,
            fetchImpl: discordFetch,
          }).catch(() => null);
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
        const linkedDiscord = await db.queryOne<{discord_user_id: string}>(
          `SELECT discord_user_id FROM linked_discord_identities WHERE user_id = $1`,
          [req.mapleSession!.userId],
        );
        const result = await unlinkMinecraftIdentity(db, req.mapleSession!.userId);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        if (linkedDiscord?.discord_user_id) {
          await removeMapleDiscordRoles(config, {
            discordUserId: linkedDiscord.discord_user_id,
            removeDiscordLinked: false,
            removeMinecraftLinked: true,
            fetchImpl: discordFetch,
          }).catch(() => null);
        }
        res.json({account: result.account});
      } catch (error) {
        console.error('Minecraft unlink error:', error);
        res.status(500).json({error: 'Unable to disconnect Microsoft / Minecraft account.'});
      }
    },
  );

  app.post(
    '/api/v1/maple-plus/subscribe',
    csrfMiddleware,
    requireSession,
    (_req: AuthedRequest, res: Response) => {
      res.status(410).json({
        error:
          'Direct Maple+ activation is disabled. Complete checkout through Tebex via /api/v1/store/checkout to activate Maple+.',
      });
    },
  );
}
