import crypto from 'node:crypto';
import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase, SqlParam} from '../db/client.ts';
import {isValidEmail, resolveSession} from '../services/accountRepo.ts';
import {
  evaluateAutomationRulesForTicket,
  processScheduledSupportWorkflows,
} from '../services/supportEngine.ts';
import {
  createAgentIcon,
  deleteAgentIcon,
  deleteCategory,
  deleteCustomField,
  deleteKbCategory,
  deleteSubcategory,
  deleteSupportRole,
  deleteTag,
  deleteTeam,
  getAdminBootstrapData,
  getAgentIconBinary,
  listAgentIcons,
  removeStaffAssignment,
  saveRolePermissions,
  updateAgentIcon,
  updateEmailTemplate,
  updateSupportSettingsGroup,
  upsertAutomationRule,
  upsertCannedMessage,
  upsertCategory,
  upsertCustomField,
  upsertKbArticle,
  upsertKbCategory,
  upsertStaffAssignment,
  upsertSubcategory,
  upsertTeam,
  type AdminEmailConfigStatus,
} from '../services/supportAdminRepo.ts';
import {extractFirstName, stripLeadingAt} from '../services/mailer.ts';
import {
  sendSupportTemplateEmail,
  type SupportTemplateKey,
} from '../services/supportMailer.ts';
import {
  hasSupportPermission,
  resolveSupportStaffContext,
  type ResolvedSupportStaffContext,
  type SupportPermission,
} from '../services/supportRbac.ts';
import {resolveSupportAgentDisplayName} from '../../shared/supportAgentName.ts';
import {
  buildStaffTicketScopeWhere,
  canStaffAccessTicket,
  createFullSupportTicket,
  createGuestTicketAccessToken,
  getAttachmentForDownload,
  getCustomerProfileForAgent,
  getKbArticleBySlug,
  getPublicSupportConfig,
  getSupportAnalytics,
  getTicketDetailForGuestToken,
  getTicketDetailForViewer,
  listAgentsWithStats,
  listCustomerRequests,
  listKbPublic,
  listTicketsForAgentWorkspace,
  logAdminAction,
  normalizePriority,
  normalizeWorkflowStatus,
  postAgentMessage,
  postCustomerReply,
  postGuestReply,
  reopenTicketByCustomer,
  saveValidatedAttachment,
  setAgentAvatarIcon,
  submitCsatFeedback,
  updateTicketMetaByAgent,
  linkOrMergeTickets,
  voteOnKbArticle,
  type AgentTicketView,
  type SupportMailerDispatchHooks,
} from '../services/supportRepo.ts';
import {SESSION_COOKIE_NAME} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {
  createRequireSessionMiddleware,
  type AuthedRequest,
} from './authRoutes.ts';
import {checkSupportBlacklist} from '../services/punishmentsRepo.ts';

interface SupportAuthedRequest extends AuthedRequest {
  supportStaff?: ResolvedSupportStaffContext;
}

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function csvSafeCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replaceAll('"', '""')}"`;
}

export function registerSupportPlatformRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    supportTemplateHooks?: SupportMailerDispatchHooks;
  },
): void {
  const {config, db, csrfMiddleware, supportTemplateHooks} = deps;
  const requireSession = createRequireSessionMiddleware(db);
  const requireCustomerSupportSession = createRequireSessionMiddleware(db, {
    allowBlockedForSupport: true,
  });

  const requireSupportStaff = async (
    req: SupportAuthedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const account = req.mapleSession?.account;
    const ctx = await resolveSupportStaffContext(db, account);
    if (!ctx.isSupportStaff) {
      res.status(403).json({error: 'Support agent permissions are required.'});
      return;
    }
    req.supportStaff = ctx;
    next();
  };

  const requirePerm = (perm: SupportPermission) => {
    return (req: SupportAuthedRequest, res: Response, next: NextFunction): void => {
      if (!req.supportStaff || !hasSupportPermission(req.supportStaff, perm)) {
        res.status(403).json({error: `Missing required support permission: ${perm}`});
        return;
      }
      next();
    };
  };

  const requireAdminPanel = (
    req: SupportAuthedRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!req.supportStaff || !req.supportStaff.isAdminPanelEligible) {
      res.status(403).json({error: 'Support administrator permissions are required.'});
      return;
    }
    next();
  };

  const ticketCreateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 10,
    keyPrefix: 'maple-support-create',
  });

  const uploadLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 25,
    keyPrefix: 'maple-support-upload',
  });

  // --------------------------------------------------------------------------
  // Public / Customer Help Center & Knowledge Base
  // --------------------------------------------------------------------------

  app.get('/api/v1/support/config', async (req: Request, res: Response) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await resolveSession(db, rawToken);
      const staff = await resolveSupportStaffContext(db, session?.account);
      const publicConfig = await getPublicSupportConfig(db);

      const staffTeamName =
        staff.teamId
          ? publicConfig.teams.find((t) => t.id === staff.teamId)?.name ?? null
          : null;

      res.json({
        ...publicConfig,
        viewerStaff: {
          isSupportStaff: staff.isSupportStaff,
          isAdminPanelEligible: staff.isAdminPanelEligible,
          roleSlug: staff.roleSlug,
          roleName: staff.roleName,
          teamId: staff.teamId,
          teamName: staffTeamName,
          availability: staff.availability,
          displayName: staff.displayName,
          avatarIconId: staff.avatarIconId,
          avatarIconUrl: staff.avatarIconUrl,
          permissions: Array.from(staff.permissions),
        },
      });
    } catch (error) {
      console.error('Support config load error:', error);
      res.status(500).json({error: 'Unable to load support configuration.'});
    }
  });

  app.get('/api/v1/support/kb/articles', async (req: Request, res: Response) => {
    try {
      const data = await listKbPublic(db, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        categorySlug: typeof req.query.category === 'string' ? req.query.category : undefined,
        tag: typeof req.query.tag === 'string' ? req.query.tag : undefined,
      });
      res.json(data);
    } catch (error) {
      console.error('Support KB list error:', error);
      res.status(500).json({error: 'Unable to load Knowledge Base articles.'});
    }
  });

  app.get('/api/v1/support/kb/articles/:slug', async (req: Request, res: Response) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await resolveSession(db, rawToken);
      const staff = await resolveSupportStaffContext(db, session?.account);
      const ip = req.ip || req.socket.remoteAddress || 'anon';
      const voterKey = session
        ? `u_${session.userId}`
        : `ip_${crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24)}`;

      const article = await getKbArticleBySlug(db, paramStr(req.params.slug), {
        includeDraft: staff.isAdminPanelEligible || hasSupportPermission(staff, 'kb.manage'),
        voterKey,
        incrementView: req.query.preview !== '1',
      });

      if (!article) {
        res.status(404).json({error: 'Help article not found.'});
        return;
      }
      res.json({article});
    } catch (error) {
      console.error('Support KB article error:', error);
      res.status(500).json({error: 'Unable to load Help article.'});
    }
  });

  app.post('/api/v1/support/kb/articles/:slug/vote', csrfMiddleware, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {vote?: unknown};
      if (body.vote !== 'yes' && body.vote !== 'no') {
        res.status(400).json({error: 'Vote must be yes or no.'});
        return;
      }
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await resolveSession(db, rawToken);
      const ip = req.ip || req.socket.remoteAddress || 'anon';
      const voterKey = session
        ? `u_${session.userId}`
        : `ip_${crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24)}`;

      const result = await voteOnKbArticle(db, paramStr(req.params.slug), voterKey, body.vote);
      if (!result) {
        res.status(404).json({error: 'Help article not found.'});
        return;
      }
      res.json(result);
    } catch (error) {
      console.error('Support KB vote error:', error);
      res.status(500).json({error: 'Unable to record article vote.'});
    }
  });

  // --------------------------------------------------------------------------
  // Attachments
  // --------------------------------------------------------------------------

  app.post(
    '/api/v1/support/attachments',
    csrfMiddleware,
    uploadLimit,
    requireCustomerSupportSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          originalName?: unknown;
          mimeType?: unknown;
          contentBase64?: unknown;
          articleId?: unknown;
        };
        if (typeof body.originalName !== 'string' || typeof body.contentBase64 !== 'string') {
          res.status(400).json({error: 'originalName and contentBase64 are required.'});
          return;
        }
        // Files on a help article are public, so only people who edit articles may add them.
        if (typeof body.articleId === 'string') {
          const staff = await resolveSupportStaffContext(db, req.mapleSession!.account);
          if (!hasSupportPermission(staff, 'kb.manage')) {
            res.status(403).json({error: 'Only help article editors can attach files to articles.'});
            return;
          }
        }
        const saved = await saveValidatedAttachment(db, {
          uploaderUserId: req.mapleSession!.userId,
          originalName: body.originalName,
          mimeType: typeof body.mimeType === 'string' ? body.mimeType : 'application/octet-stream',
          contentBase64: body.contentBase64,
          articleId: typeof body.articleId === 'string' ? body.articleId : null,
        });
        if (!saved.ok) {
          res.status(saved.status).json({error: saved.error});
          return;
        }
        res.status(201).json({attachment: saved.attachment});
      } catch (error) {
        console.error('Attachment upload error:', error);
        res.status(500).json({error: 'Unable to upload attachment.'});
      }
    },
  );

  app.get('/api/v1/support/attachments/:id', async (req: Request, res: Response) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await resolveSession(db, rawToken);
      const staff = await resolveSupportStaffContext(db, session?.account);
      const requester = session
        ? {userId: session.userId, isStaff: staff.isSupportStaff, staff}
        : null;

      const file = await getAttachmentForDownload(db, paramStr(req.params.id), requester);
      if (!file.ok) {
        res.status(file.status).json({error: file.error});
        return;
      }

      const isSafeImage =
        file.mimeType === 'image/png' ||
        file.mimeType === 'image/jpeg' ||
        file.mimeType === 'image/webp' ||
        file.mimeType === 'image/gif';

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader(
        'Content-Disposition',
        `${isSafeImage ? 'inline' : 'attachment'}; filename="${file.safeFilename}"`,
      );
      res.send(file.content);
    } catch (error) {
      console.error('Attachment download error:', error);
      res.status(500).json({error: 'Unable to load attachment.'});
    }
  });

  app.get('/api/v1/support/icons/:id/image', async (req: Request, res: Response) => {
    try {
      const binary = await getAgentIconBinary(db, paramStr(req.params.id));
      if (!binary) {
        res.status(404).json({error: 'Agent icon image not found.'});
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Content-Type', binary.mimeType);
      res.send(binary.content);
    } catch (error) {
      console.error('Support icon fetch error:', error);
      res.status(500).json({error: 'Unable to load icon.'});
    }
  });

  // --------------------------------------------------------------------------
  // Customer Ticket Portal (/support/requests*)
  // --------------------------------------------------------------------------

  app.get('/api/v1/support/requests', requireCustomerSupportSession, async (req: AuthedRequest, res: Response) => {
    try {
      const tickets = await listCustomerRequests(db, req.mapleSession!.userId, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      res.json({tickets});
    } catch (error) {
      console.error('Customer requests list error:', error);
      res.status(500).json({error: 'Unable to load your support requests.'});
    }
  });

  app.post(
    '/api/v1/support/requests',
    csrfMiddleware,
    ticketCreateLimit,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          senderName?: unknown;
          senderEmail?: unknown;
          category?: unknown;
          subcategoryId?: unknown;
          subject?: unknown;
          description?: unknown;
          priority?: unknown;
          dynamicFields?: unknown;
          attachmentIds?: unknown;
          appealPunishmentId?: unknown;
          appealPunishmentCode?: unknown;
          punishmentId?: unknown;
        };

        // Optional session: authenticated users keep linked history; guests submit by email without a Maple Account.
        // Never allow launcher/mod Authorization bearer tokens to authenticate or downgrade into guest support submissions.
        const rawSessionToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
        const session = rawSessionToken
          ? await resolveSession(db, rawSessionToken, {allowBlockedForSupport: true}).catch(() => null)
          : null;
        if (!session && typeof req.headers.authorization === 'string' && req.headers.authorization.trim()) {
          res.status(401).json({
            error: 'Launcher and bearer tokens cannot access web support endpoints. Sign in with Microsoft or submit as a guest without Authorization headers.',
          });
          return;
        }
        if (session && !session.account.mapleAccountCompleted) {
          res.status(403).json({
            code: 'MAPLE_ACCOUNT_INCOMPLETE',
            error: 'Complete your Maple Account before opening linked Support Requests.',
          });
          return;
        }

        const submittedEmail =
          typeof body.senderEmail === 'string' && body.senderEmail.trim()
            ? body.senderEmail.trim()
            : '';
        const senderEmail = submittedEmail || session?.account.email || '';

        const blacklisted = await checkSupportBlacklist(db, {
          userId: session?.userId ?? null,
          discordId: session?.account.linkedDiscord?.discordUserId ?? null,
          minecraftUuid: session?.account.linkedMinecraft?.minecraftUuid ?? null,
          email: senderEmail || null,
          ip: req.ip,
        });
        if (blacklisted) {
          res.status(403).json({
            error: blacklisted.expiresAtIso
              ? `You are temporarily blacklisted from submitting support requests until ${blacklisted.expiresAtIso}.`
              : 'You are temporarily blacklisted from submitting support requests.',
            code: 'SUPPORT_BLACKLISTED',
            punishmentCode: blacklisted.punishmentCode,
            expiresAtIso: blacklisted.expiresAtIso,
          });
          return;
        }
        const senderName =
          typeof body.senderName === 'string' && body.senderName.trim()
            ? body.senderName.trim()
            : session?.account.handle ?? '';
        const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : '';
        const category = typeof body.category === 'string' ? body.category.trim() : '';

        if (!senderName || senderName.length < 2 || senderName.length > 80) {
          res.status(400).json({error: 'Enter your name (between 2 and 80 characters).'});
          return;
        }
        if (!isValidEmail(senderEmail.toLowerCase())) {
          res.status(400).json({error: 'Enter a valid email address so Maple Support can reach you.'});
          return;
        }
        if (!category) {
          res.status(400).json({error: 'Select a support category.'});
          return;
        }
        if (subject.length < 4 || subject.length > 140) {
          res.status(400).json({error: 'Subject must be between 4 and 140 characters.'});
          return;
        }
        if (description.length < 10 || description.length > 8000) {
          res.status(400).json({error: 'Description must be between 10 and 8000 characters.'});
          return;
        }

        if (
          body.dynamicFields !== undefined &&
          body.dynamicFields !== null &&
          (typeof body.dynamicFields !== 'object' || Array.isArray(body.dynamicFields))
        ) {
          res.status(400).json({error: 'Submitted form fields must be a key-value object.'});
          return;
        }

        const appealPunishmentId =
          typeof body.appealPunishmentId === 'string' && body.appealPunishmentId.trim()
            ? body.appealPunishmentId.trim()
            : typeof body.punishmentId === 'string' && body.punishmentId.trim()
              ? body.punishmentId.trim()
              : null;
        const appealPunishmentCode =
          typeof body.appealPunishmentCode === 'string' && body.appealPunishmentCode.trim()
            ? body.appealPunishmentCode.trim()
            : null;

        const created = await createFullSupportTicket(
          db,
          config,
          {
            userId: session?.userId ?? null,
            senderName,
            senderEmail,
            categoryIdOrSlug: category,
            subcategoryId: typeof body.subcategoryId === 'string' ? body.subcategoryId : null,
            subject,
            description,
            dynamicFields:
              body.dynamicFields && typeof body.dynamicFields === 'object' && !Array.isArray(body.dynamicFields)
                ? (body.dynamicFields as Record<string, unknown>)
                : {},
            attachmentIds: session && Array.isArray(body.attachmentIds)
              ? body.attachmentIds.filter((id): id is string => typeof id === 'string')
              : [],
            appealPunishmentId,
            appealPunishmentCode,
          },
          supportTemplateHooks,
        );

        if (!created.ok) {
          res.status(created.status).json({
            error: created.error,
            ...(created.code ? {code: created.code} : {}),
            ...(created.existingTicketId ? {existingTicketId: created.existingTicketId} : {}),
            ...(created.existingTicketCode ? {existingTicketCode: created.existingTicketCode} : {}),
          });
          return;
        }

        if (created.ticket) {
          await evaluateAutomationRulesForTicket(db, 'ticket_created', created.ticket.id);
        }
        const refreshed = created.ticket
          ? session
            ? await getTicketDetailForViewer(db, created.ticket.id, {
                viewerType: 'customer',
                userId: session.userId,
              })
            : await getTicketDetailForViewer(db, created.ticket.id, {
                viewerType: 'guest',
                senderEmail,
              })
          : null;

        const guestAccessToken =
          !session && refreshed
            ? created.guestAccessToken ??
              createGuestTicketAccessToken(config.sessionSecret, refreshed.id, senderEmail)
            : null;

        res.status(201).json({
          ticket: refreshed,
          ...(guestAccessToken
            ? {
                guestAccessToken,
                guestLookupUrl: `/api/v1/support/guest/requests/${encodeURIComponent(
                  refreshed!.ticketCode,
                )}?token=${encodeURIComponent(guestAccessToken)}`,
              }
            : {}),
          message: `Ticket ${refreshed?.ticketCode ?? ''} created and confirmation sent.`,
        });
      } catch (error) {
        console.error('Support ticket create error:', error);
        res.status(500).json({error: 'Unable to submit support request.'});
      }
    },
  );

  app.get('/api/v1/support/guest/requests/:ticketId', async (req: Request, res: Response) => {
    try {
      const token =
        (typeof req.query.token === 'string' && req.query.token.trim()) ||
        (typeof req.headers['x-maple-guest-token'] === 'string'
          ? req.headers['x-maple-guest-token'].trim()
          : '');
      if (!token) {
        res.status(401).json({error: 'Valid support ticket access token is required.'});
        return;
      }
      const ticket = await getTicketDetailForGuestToken(
        db,
        config.sessionSecret,
        paramStr(req.params.ticketId),
        token,
      );
      if (!ticket) {
        res.status(404).json({error: 'Support ticket not found.'});
        return;
      }
      res.json({ticket});
    } catch (error) {
      console.error('Guest ticket lookup error:', error);
      res.status(500).json({error: 'Unable to load support ticket.'});
    }
  });

  app.post(
    '/api/v1/support/guest/requests/:ticketId/reply',
    ticketCreateLimit,
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as {body?: unknown; token?: unknown};
        const token =
          (typeof body.token === 'string' && body.token.trim()) ||
          (typeof req.query.token === 'string' && req.query.token.trim()) ||
          (typeof req.headers['x-maple-guest-token'] === 'string'
            ? req.headers['x-maple-guest-token'].trim()
            : '');
        if (!token) {
          res.status(401).json({error: 'Valid support ticket access token is required.'});
          return;
        }
        const text = typeof body.body === 'string' ? body.body.trim() : '';
        if (text.length < 2 || text.length > 8000) {
          res.status(400).json({error: 'Reply must be between 2 and 8000 characters.'});
          return;
        }

        const ipBlacklisted = await checkSupportBlacklist(db, {
          ip: req.ip,
        });
        if (ipBlacklisted) {
          res.status(403).json({
            error: ipBlacklisted.expiresAtIso
              ? `You are temporarily blacklisted from submitting support replies until ${ipBlacklisted.expiresAtIso}.`
              : 'You are temporarily blacklisted from submitting support replies.',
            code: 'SUPPORT_BLACKLISTED',
            punishmentCode: ipBlacklisted.punishmentCode,
            expiresAtIso: ipBlacklisted.expiresAtIso,
          });
          return;
        }

        const result = await postGuestReply(
          db,
          config,
          {
            idOrCode: paramStr(req.params.ticketId),
            guestToken: token,
            body: text,
          },
          supportTemplateHooks,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        if (result.ticket) {
          await evaluateAutomationRulesForTicket(db, 'customer_reply', result.ticket.id);
        }
        res.json({ticket: result.ticket});
      } catch (error) {
        console.error('Guest reply error:', error);
        res.status(500).json({error: 'Unable to send reply.'});
      }
    },
  );

  app.get(
    '/api/v1/support/requests/:ticketId',
    requireCustomerSupportSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const ticket = await getTicketDetailForViewer(db, paramStr(req.params.ticketId), {
          viewerType: 'customer',
          userId: req.mapleSession!.userId,
        });
        if (!ticket) {
          res.status(404).json({error: 'Support ticket not found.'});
          return;
        }
        res.json({ticket});
      } catch (error) {
        console.error('Customer ticket detail error:', error);
        res.status(500).json({error: 'Unable to load support ticket.'});
      }
    },
  );

  app.post(
    '/api/v1/support/requests/:ticketId/reply',
    csrfMiddleware,
    requireCustomerSupportSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {body?: unknown; attachmentIds?: unknown};
        const text = typeof body.body === 'string' ? body.body.trim() : '';
        if (text.length < 2 || text.length > 8000) {
          res.status(400).json({error: 'Reply must be between 2 and 8000 characters.'});
          return;
        }

        const result = await postCustomerReply(
          db,
          config,
          {
            idOrCode: paramStr(req.params.ticketId),
            userId: req.mapleSession!.userId,
            body: text,
            attachmentIds: Array.isArray(body.attachmentIds)
              ? body.attachmentIds.filter((id): id is string => typeof id === 'string')
              : [],
          },
          supportTemplateHooks,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        if (result.ticket) {
          await evaluateAutomationRulesForTicket(db, 'customer_reply', result.ticket.id);
        }
        const refreshed = result.ticket
          ? await getTicketDetailForViewer(db, result.ticket.id, {
              viewerType: 'customer',
              userId: req.mapleSession!.userId,
            })
          : null;

        res.json({ticket: refreshed});
      } catch (error) {
        console.error('Customer reply error:', error);
        res.status(500).json({error: 'Unable to send reply.'});
      }
    },
  );

  app.post(
    '/api/v1/support/requests/:ticketId/reopen',
    csrfMiddleware,
    requireCustomerSupportSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await reopenTicketByCustomer(
          db,
          config,
          paramStr(req.params.ticketId),
          req.mapleSession!.userId,
          supportTemplateHooks,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ticket: result.ticket, message: 'Ticket reopened.'});
      } catch (error) {
        console.error('Customer reopen error:', error);
        res.status(500).json({error: 'Unable to reopen ticket.'});
      }
    },
  );

  app.post(
    '/api/v1/support/requests/:ticketId/csat',
    csrfMiddleware,
    requireCustomerSupportSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          rating?: unknown;
          issueResolved?: unknown;
          agentRating?: unknown;
          feedbackText?: unknown;
          suggestionsText?: unknown;
        };
        const rating = Number(body.rating);
        const agentRating = Number(body.agentRating ?? body.rating);
        const issueResolved =
          body.issueResolved === 'yes' || body.issueResolved === 'partial' || body.issueResolved === 'no'
            ? body.issueResolved
            : 'yes';

        if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
          res.status(400).json({error: 'Rating must be between 1 and 5 stars.'});
          return;
        }

        const result = await submitCsatFeedback(db, {
          idOrCode: paramStr(req.params.ticketId),
          userId: req.mapleSession!.userId,
          rating,
          issueResolved,
          agentRating: Number.isFinite(agentRating) && agentRating >= 1 && agentRating <= 5 ? agentRating : rating,
          feedbackText: typeof body.feedbackText === 'string' ? body.feedbackText : undefined,
          suggestionsText: typeof body.suggestionsText === 'string' ? body.suggestionsText : undefined,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({ok: true, csatId: result.csatId, message: 'Thank you for rating Maple Support.'});
      } catch (error) {
        console.error('CSAT submit error:', error);
        res.status(500).json({error: 'Unable to submit feedback.'});
      }
    },
  );

  // --------------------------------------------------------------------------
  // Agent Workspace (/api/v1/support/agent/*)
  // --------------------------------------------------------------------------

  const emailConfigStatus: AdminEmailConfigStatus = {
    configured: Boolean(config.email.configured),
    provider: config.email.provider === 'smtp' ? 'smtp' : 'none',
    supportInbox: config.email.supportInbox,
    fromAddress: config.email.from,
  };

  app.get(
    '/api/v1/support/agent/overview',
    requireSession,
    requireSupportStaff,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const staff = req.supportStaff!;
        const canViewAnalytics = hasSupportPermission(staff, 'analytics.view');
        const [allTickets, analytics, agents, teams] = await Promise.all([
          listTicketsForAgentWorkspace(db, staff, {view: 'all'}),
          canViewAnalytics ? getSupportAnalytics(db, {}, staff) : Promise.resolve(null),
          listAgentsWithStats(db),
          db.queryAll<{id: string; slug: string; name: string; description: string; is_active: number | boolean}>(
            `SELECT id, slug, name, description, is_active FROM support_teams ORDER BY name ASC`,
          ),
        ]);

        const viewCounts = {
          all: allTickets.length,
          new: allTickets.filter((t) => t.workflowStatus === 'new').length,
          unassigned: allTickets.filter((t) => !t.assignedAgentId && t.workflowStatus !== 'closed').length,
          my_tickets: allTickets.filter((t) => t.assignedAgentId === staff.userId).length,
          open: allTickets.filter((t) => t.workflowStatus === 'open').length,
          pending: allTickets.filter((t) => t.workflowStatus === 'pending').length,
          on_hold: allTickets.filter((t) => t.workflowStatus === 'on_hold').length,
          recently_solved: allTickets.filter((t) => t.workflowStatus === 'solved').length,
          high_priority: allTickets.filter((t) => t.priority === 'high').length,
          urgent: allTickets.filter((t) => t.priority === 'urgent').length,
          escalated: allTickets.filter((t) => t.escalated).length,
        };

        res.json({
          viewCounts,
          analytics,
          agents,
          teams: teams.map((t) => ({
            id: t.id,
            slug: t.slug,
            name: t.name,
            description: t.description,
            isActive: t.is_active === 1 || t.is_active === true,
          })),
        });
      } catch (error) {
        console.error('Agent overview error:', error);
        res.status(500).json({error: 'Unable to load agent workspace overview.'});
      }
    },
  );

  app.get(
    '/api/v1/support/agent/tickets',
    requireSession,
    requireSupportStaff,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const validViews: AgentTicketView[] = [
          'all',
          'new',
          'unassigned',
          'my_tickets',
          'open',
          'pending',
          'on_hold',
          'recently_solved',
          'high_priority',
          'urgent',
          'escalated',
        ];
        const rawView = typeof req.query.view === 'string' ? (req.query.view as AgentTicketView) : 'all';
        const view = validViews.includes(rawView) ? rawView : 'all';

        const tickets = await listTicketsForAgentWorkspace(db, req.supportStaff!, {
          view,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          categorySlug: typeof req.query.category === 'string' ? req.query.category : undefined,
          teamId: typeof req.query.teamId === 'string' ? req.query.teamId : undefined,
          priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
          tag: typeof req.query.tag === 'string' ? req.query.tag : undefined,
        });
        res.json({tickets});
      } catch (error) {
        console.error('Agent ticket list error:', error);
        res.status(500).json({error: 'Unable to load support queue.'});
      }
    },
  );

  app.get(
    '/api/v1/support/agent/tickets/:ticketId',
    requireSession,
    requireSupportStaff,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const ticket = await getTicketDetailForViewer(db, paramStr(req.params.ticketId), {
          viewerType: 'agent',
          staff: req.supportStaff!,
        });
        if (!ticket) {
          res.status(404).json({error: 'Support ticket not found.'});
          return;
        }
        const customerProfile = ticket.userId
          ? await getCustomerProfileForAgent(db, ticket.userId, req.supportStaff!)
          : null;
        res.json({ticket, customerProfile});
      } catch (error) {
        console.error('Agent ticket detail error:', error);
        res.status(500).json({error: 'Unable to load ticket details.'});
      }
    },
  );

  app.post(
    '/api/v1/support/agent/tickets/:ticketId/reply',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          visibility?: unknown;
          body?: unknown;
          targetStatus?: unknown;
          attachmentIds?: unknown;
          cannedMessageId?: unknown;
        };
        const visibility = body.visibility === 'internal' ? 'internal' : 'public';
        if (visibility === 'public' && !hasSupportPermission(req.supportStaff!, 'tickets.reply_public')) {
          res.status(403).json({error: 'You do not have permission to send public replies.'});
          return;
        }
        if (visibility === 'internal' && !hasSupportPermission(req.supportStaff!, 'tickets.internal_note')) {
          res.status(403).json({error: 'You do not have permission to post internal notes.'});
          return;
        }

        const text = typeof body.body === 'string' ? body.body.trim() : '';
        if (text.length < 2 || text.length > 8000) {
          res.status(400).json({error: 'Message must be between 2 and 8000 characters.'});
          return;
        }

        const targetStatus =
          typeof body.targetStatus === 'string'
            ? normalizeWorkflowStatus(body.targetStatus)
            : undefined;

        const result = await postAgentMessage(
          db,
          config,
          {
            idOrCode: paramStr(req.params.ticketId),
            staff: req.supportStaff!,
            visibility,
            body: text,
            targetStatus,
            attachmentIds: Array.isArray(body.attachmentIds)
              ? body.attachmentIds.filter((id): id is string => typeof id === 'string')
              : [],
            cannedMessageId:
              typeof body.cannedMessageId === 'string' ? body.cannedMessageId : undefined,
          },
          supportTemplateHooks,
        );

        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }

        if (visibility === 'public' && result.ticket) {
          await evaluateAutomationRulesForTicket(db, 'agent_reply', result.ticket.id);
        }
        const refreshed = result.ticket
          ? await getTicketDetailForViewer(db, result.ticket.id, {
              viewerType: 'agent',
              staff: req.supportStaff!,
            })
          : null;

        res.json({ticket: refreshed});
      } catch (error) {
        console.error('Agent reply error:', error);
        res.status(500).json({error: 'Unable to save reply.'});
      }
    },
  );

  app.patch(
    '/api/v1/support/agent/tickets/:ticketId',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          workflowStatus?: unknown;
          priority?: unknown;
          assignedAgentId?: unknown;
          assignedTeamId?: unknown;
          tags?: unknown;
          escalated?: unknown;
          escalationReason?: unknown;
        };

        if (
          (body.assignedAgentId !== undefined || body.assignedTeamId !== undefined) &&
          !hasSupportPermission(req.supportStaff!, 'tickets.assign')
        ) {
          res.status(403).json({error: 'Missing permission: tickets.assign'});
          return;
        }
        if (
          body.escalated !== undefined &&
          !hasSupportPermission(req.supportStaff!, 'tickets.escalate')
        ) {
          res.status(403).json({error: 'Missing permission: tickets.escalate'});
          return;
        }

        const result = await updateTicketMetaByAgent(
          db,
          config,
          {
            idOrCode: paramStr(req.params.ticketId),
            staff: req.supportStaff!,
            workflowStatus:
              typeof body.workflowStatus === 'string'
                ? normalizeWorkflowStatus(body.workflowStatus)
                : undefined,
            priority:
              typeof body.priority === 'string' ? normalizePriority(body.priority) : undefined,
            assignedAgentId:
              body.assignedAgentId === null || typeof body.assignedAgentId === 'string'
                ? body.assignedAgentId
                : undefined,
            assignedTeamId:
              body.assignedTeamId === null || typeof body.assignedTeamId === 'string'
                ? body.assignedTeamId
                : undefined,
            tags: Array.isArray(body.tags)
              ? body.tags.filter((t): t is string => typeof t === 'string')
              : undefined,
            escalated: typeof body.escalated === 'boolean' ? body.escalated : undefined,
            escalationReason:
              body.escalationReason === null || typeof body.escalationReason === 'string'
                ? body.escalationReason
                : undefined,
          },
          supportTemplateHooks,
        );

        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ticket: result.ticket});
      } catch (error) {
        console.error('Agent update ticket error:', error);
        res.status(500).json({error: 'Unable to update ticket.'});
      }
    },
  );

  app.post(
    '/api/v1/support/agent/tickets/:ticketId/link',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('tickets.merge'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {targetTicketId?: unknown; linkType?: unknown};
        const target = typeof body.targetTicketId === 'string' ? body.targetTicketId : '';
        const linkType =
          body.linkType === 'merged' || body.linkType === 'duplicate' ? body.linkType : 'related';
        const result = await linkOrMergeTickets(db, {
          sourceIdOrCode: paramStr(req.params.ticketId),
          targetIdOrCode: target,
          linkType,
          staff: req.supportStaff!,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const ticket = await getTicketDetailForViewer(db, paramStr(req.params.ticketId), {
          viewerType: 'agent',
          staff: req.supportStaff!,
        });
        res.json({ticket});
      } catch (error) {
        console.error('Ticket link/merge error:', error);
        res.status(500).json({error: 'Unable to link or merge ticket.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/agent/tickets/:ticketId',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('tickets.delete'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const idOrCode = paramStr(req.params.ticketId);
        const ticket = await getTicketDetailForViewer(db, idOrCode, {
          viewerType: 'agent',
          staff: req.supportStaff!,
        });
        if (!ticket) {
          res.status(404).json({error: 'Support ticket not found.'});
          return;
        }
        await db.execute(`DELETE FROM support_tickets WHERE id = $1`, [ticket.id]);
        await logAdminAction(db, req.supportStaff!, 'ticket_deleted', 'support_ticket', ticket.ticketCode);
        res.json({ok: true});
      } catch (error) {
        console.error('Ticket delete error:', error);
        res.status(500).json({error: 'Unable to delete ticket.'});
      }
    },
  );

  async function canStaffViewCustomer(
    staff: ResolvedSupportStaffContext,
    customerUserId: string,
  ): Promise<boolean> {
    if (hasSupportPermission(staff, 'tickets.view_all')) return true;
    const scope = buildStaffTicketScopeWhere(staff);
    if (scope.blocked) return false;
    const params: SqlParam[] = [customerUserId, ...scope.params];
    const whereClause =
      scope.params.length === 2
        ? `(assigned_agent_id = $2 OR assigned_team_id IS NULL OR assigned_team_id = $3)`
        : `(assigned_agent_id = $2 OR assigned_team_id IS NULL)`;
    const hit = await db.queryOne<{id: string}>(
      `SELECT id FROM support_tickets WHERE user_id = $1 AND ${whereClause} LIMIT 1`,
      params,
    );
    return Boolean(hit);
  }

  app.get(
    '/api/v1/support/agent/customers',
    requireSession,
    requireSupportStaff,
    requirePerm('customers.view'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const staff = req.supportStaff!;
        const canViewAll = hasSupportPermission(staff, 'tickets.view_all');
        const scope = canViewAll
          ? {blocked: false, whereSql: '', params: [] as SqlParam[]}
          : buildStaffTicketScopeWhere(staff);
        if (scope.blocked) {
          res.json({customers: []});
          return;
        }

        const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
        const users = await db.queryAll<{
          id: string;
          handle: string;
          primary_email: string | null;
          maple_plus: number | boolean;
          created_at: string;
        }>(`SELECT id, handle, primary_email, maple_plus, created_at FROM maple_users ORDER BY created_at DESC LIMIT 200`);

        const [mcRows, ticketRows] = await Promise.all([
          db.queryAll<{user_id: string; current_username: string}>(
            `SELECT user_id, current_username FROM linked_minecraft_identities`,
          ),
          db.queryAll<{user_id: string | null; assigned_agent_id: string | null; assigned_team_id: string | null}>(
            scope.whereSql
              ? `SELECT user_id, assigned_agent_id, assigned_team_id FROM support_tickets WHERE user_id IS NOT NULL AND ${scope.whereSql}`
              : `SELECT user_id, assigned_agent_id, assigned_team_id FROM support_tickets WHERE user_id IS NOT NULL`,
            scope.params,
          ),
        ]);
        const mcMap = new Map(mcRows.map((m) => [m.user_id, m.current_username]));
        const countMap = new Map<string, number>();
        for (const t of ticketRows) {
          if (!t.user_id) continue;
          if (!canViewAll && !canStaffAccessTicket(staff, t)) continue;
          countMap.set(t.user_id, (countMap.get(t.user_id) ?? 0) + 1);
        }

        const filtered = users
          .filter((u) => canViewAll || countMap.has(u.id))
          .map((u) => ({
            userId: u.id,
            handle: u.handle,
            email: u.primary_email,
            minecraftUsername: mcMap.get(u.id) ?? null,
            maplePlus: u.maple_plus === 1 || u.maple_plus === true,
            ticketCount: countMap.get(u.id) ?? 0,
            createdAtIso: u.created_at,
          }))
          .filter((c) => {
            if (!search) return true;
            return (
              c.handle.toLowerCase().includes(search) ||
              (c.email ?? '').toLowerCase().includes(search) ||
              (c.minecraftUsername ?? '').toLowerCase().includes(search)
            );
          });

        res.json({customers: filtered});
      } catch (error) {
        console.error('Agent customers list error:', error);
        res.status(500).json({error: 'Unable to load customers.'});
      }
    },
  );

  app.get(
    '/api/v1/support/agent/customers/:userId',
    requireSession,
    requireSupportStaff,
    requirePerm('customers.view'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const userId = paramStr(req.params.userId);
        const allowed = await canStaffViewCustomer(req.supportStaff!, userId);
        if (!allowed) {
          res.status(404).json({error: 'Customer not found.'});
          return;
        }
        const profile = await getCustomerProfileForAgent(db, userId, req.supportStaff!);
        if (!profile) {
          res.status(404).json({error: 'Customer not found.'});
          return;
        }
        res.json({customerProfile: profile});
      } catch (error) {
        console.error('Agent customer profile error:', error);
        res.status(500).json({error: 'Unable to load customer profile.'});
      }
    },
  );

  app.post(
    '/api/v1/support/agent/customers/:userId/notes',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('customers.notes'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {note?: unknown};
        const note = typeof body.note === 'string' ? body.note.trim() : '';
        if (note.length < 2 || note.length > 2000) {
          res.status(400).json({error: 'Note must be between 2 and 2000 characters.'});
          return;
        }
        const userId = paramStr(req.params.userId);
        const userExists = await db.queryOne<{id: string}>(
          `SELECT id FROM maple_users WHERE id = $1`,
          [userId],
        );
        if (!userExists) {
          res.status(404).json({error: 'Customer not found.'});
          return;
        }
        const allowed = await canStaffViewCustomer(req.supportStaff!, userId);
        if (!allowed) {
          res.status(404).json({error: 'Customer not found.'});
          return;
        }
        await db.execute(
          `INSERT INTO support_customer_notes (id, customer_user_id, author_user_id, author_handle, note, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            `cnote_${crypto.randomUUID().replace(/-/g, '')}`,
            userId,
            req.supportStaff!.userId,
            req.supportStaff!.handle,
            note,
            new Date().toISOString(),
          ],
        );
        const profile = await getCustomerProfileForAgent(db, userId, req.supportStaff!);
        res.status(201).json({customerProfile: profile});
      } catch (error) {
        console.error('Customer note add error:', error);
        res.status(500).json({error: 'Unable to add customer note.'});
      }
    },
  );

  app.put(
    '/api/v1/support/agent/customers/:userId/tags',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('customers.notes'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {tags?: unknown};
        const tags = Array.isArray(body.tags)
          ? Array.from(new Set(body.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)))
          : [];
        const userId = paramStr(req.params.userId);
        const userExists = await db.queryOne<{id: string}>(
          `SELECT id FROM maple_users WHERE id = $1`,
          [userId],
        );
        if (!userExists) {
          res.status(404).json({error: 'Customer not found.'});
          return;
        }
        const allowed = await canStaffViewCustomer(req.supportStaff!, userId);
        if (!allowed) {
          res.status(404).json({error: 'Customer not found.'});
          return;
        }
        const nowIso = new Date().toISOString();
        await db.execute(
          `INSERT INTO support_customer_tags (customer_user_id, tags_json, updated_at)
           VALUES ($1, $2, $3)
           ON CONFLICT (customer_user_id) DO UPDATE SET tags_json = $2, updated_at = $3`,
          [userId, JSON.stringify(tags), nowIso],
        );
        const profile = await getCustomerProfileForAgent(db, userId, req.supportStaff!);
        res.json({customerProfile: profile});
      } catch (error) {
        console.error('Customer tags error:', error);
        res.status(500).json({error: 'Unable to update customer tags.'});
      }
    },
  );

  app.get(
    '/api/v1/support/agent/agents',
    requireSession,
    requireSupportStaff,
    async (_req: SupportAuthedRequest, res: Response) => {
      try {
        const agents = await listAgentsWithStats(db);
        res.json({agents});
      } catch (error) {
        console.error('Agents list error:', error);
        res.status(500).json({error: 'Unable to load support agents.'});
      }
    },
  );

  app.patch(
    '/api/v1/support/agent/availability',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {availability?: unknown; signatureText?: unknown};
        const availability =
          body.availability === 'away' || body.availability === 'offline'
            ? body.availability
            : 'online';
        const staff = req.supportStaff!;
        const nowIso = new Date().toISOString();
        const existing = await db.queryOne<{user_id: string}>(
          `SELECT user_id FROM support_staff_members WHERE user_id = $1`,
          [staff.userId],
        );
        if (existing) {
          await db.execute(
            `UPDATE support_staff_members
             SET availability = $1, signature_text = COALESCE($2, signature_text), updated_at = $3
             WHERE user_id = $4`,
            [
              availability,
              typeof body.signatureText === 'string' ? body.signatureText : null,
              nowIso,
              staff.userId,
            ],
          );
        } else {
          await db.execute(
            `INSERT INTO support_staff_members (user_id, role_slug, team_id, availability, max_concurrent_tickets, signature_text, is_active, assigned_at, updated_at)
             VALUES ($1, $2, $3, $4, 25, $5, 1, $6, $7)`,
            [
              staff.userId,
              staff.roleSlug ?? 'support_agent',
              staff.teamId,
              availability,
              typeof body.signatureText === 'string' ? body.signatureText : null,
              nowIso,
              nowIso,
            ],
          );
        }
        res.json({ok: true, availability});
      } catch (error) {
        console.error('Agent availability error:', error);
        res.status(500).json({error: 'Unable to update availability.'});
      }
    },
  );

  app.get(
    '/api/v1/support/agent/icons',
    requireSession,
    requireSupportStaff,
    async (_req: SupportAuthedRequest, res: Response) => {
      try {
        const icons = await listAgentIcons(db, {activeOnly: true});
        res.json({icons});
      } catch (error) {
        console.error('Agent icons list error:', error);
        res.status(500).json({error: 'Unable to load support agent icons.'});
      }
    },
  );

  app.put(
    '/api/v1/support/agent/profile-icon',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {iconId?: unknown};
        const iconId =
          body.iconId === null || body.iconId === ''
            ? null
            : typeof body.iconId === 'string'
              ? body.iconId
              : undefined;
        if (iconId === undefined) {
          res.status(400).json({error: 'iconId must be a string or null.'});
          return;
        }
        const result = await setAgentAvatarIcon(db, req.supportStaff!, iconId);
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          ok: true,
          avatarIconId: result.avatarIconId,
          avatarIconUrl: result.avatarIconUrl,
        });
      } catch (error) {
        console.error('Agent profile icon update error:', error);
        res.status(500).json({error: 'Unable to update agent profile icon.'});
      }
    },
  );

  app.get(
    '/api/v1/support/agent/canned-messages',
    requireSession,
    requireSupportStaff,
    async (_req: SupportAuthedRequest, res: Response) => {
      try {
        const rows = await db.queryAll<Record<string, unknown>>(
          `SELECT * FROM support_canned_messages WHERE is_active = 1 ORDER BY usage_count DESC, title ASC`,
        );
        res.json({
          cannedMessages: rows.map((c) => ({
            id: String(c.id),
            title: String(c.title),
            shortcut: String(c.shortcut),
            categorySlug: c.category_slug ? String(c.category_slug) : null,
            visibility: String(c.visibility) as 'public' | 'internal',
            body: String(c.body),
            usageCount: Number(c.usage_count),
          })),
        });
      } catch (error) {
        console.error('Canned messages error:', error);
        res.status(500).json({error: 'Unable to load canned messages.'});
      }
    },
  );

  app.get(
    '/api/v1/support/agent/analytics',
    requireSession,
    requireSupportStaff,
    requirePerm('analytics.view'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const analytics = await getSupportAnalytics(
          db,
          {
            fromIso: typeof req.query.from === 'string' ? req.query.from : undefined,
            toIso: typeof req.query.to === 'string' ? req.query.to : undefined,
            agentId: typeof req.query.agentId === 'string' ? req.query.agentId : undefined,
            teamId: typeof req.query.teamId === 'string' ? req.query.teamId : undefined,
            categorySlug: typeof req.query.category === 'string' ? req.query.category : undefined,
          },
          req.supportStaff!,
        );
        res.json({analytics});
      } catch (error) {
        console.error('Analytics error:', error);
        res.status(500).json({error: 'Unable to compute support analytics.'});
      }
    },
  );

  // --------------------------------------------------------------------------
  // Admin Panel (/api/v1/support/admin/*)
  // --------------------------------------------------------------------------

  app.get(
    '/api/v1/support/admin/bootstrap',
    requireSession,
    requireSupportStaff,
    requireAdminPanel,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const [bootstrap, agents, analytics] = await Promise.all([
          getAdminBootstrapData(db, emailConfigStatus),
          listAgentsWithStats(db),
          getSupportAnalytics(db, {}, req.supportStaff!),
        ]);
        res.json({...bootstrap, agents, analytics});
      } catch (error) {
        console.error('Support admin bootstrap error:', error);
        res.status(500).json({error: 'Unable to load Support Admin Panel data.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/staff',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.roles'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          userIdentifier?: unknown;
          roleSlug?: unknown;
          teamId?: unknown;
          availability?: unknown;
          displayName?: unknown;
          signatureText?: unknown;
          isActive?: unknown;
        };
        if (typeof body.userIdentifier !== 'string' || typeof body.roleSlug !== 'string') {
          res.status(400).json({error: 'userIdentifier and roleSlug are required.'});
          return;
        }
        if (
          body.displayName !== undefined &&
          body.displayName !== null &&
          typeof body.displayName !== 'string'
        ) {
          res.status(400).json({error: 'Displayed agent name must be a string.'});
          return;
        }
        const result = await upsertStaffAssignment(db, req.supportStaff!, {
          userIdentifier: body.userIdentifier,
          roleSlug: body.roleSlug,
          teamId: typeof body.teamId === 'string' ? body.teamId : null,
          availability:
            body.availability === 'away' || body.availability === 'offline'
              ? body.availability
              : 'online',
          displayName: body.displayName,
          signatureText: typeof body.signatureText === 'string' ? body.signatureText : null,
          isActive: body.isActive !== false,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({agents: await listAgentsWithStats(db)});
      } catch (error) {
        console.error('Admin staff save error:', error);
        res.status(500).json({error: 'Unable to save support staff assignment.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/staff/:userId',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.roles'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const result = await removeStaffAssignment(db, req.supportStaff!, paramStr(req.params.userId));
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({agents: await listAgentsWithStats(db)});
      } catch (error) {
        console.error('Admin staff remove error:', error);
        res.status(500).json({error: 'Unable to remove staff assignment.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/roles',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.roles'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          slug?: unknown;
          name?: unknown;
          description?: unknown;
          permissions?: unknown;
        };
        if (typeof body.slug !== 'string' || typeof body.name !== 'string' || !body.name.trim()) {
          res.status(400).json({error: 'Role slug and name are required.'});
          return;
        }
        const saved = await saveRolePermissions(db, req.supportStaff!, {
          slug: body.slug,
          name: body.name,
          description: typeof body.description === 'string' ? body.description : '',
          permissions: Array.isArray(body.permissions)
            ? (body.permissions as SupportPermission[])
            : [],
        });
        if (!saved.ok) {
          res.status(saved.status).json({error: saved.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({roles: data.roles, savedSlug: saved.slug});
      } catch (error) {
        console.error('Admin role save error:', error);
        res.status(500).json({error: 'Unable to save role.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/roles/:slug',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.roles'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const result = await deleteSupportRole(db, req.supportStaff!, paramStr(req.params.slug));
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({roles: data.roles});
      } catch (error) {
        console.error('Admin role delete error:', error);
        res.status(500).json({error: 'Unable to delete role.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/teams',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.teams'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          id?: unknown;
          slug?: unknown;
          name?: unknown;
          description?: unknown;
          defaultCategorySlug?: unknown;
          isActive?: unknown;
        };
        if (typeof body.name !== 'string' || !body.name.trim()) {
          res.status(400).json({error: 'Team name is required.'});
          return;
        }
        const result = await upsertTeam(db, req.supportStaff!, {
          id: typeof body.id === 'string' && body.id.trim() ? body.id : undefined,
          slug: typeof body.slug === 'string' && body.slug.trim() ? body.slug : undefined,
          name: body.name,
          description: typeof body.description === 'string' ? body.description : '',
          defaultCategorySlug:
            typeof body.defaultCategorySlug === 'string' && body.defaultCategorySlug.trim()
              ? body.defaultCategorySlug
              : null,
          isActive: body.isActive !== false,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({id: result.id, teams: data.teams});
      } catch (error) {
        console.error('Admin team save error:', error);
        res.status(500).json({error: 'Unable to save team.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/teams/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.teams'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          reassignTeamId?: unknown;
          unassignAgents?: unknown;
        };
        const result = await deleteTeam(db, req.supportStaff!, paramStr(req.params.id), {
          reassignTeamId:
            typeof body.reassignTeamId === 'string' && body.reassignTeamId.trim()
              ? body.reassignTeamId.trim()
              : null,
          unassignAgents: body.unassignAgents === true,
        });
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            code: 'code' in result ? result.code : undefined,
            dependencies: 'dependencies' in result ? result.dependencies : undefined,
          });
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({
          mode: result.mode,
          message: result.message,
          dependencies: result.dependencies,
          teams: data.teams,
          categories: data.categories,
          subcategories: data.subcategories,
        });
      } catch (error) {
        console.error('Admin team delete error:', error);
        res.status(500).json({error: 'Unable to delete team.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/categories',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.categories'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          id?: unknown;
          slug?: unknown;
          name?: unknown;
          description?: unknown;
          iconName?: unknown;
          defaultTeamId?: unknown;
          sortOrder?: unknown;
          requireAuth?: unknown;
          isActive?: unknown;
        };
        if (typeof body.name !== 'string' || !body.name.trim()) {
          res.status(400).json({error: 'Category name is required.'});
          return;
        }
        const result = await upsertCategory(db, req.supportStaff!, {
          id: typeof body.id === 'string' && body.id.trim() ? body.id : undefined,
          slug: typeof body.slug === 'string' && body.slug.trim() ? body.slug : undefined,
          name: body.name,
          description: typeof body.description === 'string' ? body.description : '',
          iconName: typeof body.iconName === 'string' ? body.iconName : undefined,
          defaultTeamId:
            typeof body.defaultTeamId === 'string' && body.defaultTeamId.trim()
              ? body.defaultTeamId
              : null,
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : undefined,
          requireAuth: body.requireAuth === true,
          isActive: body.isActive !== false,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({id: result.id, categories: data.categories});
      } catch (error) {
        console.error('Admin category save error:', error);
        res.status(500).json({error: 'Unable to save category.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/categories/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.categories'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const result = await deleteCategory(db, req.supportStaff!, paramStr(req.params.id));
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({
          mode: result.mode,
          message: result.message,
          ticketCount: result.ticketCount,
          categories: data.categories,
          subcategories: data.subcategories,
          customFields: data.customFields,
        });
      } catch (error) {
        console.error('Admin category delete error:', error);
        res.status(500).json({error: 'Unable to delete category.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/subcategories',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.categories'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          id?: unknown;
          categoryId?: unknown;
          slug?: unknown;
          name?: unknown;
          description?: unknown;
          defaultPriority?: unknown;
          defaultTeamId?: unknown;
          requiredFields?: unknown;
          sortOrder?: unknown;
          requireAuth?: unknown;
          isActive?: unknown;
        };
        if (typeof body.categoryId !== 'string' || !body.categoryId.trim() || typeof body.name !== 'string' || !body.name.trim()) {
          res.status(400).json({error: 'categoryId and subcategory name are required.'});
          return;
        }
        const result = await upsertSubcategory(db, req.supportStaff!, {
          id: typeof body.id === 'string' && body.id.trim() ? body.id : undefined,
          categoryId: body.categoryId,
          slug: typeof body.slug === 'string' && body.slug.trim() ? body.slug : undefined,
          name: body.name,
          description: typeof body.description === 'string' ? body.description : '',
          defaultPriority: typeof body.defaultPriority === 'string' ? body.defaultPriority : 'normal',
          defaultTeamId:
            typeof body.defaultTeamId === 'string' && body.defaultTeamId.trim()
              ? body.defaultTeamId
              : null,
          requiredFields: Array.isArray(body.requiredFields)
            ? body.requiredFields.filter((f): f is string => typeof f === 'string')
            : [],
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : undefined,
          requireAuth: body.requireAuth === true,
          isActive: body.isActive !== false,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({id: result.id, subcategories: data.subcategories});
      } catch (error) {
        console.error('Admin subcategory save error:', error);
        res.status(500).json({error: 'Unable to save subcategory.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/subcategories/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.categories'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const result = await deleteSubcategory(db, req.supportStaff!, paramStr(req.params.id));
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({
          mode: result.mode,
          message: result.message,
          ticketCount: result.ticketCount,
          subcategories: data.subcategories,
          customFields: data.customFields,
        });
      } catch (error) {
        console.error('Admin subcategory delete error:', error);
        res.status(500).json({error: 'Unable to delete subcategory.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/custom-fields',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.fields'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          id?: unknown;
          fieldKey?: unknown;
          label?: unknown;
          fieldType?: unknown;
          placeholder?: unknown;
          helpText?: unknown;
          options?: unknown;
          categoryId?: unknown;
          subcategoryId?: unknown;
          required?: unknown;
          validation?: unknown;
          sortOrder?: unknown;
          isActive?: unknown;
        };
        if (typeof body.fieldKey !== 'string' || typeof body.label !== 'string') {
          res.status(400).json({error: 'fieldKey and label are required.'});
          return;
        }
        const validTypes = ['text', 'textarea', 'select', 'checkbox', 'url', 'version'] as const;
        const fieldType = validTypes.includes(body.fieldType as (typeof validTypes)[number])
          ? (body.fieldType as (typeof validTypes)[number])
          : 'text';
        const result = await upsertCustomField(db, req.supportStaff!, {
          id: typeof body.id === 'string' && body.id.trim() ? body.id : undefined,
          fieldKey: body.fieldKey,
          label: body.label,
          fieldType,
          placeholder: typeof body.placeholder === 'string' ? body.placeholder : '',
          helpText: typeof body.helpText === 'string' ? body.helpText : '',
          options: Array.isArray(body.options)
            ? (body.options as {value: string; label: string}[])
            : [],
          categoryId:
            typeof body.categoryId === 'string' && body.categoryId.trim() ? body.categoryId : null,
          subcategoryId:
            typeof body.subcategoryId === 'string' && body.subcategoryId.trim()
              ? body.subcategoryId
              : null,
          required: Boolean(body.required),
          validation:
            body.validation && typeof body.validation === 'object'
              ? (body.validation as {minLength?: number; maxLength?: number; pattern?: string})
              : undefined,
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : 10,
          isActive: body.isActive !== false,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({id: result.id, customFields: data.customFields, subcategories: data.subcategories});
      } catch (error) {
        console.error('Admin custom field save error:', error);
        res.status(500).json({error: 'Unable to save custom field.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/custom-fields/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.fields'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const result = await deleteCustomField(db, req.supportStaff!, paramStr(req.params.id));
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({
          mode: result.mode,
          message: result.message,
          ticketRefCount: result.ticketRefCount,
          customFields: data.customFields,
          subcategories: data.subcategories,
        });
      } catch (error) {
        console.error('Admin custom field delete error:', error);
        res.status(500).json({error: 'Unable to delete custom field.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/canned-messages',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.canned'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          id?: unknown;
          title?: unknown;
          shortcut?: unknown;
          categorySlug?: unknown;
          visibility?: unknown;
          body?: unknown;
          tags?: unknown;
          isActive?: unknown;
        };
        if (typeof body.title !== 'string' || typeof body.body !== 'string') {
          res.status(400).json({error: 'Title and body are required.'});
          return;
        }
        await upsertCannedMessage(db, req.supportStaff!, {
          id: typeof body.id === 'string' ? body.id : undefined,
          title: body.title,
          shortcut: typeof body.shortcut === 'string' ? body.shortcut : '/macro',
          categorySlug: typeof body.categorySlug === 'string' ? body.categorySlug : null,
          visibility: body.visibility === 'internal' ? 'internal' : 'public',
          body: body.body,
          tags: Array.isArray(body.tags) ? body.tags.map(String) : [],
          isActive: body.isActive !== false,
        });
        const data = await getAdminBootstrapData(db);
        res.json({cannedMessages: data.cannedMessages});
      } catch (error) {
        console.error('Admin canned message save error:', error);
        res.status(500).json({error: 'Unable to save canned message.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/automation-rules',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.automations'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          id?: unknown;
          name?: unknown;
          description?: unknown;
          triggerEvent?: unknown;
          conditions?: unknown;
          actions?: unknown;
          priorityOrder?: unknown;
          runOncePerTicket?: unknown;
          isEnabled?: unknown;
        };
        if (typeof body.name !== 'string' || !body.name.trim()) {
          res.status(400).json({error: 'Rule name is required.'});
          return;
        }
        const validTriggers = ['ticket_created', 'customer_reply', 'agent_reply', 'schedule_tick'] as const;
        const triggerEvent = validTriggers.includes(body.triggerEvent as (typeof validTriggers)[number])
          ? (body.triggerEvent as (typeof validTriggers)[number])
          : 'ticket_created';
        await upsertAutomationRule(db, req.supportStaff!, {
          id: typeof body.id === 'string' ? body.id : undefined,
          name: body.name,
          description: typeof body.description === 'string' ? body.description : '',
          triggerEvent,
          conditions: Array.isArray(body.conditions) ? body.conditions : [],
          actions: Array.isArray(body.actions) ? body.actions : [],
          priorityOrder: typeof body.priorityOrder === 'number' ? body.priorityOrder : 10,
          runOncePerTicket: body.runOncePerTicket !== false,
          isEnabled: body.isEnabled !== false,
        });
        const data = await getAdminBootstrapData(db);
        res.json({automationRules: data.automationRules});
      } catch (error) {
        console.error('Admin rule save error:', error);
        res.status(500).json({error: 'Unable to save automation rule.'});
      }
    },
  );

  app.post(
    '/api/v1/support/admin/automation-rules/run-tick',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.automations'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const summary = await processScheduledSupportWorkflows(db, config, {
          triggerSource: 'admin_manual',
          mailerHooks: supportTemplateHooks,
        });
        if (summary.skippedConcurrent) {
          res.status(409).json({
            error: 'Another support automation run is already in progress.',
            summary,
          });
          return;
        }
        await logAdminAction(
          db,
          req.supportStaff!,
          'scheduled_workflows_manual_tick',
          'support_engine',
          summary.runId,
          {...summary},
        );
        const data = await getAdminBootstrapData(db);
        res.json({summary, automationRuns: data.automationRuns, emailLogs: data.emailLogs});
      } catch (error) {
        console.error('Manual engine tick error:', error);
        res.status(500).json({error: 'Unable to execute scheduled workflows.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/email-templates',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.templates'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          templateKey?: unknown;
          subjectTemplate?: unknown;
          bodyTemplate?: unknown;
          isEnabled?: unknown;
        };
        if (
          typeof body.templateKey !== 'string' ||
          typeof body.subjectTemplate !== 'string' ||
          typeof body.bodyTemplate !== 'string'
        ) {
          res.status(400).json({error: 'templateKey, subjectTemplate, and bodyTemplate are required.'});
          return;
        }
        await updateEmailTemplate(db, req.supportStaff!, {
          templateKey: body.templateKey,
          subjectTemplate: body.subjectTemplate,
          bodyTemplate: body.bodyTemplate,
          isEnabled: body.isEnabled !== false,
        });
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({emailTemplates: data.emailTemplates});
      } catch (error) {
        console.error('Admin email template error:', error);
        res.status(500).json({error: 'Unable to update email template.'});
      }
    },
  );

  app.post(
    '/api/v1/support/admin/email-templates/test',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.templates'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          templateKey?: unknown;
          toEmail?: unknown;
          lastComment?: unknown;
          replyMessage?: unknown;
          subjectTemplate?: unknown;
          bodyTemplate?: unknown;
        };
        const templateKey = typeof body.templateKey === 'string' ? body.templateKey : '';
        const toEmail =
          typeof body.toEmail === 'string' && body.toEmail.trim()
            ? body.toEmail.trim()
            : req.mapleSession!.account.email ?? '';
        if (!templateKey || !isValidEmail(toEmail.toLowerCase())) {
          res.status(400).json({error: 'Valid templateKey and recipient email address are required.'});
          return;
        }
        const tplRow = await db.queryOne<{template_key: string}>(
          `SELECT template_key FROM support_email_templates WHERE template_key = $1`,
          [templateKey],
        );
        if (!tplRow) {
          res.status(404).json({error: 'Email template not found.'});
          return;
        }
        const sampleReply =
          typeof body.lastComment === 'string' && body.lastComment.trim()
            ? body.lastComment.trim()
            : typeof body.replyMessage === 'string' && body.replyMessage.trim()
              ? body.replyMessage.trim()
              : 'Thanks for reaching out!\n\nWe checked your account and confirmed **sync is back online**. Please follow these steps:\n- Restart Maple Launcher\n- Sign in again\n\n```text\nmaple-client --status=ok\n```';
        const sampleTeamRow = req.supportStaff?.teamId
          ? await db.queryOne<{name: string}>(`SELECT name FROM support_teams WHERE id = $1`, [
              req.supportStaff.teamId,
            ])
          : await db.queryOne<{name: string}>(
              `SELECT name FROM support_teams WHERE is_active = 1 ORDER BY name ASC LIMIT 1`,
            );
        const cleanTestHandle = stripLeadingAt(req.supportStaff!.handle);
        const testAgentDisplayName = resolveSupportAgentDisplayName(
          req.supportStaff!.displayName,
          cleanTestHandle,
        );
        const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
        const previewAppUrl =
          !config.isProduction && /^localhost:\d{1,5}$/i.test(rawHost)
            ? `${req.protocol}://${rawHost}`
            : config.appUrl;
        const previewConfig = previewAppUrl === config.appUrl ? config : {...config, appUrl: previewAppUrl};
        const dispatch = await sendSupportTemplateEmail(db, previewConfig, {
          templateKey: templateKey as SupportTemplateKey,
          ticketId: '#1',
          toEmail,
          recipientName: cleanTestHandle,
          variables: {
            ticket_id: '#1',
            customer_name: cleanTestHandle,
            ticket_subject: 'Test Maple Support Notification',
            ticket_status: 'open',
            agent_name: testAgentDisplayName,
            agent_first_name: req.supportStaff!.displayName
              ? testAgentDisplayName
              : extractFirstName(cleanTestHandle),
            agent_icon_id: req.supportStaff!.avatarIconId ?? '',
            agent_icon_url: req.supportStaff!.avatarIconUrl ?? '',
            support_team: sampleTeamRow?.name?.trim() || 'Maple Support Team',
            last_comment: sampleReply,
            reply_message: sampleReply,
            ticket_url: `${previewAppUrl}/support/requests/1`,
            csat_url: `${previewAppUrl}/support/requests/1#csat`,
            csat_survey_url: `${previewAppUrl}/support/requests/1#csat`,
            category_name: 'Account Support',
            priority: 'normal',
          },
          ctaLabel: 'View Ticket in Maple Support',
          ctaUrl: `${previewAppUrl}/support/requests/1`,
          subjectOverride:
            typeof body.subjectTemplate === 'string' && body.subjectTemplate.trim()
              ? body.subjectTemplate
              : undefined,
          bodyOverride:
            typeof body.bodyTemplate === 'string' && body.bodyTemplate.trim()
              ? body.bodyTemplate
              : undefined,
          hook: supportTemplateHooks?.onTemplateEmail,
        });
        await logAdminAction(db, req.supportStaff!, 'email_template_test_sent', 'support_email_template', templateKey, {
          toEmail,
          status: dispatch.status,
        });
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({
          status: dispatch.status,
          logId: dispatch.logId,
          subject: dispatch.subject,
          previewHtml: dispatch.html,
          previewText: dispatch.text,
          emailLogs: data.emailLogs,
        });
      } catch (error) {
        console.error('Admin test email error:', error);
        res.status(500).json({error: 'Unable to dispatch test email.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/kb-categories',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('kb.manage'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          id?: unknown;
          slug?: unknown;
          name?: unknown;
          description?: unknown;
          iconName?: unknown;
          imageUrl?: unknown;
          sortOrder?: unknown;
          isActive?: unknown;
        };
        if (typeof body.name !== 'string' || !body.name.trim()) {
          res.status(400).json({error: 'KB category name is required.'});
          return;
        }
        const result = await upsertKbCategory(db, req.supportStaff!, {
          id: typeof body.id === 'string' ? body.id : undefined,
          slug: typeof body.slug === 'string' ? body.slug : undefined,
          name: body.name,
          description: typeof body.description === 'string' ? body.description : '',
          iconName:
            body.iconName === null
              ? null
              : typeof body.iconName === 'string'
                ? body.iconName
                : undefined,
          imageUrl:
            body.imageUrl === null
              ? null
              : typeof body.imageUrl === 'string'
                ? body.imageUrl
                : undefined,
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : undefined,
          isActive: body.isActive !== false,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({id: result.id, slug: result.slug, kbCategories: data.kbCategories});
      } catch (error) {
        console.error('Admin KB category save error:', error);
        res.status(500).json({error: 'Unable to save KB category.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/kb-categories/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('kb.manage'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const result = await deleteKbCategory(db, req.supportStaff!, paramStr(req.params.id));
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({message: result.message, kbCategories: data.kbCategories});
      } catch (error) {
        console.error('Admin KB category delete error:', error);
        res.status(500).json({error: 'Unable to delete KB category.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/kb-articles',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('kb.manage'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          id?: unknown;
          title?: unknown;
          slug?: unknown;
          excerpt?: unknown;
          content?: unknown;
          categoryId?: unknown;
          sectionName?: unknown;
          iconName?: unknown;
          imageUrl?: unknown;
          tags?: unknown;
          attachmentIds?: unknown;
          relatedArticleIds?: unknown;
          status?: unknown;
          isPopular?: unknown;
        };
        if (
          typeof body.title !== 'string' ||
          !body.title.trim() ||
          typeof body.content !== 'string' ||
          typeof body.categoryId !== 'string'
        ) {
          res.status(400).json({error: 'Title, content, and categoryId are required.'});
          return;
        }
        await upsertKbArticle(db, req.supportStaff!, {
          id: typeof body.id === 'string' ? body.id : undefined,
          title: body.title,
          slug: typeof body.slug === 'string' ? body.slug : undefined,
          excerpt: typeof body.excerpt === 'string' ? body.excerpt : body.title,
          content: body.content,
          categoryId: body.categoryId,
          sectionName: typeof body.sectionName === 'string' ? body.sectionName : 'General',
          iconName:
            body.iconName === null
              ? null
              : typeof body.iconName === 'string'
                ? body.iconName
                : undefined,
          imageUrl:
            body.imageUrl === null
              ? null
              : typeof body.imageUrl === 'string'
                ? body.imageUrl
                : undefined,
          tags: Array.isArray(body.tags) ? body.tags.map(String) : [],
          attachmentIds: Array.isArray(body.attachmentIds)
            ? body.attachmentIds.filter((id): id is string => typeof id === 'string')
            : undefined,
          relatedArticleIds: Array.isArray(body.relatedArticleIds)
            ? body.relatedArticleIds.map(String)
            : [],
          status: body.status === 'published' ? 'published' : 'draft',
          isPopular: Boolean(body.isPopular),
        });
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({kbArticles: data.kbArticles});
      } catch (error) {
        console.error('Admin KB article save error:', error);
        res.status(500).json({error: 'Unable to save Knowledge Base article.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/kb-articles/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('kb.manage'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const id = paramStr(req.params.id);
        await db.execute(`DELETE FROM support_kb_articles WHERE id = $1`, [id]);
        await logAdminAction(db, req.supportStaff!, 'kb_article_deleted', 'support_kb_article', id);
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({kbArticles: data.kbArticles});
      } catch (error) {
        console.error('Admin KB delete error:', error);
        res.status(500).json({error: 'Unable to delete Knowledge Base article.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/tags',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.categories'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {name?: unknown; colorToken?: unknown; description?: unknown};
        const name = typeof body.name === 'string' ? body.name.trim().toLowerCase() : '';
        if (!name) {
          res.status(400).json({error: 'Tag name is required.'});
          return;
        }
        await db.execute(
          `INSERT INTO support_tags (id, name, color_token, description, is_active, created_at)
           VALUES ($1, $2, $3, $4, 1, $5)
           ON CONFLICT (name) DO UPDATE SET color_token = $3, description = $4`,
          [
            `tag_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
            name,
            typeof body.colorToken === 'string' ? body.colorToken : 'orange',
            typeof body.description === 'string' ? body.description : '',
            new Date().toISOString(),
          ],
        );
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({tags: data.tags});
      } catch (error) {
        console.error('Admin tag save error:', error);
        res.status(500).json({error: 'Unable to save tag.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/tags/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.categories'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        await deleteTag(db, req.supportStaff!, paramStr(req.params.id));
        const data = await getAdminBootstrapData(db, emailConfigStatus);
        res.json({tags: data.tags});
      } catch (error) {
        console.error('Admin tag delete error:', error);
        res.status(500).json({error: 'Unable to delete tag.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/settings',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.settings'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {key?: unknown; value?: unknown};
        const allowedKeys = ['attachments', 'inactivity', 'csat', 'tickets'] as const;
        if (
          typeof body.key !== 'string' ||
          !allowedKeys.includes(body.key as (typeof allowedKeys)[number]) ||
          !body.value ||
          typeof body.value !== 'object'
        ) {
          res.status(400).json({error: 'Valid settings key and value object are required.'});
          return;
        }
        await updateSupportSettingsGroup(
          db,
          req.supportStaff!,
          body.key as (typeof allowedKeys)[number],
          body.value as Record<string, unknown>,
        );
        const data = await getAdminBootstrapData(db);
        res.json({settings: data.settings});
      } catch (error) {
        console.error('Admin settings save error:', error);
        res.status(500).json({error: 'Unable to update support settings.'});
      }
    },
  );

  // Admin Agent Profile Icon Gallery Management
  const requireIconAdminPerm = (
    req: SupportAuthedRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    const staff = req.supportStaff;
    if (
      !staff ||
      (!hasSupportPermission(staff, 'admin.settings') &&
        !hasSupportPermission(staff, 'admin.roles'))
    ) {
      res.status(403).json({error: 'Missing admin icon management permissions.'});
      return;
    }
    next();
  };

  app.get(
    '/api/v1/support/admin/icons',
    requireSession,
    requireSupportStaff,
    requireAdminPanel,
    requireIconAdminPerm,
    async (_req: SupportAuthedRequest, res: Response) => {
      try {
        const agentIcons = await listAgentIcons(db);
        res.json({agentIcons});
      } catch (error) {
        console.error('Admin icons list error:', error);
        res.status(500).json({error: 'Unable to load agent profile icons.'});
      }
    },
  );

  app.post(
    '/api/v1/support/admin/icons',
    csrfMiddleware,
    uploadLimit,
    requireSession,
    requireSupportStaff,
    requireAdminPanel,
    requireIconAdminPerm,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          name?: unknown;
          mimeType?: unknown;
          contentBase64?: unknown;
          imageUrl?: unknown;
          isActive?: unknown;
        };
        if (typeof body.name !== 'string' || !body.name.trim()) {
          res.status(400).json({error: 'Icon name is required.'});
          return;
        }
        const created = await createAgentIcon(db, req.supportStaff!, {
          name: body.name,
          mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
          contentBase64: typeof body.contentBase64 === 'string' ? body.contentBase64 : undefined,
          imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
          isActive: body.isActive !== false,
        });
        if (!created.ok) {
          res.status(created.status).json({error: created.error});
          return;
        }
        const agentIcons = await listAgentIcons(db);
        res.status(201).json({icon: created.icon, agentIcons});
      } catch (error) {
        console.error('Admin icon create error:', error);
        res.status(500).json({error: 'Unable to create agent profile icon.'});
      }
    },
  );

  app.patch(
    '/api/v1/support/admin/icons/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requireAdminPanel,
    requireIconAdminPerm,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {name?: unknown; isActive?: unknown};
        const updated = await updateAgentIcon(db, req.supportStaff!, paramStr(req.params.id), {
          name: typeof body.name === 'string' ? body.name : undefined,
          isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
        });
        if (!updated.ok) {
          res.status(updated.status).json({error: updated.error});
          return;
        }
        const agentIcons = await listAgentIcons(db);
        res.json({agentIcons});
      } catch (error) {
        console.error('Admin icon update error:', error);
        res.status(500).json({error: 'Unable to update agent profile icon.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/icons/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requireAdminPanel,
    requireIconAdminPerm,
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const deleted = await deleteAgentIcon(db, req.supportStaff!, paramStr(req.params.id));
        if (!deleted.ok) {
          res.status(deleted.status).json({error: deleted.error});
          return;
        }
        const agentIcons = await listAgentIcons(db);
        res.json({ok: true, agentIcons});
      } catch (error) {
        console.error('Admin icon delete error:', error);
        res.status(500).json({error: 'Unable to delete agent profile icon.'});
      }
    },
  );

  app.get(
    '/api/v1/support/admin/reports/csv',
    requireSession,
    requireSupportStaff,
    requirePerm('reports.view'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const staff = req.supportStaff!;
        const scope = buildStaffTicketScopeWhere(staff);
        const rowsRaw = scope.blocked
          ? []
          : await db.queryAll<Record<string, unknown>>(
              scope.whereSql
                ? `SELECT ticket_code, id, subject, category, subcategory_name, workflow_status, priority,
                          sender_name, sender_email, customer_maple_handle, customer_minecraft_username,
                          assigned_agent_id, assigned_team_id,
                          created_at, first_response_at, solved_at, closed_at
                   FROM support_tickets
                   WHERE ${scope.whereSql}
                   ORDER BY created_at DESC LIMIT 2000`
                : `SELECT ticket_code, id, subject, category, subcategory_name, workflow_status, priority,
                          sender_name, sender_email, customer_maple_handle, customer_minecraft_username,
                          assigned_agent_id, assigned_team_id,
                          created_at, first_response_at, solved_at, closed_at
                   FROM support_tickets
                   ORDER BY created_at DESC LIMIT 2000`,
              scope.params,
            );
        const rows = rowsRaw.filter((r) =>
          canStaffAccessTicket(staff, {
            assigned_agent_id: (r.assigned_agent_id as string | null | undefined) ?? null,
            assigned_team_id: (r.assigned_team_id as string | null | undefined) ?? null,
          }),
        );
        const headers = [
          'Ticket Code',
          'Internal ID',
          'Subject',
          'Category',
          'Subcategory',
          'Status',
          'Priority',
          'Sender Name',
          'Sender Email',
          'Maple Handle',
          'Minecraft Username',
          'Created At',
          'First Response At',
          'Solved At',
          'Closed At',
        ];
        const lines = [
          headers.map(csvSafeCell).join(','),
          ...rows.map((r) =>
            [
              r.ticket_code ?? r.id,
              r.id,
              r.subject,
              r.category,
              r.subcategory_name ?? '',
              r.workflow_status ?? 'new',
              r.priority ?? 'normal',
              r.sender_name,
              r.sender_email,
              r.customer_maple_handle ?? '',
              r.customer_minecraft_username ?? '',
              r.created_at,
              r.first_response_at ?? '',
              r.solved_at ?? '',
              r.closed_at ?? '',
            ]
              .map(csvSafeCell)
              .join(','),
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="maple-support-report.csv"');
        res.send(lines.join('\n'));
      } catch (error) {
        console.error('Support CSV export error:', error);
        res.status(500).json({error: 'Unable to generate support report.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/statuses',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.categories'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {slug?: unknown; label?: unknown; description?: unknown; isActive?: unknown};
        if (typeof body.slug !== 'string' || typeof body.label !== 'string' || !body.label.trim()) {
          res.status(400).json({error: 'slug and label are required.'});
          return;
        }
        await db.execute(
          `UPDATE support_ticket_statuses SET label = $1, description = $2, is_active = $3 WHERE slug = $4`,
          [body.label.trim(), typeof body.description === 'string' ? body.description.trim() : '', body.isActive === false ? 0 : 1, body.slug],
        );
        await logAdminAction(db, req.supportStaff!, 'status_updated', 'support_status', body.slug);
        const data = await getAdminBootstrapData(db);
        res.json({statuses: data.statuses});
      } catch (error) {
        console.error('Admin status update error:', error);
        res.status(500).json({error: 'Unable to update status.'});
      }
    },
  );

  app.put(
    '/api/v1/support/admin/priorities',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.categories'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {slug?: unknown; label?: unknown; slaFirstResponseHours?: unknown; isActive?: unknown};
        if (typeof body.slug !== 'string' || typeof body.label !== 'string' || !body.label.trim()) {
          res.status(400).json({error: 'slug and label are required.'});
          return;
        }
        await db.execute(
          `UPDATE support_ticket_priorities SET label = $1, sla_first_response_hours = $2, is_active = $3 WHERE slug = $4`,
          [body.label.trim(), Math.max(1, Number(body.slaFirstResponseHours ?? 24)), body.isActive === false ? 0 : 1, body.slug],
        );
        await logAdminAction(db, req.supportStaff!, 'priority_updated', 'support_priority', body.slug);
        const data = await getAdminBootstrapData(db);
        res.json({priorities: data.priorities});
      } catch (error) {
        console.error('Admin priority update error:', error);
        res.status(500).json({error: 'Unable to update priority.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/automation-rules/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.automations'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const id = paramStr(req.params.id);
        await db.execute(`DELETE FROM support_automation_rules WHERE id = $1`, [id]);
        await logAdminAction(db, req.supportStaff!, 'automation_rule_deleted', 'support_automation_rule', id);
        const data = await getAdminBootstrapData(db);
        res.json({automationRules: data.automationRules});
      } catch (error) {
        console.error('Admin rule delete error:', error);
        res.status(500).json({error: 'Unable to delete automation rule.'});
      }
    },
  );

  app.delete(
    '/api/v1/support/admin/canned-messages/:id',
    csrfMiddleware,
    requireSession,
    requireSupportStaff,
    requirePerm('admin.canned'),
    async (req: SupportAuthedRequest, res: Response) => {
      try {
        const id = paramStr(req.params.id);
        await db.execute(`DELETE FROM support_canned_messages WHERE id = $1`, [id]);
        await logAdminAction(db, req.supportStaff!, 'canned_message_deleted', 'support_canned_message', id);
        const data = await getAdminBootstrapData(db);
        res.json({cannedMessages: data.cannedMessages});
      } catch (error) {
        console.error('Admin canned delete error:', error);
        res.status(500).json({error: 'Unable to delete canned message.'});
      }
    },
  );

  // --------------------------------------------------------------------------
  // Automated Support Engine Cron Endpoint (Serverless / Vercel & Local)
  // --------------------------------------------------------------------------

  const timingSafeCronTokenMatch = (expectedSecret: string, providedToken: string): boolean => {
    const expectedHash = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest();
    const providedHash = crypto.createHash('sha256').update(providedToken, 'utf8').digest();
    return crypto.timingSafeEqual(expectedHash, providedHash);
  };

  const handleCronRun = async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const cronSecret = config.support?.cronSecret?.trim() ?? '';
      const authHeader = req.headers.authorization ?? '';
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
      const token = bearerMatch ? bearerMatch[1].trim() : '';

      const authorized = Boolean(
        cronSecret && token && timingSafeCronTokenMatch(cronSecret, token),
      );

      if (!authorized) {
        console.warn(
          JSON.stringify({
            event: 'support_cron_unauthorized',
            method: req.method,
            hasAuthHeader: Boolean(authHeader),
            secretConfigured: Boolean(cronSecret),
          }),
        );
        res.status(401).json({ok: false, error: 'Unauthorized cron execution.'});
        return;
      }

      const summary = await processScheduledSupportWorkflows(db, config, {
        triggerSource: 'cron_http',
        mailerHooks: supportTemplateHooks,
      });

      if (summary.skippedConcurrent) {
        res.status(409).json({
          ok: false,
          status: 'skipped_concurrent',
          runId: summary.runId,
          error: 'Another support automation run is already in progress.',
          summary,
        });
        return;
      }

      if (summary.errorsCount > 0) {
        res.status(207).json({
          ok: true,
          status: 'partial_failure',
          runId: summary.runId,
          summary,
        });
        return;
      }

      res.status(200).json({
        ok: true,
        status: 'completed',
        runId: summary.runId,
        summary,
      });
    } catch (error) {
      console.error('Support cron error:', error);
      res.status(500).json({ok: false, error: 'Unable to run scheduled support workflows.'});
    }
  };

  app.get('/api/v1/support/cron/run', handleCronRun);
  app.post('/api/v1/support/cron/run', handleCronRun);
}
