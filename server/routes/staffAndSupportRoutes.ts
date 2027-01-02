import crypto from 'node:crypto';
import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  isStaffRole,
  isValidEmail,
  resolveSession,
  type MapleAccountStatus,
  type MapleUserRole,
} from '../services/accountRepo.ts';
import {reportBugSafe} from '../services/bugTrackerRepo.ts';
import {
  hasSupportPermission,
  resolveSupportStaffContext,
} from '../services/supportRbac.ts';
import {
  createRequirePanelPermission,
  getPermissionErrorMessage,
  hasPanelPermission,
} from '../services/panelRbac.ts';
import {canStaffAccessTicket} from '../services/supportRepo.ts';
import {
  archiveBadgeCatalogItem,
  getBadgeImageAsset,
  grantBadgeToPlayer,
  listBadgeCatalog,
  listBadgeOwnershipHistory,
  revokeAdminBadgeFromPlayer,
  setBadgePublishedState,
  upsertBadgeCatalogItem,
  type BadgeCategory,
} from '../services/badgesRepo.ts';
import {
  removeMapleDiscordRoles,
  syncMapleDiscordRoles,
  syncMapleDiscordRolesByMinecraftUuid,
} from '../services/discordOAuth.ts';
import {
  getPlayerEntitlementSummary,
  grantEntitlement,
  listCosmeticBundles,
  listLauncherAnnouncements,
  revokeEntitlementById,
  upsertCosmeticBundle,
  upsertLauncherAnnouncement,
  type EntitlementType,
} from '../services/entitlementsRepo.ts';
import {sendSupportReplyEmail, sendSupportTicketEmail} from '../services/mailer.ts';
import {
  addPunishmentEvidence,
  createPunishment,
  deletePunishmentReason,
  enrichPunishmentsWithAppealEligibility,
  getAccountPunishmentAppealContext,
  getPunishmentDetail,
  getPunishmentEvidenceBinary,
  listPunishmentReasons,
  listPunishments,
  listPunishmentsForAccount,
  listSupportBlacklist,
  normalizePunishmentEvidenceType,
  normalizePunishmentPlatform,
  normalizePunishmentStatus,
  normalizePunishmentType,
  PLATFORM_ALLOWED_PUNISHMENT_TYPES,
  previewReasonEscalation,
  PUNISHMENT_PRESET_REASONS,
  resolveTargetCandidates,
  updatePunishmentStatus,
  upsertPunishmentReason,
  type EvidenceInput,
} from '../services/punishmentsRepo.ts';
import {dispatchPunishmentNotifications} from '../services/punishmentNotifications.ts';
import {
  claimMemberReportForPunishment,
  finalizeMemberReportPunishmentLink,
  releaseMemberReportPunishmentClaim,
  resolveEffectiveGuildId,
  resolveModerationActorContext,
  type ClaimedReportHandle,
} from '../services/moderationRepo.ts';
import {
  buildReportPunishmentContextNote,
  formatReportEvidenceSummary,
} from '../../shared/discordReports.ts';
import {
  clearPlayerShardsByStaff,
  createPaymentRecordByStaff,
  createSupportTicketRecord,
  deletePlayerByAdmin,
  getPaymentDetailForStaff,
  getPlayerDetailForStaff,
  getStaffAccessibilityPreferences,
  getStaffBootstrapStatus,
  getStaffOverview,
  getSupportTicketById,
  grantPanelAccessByEmail,
  listAdminAuditLogsForStaff,
  listFinancialAuditLogsForStaff,
  listPanelAccessEmails,
  listPaymentsForStaff,
  listPlayersForStaff,
  listSupportTicketsForStaff,
  listSupportTicketsForUser,
  listTebexWebhookEventsForStaff,
  markSupportTicketDelivered,
  revokePanelAccessByEmail,
  revokePlayerSessionsByStaff,
  saveStaffAccessibilityPreferences,
  updatePaymentStatusByStaff,
  updatePlayerByStaff,
  updateSupportTicketByStaff,
  type PaymentStatus,
  type SupportTicketStatus,
} from '../services/staffRepo.ts';
import {resolveTrustedBaseUrl, SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {
  createRequireCompletedMapleAccountMiddleware,
  createRequireSessionMiddleware,
  type AuthedRequest,
} from './authRoutes.ts';

export interface SupportMailerHooks {
  sendSupportTicket?: typeof sendSupportTicketEmail;
  sendSupportReply?: typeof sendSupportReplyEmail;
}

function resolveBaseUrl(req: Request, config: ServerConfig): string {
  return resolveTrustedBaseUrl(req, config);
}

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function verifyBearerBotSecret(req: Request, secret: string): boolean {
  if (!secret || !secret.trim()) return false;
  const auth = req.header('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice('Bearer '.length).trim();
  if (!token) return false;
  const providedDigest = crypto.createHash('sha256').update(token).digest();
  const expectedDigest = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

function parseEvidenceList(raw: unknown): EvidenceInput[] {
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
      contentBase64:
        typeof obj.contentBase64 === 'string'
          ? obj.contentBase64
          : typeof obj.dataUrl === 'string'
            ? obj.dataUrl
            : undefined,
    });
  }
  return results;
}

export function registerStaffAndSupportRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    supportMailerHooks?: SupportMailerHooks;
    discordFetch?: typeof fetch;
  },
): void {
  const {config, db, csrfMiddleware, discordFetch} = deps;
  const sendTicketEmail = deps.supportMailerHooks?.sendSupportTicket ?? sendSupportTicketEmail;
  const sendReplyEmail = deps.supportMailerHooks?.sendSupportReply ?? sendSupportReplyEmail;

  const requireSession = createRequireSessionMiddleware(db);
  const requireSupportViewSession = createRequireSessionMiddleware(db, {
    allowBlockedForSupport: true,
  });
  const requireCompletedMapleAccount = createRequireCompletedMapleAccountMiddleware();

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({error: 'Staff permissions are required for this action.'});
      return;
    }
    next();
  };

  const supportRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 6,
    keyPrefix: 'maple-support',
  });

  // Authenticated Support submission (guests rejected with 401; incomplete Maple Accounts rejected with 403)
  app.post(
    '/api/v1/support/tickets',
    csrfMiddleware,
    supportRateLimit,
    requireSession,
    requireCompletedMapleAccount,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          senderName?: unknown;
          senderEmail?: unknown;
          category?: unknown;
          subject?: unknown;
          message?: unknown;
        };

        const session = req.mapleSession!;

        const senderName =
          typeof body.senderName === 'string' && body.senderName.trim()
            ? body.senderName.trim()
            : session.account.handle;
        const senderEmail =
          typeof body.senderEmail === 'string' && body.senderEmail.trim()
            ? body.senderEmail.trim()
            : session.account.email ?? '';
        const category = typeof body.category === 'string' ? body.category.trim() : 'General Support';
        const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
        const message = typeof body.message === 'string' ? body.message.trim() : '';

        if (senderName.length < 2 || senderName.length > 80) {
          res.status(400).json({error: 'Enter your name or Maple handle (2–80 characters).'});
          return;
        }
        if (!isValidEmail(senderEmail.toLowerCase())) {
          res.status(400).json({error: 'Enter a valid email address so support can reply.'});
          return;
        }
        if (subject.length < 4 || subject.length > 140) {
          res.status(400).json({error: 'Subject must be between 4 and 140 characters.'});
          return;
        }
        if (message.length < 10 || message.length > 4000) {
          res.status(400).json({error: 'Describe your issue (10–4000 characters).'});
          return;
        }

        const ticket = await createSupportTicketRecord(db, {
          userId: session.userId,
          senderName,
          senderEmail,
          category: category || 'General Support',
          subject,
          message,
          emailDelivered: false,
        });

        const displayCode = ticket.ticketCode ?? ticket.id;
        let emailDelivered = false;
        try {
          const mailResult = await sendTicketEmail(config, {
            ticketId: displayCode,
            senderName,
            senderEmail,
            category: ticket.category,
            subject: ticket.subject,
            message: ticket.message,
            accountHandle: session.account.handle,
            baseUrl: resolveBaseUrl(req, config),
          });
          emailDelivered = mailResult.inboxSent;
          if (emailDelivered) {
            await markSupportTicketDelivered(db, ticket.id, true);
          }
        } catch (err) {
          console.warn('[Maple Support] Failed to dispatch ticket email:', err);
        }

        res.status(201).json({
          ticket: {...ticket, emailDelivered},
          emailDelivered,
          supportInbox: config.email.supportInbox,
          message: emailDelivered
            ? `Support request ${displayCode} sent to Maple Support (${config.email.supportInbox}).`
            : `Support request ${displayCode} saved to our staff queue.`,
        });
      } catch (error) {
        console.error('Support ticket create error:', error);
        res.status(500).json({error: 'Unable to submit support request.'});
      }
    },
  );

  app.get('/api/v1/support/tickets/mine', requireSession, async (req: AuthedRequest, res: Response) => {
    try {
      const tickets = await listSupportTicketsForUser(db, req.mapleSession!.userId);
      res.json({tickets});
    } catch (error) {
      console.error('Support user tickets error:', error);
      res.status(500).json({error: 'Unable to load your support tickets.'});
    }
  });

  // Staff access endpoints are invisible to guests and non-staff users
  app.get('/api/v1/staff/status', async (req: Request, res: Response) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await resolveSession(db, rawToken);
      if (!session || !isStaffRole(session.account.role)) {
        res.status(404).json({error: 'Not found.'});
        return;
      }
      const bootstrap = await getStaffBootstrapStatus(db, config);
      res.json({
        isStaff: true,
        role: session.account.role,
        ...bootstrap,
      });
    } catch (error) {
      console.error('Staff status error:', error);
      res.status(500).json({error: 'Unable to check panel status.'});
    }
  });

  app.post('/api/v1/staff/claim', (_req: Request, res: Response) => {
    res.status(404).json({error: 'Not found.'});
  });

  // Staff Overview
  app.get(
    '/api/v1/staff/overview',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const stats = await getStaffOverview(db);
        res.json({stats});
      } catch (error) {
        console.error('Staff overview error:', error);
        res.status(500).json({error: 'Unable to load staff overview.'});
      }
    },
  );

  // Staff-only Accessibility Preferences
  app.get(
    '/api/v1/staff/accessibility',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const preferences = await getStaffAccessibilityPreferences(db, req.mapleSession!.userId);
        res.json({preferences});
      } catch (error) {
        console.error('Staff accessibility load error:', error);
        res.status(500).json({error: 'Unable to load accessibility preferences.'});
      }
    },
  );

  app.put(
    '/api/v1/staff/accessibility',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          textScale?: unknown;
          highContrast?: unknown;
          reducedMotion?: unknown;
        };
        const preferences = await saveStaffAccessibilityPreferences(db, {
          userId: req.mapleSession!.userId,
          textScale: body.textScale,
          highContrast: body.highContrast,
          reducedMotion: body.reducedMotion,
        });
        res.json({preferences});
      } catch (error) {
        console.error('Staff accessibility save error:', error);
        res.status(500).json({error: 'Unable to save accessibility preferences.'});
      }
    },
  );

  // Staff Player Management
  app.get(
    '/api/v1/staff/players',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const players = await listPlayersForStaff(db, {
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          role: typeof req.query.role === 'string' ? req.query.role : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
        });
        res.json({players});
      } catch (error) {
        console.error('Staff list players error:', error);
        res.status(500).json({error: 'Unable to load players.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/players/:userId',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const player = await getPlayerDetailForStaff(db, paramStr(req.params.userId));
        if (!player) {
          res.status(404).json({error: 'Player not found.'});
          return;
        }
        res.json({player});
      } catch (error) {
        console.error('Staff player detail error:', error);
        res.status(500).json({error: 'Unable to load player details.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/players/:userId',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          role?: unknown;
          accountStatus?: unknown;
          betaAccess?: unknown;
          maplePlusAction?: unknown;
          staffNote?: unknown;
          shardsDelta?: unknown;
          shardsReason?: unknown;
          targetMinecraftUuid?: unknown;
        };

        const allowedRoles: MapleUserRole[] = ['player', 'moderator', 'staff', 'admin'];
        const allowedStatuses: MapleAccountStatus[] = ['active', 'suspended', 'banned'];
        const allowedMaplePlusActions = ['grant_3m', 'grant_6m', 'grant_12m', 'revoke'] as const;

        const role =
          typeof body.role === 'string' && allowedRoles.includes(body.role as MapleUserRole)
            ? (body.role as MapleUserRole)
            : undefined;
        const accountStatus =
          typeof body.accountStatus === 'string' &&
          allowedStatuses.includes(body.accountStatus as MapleAccountStatus)
            ? (body.accountStatus as MapleAccountStatus)
            : undefined;
        const maplePlusAction =
          typeof body.maplePlusAction === 'string' &&
          allowedMaplePlusActions.includes(
            body.maplePlusAction as (typeof allowedMaplePlusActions)[number],
          )
            ? (body.maplePlusAction as (typeof allowedMaplePlusActions)[number])
            : undefined;

        const actorRole = req.mapleSession!.account.role;
        const betaAccess = typeof body.betaAccess === 'boolean' ? body.betaAccess : undefined;

        if (role !== undefined && !hasPanelPermission(actorRole, 'players.role.manage')) {
          res.status(403).json({error: getPermissionErrorMessage('players.role.manage')});
          return;
        }
        if (body.shardsDelta !== undefined) {
          if (!hasPanelPermission(actorRole, 'players.economy.adjust')) {
            res.status(403).json({error: getPermissionErrorMessage('players.economy.adjust')});
            return;
          }
          if (
            typeof body.shardsDelta !== 'number' ||
            !Number.isFinite(body.shardsDelta) ||
            !Number.isInteger(body.shardsDelta)
          ) {
            res.status(400).json({error: 'Maple Shards adjustment must be a finite integer.'});
            return;
          }
        }
        const shardsDelta = typeof body.shardsDelta === 'number' ? body.shardsDelta : undefined;
        if (
          (betaAccess !== undefined || maplePlusAction !== undefined) &&
          !hasPanelPermission(actorRole, 'players.entitlements.manage')
        ) {
          res
            .status(403)
            .json({error: getPermissionErrorMessage('players.entitlements.manage')});
          return;
        }

        const result = await updatePlayerByStaff(db, {
          actorUserId: req.mapleSession!.userId,
          actorRole,
          targetUserId: paramStr(req.params.userId),
          targetMinecraftUuid:
            typeof body.targetMinecraftUuid === 'string' ? body.targetMinecraftUuid : undefined,
          role,
          accountStatus,
          betaAccess,
          maplePlusAction,
          staffNote:
            body.staffNote === null || typeof body.staffNote === 'string'
              ? body.staffNote
              : undefined,
          shardsDelta,
          shardsReason: typeof body.shardsReason === 'string' ? body.shardsReason : undefined,
        });

        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        if (maplePlusAction) {
          if (result.player.minecraftUuid) {
            await syncMapleDiscordRolesByMinecraftUuid(
              db,
              config,
              result.player.minecraftUuid,
            ).catch(() => null);
          } else if (result.player.discordUserId) {
            await syncMapleDiscordRoles(db, config, result.player.id).catch(() => null);
          }
        }

        res.json({player: result.player});
      } catch (error) {
        console.error('Staff update player error:', error);
        res.status(500).json({error: 'Unable to update player account.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/players/:userId/clear-shards',
    csrfMiddleware,
    requireSession,
    createRequirePanelPermission('players.economy.clear'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {reason?: unknown};
        const reason = typeof body.reason === 'string' ? body.reason : undefined;
        const result = await clearPlayerShardsByStaff(db, {
          actorUserId: req.mapleSession!.userId,
          actorHandle: req.mapleSession!.account.handle,
          actorRole: req.mapleSession!.account.role,
          targetUserId: paramStr(req.params.userId),
          reason,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          ok: true,
          player: result.player,
          auditLog: result.auditLog,
          message: `Cleared ${result.auditLog.amountRemoved.toLocaleString()} Maple Shards from ${result.auditLog.targetHandle}.`,
        });
      } catch (error) {
        console.error('Staff clear shards error:', error);
        res.status(500).json({error: "Unable to clear player Maple Shards balance."});
      }
    },
  );

  app.post(
    '/api/v1/staff/players/:userId/revoke-sessions',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await revokePlayerSessionsByStaff(db, paramStr(req.params.userId), {
          userId: req.mapleSession!.userId,
          handle: req.mapleSession!.account.handle,
          role: req.mapleSession!.account.role,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ok: true, message: 'All active sessions revoked for this player.'});
      } catch (error) {
        console.error('Staff revoke sessions error:', error);
        res.status(500).json({error: 'Unable to revoke player sessions.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/players/:userId',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        if (req.mapleSession!.account.role !== 'admin') {
          res.status(403).json({error: 'Only administrators can delete user accounts.'});
          return;
        }
        const body = (req.body ?? {}) as {reason?: unknown};
        const reason = typeof body.reason === 'string' ? body.reason : undefined;
        const result = await deletePlayerByAdmin(db, {
          actorUserId: req.mapleSession!.userId,
          actorHandle: req.mapleSession!.account.handle,
          actorRole: req.mapleSession!.account.role,
          targetUserId: paramStr(req.params.userId),
          reason,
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
          }).catch(() => null);
        }
        res.json({
          ok: true,
          deletedUserId: result.deletedUserId,
          deletedHandle: result.deletedHandle,
          auditLog: result.auditLog,
          message: `Permanently deleted Maple Account ${result.deletedHandle}.`,
        });
      } catch (error) {
        console.error('Admin delete player error:', error);
        res.status(500).json({error: 'Unable to delete player account.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/audit-logs',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const auditLogs = await listAdminAuditLogsForStaff(db, {
          targetUserId: typeof req.query.targetUserId === 'string' ? req.query.targetUserId : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        });
        res.json({auditLogs});
      } catch (error) {
        console.error('Staff audit logs error:', error);
        res.status(500).json({error: 'Unable to load admin audit logs.'});
      }
    },
  );

  // Panel Email Access Management
  app.get(
    '/api/v1/staff/panel-access',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const entries = await listPanelAccessEmails(db);
        res.json({entries, rootEmails: [], deprecated: true});
      } catch (error) {
        console.error('Panel access list error:', error);
        res.status(500).json({error: 'Unable to load panel access list.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/panel-access',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {email?: unknown; role?: unknown};
        const email = typeof body.email === 'string' ? body.email : '';
        const allowedGrantRoles = ['moderator', 'staff', 'admin'] as const;
        const role =
          typeof body.role === 'string' &&
          allowedGrantRoles.includes(body.role as (typeof allowedGrantRoles)[number])
            ? (body.role as (typeof allowedGrantRoles)[number])
            : 'staff';

        const result = await grantPanelAccessByEmail(db, config, {
          actorUserId: req.mapleSession!.userId,
          actorHandle: req.mapleSession!.account.handle,
          actorRole: req.mapleSession!.account.role,
          email,
          role,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({entries: result.entries});
      } catch (error) {
        console.error('Panel access grant error:', error);
        res.status(500).json({error: 'Unable to grant panel access.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/panel-access',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {email?: unknown};
        const email =
          typeof body.email === 'string'
            ? body.email
            : typeof req.query.email === 'string'
              ? req.query.email
              : '';
        const result = await revokePanelAccessByEmail(db, config, {
          actorUserId: req.mapleSession!.userId,
          actorRole: req.mapleSession!.account.role,
          email,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({entries: result.entries});
      } catch (error) {
        console.error('Panel access revoke error:', error);
        res.status(500).json({error: 'Unable to revoke panel access.'});
      }
    },
  );

  // Staff Payment Management
  app.get(
    '/api/v1/staff/payments',
    requireSession,
    createRequirePanelPermission('payments.read'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const payments = await listPaymentsForStaff(db, {
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
        });
        res.json({payments});
      } catch (error) {
        console.error('Staff list payments error:', error);
        res.status(500).json({error: 'Unable to load payment records.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/payments/:paymentId',
    requireSession,
    createRequirePanelPermission('payments.read'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const payment = await getPaymentDetailForStaff(db, paramStr(req.params.paymentId));
        if (!payment) {
          res.status(404).json({error: 'Payment record not found.'});
          return;
        }
        res.json({payment});
      } catch (error) {
        console.error('Staff payment detail error:', error);
        res.status(500).json({error: 'Unable to load payment details.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/payments',
    csrfMiddleware,
    requireSession,
    createRequirePanelPermission('payments.manage'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          playerIdentifier?: unknown;
          bundleId?: unknown;
          bundleName?: unknown;
          shardsAmount?: unknown;
          amountCents?: unknown;
          currency?: unknown;
          provider?: unknown;
          providerTxId?: unknown;
          payerEmail?: unknown;
          paymentMethod?: unknown;
          status?: unknown;
          notes?: unknown;
        };

        const allowedStatuses: PaymentStatus[] = [
          'pending',
          'completed',
          'refunded',
          'disputed',
          'failed',
        ];
        const status: PaymentStatus =
          typeof body.status === 'string' && allowedStatuses.includes(body.status as PaymentStatus)
            ? (body.status as PaymentStatus)
            : 'completed';

        const result = await createPaymentRecordByStaff(db, {
          actorUserId: req.mapleSession!.userId,
          actorRole: req.mapleSession!.account.role,
          playerIdentifier: typeof body.playerIdentifier === 'string' ? body.playerIdentifier : '',
          bundleId: typeof body.bundleId === 'string' ? body.bundleId : 'custom-bundle',
          bundleName: typeof body.bundleName === 'string' ? body.bundleName : "Maple Shards Bundle",
          shardsAmount: Number(body.shardsAmount ?? 0),
          amountCents: Number(body.amountCents ?? 0),
          currency: typeof body.currency === 'string' ? body.currency : 'USD',
          provider: typeof body.provider === 'string' ? body.provider : 'manual_grant',
          providerTxId: typeof body.providerTxId === 'string' ? body.providerTxId : undefined,
          payerEmail: typeof body.payerEmail === 'string' ? body.payerEmail : undefined,
          paymentMethod: typeof body.paymentMethod === 'string' ? body.paymentMethod : undefined,
          status,
          notes: typeof body.notes === 'string' ? body.notes : undefined,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({payment: result.payment});
      } catch (error) {
        console.error('Staff create payment error:', error);
        res.status(500).json({error: 'Unable to record payment.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/payments/:paymentId',
    csrfMiddleware,
    requireSession,
    createRequirePanelPermission('payments.manage'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {status?: unknown; notes?: unknown};
        const allowedStatuses: PaymentStatus[] = [
          'pending',
          'completed',
          'refunded',
          'disputed',
          'failed',
        ];
        if (typeof body.status !== 'string' || !allowedStatuses.includes(body.status as PaymentStatus)) {
          res.status(400).json({error: 'Invalid payment status.'});
          return;
        }
        const result = await updatePaymentStatusByStaff(db, {
          actorUserId: req.mapleSession!.userId,
          actorRole: req.mapleSession!.account.role,
          paymentId: paramStr(req.params.paymentId),
          status: body.status as PaymentStatus,
          notes: typeof body.notes === 'string' ? body.notes : undefined,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({payment: result.payment});
      } catch (error) {
        console.error('Staff payment status update error:', error);
        res.status(500).json({error: 'Unable to update payment.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/tebex/webhooks',
    requireSession,
    createRequirePanelPermission('payments.read'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const events = await listTebexWebhookEventsForStaff(db, {
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        });
        res.json({events});
      } catch (error) {
        console.error('Staff Tebex webhook list error:', error);
        res.status(500).json({error: 'Unable to load Tebex webhook logs.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/financial-audit',
    requireSession,
    createRequirePanelPermission('payments.read'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const logs = await listFinancialAuditLogsForStaff(db, {
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        });
        res.json({logs});
      } catch (error) {
        console.error('Staff financial audit list error:', error);
        res.status(500).json({error: 'Unable to load financial audit logs.'});
      }
    },
  );

  // Staff Support Ticket Queue + Email Reply
  app.get(
    '/api/v1/staff/support',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const supportStaff = await resolveSupportStaffContext(db, req.mapleSession!.account);
        if (!supportStaff.isSupportStaff) {
          res.status(403).json({error: 'Support staff access required.'});
          return;
        }
        const tickets = await listSupportTicketsForStaff(
          db,
          {
            status: typeof req.query.status === 'string' ? req.query.status : undefined,
            search: typeof req.query.search === 'string' ? req.query.search : undefined,
          },
          supportStaff,
        );
        res.json({tickets});
      } catch (error) {
        console.error('Staff support list error:', error);
        res.status(500).json({error: 'Unable to load support queue.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/support/:ticketId',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const supportStaff = await resolveSupportStaffContext(db, req.mapleSession!.account);
        if (!supportStaff.isSupportStaff) {
          res.status(403).json({error: 'Support staff access required.'});
          return;
        }
        const ticketId = paramStr(req.params.ticketId);
        const scopeRow = await db.queryOne<{
          id: string;
          assigned_agent_id: string | null;
          assigned_team_id: string | null;
        }>(
          `SELECT id, assigned_agent_id, assigned_team_id FROM support_tickets WHERE id = $1`,
          [ticketId],
        );
        if (!scopeRow || !canStaffAccessTicket(supportStaff, scopeRow)) {
          res.status(404).json({error: 'Support ticket not found.'});
          return;
        }

        const body = (req.body ?? {}) as {status?: unknown; staffReplyNote?: unknown};
        const allowedStatuses: SupportTicketStatus[] = ['open', 'in_progress', 'resolved', 'closed'];
        const status =
          typeof body.status === 'string' &&
          allowedStatuses.includes(body.status as SupportTicketStatus)
            ? (body.status as SupportTicketStatus)
            : undefined;
        const result = await updateSupportTicketByStaff(db, {
          ticketId,
          status,
          staffReplyNote:
            body.staffReplyNote === null || typeof body.staffReplyNote === 'string'
              ? body.staffReplyNote
              : undefined,
          assignedStaffId: req.mapleSession!.userId,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ticket: result.ticket});
      } catch (error) {
        console.error('Staff support update error:', error);
        res.status(500).json({error: 'Unable to update support ticket.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/support/:ticketId/reply',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const supportStaff = await resolveSupportStaffContext(db, req.mapleSession!.account);
        if (!supportStaff.isSupportStaff || !hasSupportPermission(supportStaff, 'tickets.reply_public')) {
          res.status(403).json({error: 'You do not have permission to send public replies.'});
          return;
        }

        const body = (req.body ?? {}) as {message?: unknown; status?: unknown};
        const replyMessage = typeof body.message === 'string' ? body.message.trim() : '';
        if (replyMessage.length < 2 || replyMessage.length > 3000) {
          res.status(400).json({error: 'Reply message must be between 2 and 3000 characters.'});
          return;
        }

        const ticketId = paramStr(req.params.ticketId);
        const scopeRow = await db.queryOne<{
          id: string;
          assigned_agent_id: string | null;
          assigned_team_id: string | null;
        }>(
          `SELECT id, assigned_agent_id, assigned_team_id FROM support_tickets WHERE id = $1`,
          [ticketId],
        );
        if (!scopeRow || !canStaffAccessTicket(supportStaff, scopeRow)) {
          res.status(404).json({error: 'Support ticket not found.'});
          return;
        }

        const ticket = await getSupportTicketById(db, ticketId);
        if (!ticket) {
          res.status(404).json({error: 'Support ticket not found.'});
          return;
        }

        const staffMeta = await db
          .queryOne<{avatar_icon_url: string | null; team_name: string | null}>(
            `SELECT COALESCE(m.avatar_icon_url, ic.image_url) AS avatar_icon_url, tm.name AS team_name
             FROM support_staff_members m
             LEFT JOIN support_teams tm ON tm.id = m.team_id
             LEFT JOIN support_agent_icons ic ON ic.id = m.avatar_icon_id
             WHERE m.user_id = $1
             LIMIT 1`,
            [req.mapleSession!.userId],
          )
          .catch(() => null);

        const mailResult = await sendReplyEmail(config, {
          ticketId: ticket.ticketCode ?? ticket.id,
          toEmail: ticket.senderEmail,
          recipientName: ticket.senderName,
          subject: ticket.subject,
          replyMessage,
          staffHandle: req.mapleSession!.account.handle,
          teamName: staffMeta?.team_name ?? 'Maple Support',
          agentIconUrl: staffMeta?.avatar_icon_url ?? null,
          baseUrl: resolveBaseUrl(req, config),
        });

        const allowedStatuses: SupportTicketStatus[] = ['open', 'in_progress', 'resolved', 'closed'];
        const nextStatus: SupportTicketStatus =
          typeof body.status === 'string' &&
          allowedStatuses.includes(body.status as SupportTicketStatus)
            ? (body.status as SupportTicketStatus)
            : 'in_progress';

        const updated = await updateSupportTicketByStaff(db, {
          ticketId: ticket.id,
          status: nextStatus,
          staffReplyNote: replyMessage,
          assignedStaffId: req.mapleSession!.userId,
        });

        res.json({
          ticket: updated.ok ? updated.ticket : ticket,
          emailSent: mailResult.sent,
          message: mailResult.sent
            ? `Reply sent via email to ${ticket.senderEmail}.`
            : 'Reply saved to ticket (email transport unconfigured on server).',
        });
      } catch (error) {
        console.error('Staff support reply error:', error);
        res.status(500).json({error: 'Unable to send support reply.'});
      }
    },
  );

  // Cross-Platform Punishments (Staff Panel)
  app.get(
    '/api/v1/staff/punishments',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const [punishments, reasonsList] = await Promise.all([
          listPunishments(db, {
            platform: typeof req.query.platform === 'string' ? req.query.platform : undefined,
            punishmentType:
              typeof req.query.punishmentType === 'string' ? req.query.punishmentType : undefined,
            status: typeof req.query.status === 'string' ? req.query.status : undefined,
            search: typeof req.query.search === 'string' ? req.query.search : undefined,
            linkGroupId: typeof req.query.linkGroupId === 'string' ? req.query.linkGroupId : undefined,
          }),
          listPunishmentReasons(db),
        ]);
        res.json({
          punishments,
          presetReasons: PUNISHMENT_PRESET_REASONS,
          reasonsList,
          allowedTypesByPlatform: PLATFORM_ALLOWED_PUNISHMENT_TYPES,
        });
      } catch (error) {
        console.error('Staff punishments list error:', error);
        res.status(500).json({error: 'Unable to load punishments.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/punishments/support-blacklist',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const blacklist = await listSupportBlacklist(db);
        res.json({blacklist});
      } catch (error) {
        console.error('Staff support blacklist list error:', error);
        res.status(500).json({error: 'Unable to load support blacklist.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/punishments/reasons',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const platformParam = normalizePunishmentPlatform(req.query.platform) ?? undefined;
        const includeInactive =
          req.query.includeInactive === '1' || req.query.includeInactive === 'true';
        const reasons = await listPunishmentReasons(db, {
          platform: platformParam,
          includeInactive,
        });
        res.json({reasons});
      } catch (error) {
        console.error('Staff punishment reasons list error:', error);
        res.status(500).json({error: 'Unable to load punishment reasons.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/punishments/reasons',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        if (req.mapleSession!.account.role !== 'admin') {
          res.status(403).json({error: 'Only administrators can manage punishment reasons.'});
          return;
        }
        const body = (req.body ?? {}) as {
          platform?: unknown;
          label?: unknown;
          description?: unknown;
          escalationSteps?: unknown;
          maxOffensePolicy?: unknown;
          sortOrder?: unknown;
          isActive?: unknown;
        };
        const platform = normalizePunishmentPlatform(body.platform);
        if (!platform) {
          res.status(400).json({
            error: 'Select a valid platform (discord, account, or support).',
          });
          return;
        }
        const result = await upsertPunishmentReason(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          {
            platform,
            label: typeof body.label === 'string' ? body.label : '',
            description: typeof body.description === 'string' ? body.description : '',
            escalationSteps: body.escalationSteps,
            maxOffensePolicy: body.maxOffensePolicy,
            sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : undefined,
            isActive: typeof body.isActive === 'boolean' ? body.isActive : true,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({reason: result.reason});
      } catch (error) {
        console.error('Admin create punishment reason error:', error);
        res.status(500).json({error: 'Unable to create punishment reason.'});
      }
    },
  );

  const updatePunishmentReasonHandler = async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      if (req.mapleSession!.account.role !== 'admin') {
        res.status(403).json({error: 'Only administrators can manage punishment reasons.'});
        return;
      }
      const body = (req.body ?? {}) as {
        platform?: unknown;
        label?: unknown;
        description?: unknown;
        escalationSteps?: unknown;
        maxOffensePolicy?: unknown;
        sortOrder?: unknown;
        isActive?: unknown;
      };
      const platform = normalizePunishmentPlatform(body.platform);
      if (!platform) {
        res.status(400).json({
          error: 'Select a valid platform (discord, account, or support).',
        });
        return;
      }
      let parsedSortOrder: number | undefined;
      if (body.sortOrder !== undefined && body.sortOrder !== null && body.sortOrder !== '') {
        const candidate = Number(body.sortOrder);
        if (!Number.isFinite(candidate)) {
          res.status(400).json({error: 'Sort order must be a valid number.'});
          return;
        }
        parsedSortOrder = candidate;
      }
      const result = await upsertPunishmentReason(
        db,
        {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
        {
          id: paramStr(req.params.id),
          platform,
          label: typeof body.label === 'string' ? body.label : '',
          description: typeof body.description === 'string' ? body.description : '',
          escalationSteps: body.escalationSteps,
          maxOffensePolicy: body.maxOffensePolicy,
          sortOrder: parsedSortOrder,
          isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
        },
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json({reason: result.reason});
    } catch (error) {
      console.error('Admin update punishment reason error:', error);
      const errMsg = error instanceof Error ? error.message : '';
      const errCode =
        error && typeof error === 'object' ? String((error as {code?: unknown}).code ?? '') : '';
      if (errCode === '23505' || /unique constraint/i.test(errMsg)) {
        res.status(409).json({
          error: 'A punishment reason with that name already exists on this platform.',
        });
        return;
      }
      (res.locals as {__bugReported?: boolean}).__bugReported = true;
      reportBugSafe(db, {
        source: 'api_error',
        service: 'maple-api',
        component: 'punishment_reason_update',
        httpMethod: req.method,
        httpPath: req.path,
        httpStatus: 500,
        errorName: error instanceof Error ? error.name : 'DatabaseError',
        message: errMsg || 'Unable to update punishment reason.',
        stack: error instanceof Error ? error.stack : null,
      });
      res.status(500).json({
        error:
          /no such column|does not exist/i.test(errMsg)
            ? 'Unable to update punishment reason because the database schema is outdated. Run migrations and try again.'
            : 'Unable to update punishment reason due to a server error. Please try again.',
      });
    }
  };

  app.put(
    '/api/v1/staff/punishments/reasons/:id',
    csrfMiddleware,
    requireSession,
    requireStaff,
    updatePunishmentReasonHandler,
  );

  app.patch(
    '/api/v1/staff/punishments/reasons/:id',
    csrfMiddleware,
    requireSession,
    requireStaff,
    updatePunishmentReasonHandler,
  );

  app.delete(
    '/api/v1/staff/punishments/reasons/:id',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        if (req.mapleSession!.account.role !== 'admin') {
          res.status(403).json({error: 'Only administrators can delete punishment reasons.'});
          return;
        }
        const result = await deletePunishmentReason(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ok: true});
      } catch (error) {
        console.error('Admin delete punishment reason error:', error);
        res.status(500).json({error: 'Unable to delete punishment reason.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/punishments/escalation-preview',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const reasonId = typeof req.query.reasonId === 'string' ? req.query.reasonId : '';
        if (!reasonId.trim()) {
          res.status(400).json({error: 'reasonId is required.'});
          return;
        }
        const result = await previewReasonEscalation(db, {
          reasonId,
          targetIdentifier:
            typeof req.query.targetIdentifier === 'string' ? req.query.targetIdentifier : undefined,
          targetUserId: typeof req.query.targetUserId === 'string' ? req.query.targetUserId : null,
          targetEmail: typeof req.query.targetEmail === 'string' ? req.query.targetEmail : null,
          targetDiscordId:
            typeof req.query.targetDiscordId === 'string' ? req.query.targetDiscordId : null,
          targetDiscordUsername:
            typeof req.query.targetDiscordUsername === 'string'
              ? req.query.targetDiscordUsername
              : null,
          targetMinecraftUuid:
            typeof req.query.targetMinecraftUuid === 'string'
              ? req.query.targetMinecraftUuid
              : null,
          targetMinecraftUsername:
            typeof req.query.targetMinecraftUsername === 'string'
              ? req.query.targetMinecraftUsername
              : null,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({preview: result.preview});
      } catch (error) {
        console.error('Staff escalation preview error:', error);
        res.status(500).json({error: 'Unable to preview punishment escalation.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/punishments/resolve-target',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const q = typeof req.query.q === 'string' ? req.query.q : '';
        const platform = normalizePunishmentPlatform(req.query.platform) ?? undefined;
        const candidates = await resolveTargetCandidates(db, q, platform);
        res.json({candidates});
      } catch (error) {
        console.error('Staff punishment target lookup error:', error);
        res.status(500).json({error: 'Unable to resolve target player.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/punishments',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          targetIdentifier?: unknown;
          targetUserId?: unknown;
          targetEmail?: unknown;
          targetDiscordId?: unknown;
          targetDiscordUsername?: unknown;
          targetMinecraftUuid?: unknown;
          targetMinecraftUsername?: unknown;
          targetIp?: unknown;
          punishmentType?: unknown;
          platform?: unknown;
          reasonId?: unknown;
          useEscalation?: unknown;
          reasons?: unknown;
          reasonText?: unknown;
          durationMinutes?: unknown;
          evidences?: unknown;
          sourceReportId?: unknown;
          sourceType?: unknown;
        };

        const sourceReportId =
          typeof body.sourceReportId === 'string' && body.sourceReportId.trim()
            ? body.sourceReportId.trim()
            : null;
        const rawPlatformProvided =
          body.platform !== undefined && body.platform !== null && String(body.platform).trim() !== '';
        const platform = rawPlatformProvided
          ? normalizePunishmentPlatform(body.platform)
          : sourceReportId
            ? 'discord'
            : null;
        const reasonId = typeof body.reasonId === 'string' && body.reasonId.trim() ? body.reasonId.trim() : null;
        if (!reasonId) {
          res.status(400).json({
            error: 'Select a punishment reason. The punishment action is applied automatically from admin rules.',
          });
          return;
        }
        if (!platform) {
          res.status(400).json({
            error: 'Select a valid platform (discord, account, or support).',
          });
          return;
        }
        if (sourceReportId && platform !== 'discord') {
          res.status(400).json({
            error: 'Discord report punishments must use the discord platform.',
          });
          return;
        }
        let reportClaim: ClaimedReportHandle | null = null;
        let modActorHandle = req.mapleSession!.account.handle;

        if (sourceReportId) {
          const modActor = await resolveModerationActorContext(db, config, req.mapleSession!.account);
          if (!modActor || (!modActor.isOwner && !modActor.permissions.has('mod.manage_reports'))) {
            res.status(403).json({
              error: 'You do not have permission to issue punishments from Discord reports.',
              code: 'PERMISSION_DENIED',
            });
            return;
          }
          modActorHandle = modActor.handle;
          const guildId = resolveEffectiveGuildId(config);
          const claimResult = await claimMemberReportForPunishment(db, guildId, sourceReportId);
          if (!claimResult.ok) {
            res.status(claimResult.status).json({error: claimResult.error, code: claimResult.code});
            return;
          }
          reportClaim = claimResult.claim;
        }

        let punishmentFinalized = false;
        try {
          const reasons = Array.isArray(body.reasons)
            ? body.reasons.filter((r): r is string => typeof r === 'string')
            : [];
          const rawReasonText = typeof body.reasonText === 'string' ? body.reasonText : '';
          const reasonText =
            rawReasonText.trim() ||
            (reportClaim
              ? buildReportPunishmentContextNote({
                  id: reportClaim.evidenceRecord.report.id,
                  source: reportClaim.evidenceRecord.report.source,
                  targetDiscordId: reportClaim.evidenceRecord.report.targetDiscordId,
                  targetUsername: reportClaim.evidenceRecord.report.targetUsername,
                  linkedMinecraftUsername: reportClaim.evidenceRecord.report.linkedMinecraftUsername,
                  linkedMinecraftUuid: reportClaim.evidenceRecord.report.linkedMinecraftUuid,
                  channelName: reportClaim.evidenceRecord.report.channelName,
                  channelId: reportClaim.evidenceRecord.report.channelId,
                  messageId: reportClaim.evidenceRecord.report.messageId,
                  messageTimestampIso: reportClaim.evidenceRecord.report.messageTimestampIso,
                  messageContent: reportClaim.evidenceRecord.report.messageContent,
                  evidenceText: reportClaim.evidenceRecord.report.evidenceText,
                  reason: reportClaim.evidenceRecord.report.reason,
                })
              : '');
          const parsedEvidences = parseEvidenceList(body.evidences);
          const combinedEvidences: EvidenceInput[] = [...parsedEvidences];

          if (reportClaim) {
            const rep = reportClaim.evidenceRecord.report;
            // Always preserve authoritative report context & original screenshot from the DB
            combinedEvidences.unshift({
              evidenceType: 'text',
              title: `Discord Report ${rep.id} Transcript`,
              note: formatReportEvidenceSummary({
                id: rep.id,
                source: rep.source,
                targetDiscordId: rep.targetDiscordId,
                targetUsername: rep.targetUsername,
                linkedMinecraftUsername: rep.linkedMinecraftUsername,
                linkedMinecraftUuid: rep.linkedMinecraftUuid,
                channelName: rep.channelName,
                channelId: rep.channelId,
                messageId: rep.messageId,
                messageTimestampIso: rep.messageTimestampIso,
                messageContent: rep.messageContent,
                evidenceText: rep.evidenceText,
                reason: rep.reason,
              }),
            });
            if (reportClaim.evidenceRecord.imageBase64 && reportClaim.evidenceRecord.imageMime) {
              combinedEvidences.unshift({
                evidenceType: 'image',
                title: `Discord Report Screenshot (${rep.id})`,
                originalName: reportClaim.evidenceRecord.imageName ?? `${rep.id}.png`,
                mimeType: reportClaim.evidenceRecord.imageMime,
                contentBase64: reportClaim.evidenceRecord.imageBase64,
                note: `Preserved from Discord report ${rep.id}`,
              });
            } else if (reportClaim.evidenceRecord.imageUrl) {
              combinedEvidences.unshift({
                evidenceType: 'link',
                title: `Discord Report Screenshot (${rep.id})`,
                url: reportClaim.evidenceRecord.imageUrl,
                note: `External screenshot URL preserved from Discord report ${rep.id}`,
              });
            }
          }

          const result = await createPunishment(
            db,
            {
              userId: req.mapleSession!.userId,
              handle: req.mapleSession!.account.handle,
              role: req.mapleSession!.account.role,
            },
            {
              targetIdentifier:
                typeof body.targetIdentifier === 'string' ? body.targetIdentifier : undefined,
              targetUserId:
                typeof body.targetUserId === 'string' && body.targetUserId.trim()
                  ? body.targetUserId
                  : reportClaim?.evidenceRecord.report.linkedUserId ?? null,
              targetEmail: typeof body.targetEmail === 'string' ? body.targetEmail : null,
              targetDiscordId:
                typeof body.targetDiscordId === 'string' && body.targetDiscordId.trim()
                  ? body.targetDiscordId
                  : reportClaim?.evidenceRecord.report.targetDiscordId ?? null,
              targetDiscordUsername:
                typeof body.targetDiscordUsername === 'string' && body.targetDiscordUsername.trim()
                  ? body.targetDiscordUsername
                  : reportClaim?.evidenceRecord.report.targetUsername ?? null,
              targetMinecraftUuid:
                typeof body.targetMinecraftUuid === 'string' && body.targetMinecraftUuid.trim()
                  ? body.targetMinecraftUuid
                  : reportClaim?.evidenceRecord.report.linkedMinecraftUuid ?? null,
              targetMinecraftUsername:
                typeof body.targetMinecraftUsername === 'string' && body.targetMinecraftUsername.trim()
                  ? body.targetMinecraftUsername
                  : reportClaim?.evidenceRecord.report.linkedMinecraftUsername ?? null,
              targetIp: typeof body.targetIp === 'string' ? body.targetIp : null,
              punishmentType: null,
              platform,
              reasonId,
              useEscalation: true,
              enforceEscalationOnly: true,
              reasons,
              reasonText,
              durationMinutes: null,
              evidences: combinedEvidences.slice(0, 10),
              sourceType: reportClaim ? 'discord_report' : null,
              sourceReportId: reportClaim ? reportClaim.reportId : null,
            },
          );
          if (!result.ok) {
            res.status(result.status).json({error: result.error});
            return;
          }

          let linkedReport = null;
          if (reportClaim) {
            linkedReport = await finalizeMemberReportPunishmentLink(db, reportClaim, {
              punishmentId: result.punishment.id,
              punishmentCode: result.punishment.punishmentCode,
              actorUserId: req.mapleSession!.userId,
              actorHandle: modActorHandle,
              resolutionNote: `Resolved with punishment ${result.punishment.punishmentCode}`,
            });
            punishmentFinalized = true;
          }

          const notificationStatus = await dispatchPunishmentNotifications(
            db,
            config,
            result.punishment,
            {discordFetch},
          );
          res.status(201).json({
            punishment: {
              ...result.punishment,
              notifyDiscordStatus: notificationStatus.discordStatus,
              notifyEmailStatus: notificationStatus.emailStatus,
            },
            linkedPunishments: result.linkedPunishments,
            linkedReport,
            notificationStatus,
          });
        } finally {
          if (reportClaim && !punishmentFinalized) {
            await releaseMemberReportPunishmentClaim(db, reportClaim).catch((releaseErr) => {
              console.error('Failed to release report punishment claim:', releaseErr);
            });
          }
        }
      } catch (error) {
        console.error('Staff create punishment error:', error);
        res.status(500).json({error: 'Unable to issue punishment.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/punishments/:id',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const detail = await getPunishmentDetail(db, paramStr(req.params.id));
        if (!detail) {
          res.status(404).json({error: 'Punishment record not found.'});
          return;
        }
        res.json(detail);
      } catch (error) {
        console.error('Staff punishment detail error:', error);
        res.status(500).json({error: 'Unable to load punishment detail.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/punishments/:id',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {status?: unknown; reason?: unknown};
        const status = normalizePunishmentStatus(body.status);
        if (!status) {
          res.status(400).json({error: 'Invalid punishment status.'});
          return;
        }
        const result = await updatePunishmentStatus(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          {
            status,
            reason: typeof body.reason === 'string' ? body.reason : undefined,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({punishment: result.punishment});
      } catch (error) {
        console.error('Staff update punishment status error:', error);
        res.status(500).json({error: 'Unable to update punishment status.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/punishments/:id/evidences',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const parsed = parseEvidenceList([req.body]);
        if (parsed.length === 0) {
          res.status(400).json({
            error: 'Select a valid evidence type (file, image, text, video, or link).',
          });
          return;
        }
        const result = await addPunishmentEvidence(
          db,
          {userId: req.mapleSession!.userId, handle: req.mapleSession!.account.handle},
          paramStr(req.params.id),
          parsed[0],
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({punishment: result.punishment});
      } catch (error) {
        console.error('Staff add punishment evidence error:', error);
        res.status(500).json({error: 'Unable to attach punishment evidence.'});
      }
    },
  );

  app.get(
    [
      '/api/v1/punishments/evidences/:evidenceId/file',
      '/api/v1/staff/punishments/evidences/:evidenceId/file',
    ],
    async (req: Request, res: Response) => {
      try {
        const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
        const session = await resolveSession(db, rawToken, {allowBlockedForSupport: true});
        const result = await getPunishmentEvidenceBinary(
          db,
          paramStr(req.params.evidenceId),
          session
            ? {
                userId: session.userId,
                isStaff: isStaffRole(session.account.role),
                account: session.account,
              }
            : null,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const disposition =
          result.evidenceType === 'file' || result.evidenceType === 'log'
            ? 'attachment'
            : 'inline';
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.setHeader('Content-Type', result.mimeType);
        res.setHeader('Content-Disposition', `${disposition}; filename="${result.originalName}"`);
        res.send(result.content);
      } catch (error) {
        console.error('Punishment evidence binary error:', error);
        res.status(500).json({error: 'Unable to load punishment evidence file.'});
      }
    },
  );

  // Authenticated player punishments view (accessible even if website-blocked)
  app.get('/api/v1/account/punishments', requireSupportViewSession, async (req: AuthedRequest, res: Response) => {
    try {
      const rawPunishments = await listPunishmentsForAccount(db, req.mapleSession!.account);
      const punishments = await enrichPunishmentsWithAppealEligibility(db, rawPunishments);
      res.json({punishments});
    } catch (error) {
      console.error('Account punishments error:', error);
      res.status(500).json({error: 'Unable to load account punishment history.'});
    }
  });

  // Pre-fill & eligibility lookup for appealing a specific punishment owned by the authenticated user
  app.get(
    '/api/v1/account/punishments/:punishmentRef/appeal-context',
    requireSupportViewSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await getAccountPunishmentAppealContext(
          db,
          req.mapleSession!.account,
          paramStr(req.params.punishmentRef),
        );
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            code: result.code,
            existingTicketId: result.existingTicketId ?? null,
            existingTicketCode: result.existingTicketCode ?? null,
          });
          return;
        }
        res.json({
          punishment: result.punishment,
          recommendedCategorySlug: result.recommendedCategorySlug,
          recommendedSubcategoryId: result.recommendedSubcategoryId,
          recommendedSubcategorySlug: result.recommendedSubcategorySlug,
          suggestedSubject: result.suggestedSubject,
          eligibility: result.eligibility,
        });
      } catch (error) {
        console.error('Account punishment appeal context error:', error);
        res.status(500).json({error: 'Unable to load punishment appeal details.'});
      }
    },
  );

  // External Maple Client punishment sync endpoints (Bearer bot/client secret)
  app.get('/api/v1/client/punishments', async (req: Request, res: Response) => {
    try {
      if (!verifyBearerBotSecret(req, config.discord.botSecret ?? '')) {
        res.status(401).json({error: 'Unauthorized.'});
        return;
      }
      const punishments = await listPunishments(db, {
        platform: typeof req.query.platform === 'string' ? req.query.platform : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        targetUserId: typeof req.query.userId === 'string' ? req.query.userId : undefined,
        discordId: typeof req.query.discordId === 'string' ? req.query.discordId : undefined,
        minecraftUuid: typeof req.query.minecraftUuid === 'string' ? req.query.minecraftUuid : undefined,
      });
      res.json({punishments});
    } catch (error) {
      console.error('Client punishments list error:', error);
      res.status(500).json({error: 'Unable to load client punishments.'});
    }
  });

  app.post('/api/v1/client/punishments', async (req: Request, res: Response) => {
    try {
      if (!verifyBearerBotSecret(req, config.discord.botSecret ?? '')) {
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
      const platform = normalizePunishmentPlatform(body.platform ?? 'account');
      const reasonId = typeof body.reasonId === 'string' && body.reasonId.trim() ? body.reasonId.trim() : null;
      if ((!punishmentType && !reasonId) || !platform) {
        res.status(400).json({error: 'Valid punishmentType (or reasonId) and platform are required.'});
        return;
      }
      const actorHandle =
        typeof body.issuedByHandle === 'string' && body.issuedByHandle.trim()
          ? body.issuedByHandle.trim()
          : 'MapleClientSystem';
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
          evidences: parseEvidenceList(body.evidences),
        },
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      const notificationStatus = await dispatchPunishmentNotifications(
        db,
        config,
        result.punishment,
        {discordFetch},
      );
      res.status(201).json({
        punishment: {
          ...result.punishment,
          notifyDiscordStatus: notificationStatus.discordStatus,
          notifyEmailStatus: notificationStatus.emailStatus,
        },
        linkedPunishments: result.linkedPunishments,
        notificationStatus,
      });
    } catch (error) {
      console.error('Client create punishment error:', error);
      res.status(500).json({error: 'Unable to record client punishment.'});
    }
  });

  const requireAdminOnly = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (req.mapleSession?.account.role !== 'admin') {
      res.status(403).json({
        error: 'Administrator authorization required.',
        code: 'ADMIN_REQUIRED',
        status: 403,
      });
      return;
    }
    next();
  };

  // Unified Entitlements Admin Endpoints (isolates admin grants from paid Tebex entitlements)
  app.get(
    '/api/v1/staff/entitlements/lookup',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const rawQuery = typeof req.query.query === 'string' ? req.query.query.trim() : '';
        if (rawQuery.length < 2) {
          res.status(400).json({error: 'Enter at least 2 characters to search a player.'});
          return;
        }
        const compact = rawQuery.replace(/-/g, '').toLowerCase();
        const isUuid = /^[0-9a-f]{32}$/.test(compact);
        const lower = rawQuery.toLowerCase();

        const row = await db.queryOne<{
          minecraft_uuid: string;
          current_username: string | null;
          handle: string | null;
        }>(
          isUuid
            ? `SELECT lmi.minecraft_uuid, lmi.current_username, u.handle
               FROM linked_minecraft_identities lmi
               JOIN maple_users u ON u.id = lmi.user_id
               WHERE lmi.minecraft_uuid = $1 LIMIT 1`
            : `SELECT lmi.minecraft_uuid, lmi.current_username, u.handle
               FROM linked_minecraft_identities lmi
               JOIN maple_users u ON u.id = lmi.user_id
               WHERE LOWER(lmi.current_username) = $1 OR LOWER(u.handle) = $1 OR LOWER(u.primary_email) = $1
               LIMIT 1`,
          [isUuid ? compact : lower],
        );

        let mcUuid = row?.minecraft_uuid ?? '';
        let username = row?.current_username ?? row?.handle ?? '';
        if (!mcUuid) {
          const ent = await db.queryOne<{minecraft_uuid: string; current_username: string | null}>(
            isUuid
              ? `SELECT minecraft_uuid, current_username FROM minecraft_entitlements WHERE minecraft_uuid = $1 LIMIT 1`
              : `SELECT minecraft_uuid, current_username FROM minecraft_entitlements WHERE LOWER(current_username) = $1 LIMIT 1`,
            [isUuid ? compact : lower],
          );
          if (!ent) {
            res.status(404).json({error: 'Player not found.'});
            return;
          }
          mcUuid = ent.minecraft_uuid;
          username = ent.current_username ?? mcUuid.slice(0, 12);
        }

        const summary = await getPlayerEntitlementSummary(db, mcUuid);
        res.json({
          player: {minecraftUuid: mcUuid, username: username || mcUuid.slice(0, 12), handle: row?.handle ?? null},
          summary,
        });
      } catch (error) {
        console.error('Staff entitlement lookup error:', error);
        res.status(500).json({error: 'Unable to look up player entitlements.'});
      }
    },
  );

  app.get(
    ['/api/v1/staff/entitlements/:uuid', '/api/v1/staff/entitlements/player/:uuid'],
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const summary = await getPlayerEntitlementSummary(db, paramStr(req.params.uuid));
        if (!summary) {
          res.status(400).json({error: 'Invalid Minecraft UUID.', code: 'INVALID_UUID', status: 400});
          return;
        }
        res.json(summary);
      } catch (error) {
        console.error('Staff entitlements fetch error:', error);
        res.status(500).json({error: 'Unable to load player entitlements.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/entitlements/grant',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          minecraftUuid?: unknown;
          entitlementType?: unknown;
          itemKey?: unknown;
          expiresAtIso?: unknown;
          reason?: unknown;
        };
        const allowedTypes: EntitlementType[] = [
          'maple_plus',
          'cosmetic',
          'cosmetic_bundle',
          'badge',
          'beta_access',
          'creator_perk',
          'partner_perk',
        ];
        const mcUuid = typeof body.minecraftUuid === 'string' ? body.minecraftUuid.trim() : '';
        const entType =
          typeof body.entitlementType === 'string' &&
          allowedTypes.includes(body.entitlementType as EntitlementType)
            ? (body.entitlementType as EntitlementType)
            : null;
        const itemKeyRaw = typeof body.itemKey === 'string' ? body.itemKey.trim() : '';
        const reasonText =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 300)
            : 'Free staff entitlement grant';

        if (!mcUuid || !entType || !itemKeyRaw) {
          res.status(400).json({
            error: 'minecraftUuid, valid entitlementType, and itemKey are required.',
            code: 'VALIDATION_ERROR',
            status: 400,
          });
          return;
        }

        const normMcUuid = mcUuid.replace(/-/g, '').toLowerCase();
        if (!/^[0-9a-f]{32}$/.test(normMcUuid)) {
          res.status(400).json({
            error: 'Invalid canonical Minecraft UUID.',
            code: 'INVALID_UUID',
            status: 400,
          });
          return;
        }

        let resolvedItemKey = itemKeyRaw;
        let resolvedItemLabel = itemKeyRaw;
        if (entType === 'cosmetic') {
          const cat = await db.queryOne<{id: string; name: string}>(
            `SELECT id, name FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
            [itemKeyRaw],
          );
          if (!cat) {
            res.status(404).json({
              error: `Cosmetic "${itemKeyRaw}" was not found in the catalog.`,
              code: 'ITEM_NOT_FOUND',
              status: 404,
            });
            return;
          }
          resolvedItemKey = cat.id;
          resolvedItemLabel = cat.name;
        } else if (entType === 'cosmetic_bundle') {
          const bnd = await db.queryOne<{id: string; name: string}>(
            `SELECT id, name FROM cosmetic_bundles WHERE id = $1 LIMIT 1`,
            [itemKeyRaw],
          );
          if (!bnd) {
            res.status(404).json({
              error: `Cosmetic bundle "${itemKeyRaw}" was not found.`,
              code: 'ITEM_NOT_FOUND',
              status: 404,
            });
            return;
          }
          resolvedItemKey = bnd.id;
          resolvedItemLabel = bnd.name;
        } else if (entType === 'badge') {
          const bdg = await db.queryOne<{id: string; name: string}>(
            `SELECT id, name FROM maple_badge_catalog WHERE id = $1 LIMIT 1`,
            [itemKeyRaw],
          );
          if (!bdg) {
            res.status(404).json({
              error: `Badge "${itemKeyRaw}" was not found.`,
              code: 'ITEM_NOT_FOUND',
              status: 404,
            });
            return;
          }
          resolvedItemKey = bdg.id;
          resolvedItemLabel = bdg.name;
        }

        const nowIso = new Date().toISOString();
        const grantResult = await db.transaction(async (tx) => {
          const dup = await tx.queryOne<{id: string}>(
            `SELECT id FROM minecraft_entitlement_grants
             WHERE minecraft_uuid = $1
               AND entitlement_type = $2
               AND item_key = $3
               AND source = 'admin_grant'
               AND status = 'active'
             LIMIT 1`,
            [normMcUuid, entType, resolvedItemKey],
          );
          if (dup) {
            return {
              ok: false as const,
              status: 409,
              code: 'DUPLICATE_GRANT',
              error: `An active free staff grant already exists for ${resolvedItemLabel} on this player.`,
            };
          }

          const grant = await grantEntitlement(tx, {
            minecraftUuid: normMcUuid,
            entitlementType: entType,
            itemKey: resolvedItemKey,
            source: 'admin_grant',
            grantedByUserId: req.mapleSession!.userId,
            expiresAtIso:
              typeof body.expiresAtIso === 'string' && body.expiresAtIso.trim()
                ? body.expiresAtIso.trim()
                : null,
            metadata: {
              reason: reasonText,
              grantedByHandle: req.mapleSession!.account.handle,
              itemLabel: resolvedItemLabel,
            },
            nowIso,
          });

          await tx.execute(
            `INSERT INTO admin_audit_logs (
               id, actor_user_id, actor_handle, target_user_id, target_handle,
               action_type, previous_balance, amount_removed, new_balance, reason, created_at
             ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
            [
              `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
              req.mapleSession!.userId,
              req.mapleSession!.account.handle,
              normMcUuid,
              resolvedItemLabel,
              `grant_${entType}`,
              `${reasonText} (grantId=${grant.id}, item=${resolvedItemKey})`,
              nowIso,
            ],
          );

          return {ok: true as const, grant};
        });

        if (!grantResult.ok) {
          res.status(grantResult.status).json({
            error: grantResult.error,
            code: grantResult.code,
            status: grantResult.status,
          });
          return;
        }

        const summary = await getPlayerEntitlementSummary(db, grantResult.grant.minecraftUuid);
        res.status(201).json({entitlement: grantResult.grant, summary});
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to grant entitlement.';
        res.status(400).json({error: msg, code: 'GRANT_FAILED', status: 400});
      }
    },
  );

  app.post(
    '/api/v1/staff/entitlements/:grantId/revoke',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {reason?: unknown};
        const reasonText =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 300)
            : 'Revoked by administrator';
        const nowIso = new Date().toISOString();
        const result = await db.transaction(async (tx) => {
          const rev = await revokeEntitlementById(tx, {
            grantId: paramStr(req.params.grantId),
            revokedByUserId: req.mapleSession!.userId,
            reason: reasonText,
            allowPaidRevoke: false,
            nowIso,
          });
          if (!rev.ok) return rev;
          await tx.execute(
            `INSERT INTO admin_audit_logs (
               id, actor_user_id, actor_handle, target_user_id, target_handle,
               action_type, previous_balance, amount_removed, new_balance, reason, created_at
             ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
            [
              `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
              req.mapleSession!.userId,
              req.mapleSession!.account.handle,
              rev.entitlement.minecraftUuid,
              rev.entitlement.itemKey,
              `revoke_${rev.entitlement.entitlementType}`,
              `${reasonText} (grantId=${rev.entitlement.id})`,
              nowIso,
            ],
          );
          return rev;
        });
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            code: result.code,
            status: result.status,
          });
          return;
        }
        const summary = await getPlayerEntitlementSummary(db, result.entitlement.minecraftUuid);
        res.json({entitlement: result.entitlement, summary});
      } catch (error) {
        console.error('Staff entitlement revoke error:', error);
        res.status(500).json({error: 'Unable to revoke entitlement.'});
      }
    },
  );

  // Badges Catalog & Assignment Endpoints
  app.get('/api/v1/badges/:id/image', async (req: Request, res: Response) => {
    try {
      const asset = await getBadgeImageAsset(db, paramStr(req.params.id));
      if (!asset || asset.isArchived) {
        res.status(404).json({error: 'Badge image not found.'});
        return;
      }
      if (!asset.isPublished || !asset.isActive) {
        // Draft/inactive badge preview images are only served to signed-in staff
        const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
        const session = rawToken ? await resolveSession(db, rawToken).catch(() => null) : null;
        if (!session || !isStaffRole(session.account.role)) {
          res.status(404).json({error: 'Badge image not found.'});
          return;
        }
      }
      const etag = `"${asset.sha256}"`;
      if (req.header('if-none-match') === etag) {
        res.status(304).end();
        return;
      }
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('ETag', etag);
      res.setHeader(
        'Cache-Control',
        asset.isPublished ? 'public, max-age=300, stale-while-revalidate=600' : 'private, no-store',
      );
      if (asset.isPublished && asset.isActive) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'If-None-Match');
        res.setHeader('Access-Control-Expose-Headers', 'ETag');
      }
      res.send(asset.bytes);
    } catch (error) {
      console.error('Badge image fetch error:', error);
      res.status(500).json({error: 'Unable to load badge image.'});
    }
  });

  app.get(
    '/api/v1/staff/badges',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const includeArchived = req.query.includeArchived !== 'false';
        const badges = await listBadgeCatalog(db, {
          includeInactive: true,
          includeArchived,
          includeUnpublished: true,
        });
        res.json({badges});
      } catch (error) {
        console.error('Staff badges list error:', error);
        res.status(500).json({error: 'Unable to load badge catalog.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/badges/catalog',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const rawCat = typeof body.category === 'string' ? body.category.trim().toLowerCase() : 'event';
        const result = await upsertBadgeCatalogItem(db, {
          id: typeof body.id === 'string' ? body.id : '',
          name: typeof body.name === 'string' ? body.name : '',
          category: rawCat as BadgeCategory,
          colorHex: typeof body.colorHex === 'string' ? body.colorHex : '#E25303',
          colorToken: typeof body.colorToken === 'string' ? body.colorToken : 'orange',
          iconKey: typeof body.iconKey === 'string' ? body.iconKey : undefined,
          imageDataUri:
            typeof body.imageDataUri === 'string' || body.imageDataUri === null
              ? body.imageDataUri
              : undefined,
          iconAssetUrl:
            typeof body.iconAssetUrl === 'string' || body.iconAssetUrl === null
              ? body.iconAssetUrl
              : undefined,
          previewImageUrl:
            typeof body.previewImageUrl === 'string' || body.previewImageUrl === null
              ? body.previewImageUrl
              : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          acquisitionSource:
            typeof body.acquisitionSource === 'string' ? body.acquisitionSource : undefined,
          availabilityCondition:
            typeof body.availabilityCondition === 'string' || body.availabilityCondition === null
              ? body.availabilityCondition
              : undefined,
          associationType:
            body.associationType === 'partner_server' || body.associationType === 'event'
              ? body.associationType
              : undefined,
          associatedPartnerId:
            typeof body.associatedPartnerId === 'string' || body.associatedPartnerId === null
              ? body.associatedPartnerId
              : undefined,
          eventName:
            typeof body.eventName === 'string' || body.eventName === null
              ? body.eventName
              : undefined,
          campaignDeadlineIso:
            typeof body.campaignDeadlineIso === 'string' || body.campaignDeadlineIso === null
              ? body.campaignDeadlineIso
              : undefined,
          tebexPackageId: typeof body.tebexPackageId === 'string' ? body.tebexPackageId : null,
          priceShards: body.priceShards !== undefined ? Number(body.priceShards) : undefined,
          priceUsdCents: body.priceUsdCents !== undefined ? Number(body.priceUsdCents) : undefined,
          isPurchasable: body.isPurchasable === true,
          isPublic: body.isPublic !== false,
          isPublished: typeof body.isPublished === 'boolean' ? body.isPublished : undefined,
          isArchived: body.isArchived === true,
          priority: body.priority !== undefined ? Number(body.priority) : undefined,
          isActive: body.isActive !== false,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({badge: result.badge});
      } catch (error) {
        console.error('Staff upsert badge catalog error:', error);
        res.status(500).json({error: 'Unable to save badge.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/badges/:id/publish',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const publish = req.body?.publish !== false;
        const result = await setBadgePublishedState(db, paramStr(req.params.id), publish);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({badge: result.badge});
      } catch (error) {
        console.error('Staff publish badge error:', error);
        res.status(500).json({error: 'Unable to update badge publish state.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/badges/:id/archive',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const archive = req.body?.archive !== false;
        const result = await archiveBadgeCatalogItem(db, paramStr(req.params.id), archive);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({badge: result.badge});
      } catch (error) {
        console.error('Staff archive badge error:', error);
        res.status(500).json({error: 'Unable to update badge archive state.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/badges/history',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const limitRaw = Number(req.query.limit);
        const history = await listBadgeOwnershipHistory(db, {
          badgeId: typeof req.query.badgeId === 'string' ? req.query.badgeId : undefined,
          minecraftUuid:
            typeof req.query.minecraftUuid === 'string' ? req.query.minecraftUuid : undefined,
          limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 80,
        });
        res.json({history});
      } catch (error) {
        console.error('Staff badge history error:', error);
        res.status(500).json({error: 'Unable to load badge ownership history.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/badges/grant',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          minecraftUuid?: unknown;
          badgeId?: unknown;
          expiresAtIso?: unknown;
          reason?: unknown;
        };
        const result = await grantBadgeToPlayer(db, {
          minecraftUuid: typeof body.minecraftUuid === 'string' ? body.minecraftUuid : '',
          badgeId: typeof body.badgeId === 'string' ? body.badgeId : '',
          source: 'admin_grant',
          grantedByUserId: req.mapleSession!.userId,
          expiresAtIso: typeof body.expiresAtIso === 'string' ? body.expiresAtIso : null,
          reason: typeof body.reason === 'string' ? body.reason : null,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({ok: true, badge: result.badge});
      } catch (error) {
        console.error('Staff grant badge error:', error);
        res.status(500).json({error: 'Unable to grant badge.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/badges/revoke',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          minecraftUuid?: unknown;
          badgeId?: unknown;
          reason?: unknown;
        };
        const mcUuid = typeof body.minecraftUuid === 'string' ? body.minecraftUuid : '';
        const badgeId = typeof body.badgeId === 'string' ? body.badgeId : '';
        if (!mcUuid.trim() || !badgeId.trim()) {
          res.status(400).json({error: 'minecraftUuid and badgeId are required.'});
          return;
        }
        const resRevoke = await revokeAdminBadgeFromPlayer(db, {
          minecraftUuid: mcUuid,
          badgeId,
          revokedByUserId: req.mapleSession!.userId,
          reason: typeof body.reason === 'string' ? body.reason : undefined,
        });
        res.json({ok: true, ...resRevoke});
      } catch (error) {
        console.error('Staff revoke badge error:', error);
        res.status(500).json({error: 'Unable to revoke badge.'});
      }
    },
  );

  // Cosmetic Bundles Management
  app.get(
    '/api/v1/staff/cosmetic-bundles',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const bundles = await listCosmeticBundles(db, {includeInactive: true});
        res.json({bundles});
      } catch (error) {
        console.error('Staff cosmetic bundles list error:', error);
        res.status(500).json({error: 'Unable to load cosmetic bundles.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/cosmetic-bundles',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await upsertCosmeticBundle(db, {
          id: typeof body.id === 'string' ? body.id : undefined,
          name: typeof body.name === 'string' ? body.name : '',
          description: typeof body.description === 'string' ? body.description : undefined,
          tebexPackageId: typeof body.tebexPackageId === 'string' ? body.tebexPackageId : null,
          priceShards: body.priceShards !== undefined ? Number(body.priceShards) : undefined,
          priceUsdCents:
            body.priceUsdCents === null || body.priceUsdCents === undefined || body.priceUsdCents === ''
              ? null
              : Number(body.priceUsdCents),
          cosmeticIds: Array.isArray(body.cosmeticIds)
            ? body.cosmeticIds.filter((c): c is string => typeof c === 'string')
            : [],
          isActive: body.isActive !== false,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({bundle: result.bundle});
      } catch (error) {
        console.error('Staff save cosmetic bundle error:', error);
        res.status(500).json({error: 'Unable to save cosmetic bundle.'});
      }
    },
  );

  // Launcher Announcements Management
  app.get(
    '/api/v1/staff/launcher-announcements',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const announcements = await listLauncherAnnouncements(db, {includeInactive: true});
        res.json({announcements});
      } catch (error) {
        console.error('Staff launcher announcements list error:', error);
        res.status(500).json({error: 'Unable to load launcher announcements.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/launcher-announcements',
    csrfMiddleware,
    requireSession,
    requireStaff,
    requireAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await upsertLauncherAnnouncement(db, {
          id: typeof body.id === 'string' ? body.id : undefined,
          title: typeof body.title === 'string' ? body.title : '',
          body: typeof body.body === 'string' ? body.body : '',
          severity:
            body.severity === 'warning' || body.severity === 'maintenance' || body.severity === 'release'
              ? body.severity
              : 'info',
          ctaLabel: typeof body.ctaLabel === 'string' ? body.ctaLabel : null,
          ctaUrl: typeof body.ctaUrl === 'string' ? body.ctaUrl : null,
          minVersion: typeof body.minVersion === 'string' ? body.minVersion : null,
          isActive: body.isActive !== false,
          startsAtIso: typeof body.startsAtIso === 'string' ? body.startsAtIso : null,
          endsAtIso: typeof body.endsAtIso === 'string' ? body.endsAtIso : null,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({announcement: result.announcement});
      } catch (error) {
        console.error('Staff launcher announcement save error:', error);
        res.status(500).json({error: 'Unable to save launcher announcement.'});
      }
    },
  );
}
